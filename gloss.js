// 字幕辅助（朗读原文 + 讲解视频字幕共用）：
//  · 逐句解析（tools/gloss.mjs 用 AI 提前生成）data/gen/gloss/<id>.json：{ read: [{ ja, zh, w: [[词, 读音, 中文]], g: [[语法, 说明]] }], lec: { 句号: {...} } }
//  · 假名注音（tools/furigana.py 用 MeCab 生成）data/gen/furi/<id>.json：{ read: [{ ja, rb }], lec: { 句号: { ja, rb } } }，rb 片段：字符串 或 [汉字, 读音]
// 开关存在 localStorage（所有节共用）：解析 off 只看原文 / zh 加中文 / full 再加词和语法；假名 开/关
// ja 存的是生成时的原文：原文以后又校对改了字，那一句就不显示（重跑工具会补）
import { loadData } from "./store.js?v=97be86549f";

const KEY = "takken.gloss", FKEY = "takken.furi";
const MODES = [["off", "原文"], ["zh", "＋中文"], ["full", "＋词·语法"]];
const cache = {};
const load = (kind, id) => (cache[kind + id] ||= loadData(`gen/${kind}/${id}.json`).catch(() => null));
// 返回 { gloss, furi }，各自可能为 null（还没生成）
export const subsOf = (id) => Promise.all([load("gloss", id), load("furi", id)]).then(([gloss, furi]) => ({ gloss, furi }));
export const glossMode = () => { const m = localStorage.getItem(KEY); return MODES.some(([k]) => k === m) ? m : "zh"; };
const furiOn = () => localStorage.getItem(FKEY) === "1";

export const glossToggleHtml = () => `<span class="seg gl-mode" title="字幕下面显示 AI 翻译和解析">${MODES.map(([k, t]) => `<button class="btn sm ${glossMode() === k ? "on" : ""}" data-glm="${k}">${t}</button>`).join("")}</span>` +
  `<button class="btn sm gl-furi ${furiOn() ? "on" : ""}" data-furi title="汉字上方显示假名读音（MeCab 自动注音，个别可能不准）"><ruby>仮<rt>か</rt></ruby>名</button>`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const rubyHtml = (rb) => rb.map((p) => (typeof p === "string" ? esc(p) : `<ruby>${esc(p[0])}<rt>${esc(p[1])}</rt></ruby>`)).join("");
function glHtml(g, mode) {
  let h = `<div class="gl-zh">${esc(g.zh)}</div>`;
  if (mode === "full") {
    if (g.w?.length) h += `<div class="gl-w">${g.w.map(([w, r, zh]) => `<span class="gl-word"><b lang="ja">${esc(w)}</b>${r && r !== w ? `<span class="gl-r" lang="ja">${esc(r)}</span>` : ""}<span>${esc(zh || "")}</span></span>`).join("")}</div>`;
    if (g.g?.length) h += `<ul class="gl-g">${g.g.map(([p, d]) => `<li><b lang="ja">${esc(p)}</b>　${esc(d || "")}</li>`).join("")}</ul>`;
  }
  return `<div class="gl" lang="zh">${h}</div>`;
}

// 给 box 里每个 .line 的原文（.tx）加注音 / 解析。key(line) → 这一行在数据里的键（read 的下标 / 讲解字幕句号）
export function applySubs(box, S, part, key) {
  const mode = glossMode(), furi = furiOn();
  const G = S?.gloss?.[part], F = S?.furi?.[part];
  box.querySelectorAll(".line").forEach((line) => {
    const tx = line.querySelector(".tx"); if (!tx) return;
    const ja = (tx.dataset.ja ??= tx.textContent);
    const k = key(line), g = G?.[k], f = F?.[k];
    tx.innerHTML = (furi && f?.rb && f.ja === ja ? rubyHtml(f.rb) : esc(ja)) +
      (mode !== "off" && g?.zh && g.ja === ja ? glHtml(g, mode) : "");
  });
}

// 切换开关：所有开着的字幕一起刷新（朗读和讲解视频各自注册自己的刷新函数；字幕不在页面上了自动注销）
const subs = new Set();
export function onSubsChange(box, fn) { const f = () => (box.isConnected ? fn() : subs.delete(f)); subs.add(f); }
export function bindSubsToggle(root) {
  const fire = () => { for (const fn of [...subs]) fn(); };
  root.querySelectorAll("[data-glm]").forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    localStorage.setItem(KEY, b.dataset.glm);
    document.querySelectorAll("[data-glm]").forEach((x) => x.classList.toggle("on", x.dataset.glm === b.dataset.glm));
    fire();
  });
  root.querySelectorAll("[data-furi]").forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    localStorage.setItem(FKEY, furiOn() ? "0" : "1");
    document.querySelectorAll("[data-furi]").forEach((x) => x.classList.toggle("on", furiOn()));
    fire();
  });
}
