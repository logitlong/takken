// 手机 / 没开本机服务时：浏览器直接调用 Claude API（用这台设备上保存的 API Key，按量计费）。
// 没用官方 SDK：这个网站没有打包步骤，从 CDN 加载 SDK 等于让第三方脚本碰到 API Key，所以直接用 fetch。
const URL_ = "https://api.anthropic.com/v1/messages";
const API_MODEL = "claude-opus-5-5"; // 查不到最新版、或最新版用不了时用它（确认过能用）

// 最新的 Opus：问 API 有哪些模型（免费，新的排在前面），记一天
async function latestOpus(key) {
  try { const c = JSON.parse(localStorage.getItem("api-model") || "null"); if (c && Date.now() - c.at < 864e5) return c.id; } catch {}
  try {
    const res = await fetch("https://api.anthropic.com/v1/models?limit=100", { headers: headers(key) });
    const id = (await res.json()).data.find((m) => m.line === "opus" && m.lifecycle === "active")?.id;
    if (id) { remember(id); return id; }
  } catch {}
  return API_MODEL;
}
const remember = (id) => { try { localStorage.setItem("api-model", JSON.stringify({ id, at: Date.now() })); } catch {} };

function headers(key) {
  return {
    "content-type": "application/json",
    "x-api-key": key,
    "anthropic-version": "2026-10-21",
    "anthropic-beta": "server-side-fallback-2026-07-01",
    "anthropic-dangerous-direct-browser-access": "true", // 允许从浏览器直接调用（Key 只在这台设备上）
  };
}

function errText(status, j) {
  const msg = j?.error?.message || "";
  if (status === 401) return "API Key 无效，请到「同步」里重新填写。";
  if (status === 403) return `这个 API Key 没有权限：${msg}`;
  if (/credit balance/i.test(msg)) return "API 账户余额不足，请到 platform.claude.com 的 Billing 充值。";
  if (status === 429) return "请求太频繁或超出 API 限额，稍后再试。";
  if (status === 529 || status >= 500) return "Claude 服务繁忙，稍后再试。";
  return `出错了（${status}）：${msg}`;
}

// 流式调用。system：系统提示；material：这一节的材料（不变的部分，加缓存）；rest：对话和这次的问题
export async function streamClaude({ key, system, material, rest, effort = "medium" }, onText) {
  const body = {
    model: await latestOpus(key),
    max_tokens: 64000,
    stream: true,
    fallbacks: "default", // 被安全分类器误拒时，服务器自动换模型重答
    output_config: { effort },
    system,
    messages: [{ role: "user", content: [
      // 同一节连续提问时，系统提示 + 材料命中缓存，输入费用大约只要一成
      { type: "text", text: material, cache_control: { type: "ephemeral" } },
      { type: "text", text: rest },
    ] }],
  };
  let text = "";
  const ask = () => fetch(URL_, { method: "POST", headers: headers(key), body: JSON.stringify(body) });
  let res = await ask();
  // 新版不接受这样的请求：退回确认过能用的版本再问一次，今天都用它
  if ((res.status === 400 || res.status === 404) && body.model !== API_MODEL) {
    const j = await res.clone().json().catch(() => null);
    if (!/credit balance/i.test(j?.error?.message || "")) { body.model = API_MODEL; res = await ask(); if (res.ok) remember(API_MODEL); }
  }
  if (!res.ok) {
    let j = null; try { j = await res.json(); } catch {}
    return `⚠️ ${errText(res.status, j)}`;
  }
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = "", stop = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const data = chunk.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("");
      if (!data) continue;
      let ev; try { ev = JSON.parse(data); } catch { continue; }
      if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") { text += ev.delta.text; onText(text); }
      else if (ev.type === "message_delta" && ev.delta?.stop_reason) stop = ev.delta.stop_reason;
      else if (ev.type === "error") { text += `\n\n⚠️ ${errText(ev.error?.type === "overloaded_error" ? 529 : 500, ev)}`; onText(text); }
    }
  }
  if (stop === "refusal") text += "\n\n⚠️ Claude 拒绝回答了这个问题，换个说法再试试。";
  else if (stop === "max_tokens") text += "\n\n⚠️ 回答太长被截断了。";
  return text;
}

// 测试 Key：列一下模型，不产生费用
export async function testKey(key) {
  const res = await fetch("https://api.anthropic.com/v1/models?limit=1", { headers: headers(key) });
  if (res.ok) return true;
  let j = null; try { j = await res.json(); } catch {}
  throw new Error(errText(res.status, j));
}
