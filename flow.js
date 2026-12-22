// AI 学习模式（顶栏「传统 | AI」切到 AI）：系统排好每天的事，人跟着一步步做。传统模式的页面和数据一点不动。
//
// 路由（都在 #/go 下）：
//   #/go               今天：▶ 开始今天、每日节奏、四科进度、随身听入口
//   #/go/rev           齿轮 1 · 每日防忘复习（到期错题 + 到期节抽考；每天封顶 20 项 / 15 分钟）
//   #/go/p/<id>[/<步>] 单节：① 书本朗读粗听 → ② 老师讲课（带画面，只有 39 节有）→ ③ 讲义 + AI 理解自测 → ④ 真题 ○× + 数字/闪卡
//                      没有老师课的节是 3 步；练完可「再听一遍老师课」（不排进流程，默认带画面、可切纯音）
//   #/go/ox            真题推进：每天 N 肢（默认 25），只出所挂节全部学过的肢，法改正肢排最后
//   #/go/walk[/lec]    随身听：已学书本朗读连播 / 老师课复听
//   #/go/prog          进度：每节「主线完成」，有老师课的节另标 🎓 是否看过
//   #/go/done          今天做完了
//
// 数据（都在学习记录里，会同步）：
//   S.points[id].ai = { step: 当前第几步, s1 听书 / lecDone 老师课 / s2 讲义+自测 / s3 练：各步完成日期, done: 主线完成日期, lecAgain: 最近一次复听老师课, qa: 最近一轮理解自测对话, miss: 复习连续出错次数 }
//   S.flow = { cfg: { perDay: 每天新课节数, ox: 每天真题肢数, t }, "d:日期": { rev: 复习做了几项, revMs: 复习用时, revDone, ox: 真题推进做了几肢, t } }
// 学习状态仍然写进原来的 status / review / daylog / kkLog / cardLog，统计页和「日语学习地图」照常算。
import { BOOKS, BOOK_BY_ID, POINTS, POINT_BY_ID } from "./toc.js?v=67bceeef83";
import { ENV, loadPoint, loadAudio, loadGen, loadData } from "./store.js?v=67bceeef83";
import { kkDB, recordAnswer, triedKeys, dueWrongKeys, isRight, ansText, lawText } from "./quiz.js?v=67bceeef83";
import { listenTracker, readTracker, addTime, completeAI, rate, isStudied, cover, flush as flushProg } from "./progress.js?v=67bceeef83";
import { subsOf } from "./gloss.js?v=67bceeef83";
import { mountLecture } from "./lecture.js?v=67bceeef83";
import { p2Status, p2Prompt, P2_DOC } from "./p2check.js?v=67bceeef83";
import { pointNumbers } from "./extras.js?v=67bceeef83";

let C; // app.js 注入：{ S, P, save, touchDay, today, addDays, esc, md, $, gradeCard, streamAI, ai, linkLaws, lawHtml, renderNav }
export function initFlow(ctx) { C = ctx; }

// ---------------- 模式开关 ----------------
const MODE_KEY = "takken.mode";
export const isAI = () => { try { return localStorage.getItem(MODE_KEY) === "ai"; } catch { return false; } };
export function setMode(ai) {
  try { localStorage.setItem(MODE_KEY, ai ? "ai" : "trad"); } catch {}
  document.documentElement.classList.toggle("mode-ai", ai);
  location.hash = ai ? "#/go" : "#/";
}
export function modeBtnHtml() {
  const ai = isAI();
  return `<button class="${ai ? "" : "on"}" data-mode="trad" title="传统模式：全部菜单，自己选学什么">传统</button><button class="${ai ? "on" : ""}" data-mode="ai" title="AI 学习模式：系统排好每天的事，跟着一步步做">AI</button>`;
}
export function bindModeBtn(el) {
  el.innerHTML = modeBtnHtml();
  el.onclick = (e) => { const b = e.target.closest("[data-mode]"); if (b && (b.dataset.mode === "ai") !== isAI()) setMode(b.dataset.mode === "ai"); };
}
// 同步 / AI 连接变化时不要重画这些页面（会打断音频和正在输入的回答）
export const flowBusy = () => /^#\/go\/./.test(location.hash) && !/^#\/go\/(prog|done)$/.test(location.hash);
// 顶栏 / 手机底栏用
export const FLOW_NAV = [["go", "今天"], ["go/walk", "随身听"], ["go/prog", "进度"]];
export function flowNavKey() {
  const h = location.hash;
  return h.startsWith("#/go/walk") ? "go/walk" : h.startsWith("#/go/prog") ? "go/prog" : h.startsWith("#/go") ? "go" : "";
}

// ---------------- 小工具 ----------------
const $ = (s, el) => C.$(s, el);
const esc = (s) => C.esc(s);
const ja = (s) => `<span lang="ja">${esc(s)}</span>`;
const today = () => C.today();
const S = () => C.S();
const F = () => (S().flow ||= {});
const cfg = () => ({ perDay: 1, ox: 25, ...(F().cfg || {}) });
function setCfg(k, v) { F().cfg = { perDay: cfg().perDay, ox: cfg().ox, [k]: v, t: Date.now() }; C.save(); }
const dayRec = () => (F()["d:" + today()] ||= {});
function bump(k, n = 1) { const d = dayRec(); d[k] = (d[k] || 0) + n; d.t = Date.now(); }
const aiOf = (id) => S().points[id]?.ai || {};
const aiW = (id) => (C.P(id).ai ||= {});
const studied = (id) => isStudied(S().points[id]?.status);
const mainDone = (id) => !!aiOf(id).done || studied(id); // 传统模式学过的也算主线完成（队列跳过它）
const fmtT = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const nl = (s) => esc(s).replace(/\n/g, "<br>");
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const ptName = (id) => { const p = POINT_BY_ID[id]; return p ? `${esc(p.bookTitle)} 第${p.course}コース ${ja(p.courseTitle)} › ${ja(p.title)}` : esc(id); };
const REV_MAX = 20, REV_MS = 15 * 60_000, STEP3_MAX = 10, STEP3_MIN = 5, ACT_CAP = 300;

// 做题 / 自测用时：两次操作之间的间隔记进 daylog[今天][节].q（单次最多 5 分钟，发呆不算进去太多）
let lastAct = Date.now();
const resetAct = () => { lastAct = Date.now(); };
function act(id) { const now = Date.now(), dt = Math.min(ACT_CAP, (now - lastAct) / 1000); lastAct = now; if (id) addTime(id, "q", dt); return dt * 1000; }

// ---------------- 讲师课（哪些节有）----------------
const lecMaps = {};
async function lecMap(book) {
  return (lecMaps[book] ||= loadData(`lecture/${book}.points.json`).then((m) => m?.points || {}).catch(() => ({})));
}
async function lecMapsAll() { const out = {}; for (const b of BOOKS) if (b.courses.length) Object.assign(out, await lecMap(b.id)); return out; }
const lecRange = (id, M) => S().points[id]?.lec || M[id] || null; // 自己调过范围的优先
const lecMins = (r) => (r ? Math.max(1, Math.round((r.end - r.start) / 60)) : 0);
const lnCache = {};
const lectureNotes = (id) => (lnCache[id] ||= loadData(`gen/lecture/${id}.json`).catch(() => null));
const genCache = {};
const genOf = (id) => (genCache[id] ||= loadGen(id).catch(() => ({ explain: "", cards: [] })));
// 本节闪卡（和传统模式一样：仓库闪卡 + 讲师闪卡接在后面，序号 = cardStat 的键）
async function deckOf(id) {
  const [g, ln] = await Promise.all([genOf(id), lectureNotes(id)]);
  const base = S().points[id]?.cards?.length ? S().points[id].cards : g.cards || [];
  return [...base, ...(ln?.cards || [])];
}

// ---------------- 真题索引 ----------------
// 每一肢：x.vpts = 挂着的有效节（toc 里存在的）；x.lc = 这一肢受法改正影响（quiz.js 的 kkDB 里算好，两种模式共用）
let KX = null;
async function kx() {
  if (KX) return KX;
  const D = await kkDB();
  const rank = Object.fromEntries(Object.keys(D.exams).map((k, i) => [k, i])); // 考试先后
  const byPt = new Map();
  for (const x of D.stmts) {
    x.vpts = (x.pts || []).filter((id) => POINT_BY_ID[id]);
    x.rank = rank[x.q.exam] ?? 0;
    x.order = Math.max(...x.vpts.map((id) => POINTS.indexOf(POINT_BY_ID[id])), -1);
    for (const id of x.vpts) { if (!byPt.has(id)) byPt.set(id, []); byPt.get(id).push(x); }
  }
  KX = { D, byPt };
  return KX;
}
// 所挂节都学过了（except：正在学的这一节，算它学过）
const unlocked = (x, except) => x.vpts.length > 0 && x.vpts.every((id) => id === except || studied(id));
// 每场考试轮流取一肢（新的考试先），避免一节的题全是同一年
function spread(list, n) {
  const by = new Map();
  for (const x of [...list].sort((a, b) => b.rank - a.rank)) { if (!by.has(x.q.exam)) by.set(x.q.exam, []); by.get(x.q.exam).push(x); }
  const out = [], groups = [...by.values()];
  while (out.length < n && groups.some((g) => g.length)) for (const g of groups) { if (g.length && out.length < n) out.push(g.shift()); }
  return out;
}
// 真题推进的池子：已解锁、还没做过的肢；普通肢在前（按教材顺序、新考试先），法改正肢最后
async function oxPool() {
  const { D } = await kx(), tried = triedKeys();
  return D.stmts.filter((x) => !tried.has(x.key) && unlocked(x, null))
    .sort((a, b) => (a.lc - b.lc) || (a.order - b.order) || (b.rank - a.rank));
}

// ---------------- 今天的安排 ----------------
const nextPoint = () => POINTS.find((p) => !mainDone(p.id)) || null;
const newToday = () => POINTS.filter((p) => aiOf(p.id).done === today()).length;
const duePoints = () => POINTS.filter((p) => { const r = S().points[p.id]?.review; return studied(p.id) && r?.due && r.due <= today(); })
  .sort((a, b) => S().points[a.id].review.due.localeCompare(S().points[b.id].review.due));
const revLeft = () => { const d = dayRec(); return d.revDone || (d.rev || 0) >= REV_MAX || (d.revMs || 0) >= REV_MS ? 0 : REV_MAX - (d.rev || 0); };
const revWaiting = () => dueWrongKeys().length + duePoints().length;
const oxLeft = () => Math.max(0, cfg().ox - (dayRec().ox || 0));
// 点过「结束本轮」：今天这台设备的「▶ 开始今天 / 继续」先跳过复习（剩下的仍在，首页「① 防忘复习」那格可以点进去接着做）
const REV_SKIP = "takken.revSkip";
const revSkipped = () => { try { return localStorage.getItem(REV_SKIP) === today(); } catch { return false; } };
async function nextBlock() {
  if (revLeft() && revWaiting() && !revSkipped()) return "#/go/rev";
  const np = nextPoint();
  if (np && newToday() < cfg().perDay) return `#/go/p/${np.id}`;
  if (oxLeft() && (await oxPool()).length) return "#/go/ox";
  return "#/go/done";
}
const goNext = async () => { location.hash = await nextBlock(); };

// ---------------- 路由 ----------------
export function viewFlow(parts) {
  const [a, b, c] = parts;
  resetAct();
  keyRun = null; // 换页时清掉上一页的键盘操作
  document.documentElement.classList.remove("am-open");
  if (!a) return viewToday();
  if (a === "rev") return viewReviewRun();
  if (a === "p" && POINT_BY_ID[b]) return viewLesson(b, Number(c) || 0);
  if (a === "ox") return viewOx();
  if (a === "walk" && b === "lec" && POINT_BY_ID[c]) return viewWalkLec(c);
  if (a === "walk") return viewWalk(b === "lec" ? "lec" : "read");
  if (a === "prog") return viewProg();
  if (a === "done") return viewDone();
  location.hash = "#/go";
}

// ================= 今天 =================
async function viewToday() {
  const M = await lecMapsAll();
  const c = cfg(), d = dayRec(), np = nextPoint();
  const pool = await oxPool().catch(() => []);
  const revN = Math.min(revLeft(), dueWrongKeys().length + duePoints().length * 3); // 一节到期复习抽 2〜3 项
  const nNew = Math.max(0, c.perDay - newToday());
  const nOx = Math.min(oxLeft(), pool.length);
  // 一节新课：书本约 4 分 + 老师课（有的话）+ 讲义和自测约 7 分 + 练约 8 分
  const lessonMin = np ? 19 + (lecRange(np.id, M) ? lecMins(lecRange(np.id, M)) : 0) : 0;
  const mins = Math.round(Math.min(15, revN * 0.6) + nNew * lessonMin + nOx * 0.5);
  const next = await nextBlock();
  const parts = [revN ? `复习 ${revN} 项` : "", np && nNew ? `新课 ${nNew} 节` : "", nOx ? `真题推进 ${nOx} 肢` : ""].filter(Boolean);
  const seg = (k, opts) => `<span class="seg">${opts.map((v) => `<button class="btn sm ${c[k] === v ? "on" : ""}" data-cfg="${k}:${v}">${v}</button>`).join("")}</span>`;
  const blk = (done, label, sub, href) => `<a class="fl-blk ${done ? "done" : ""}" href="${href}"><i>${done ? "✓" : ""}</i><b>${label}</b><span class="small muted">${sub}</span></a>`;
  const dRev = d.rev || 0;
  const p2 = await p2Html();
  $("#app").innerHTML = `<div class="fl-wrap">${p2}
  <div class="card fl-hero">
    <div class="fl-hero-t">${next === "#/go/done" ? "今天的任务都做完了 🎉" : "今天要做的事已经排好了"}</div>
    <a class="btn primary fl-go" href="${next}">${next === "#/go/done" ? "看看今天学了什么" : `▶ 开始今天${mins ? `（预计 ${mins} 分钟）` : ""}`}</a>
    <div class="small muted">${parts.join(" · ") || "没有到期的复习，也没有新课了。"}</div>
    <div class="fl-blks">
      ${blk(!revLeft() || !revWaiting(), "① 防忘复习", `今天 ${dRev}/${REV_MAX} 项${revWaiting() ? ` · 待复习 ${revWaiting()}` : ""}`, "#/go/rev")}
      ${blk(newToday() >= c.perDay || !np, "② 新课", np ? `今天 ${newToday()}/${c.perDay} 节 · 下一节 ${ja(np.title)}` : "全部学完了", np ? `#/go/p/${np.id}` : "#/go/prog")}
      ${blk(!oxLeft(), "③ 真题推进", pool.length || d.ox ? `今天 ${d.ox || 0}/${c.ox} 肢 · 已解锁未做 ${pool.length}` : POINTS.some((p) => studied(p.id)) ? "已解锁的都做完了，学新课会解锁更多" : "学完第一节后解锁（只出学过的节的题）", "#/go/ox")}
    </div>
    ${C.ai() ? "" : `<p class="small muted fl-noai">这台设备没连 AI：第 2 步的「AI 理解自测」会换成本节核心闪卡，其他照常。</p>`}
  </div>
  <div class="card fl-cfg"><div class="row"><b>每天节奏</b><span class="spacer"></span>
    <label class="small">新课 ${seg("perDay", [1, 2, 3])} 节</label>
    <label class="small">真题推进 ${seg("ox", [20, 25, 30])} 肢</label></div>
    <p class="small muted" style="margin:6px 0 0">全部节、全部真题都要过一遍，不跳过。复习每天最多 ${REV_MAX} 项 / 15 分钟，多的自动顺延到明天。</p></div>
  ${await booksHtml(M)}
  <div class="card fl-walk-card"><div class="row"><b>🎧 随身听</b><span class="spacer"></span>
    <a class="btn sm" href="#/go/walk/lec">🎓 老师课复听</a><a class="btn sm" href="#/go/walk">已学书本朗读连播</a></div>
    <p class="small muted" style="margin:6px 0 0">通勤、散步时听。书本朗读可以锁屏连播；老师课是 YouTube，要亮着屏听。</p></div>
  </div>`;
  $("#app").querySelectorAll("[data-cfg]").forEach((b) => b.onclick = () => { const [k, v] = b.dataset.cfg.split(":"); setCfg(k, Number(v)); viewToday(); });
  bindP2();
}
// ---- Phase 2 达标提醒：三个条件同时满足、还没标记「已开始 Phase 2」才出现；平时完全不显示 ----
const P2_SNOOZE = "takken.p2snooze";
let p2Text = "";
async function p2Html() {
  if (S().flow?.p2?.done) return "";
  try { if (localStorage.getItem(P2_SNOOZE) === today()) return ""; } catch {}
  const D = await kkDB().catch(() => null);
  const ptsOf = (k) => (k.includes("#") ? D?.stById[k]?.pts : D?.byId[k]?.points) || [];
  const st = p2Status(S(), POINTS, D ? ptsOf : null);
  if (!st.ok) return "";
  const s = st.sum;
  p2Text = p2Prompt(st, today());
  return `<div class="card fl-p2"><div class="fl-hero-t">🚀 Phase 2 可以开始了</div>
    <p class="small">真实数据攒够了：${st.conds.map((c) => `✓ ${c.label}（${c.cur}）`).join("　")}</p>
    <ul class="small fl-p2-sum"><li>主线学完 <b>${s.done}</b> / ${s.total} 节${s.courses.length ? `（完整学完：${esc(s.courses.join("、"))}）` : ""}</li>
      <li>学习日 <b>${s.days}</b> 天 · 平均每天 <b>${s.avgMin}</b> 分钟</li>
      <li>过去问 ${s.kkN} 次${s.kkAcc != null ? `，正确率 <b>${s.kkAcc}%</b>` : ""} · 闪卡 ${s.cardN} 次，没记住 ${s.cardWrong} 次</li>
      ${s.top.length ? `<li>错得最多：${s.top.map((t) => `<a href="#/go/p/${t.id}">${esc(t.name)}</a>（${t.n}）`).join("、")}</li>` : ""}</ul>
    <div class="row"><button class="btn primary" id="flP2Copy">📋 一键复制 Phase 2 启动指令</button><button class="btn" id="flP2Later">稍后提醒</button>
      <span class="spacer"></span><a class="small muted" href="javascript:void 0" id="flP2Done">已经开始 Phase 2，不再显示</a></div>
    <p class="small muted" style="margin:6px 0 0">复制后贴给 Claude（宅建学习站项目里），记得在「iPhone 实测感受」那行补一句。设计在 <code>${P2_DOC}</code>。</p></div>`;
}
function bindP2() {
  const b = $("#flP2Copy"); if (!b) return;
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(p2Text); b.textContent = "✓ 已复制，去贴给 Claude"; }
    catch { // 剪贴板权限被拒（旧浏览器 / 内嵌页面）：展开原文，再试一次老办法
      const t = b.closest(".fl-p2").querySelector(".fl-p2-raw") || b.closest(".fl-p2").appendChild(Object.assign(document.createElement("textarea"), { className: "fl-p2-raw" }));
      t.value = p2Text; t.select();
      let ok = false; try { ok = document.execCommand("copy"); } catch {}
      b.textContent = ok ? "✓ 已复制，去贴给 Claude" : "复制失败：已在下面展开，手动全选复制";
    }
  };
  $("#flP2Later").onclick = () => { try { localStorage.setItem(P2_SNOOZE, today()); } catch {} viewToday(); };
  $("#flP2Done").onclick = () => { if (!confirm("确定已经开始 Phase 2？之后首页不再显示这张卡片（所有设备同步）。")) return; S().flow.p2 = { done: today(), t: Date.now() }; C.save(); viewToday(); };
}
async function booksHtml(M) {
  const rows = BOOKS.map((b) => {
    const pts = POINTS.filter((p) => p.book === b.id);
    if (!pts.length) return `<div class="fl-book bk-${b.id}"><div class="fl-book-h"><b>${esc(b.title)}</b><span class="small muted">待导入（教材更新后自动接上）</span></div></div>`;
    const done = pts.filter((p) => mainDone(p.id)).length;
    const bar = (n, N) => `<div class="fl-bar"><i style="width:${N ? (n / N) * 100 : 0}%"></i></div>`;
    return `<a class="fl-book bk-${b.id}" href="#/go/prog"><div class="fl-book-h"><b>${esc(b.title)}</b><span class="small muted">${esc(b.qNo)}</span></div>
      <div class="fl-book-r"><span class="small">学完</span>${bar(done, pts.length)}<span class="small num">${done} / ${pts.length} 节</span></div></a>`;
  });
  return `<div class="card"><h2 style="margin-top:0">四科进度 <span class="small muted">按老师顺序</span></h2><div class="fl-books">${rows.join("")}</div></div>`;
}

function viewDone() {
  const L = S().daylog?.[today()] || {};
  const secs = Object.values(L).reduce((n, x) => n + (x.a || 0) + (x.v || 0) + (x.r || 0) + (x.q || 0), 0);
  const d = dayRec(), np = nextPoint();
  $("#app").innerHTML = `<div class="fl-wrap"><div class="card fl-hero">
    <div class="fl-hero-t">今天的任务完成了 🎉</div>
    <div class="fl-stats"><div><b>${Math.round(secs / 60)}</b><span>分钟</span></div><div><b>${newToday()}</b><span>新课（节）</span></div><div><b>${d.rev || 0}</b><span>复习（项）</span></div><div><b>${d.ox || 0}</b><span>真题推进（肢）</span></div></div>
    <div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap">
      ${np ? `<a class="btn" href="#/go/p/${np.id}">再来 1 节</a>` : ""}
      <button class="btn" id="flMoreOx">再刷 10 肢</button>
      <a class="btn" href="#/go/walk/lec">老师课复听</a><a class="btn" href="#/go/walk">朗读连播</a><a class="btn" href="#/go">回到今天</a></div>
  </div></div>`;
  $("#flMoreOx").onclick = () => { extraOx = 10; location.hash = "#/go/ox"; };
}

// ================= 通用：一项一项做（○× 肢 / 四选一 / 闪卡 / 数字速记） =================
// items: [{ type: "ox", x } | { type: "q", q } | { type: "card", id, i, c } | { type: "num", id, r }]，每项可带 unit（复习时属于哪一节）
// opts: { box, title, pid（计时归到哪一节；没有就用题目挂的第一节）, onAnswer(item, ok, ms), onDone(res), stopIf() → 字符串（停止原因） }
function runItems(items, opts) {
  const st = { i: 0, res: [], shown: null };
  const box = opts.box;
  const pidOf = (it) => opts.pid || (it.type === "ox" ? it.x.vpts[0] : it.type === "q" ? it.q.points?.find((p) => POINT_BY_ID[p]) : it.id);
  const finish = (why) => { box.onclick = null; opts.onDone?.(st.res, why); };
  const answer = (ok) => {
    const it = items[st.i];
    const ms = act(pidOf(it));
    st.res.push(ok); st.shown = ok;
    opts.onAnswer?.(it, ok, ms);
    render();
  };
  const nextItem = () => {
    st.i++; st.shown = null;
    const stop = opts.stopIf?.();
    if (stop) return finish(stop);
    render(); box.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const render = () => {
    if (st.i >= items.length) return finish("");
    const it = items[st.i];
    const head = `<div class="fl-run-h small muted"><span>${esc(opts.title || "")} · 第 ${st.i + 1} / ${items.length} 项</span><span class="spacer"></span><a href="javascript:void 0" data-act="quit">结束本轮</a></div>
      <div class="fl-bar thin"><i style="width:${(st.i / items.length) * 100}%"></i></div>`;
    box.innerHTML = head + itemHtml(it, st.shown);
    C.linkLaws?.(box);
  };
  box.onclick = (e) => {
    const t = e.target.closest("[data-act]"); if (!t) return;
    const it = items[st.i], a = t.dataset.act;
    if (a === "quit") return finish("quit");
    if (a === "zh") { box.querySelector(".kk-zh").hidden = !box.querySelector(".kk-zh").hidden; return; }
    if (a === "next") return nextItem();
    if (a === "ai") return askLimb(it, t);
    if (st.shown !== null) return;
    if (it.type === "ox" && (a === "o" || a === "x")) {
      const ok = (a === "o") === it.x.s.ok; it.picked = a;
      // 法改正肢答错：不让相关节回炉、不算正确率；复习抽考里这一节的回炉交给单元做完后的 rate()
      recordAnswer(it.x.key, ok, it.x.vpts, { soft: it.x.lc, keep: it.unit?.id ? [it.unit.id] : null });
      return answer(ok);
    }
    if (it.type === "q" && a.startsWith("c")) {
      const n = Number(a.slice(1)), ok = isRight(it.q, n); it.picked = n;
      recordAnswer(it.q.id, ok, it.q.points.filter((p) => POINT_BY_ID[p]), { soft: !!it.q.lawChange, keep: it.unit?.id ? [it.unit.id] : null });
      return answer(ok);
    }
    if ((it.type === "card" || it.type === "num") && a === "flip") { box.querySelector(".fl-back").hidden = false; t.hidden = true; box.querySelector(".fl-grade").hidden = false; return; }
    // 闪卡 / 数字：自己打分，打完直接下一项（不用再点「下一项」）
    if (it.type === "card" && (a === "good" || a === "bad")) { C.gradeCard(it.id, it.i, a === "good"); answer(a === "good"); return nextItem(); }
    if (it.type === "num" && (a === "good" || a === "bad")) { C.touchDay(); C.save(); answer(a === "good"); return nextItem(); }
  };
  resetAct(); // 前面听 / 读的时间已经记在 a / r 里，不算进做题
  render();
  return { keydown(e) {
    if (!box.isConnected || st.i >= items.length) return false;
    const k = e.key.toLowerCase(), it = items[st.i], q = (s) => box.querySelector(s);
    if (st.shown !== null) { if (k === "enter" || k === "arrowright" || k === " ") { e.preventDefault(); q('[data-act="next"]')?.click(); return true; } return false; }
    if (it.type === "ox" && (k === "o" || k === "1")) { q('[data-act="o"]').click(); return true; }
    if (it.type === "ox" && (k === "x" || k === "2")) { q('[data-act="x"]').click(); return true; }
    if (it.type === "q" && /^[1-4]$/.test(k)) { q(`[data-act="c${k}"]`)?.click(); return true; }
    if ((it.type === "card" || it.type === "num") && k === " ") { e.preventDefault(); q('[data-act="flip"]:not([hidden])')?.click(); return true; }
    // 翻面后：1 = 没记住，2 = 记得
    if ((it.type === "card" || it.type === "num") && (k === "1" || k === "2") && !q(".fl-grade")?.hidden) { q(`[data-act="${k === "1" ? "bad" : "good"}"]`).click(); return true; }
    return false;
  } };
}
let keyRun = null; // 当前页面上正在做的那一组（键盘用）
addEventListener("keydown", (e) => {
  if (!keyRun || !location.hash.startsWith("#/go") || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  keyRun.keydown(e);
});

function itemHtml(it, shown) {
  const md = C.md, done = shown !== null;
  const verdict = (ok, right) => `<div class="kk-verdict">${ok ? '<i class="rk ok">○</i> 答对了' : '<i class="rk ng">×</i> 答错了'}　正确：<b>${right}</b></div>`;
  const nextBtn = (extra = "") => `<div class="row fl-acts"><span class="spacer"></span>${extra}<button class="btn primary" data-act="next">下一项 →</button></div>`;
  if (it.type === "ox") {
    const { q, s, i } = it.x, D = KX.D;
    const text = q.type === "single" ? q.choices[i] : q.items[i]?.text;
    const lc = it.x.lc;
    return `<div class="card fl-item">
      ${done && lc ? `<div class="fl-lcfull"><b>⚖️ 现行法对照（法改正）</b><div>${nl(lawText(q))}</div></div>` : ""}
      <div class="row small muted"><span>${esc(D.exams[q.exam])} 【問${q.no}】 第 ${esc(s.key)} 肢 · ${esc(BOOK_BY_ID[q.book]?.title || "")}${it.tag ? ` · ${esc(it.tag)}` : ""}</span>${lc ? `<span class="fl-lc-tag">法改正</span>` : ""}<span class="spacer"></span><button class="btn sm" data-act="zh">中文意思</button></div>
      ${lc && !done ? `<div class="fl-lcwarn">⚠️ 本题涉及法改正：原题按当年旧法判分，作答后请看现行法对照</div>` : ""}
      <details class="kk-ctx"><summary class="small muted">题目前提</summary><div class="kk-stem small" lang="ja">${nl(q.stem)}</div></details>
      <div class="kk-ox-text" lang="ja">${nl(text)}</div>
      <div class="kk-zh" hidden>${esc(s.textZh)}</div>
      <div class="row kk-ox">
        <button class="kk-ob ${done ? (s.ok ? "right" : it.picked === "o" ? "wrong" : "dim") : ""}" data-act="o" ${done ? "disabled" : ""}>○</button>
        <button class="kk-ob ${done ? (!s.ok ? "right" : it.picked === "x" ? "wrong" : "dim") : ""}" data-act="x" ${done ? "disabled" : ""}>×</button>
      </div>
      ${done ? `<div class="kk-exp ${shown ? "ok" : "ng"}">${verdict(shown, s.ok ? "○" : "×")}
        <div class="small muted" style="margin:4px 0">${esc(s.textZh)}</div>
        <div class="md">${md(s.explain)}</div>
        <div class="small muted">${s.law ? `依据：${C.lawHtml(s.law)}　` : ""}${it.x.vpts.map((p) => `<a href="#/go/p/${p}" lang="ja">${esc(POINT_BY_ID[p].title)}</a>`).join("、")}</div>
        ${q.lawChange && !lc ? `<div class="kk-law">法改正注意（本题其他肢）：${nl(lawText(q))}</div>` : ""}
        ${lc && !shown ? `<p class="small fl-soft">这一肢按旧法判分，答错只进错题本，不影响相关节的复习进度和正确率。</p>` : ""}
        <div class="fl-ai-out md" hidden></div>
        ${nextBtn(C.ai() ? `<button class="btn" data-act="ai">让 AI 讲透这肢</button>` : "")}</div>` : `<p class="small muted">键盘：O / X（或 1 / 2）。</p>`}
    </div>`;
  }
  if (it.type === "q") {
    const q = it.q, D = KX.D, ans = it.picked;
    return `<div class="card fl-item">
      <div class="row small muted"><span>${esc(D.exams[q.exam])} 【問${q.no}】 四选一 · ${esc(BOOK_BY_ID[q.book]?.title || "")}${it.tag ? ` · ${esc(it.tag)}` : ""}</span><span class="spacer"></span><button class="btn sm" data-act="zh">中文意思</button></div>
      ${q.lawChange ? `<div class="fl-lcwarn">⚠️ 本题涉及法改正：原题按当年旧法判分${done ? "" : "，作答后请看现行法对照"}</div>` : ""}
      <div class="kk-stem" lang="ja">${nl(q.stem)}</div><div class="kk-zh" hidden>${esc(q.stemZh || "")}</div>
      ${q.items?.length ? `<div class="kk-items">${q.items.map((x, i) => `<div class="kk-item ${done ? (q.statements[i].ok ? "ok" : "ng") : ""}" lang="ja"><b>${esc(x.label)}</b> ${nl(x.text)}</div>`).join("")}</div>` : ""}
      <div class="kk-choices">${q.choices.map((c, i) => { const n = i + 1, cls = !done ? "" : isRight(q, n) ? "right" : n === ans ? "wrong" : "dim";
        return `<button class="kk-choice ${cls}" data-act="c${n}" ${done ? "disabled" : ""}><b>${n}</b><span lang="ja">${nl(c)}</span></button>`; }).join("")}</div>
      ${done ? `<div class="kk-exp ${shown ? "ok" : "ng"}">${verdict(shown, ansText(q))}
        ${q.lawChange ? `<div class="fl-lcfull"><b>⚖️ 现行法对照（法改正）</b><div>${nl(lawText(q))}</div></div>` : ""}
        ${q.lawChange && !shown ? `<p class="small fl-soft">这题按旧法判分，答错只进错题本，不影响相关节的复习进度和正确率。</p>` : ""}
        ${q.takeaway ? `<p class="kk-take">${esc(q.takeaway)}</p>` : ""}
        ${q.statements.map((s) => `<div class="kk-st ${s.ok ? "ok" : "ng"}"><div class="kk-st-h"><b>${esc(s.key)}</b> <span class="mk">${s.ok ? "○" : "×"}</span> <span class="small">${esc(s.textZh)}</span></div><div class="kk-st-b">${md(s.explain)}</div></div>`).join("")}
        <div class="fl-ai-out md" hidden></div>
        ${nextBtn(C.ai() ? `<button class="btn" data-act="ai">让 AI 讲透这题</button>` : "")}</div>` : `<p class="small muted">键盘：1〜4。</p>`}
    </div>`;
  }
  if (it.type === "card") {
    const c = it.c;
    return `<div class="card fl-item fl-card">
      <div class="small muted">${it.tag ? `${esc(it.tag)} · ` : ""}闪卡 · ${esc(c.tag || "")} · <span lang="ja">${esc(POINT_BY_ID[it.id]?.title || "")}</span></div>
      <div class="fl-front md">${md(c.q)}</div>
      <button class="btn" data-act="flip" ${done ? "hidden" : ""}>翻面看答案（空格）</button>
      <div class="fl-back md" ${done ? "" : "hidden"}>${md(c.a)}</div>
      <div class="row fl-grade" hidden><button class="btn" data-act="bad">没记住 <kbd>1</kbd></button><button class="btn primary" data-act="good">记得 <kbd>2</kbd></button></div>
    </div>`;
  }
  // 数字速记：盖住数字自测
  const r = it.r;
  return `<div class="card fl-item fl-card">
    <div class="small muted">${it.tag ? `${esc(it.tag)} · ` : ""}数字 / 期限快检 · <span lang="ja">${esc(POINT_BY_ID[it.id]?.title || "")}</span></div>
    <div class="fl-front"><b>${esc(r.item)}</b> 是多少？${r.cond ? `<div class="small muted" style="margin-top:6px">${esc(r.cond)}</div>` : ""}</div>
    <button class="btn" data-act="flip" ${done ? "hidden" : ""}>揭晓（空格）</button>
    <div class="fl-back" ${done ? "" : "hidden"}><div class="fl-num">${esc(r.value)}</div>${r.jp ? `<div class="small" lang="ja">${esc(r.jp)}</div>` : ""}${r.trap ? `<div class="small fl-trap">⚠️ ${esc(r.trap)}</div>` : ""}</div>
    <div class="row fl-grade" hidden><button class="btn" data-act="bad">没记住 <kbd>1</kbd></button><button class="btn primary" data-act="good">记得 <kbd>2</kbd></button></div>
  </div>`;
}
// 「让 AI 讲透这肢」：带着题目、正解、我的答案问，回答存进相关节的对话（和传统模式做题页一样）
async function askLimb(it, btn) {
  const box = btn.closest(".fl-item").querySelector(".fl-ai-out");
  if (box.dataset.busy) return;
  const strip = (t) => String(t || "").replace(/^[【（(]?問\s*\d+[】）)]\s*/, "");
  let pid, text;
  if (it.type === "ox") {
    const { q, s, i } = it.x, line = q.type === "single" ? q.choices[i] : q.items[i]?.text;
    pid = it.x.vpts[0];
    text = `我在做过去问一問一答（${KX.D.exams[q.exam]} 問${q.no} 第 ${s.key} 肢）：\n【题目前提】${strip(q.stem)}\n【这一肢】${line}\n【正确】${s.ok ? "○" : "×"}　【我的答案】${it.picked === "o" ? "○" : "×"}\n` +
      (it.x.lc ? `【法改正】${lawText(q)}\n这一肢按出题当时的旧法判分。请分别讲清楚：旧法下为什么是${s.ok ? "○" : "×"}，按 2027 年考试适用的现行法应该怎么判、为什么。\n` : `请讲清楚为什么是${s.ok ? "○" : "×"}，依据是哪条规则，`) +
      `这类题容易和什么混淆、看到哪些关键词要警惕。简洁。`;
  } else {
    const q = it.q; pid = q.points.find((p) => POINT_BY_ID[p]);
    text = `我在做过去问 ${KX.D.exams[q.exam]} 問${q.no}：\n【题目】${strip(q.stem)}\n${q.items?.length ? q.items.map((x) => `${x.label}　${x.text}`).join("\n") + "\n" : ""}【选项】\n${q.choices.map((c, i) => `${i + 1}　${c}`).join("\n")}\n【正解】${ansText(q)}　【我的答案】${it.picked}\n` +
      `${q.lawChange ? `【法改正】${lawText(q)}\n` : ""}请讲解每个选项为什么对或错、考的是哪条规则，以及我错在哪里、下次怎么避免。简洁。`;
  }
  if (!pid) return;
  box.dataset.busy = "1"; box.hidden = false; btn.disabled = true;
  box.innerHTML = `<div class="typing"></div>`;
  const p = C.P(pid);
  p.chat.push({ role: "user", content: text });
  const ans = await C.streamAI({ pointId: pid, history: p.chat }, (t) => { box.innerHTML = C.md(t); });
  p.chat.push({ role: "assistant", content: ans });
  act(pid); C.touchDay(); C.save();
  delete box.dataset.busy; C.linkLaws?.(box);
}

// ================= 单节 =================
let audioEl = null; // 当前页面上的朗读 <audio>（离开页面时停）
function stopAudio() { try { audioEl?.pause(); } catch {} audioEl = null; flushProg(); }
addEventListener("hashchange", stopAudio);

// 单节的步：有老师课 4 步（听书 → 老师课 → 懂 → 练），没有 3 步。[类型, 名, 说明, 完成标记]
// 进度看「哪几步的完成标记有了」，不看步号：旧顺序（书 → 讲义 → 练 → 师课）学到一半的节，换顺序后也能接着走
const stepsOf = (hasLec) => [["book", "听书", "书本朗读粗听", "s1"], ...(hasLec ? [["lec", "老师课", "友次老师讲解 · 带画面", "lecDone"]] : []),
  ["read", "懂", "讲义 + 理解自测", "s2"], ["drill", "练", "真题 ○× + 数字/闪卡", "s3"]];
let curSteps = stepsOf(false);
async function viewLesson(id, want) {
  const pt = POINT_BY_ID[id], a = aiW(id), M = await lecMapsAll();
  const hasLec = !!lecRange(id, M);
  const steps = curSteps = stepsOf(hasLec);
  const i = steps.findIndex(([, , , k]) => !a[k]);
  const cur = a.done || i < 0 ? steps.length : i + 1; // 还没做完的第一步
  if (a.step !== cur) { a.step = cur; C.save(); }
  const can = (n) => n <= cur || !!a[steps[n - 1]?.[3]] || !!a.done; // 能去：做过的、当前这一步；主线完成以后都能回看
  const step = want && want <= steps.length && can(want) ? want : cur;
  $("#app").innerHTML = `<div class="fl-wrap fl-lesson">
    <div class="crumbs small"><a href="#/go">今天</a> › ${ptName(id)}${pt.imp ? ` <span class="imp-tag imp ${pt.imp}">重要度 ${pt.imp}</span>` : ""}<span class="spacer"></span><a class="small" href="#/p/${id}" title="在传统模式的学习页打开这一节（双栏、全部标签）">传统页 ↗</a></div>
    <h1 class="fl-title" lang="ja">${esc(pt.title)}</h1>
    <div class="fl-steps n${steps.length}">${steps.map(([, t, sub, k], j) => { const n = j + 1, ok = !!a[k];
      return `<a class="fl-step ${n === step ? "on" : ""} ${ok ? "ok" : ""} ${can(n) ? "" : "lock"}" ${can(n) ? `href="#/go/p/${id}/${n}"` : ""}><i>${ok ? "✓" : n}</i><b>${t}</b><span class="small">${sub}</span></a>`; }).join("")}</div>
    <div id="flStep"></div></div>`;
  keyRun = null;
  const box = $("#flStep"), kind = steps[step - 1][0];
  if (kind === "book") return step1View(id, box, hasLec, M);
  if (kind === "lec") return lecStepView(id, box, M);
  if (kind === "read") return step2View(id, box);
  return step3View(id, box, hasLec, M);
}
// 这一步做完：打上完成标记，去下一步
const advanceStep = (id, k) => {
  const a = aiW(id); a[k] ||= today(); C.touchDay(); C.save();
  const n = curSteps.findIndex(([, , , x]) => x === k) + 2;
  location.hash = `#/go/p/${id}/${Math.min(n, curSteps.length)}`;
};

// ---------- 第 1 步：老师重点 + 书本纯朗读 ----------
const pickSecs = (mdText, heads) => {
  const parts = String(mdText || "").split(/^(?=### )/m);
  return heads.map((h) => parts.find((p) => p.startsWith("### " + h) || p.includes(h))).filter(Boolean).join("\n");
};
const stripTs = (s) => s.replace(/\s*⏱\d+:\d{2}:\d{2}/g, "");
async function leadHtml(id) {
  const [ln, g] = await Promise.all([lectureNotes(id), genOf(id)]);
  const one = pickSecs(g.explain, ["一句话抓住本节"]);
  if (ln?.md) {
    const body = pickSecs(ln.md, ["💬 老师的一句话总结", "⚠️ 老师强调的考点", "🎯 老师的比喻和口诀"]);
    return `<div class="card fl-lead"><div class="fl-lead-h"><b>📌 听前看一眼</b><span class="small muted">友次老师讲这一节时强调的（从讲解视频整理）${ln.stress?.level ? ` · <span class="imp-tag imp ${ln.stress.level}" title="${esc(ln.stress.why || "")}">讲师强调 ${ln.stress.level}</span>` : ""}</span></div>
      <div class="md fl-clamp">${C.md(stripTs(body))}</div><button class="btn sm fl-more" hidden onclick="this.previousElementSibling.classList.remove('fl-clamp');this.remove()">展开全部 ▾</button>
      <p class="small muted" style="margin:6px 0 0">听完书本，下一步就看老师讲这一节（带画面）。</p></div>`;
  }
  return `<div class="card fl-lead"><div class="fl-lead-h"><b>📌 听前看一眼</b><span class="small muted">这一节老师没有单独讲，先抓住核心</span></div><div class="md">${C.md(one || "（这一节的讲义还没生成。）")}</div></div>`;
}
const VIEWS = [["zh", "带译伴听"], ["ja", "纯日文"], ["ear", "纯听"]];
const viewMode = () => { const v = localStorage.getItem("takken.flowView"); return VIEWS.some(([k]) => k === v) ? v : "zh"; };
const furiOn = () => localStorage.getItem("takken.furi") === "1";
const ruby = (rb) => rb.map((p) => (typeof p === "string" ? esc(p) : `<ruby>${esc(p[0])}<rt>${esc(p[1])}</rt></ruby>`)).join("");
async function step1View(id, box, hasLec, M) {
  const p = C.P(id), a = aiW(id);
  box.innerHTML = `${await leadHtml(id)}
    <div class="card fl-player"><div class="row fl-pbar">
      <b>🎧 书本朗读</b><span class="small muted" id="flAMsg"></span><span class="spacer"></span>
      <span class="seg">${VIEWS.map(([k, t]) => `<button class="btn sm ${viewMode() === k ? "on" : ""}" data-view="${k}">${t}</button>`).join("")}</span>
      <button class="btn sm ${furiOn() ? "on" : ""}" id="flFuri" title="汉字上方显示假名">假名</button>
      <select class="btn sm lec-rate" id="flRate">${[0.8, 1, 1.25, 1.5].map((s) => `<option value="${s}" ${s === Number(localStorage.getItem("rate") || 1) ? "selected" : ""}>${s}×</option>`).join("")}</select></div>
      <audio id="flAudio" controls preload="metadata"></audio>
      <div class="fl-now" id="flNow" lang="ja"></div>
      <div class="transcript fl-tr" id="flTr"><div class="empty small">原文加载中…</div></div>
      <p class="small muted" style="margin:8px 0 0">点一句从那里播放；<b>问</b> = 问 AI 这句的词和语法（要连 AI），<b>✎</b> = 在这一句记笔记（快捷键 N）。原文由语音识别生成，已校对，以教材为准。</p>
      <div class="fl-ai-out md" id="flAsk" hidden></div></div>
    <div class="row fl-foot"><span class="small muted" id="flS1">${a.s1 ? "✓ 已听完" : "播完会自动打勾；听懂了也可以直接往下"}</span><span class="spacer"></span><button class="btn primary" id="flNext1">${hasLec ? `听好了，看老师讲（约 ${lecMins(lecRange(id, M))} 分钟）→` : "听好了，看讲义 →"}</button></div>`;
  $("#flNext1").onclick = () => advanceStep(id, "s1");
  // 老师重点真的超过一屏才折叠、显示「展开全部」
  const cl = box.querySelector(".fl-clamp");
  if (cl) { if (cl.scrollHeight > cl.clientHeight + 4) box.querySelector(".fl-more").hidden = false; else cl.classList.remove("fl-clamp"); }
  let d;
  try { d = await loadPoint(id); } catch (e) { $("#flTr").innerHTML = `<div class="empty">原文加载失败：${esc(e.message)}</div>`; return; }
  if (!box.isConnected) return;
  const segs = d.segments || [];
  const subs = await subsOf(id);
  const G = subs.gloss?.read, R = subs.furi?.read;
  const noted = () => new Set((p.tnotes || []).filter((n) => (n.src || "audio") === "audio").map((n) => n.seg));
  const lineHtml = (s, i) => { const g = G?.[i], f = R?.[i];
    const jaHtml = furiOn() && f?.rb && f.ja === s.text ? ruby(f.rb) : esc(s.text);
    return `<div class="line ${noted().has(i) ? "has-note" : ""}" data-i="${i}"><span class="ts">${fmtT(s.start)}</span><span class="tx" lang="ja">${jaHtml}${g?.zh && g.ja === s.text ? `<span class="gl-zh fl-zh">${esc(g.zh)}</span>` : ""}</span>${C.ai() ? `<button class="ln-note ln-ask" data-ask="${i}" title="问 AI：这句什么意思、词和语法">问</button>` : ""}<button class="ln-note" data-note="${i}" title="在这一句记笔记">✎</button></div>`; };
  const tr = $("#flTr"), now = $("#flNow");
  const paint = () => { tr.innerHTML = segs.map(lineHtml).join("") || `<div class="empty small">这一节没有原文。</div>`; box.querySelector(".fl-player").dataset.view = viewMode(); };
  paint();
  box.querySelectorAll("[data-view]").forEach((b) => b.onclick = () => { localStorage.setItem("takken.flowView", b.dataset.view); box.querySelectorAll("[data-view]").forEach((x) => x.classList.toggle("on", x === b)); paint(); last = -1; });
  $("#flFuri").onclick = (e) => { localStorage.setItem("takken.furi", furiOn() ? "0" : "1"); e.target.classList.toggle("on", furiOn()); paint(); last = -1; };
  const audio = $("#flAudio"); audioEl = audio;
  const rateNow = () => Number($("#flRate").value);
  $("#flRate").onchange = () => { audio.playbackRate = rateNow(); localStorage.setItem("rate", String(rateNow())); };
  if (!d.audio) { audio.hidden = true; $("#flAMsg").textContent = "这一节没有朗读音频"; }
  else {
    if (!ENV.local) $("#flAMsg").textContent = "音频下载中…";
    loadAudio(id).then((url) => { if (!box.isConnected) return; $("#flAMsg").textContent = url ? "" : "这一节没有音频"; if (url) { audio.src = url; audio.playbackRate = rateNow(); } })
      .catch((e) => { $("#flAMsg").textContent = `音频加载失败：${e.message}`; });
  }
  setMedia(POINT_BY_ID[id]);
  const heard = listenTracker(id, "a", segs.length);
  let last = -1;
  audio.onseeking = () => heard.reset();
  audio.onpause = () => { heard.reset(); flushProg(); };
  audio.onended = () => { if (!a.s1) { a.s1 = today(); C.save(); } $("#flS1").textContent = "✓ 已听完，可以往下了"; $("#flNext1").classList.add("pulse"); };
  audio.ontimeupdate = () => {
    const t = audio.currentTime, i = segs.findIndex((s) => t >= s.start && t < s.end);
    heard.tick(t, i, segs[i]?.start ?? t, segs[i]?.end ?? t, !audio.paused, audio.playbackRate);
    if (i < 0 || i === last) return;
    last = i;
    tr.querySelector(".cur")?.classList.remove("cur");
    const el = tr.querySelector(`[data-i="${i}"]`); el?.classList.add("cur");
    now.innerHTML = el ? el.querySelector(".tx").innerHTML : "";
    if (el && viewMode() !== "ear") tr.scrollTo({ top: el.offsetTop - tr.offsetTop - tr.clientHeight / 3, behavior: "smooth" });
  };
  const curSeg = () => Math.max(0, segs.findLastIndex((s) => s.start <= audio.currentTime));
  const note = (i) => {
    audio.pause();
    const text = prompt(`在这一句记笔记：\n「${segs[i].text}」`);
    if (!text?.trim()) return;
    (p.tnotes ||= []).push({ id: Date.now(), t: segs[i].start, seg: i, q: segs[i].text, text: text.trim(), created: today() });
    C.touchDay(); C.save(); tr.querySelector(`[data-i="${i}"]`)?.classList.add("has-note");
  };
  tr.onclick = (e) => {
    const n = e.target.closest("[data-note]"); if (n) return note(Number(n.dataset.note));
    const q = e.target.closest("[data-ask]"); if (q) { audio.pause(); return askLine(id, segs, Number(q.dataset.ask)); }
    const l = e.target.closest(".line"); if (l && d.audio) { audio.currentTime = segs[l.dataset.i].start; audio.play(); }
  };
  keyRun = { keydown(e) { if (e.key.toLowerCase() === "n" && segs.length) { e.preventDefault(); note(curSeg()); return true; } if (e.key === " " && d.audio) { e.preventDefault(); audio.paused ? audio.play() : audio.pause(); return true; } return false; } };
}
// 朗读里点「问」：这一句 + 前后文发给 AI，答案显示在播放器下面（也存进这一节的对话）
async function askLine(id, segs, i) {
  const out = $("#flAsk"); if (!out || out.dataset.busy) return;
  const ctx = (ks) => ks.map((k) => segs[i + k]?.text).filter(Boolean).join("\n");
  const text = `请帮我读懂这句日语（原文朗读 ${fmtT(segs[i].start)}）：\n「${segs[i].text}」\n\n【前文】\n${ctx([-3, -2, -1]) || "（无）"}\n【后文】\n${ctx([1, 2]) || "（无）"}\n\n` +
    `请简洁地讲：1. 自然的中文意思 2. 放在前后文里教材想说明什么 3. 逐词：读音和意思，法律用语标出 4. 用到的语法。字幕是语音识别的，可能有错字请指出。`;
  out.hidden = false; out.dataset.busy = "1"; out.innerHTML = `<div class="small muted">「${esc(segs[i].text)}」</div><div class="typing"></div>`;
  const p = C.P(id); p.chat.push({ role: "user", content: text });
  const head = `<div class="small muted">「${esc(segs[i].text)}」</div>`;
  const ans = await C.streamAI({ pointId: id, history: p.chat }, (t) => { out.innerHTML = head + C.md(t); });
  p.chat.push({ role: "assistant", content: ans }); C.touchDay(); C.save();
  delete out.dataset.busy;
}
function setMedia(pt, handlers = {}) {
  if (!("mediaSession" in navigator) || !pt) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: pt.title, artist: `${pt.bookTitle} 第${pt.course}コース`, album: "宅建学习站" });
    for (const [k, fn] of Object.entries({ previoustrack: null, nexttrack: null, ...handlers })) navigator.mediaSession.setActionHandler(k, fn);
  } catch {}
}

// ---------- 第 2 步：讲义 + AI 理解自测 ----------
async function step2View(id, box) {
  const [g, ln] = await Promise.all([genOf(id), lectureNotes(id)]);
  const p = C.P(id), explain = p.explain || g.explain;
  let lecLink = null;
  if (ln?.md) { const L = await loadData(`lecture/${POINT_BY_ID[id].book}.json`).catch(() => null); if (L?.video) lecLink = (t) => `https://www.youtube.com/watch?v=${L.video}&t=${t}s`; }
  const hms = (t) => { const [h, m, s] = t.split(":").map(Number); return h * 3600 + m * 60 + s; };
  const lnHtml = ln?.md ? C.md(pickSecs(ln.md, ["🏠 老师举的例子", "🎯 老师的比喻和口诀"])).replace(/⏱(\d+:\d{2}:\d{2})/g, (_, t) => lecLink ? `<a class="lec-ts" href="${lecLink(hms(t))}" target="_blank" rel="noopener" title="实在想不通时，在 YouTube 打开那一段">▶ ${t.replace(/^0:/, "")}</a>` : "") : "";
  box.innerHTML = `<div class="card fl-explain"><div class="fl-lead-h"><b>📖 中文讲义</b><span class="small muted">对照刚才听的内容查漏；条文点开看原文</span></div>
      <div class="md" id="flExplain">${explain ? C.md(explain) : `<div class="empty">这一节的讲义还没生成。</div>`}</div></div>
    ${lnHtml ? `<details class="card lec-notes fl-lecnotes"><summary><b>🎬 老师举的例子和比喻</b><span class="small muted">刚看过的老师课里的例子，想不通时回看；▶ 在 YouTube 打开那一段</span></summary><div class="md">${lnHtml}</div></details>` : ""}
    <div class="card fl-check" id="flCheck"></div>
    <div class="row fl-foot"><span class="spacer"></span><button class="btn primary" id="flNext2">去做题 →</button></div>`;
  C.linkLaws?.($("#flExplain"));
  const lnMd = box.querySelector(".fl-lecnotes .md"); if (lnMd) C.linkLaws?.(lnMd);
  if (explain) readTracker(id, () => box.isConnected && !document.hidden, $("#flExplain"));
  $("#flNext2").onclick = () => advanceStep(id, "s2");
  if (C.ai()) mountUnderstand(id, $("#flCheck"));
  else mountCardCheck(id, $("#flCheck"));
}
// 没有 AI：本节 2〜3 张核心闪卡（规则 / 例外 / 讲师优先，没记住的先）
async function mountCardCheck(id, el) {
  const deck = await deckOf(id), st = S().points[id]?.cardStat || {};
  const pri = (c) => (["规则", "例外", "讲师", "要件"].indexOf(c.tag) + 1 || 9);
  const pick = deck.map((c, i) => ({ c, i })).sort((x, y) => (!!st[x.i]?.known - !!st[y.i]?.known) || (pri(x.c) - pri(y.c))).slice(0, 3);
  el.innerHTML = `<div class="fl-lead-h"><b>🃏 核心概念自测</b><span class="small muted">这台设备没连 AI，用本节闪卡代替理解自测</span></div><div id="flCC"></div>`;
  if (!pick.length) { $("#flCC").innerHTML = `<div class="empty small">这一节没有闪卡。</div>`; return; }
  keyRun = runItems(pick.map(({ c, i }) => ({ type: "card", id, i, c })), { box: $("#flCC"), title: "核心概念", pid: id,
    onDone: () => { $("#flCC").innerHTML = `<p class="small">✓ 自测完了，可以去做题。</p>`; keyRun = null; } });
}
// AI 理解自测：一次 1 题，最多 2 题；回答 → AI 判 ✓ / △ / ✗ 并纠偏（△✗ 会追问 1 次）
// 记录只存最近一轮（p.ai.qa，最多 8 条），不进传统模式的对话记录 p.chat
const VERDICT = { "✓": ["ok", "懂了"], "△": ["warn", "漏了条件"], "✗": ["bad", "混了"] };
const verdictOf = (t) => (/【判定】\s*([✓△✗])/.exec(t || "") || [])[1] || "";
function mountUnderstand(id, el, deep = false) {
  const a = aiW(id);
  const START = deep ? "开始（这一节我连续两次复习都做错了，请换一个和教材例子不同的角度出题，重点考我容易混的地方）" : "开始";
  let msgs = deep ? [] : [...(a.qa || [])], busy = false, failed = null; // failed = { text: 刚才发的, err: 错误信息 }
  const nQ = () => msgs.filter((m) => m.role === "assistant" && !verdictOf(m.content)).length; // 出了几道题
  // 追问：提示词要求单起一行写【追问】；万一没写，结尾是问句也算
  const asks = (t) => { t = String(t || "").trim(); return t.includes("【追问】") || /[？?][\s*_」）)]*$/.test(t); };
  const render = (streamText) => {
    const last = msgs.at(-1), lastV = last?.role === "assistant" ? verdictOf(last.content) : "";
    const needAns = !busy && last?.role === "assistant" && (!lastV || asks(last.content)); // 新题，或判定后的追问
    const canMore = !busy && last?.role === "assistant" && lastV && !needAns && nQ() < 2;
    const bubble = (m) => {
      if (m.role === "user") return m.content === START || m.content === "再来一题" ? "" : `<div class="msg user"><div class="bubble">${esc(m.content).replace(/\n/g, "<br>")}</div></div>`;
      const v = verdictOf(m.content);
      return `<div class="msg assistant">${v ? `<span class="fl-v ${VERDICT[v][0]}">${v} ${VERDICT[v][1]}</span>` : ""}<div class="bubble md">${C.md(m.content.replace(/^\s*【判定】.*\n?/, ""))}</div></div>`;
    };
    el.innerHTML = `<div class="fl-lead-h"><b>🤖 ${deep ? "AI 换个角度深问" : "AI 理解自测"}</b><span class="small muted">${deep ? "这一节连续两次复习出错，换个角度再考一次" : "防假懂：用生活场景考你，用中文简单写判断和理由"}</span></div>
      <div class="fl-qa">${msgs.map(bubble).join("")}${streamText != null ? `<div class="msg assistant"><div class="bubble md typing">${C.md(streamText)}</div></div>` : ""}</div>
      ${!msgs.length && !busy ? `<button class="btn primary" id="flUStart">${deep ? "开始深问" : "开始 AI 理解自测"}</button>` : ""}
      ${needAns ? `<div class="composer fl-ans"><textarea id="flUIn" rows="3" placeholder="写你的判断和理由（中文就行，简短）。Ctrl/⌘ + Enter 提交"></textarea><button class="btn primary" id="flUSend">提交</button></div>` : ""}
      ${canMore ? `<div class="row"><button class="btn" id="flUMore">再来一题</button><span class="small muted">${deep ? "" : "也可以直接去做题"}</span></div>` : ""}
      ${failed ? `<div class="fl-err small">AI 没有回答成功：${esc(failed.err)} <button class="btn sm primary" id="flURetry">重试</button></div>` : ""}
      ${msgs.length && !busy ? `<div class="fl-redo"><button class="btn sm" id="flURedo" title="题目不对劲、AI 没按格式回答或想换一题时用：清掉这一轮，重新出一道">↻ 重新出题</button></div>` : ""}`;
    el.querySelector("#flURetry")?.addEventListener("click", () => { const t = failed.text; failed = null; send(t); });
    el.querySelector("#flURedo")?.addEventListener("click", () => { msgs = []; failed = null; send(START); });
    el.querySelector("#flUStart")?.addEventListener("click", () => send(START));
    el.querySelector("#flUMore")?.addEventListener("click", () => send("再来一题"));
    const inp = el.querySelector("#flUIn");
    if (inp) {
      el.querySelector("#flUSend").onclick = () => send(inp.value);
      inp.onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(inp.value); } };
    }
  };
  const send = async (text) => {
    text = String(text || "").trim();
    if (!text || busy) return;
    busy = true;
    if (text === START || text === "再来一题") resetAct(); else act(id); // 想答案、写答案的时间算做题；读讲义的时间已经在 r 里
    msgs.push({ role: "user", content: text });
    render("");
    const ans = await C.streamAI({ pointId: id, kind: "understand", history: msgs }, (t) => render(t));
    busy = false;
    // 出错（空回答，或结尾是本机服务的「⚠️ …」/ 浏览器的「网络错误：…」）：不存进记录，撤回刚才那句，给「重试」
    const err = !ans.trim() ? "没有收到回答" : (/(?:^|\n\n)(?:⚠️ |网络错误：)([^\n]*)$/.exec(ans.trim()) || [])[1];
    if (err != null) { msgs.pop(); failed = { text, err: err || "出错了" }; render(); resetAct(); return; }
    msgs.push({ role: "assistant", content: ans });
    if (!deep) a.qa = msgs.slice(-8);
    else if (verdictOf(ans)) a.miss = 0; // 深问答完一轮：清掉连续出错
    C.touchDay(); C.save();
    render();
    resetAct();
  };
  render();
}

// ---------- 第 3 步：真题 ○× + 数字 / 闪卡收口 ----------
async function step3Items(id) {
  const { byPt } = await kx(), tried = triedKeys();
  const all = byPt.get(id) || [];
  const ok = all.filter((x) => !x.lc && unlocked(x, id));
  const fresh = ok.filter((x) => !tried.has(x.key));
  let limbs = ok.length <= STEP3_MAX ? ok : spread(fresh, STEP3_MAX);
  if (limbs.length < STEP3_MAX && ok.length > STEP3_MAX) limbs = [...limbs, ...spread(ok.filter((x) => !limbs.includes(x)), STEP3_MAX - limbs.length)];
  const items = limbs.map((x) => ({ type: "ox", x }));
  const later = ok.length - limbs.length, locked = all.filter((x) => !unlocked(x, id)).length, lc = all.filter((x) => x.lc && unlocked(x, id)).length;
  const deck = await deckOf(id), st = S().points[id]?.cardStat || {};
  const used = new Set();
  const cardPick = (n, pred) => deck.map((c, i) => ({ c, i })).filter((o) => !used.has(o.i) && pred(o.c)).sort((x, y) => (!!st[x.i]?.known - !!st[y.i]?.known)).slice(0, n)
    .map((o) => { used.add(o.i); return { type: "card", id, i: o.i, c: o.c }; });
  // 真题不够 5 肢：用本节闪卡补到 5
  if (items.length < STEP3_MIN) items.push(...cardPick(STEP3_MIN - items.length, (c) => ["规则", "例外", "要件", "讲师", "陷阱"].includes(c.tag)));
  if (items.length < STEP3_MIN) items.push(...cardPick(STEP3_MIN - items.length, () => true));
  const nums = shuffle(await pointNumbers(id)).slice(0, 2).map((r) => ({ type: "num", id, r }));
  const tail = [...nums, ...cardPick(nums.length ? 1 : 2, (c) => c.tag === "讲师" || c.tag === "陷阱")];
  return { items: [...items, ...tail], limbs: limbs.length, total: all.length, later, locked, lc };
}
async function step3View(id, box, hasLec, M) {
  const a = aiW(id);
  box.innerHTML = `<div class="card"><div class="empty small">题目准备中…</div></div>`;
  const info = await step3Items(id);
  if (!box.isConnected) return;
  const notes = [
    `本节真题 ${info.total} 肢：这一轮做 ${info.limbs} 肢${info.later ? `，另外 ${info.later} 肢之后在「真题推进」里陆续做完` : ""}。`,
    info.limbs < STEP3_MIN ? "真题不够 5 肢，用本节闪卡补足。" : "",
    info.locked ? `其余跨章真题（${info.locked} 肢）待相关章学完后在「真题推进」自动解锁。` : "",
    info.lc ? `法改正题 ${info.lc} 肢放在后面做（作答前会提醒）。` : "",
  ].filter(Boolean);
  box.innerHTML = `<p class="small muted fl-s3note">${notes.join(" ")}</p><div id="flRun"></div><div id="flFin"></div>`;
  const finish = (res) => {
    keyRun = null;
    const n = res.length, ok = res.filter(Boolean).length;
    const lecMin = lecMins(lecRange(id, M));
    // 复听老师课：不排进流程，想听就点（默认带画面，可切纯音）
    const again = () => hasLec ? `<a class="btn" href="#/go/p/${id}/2?again=1">🎓 再听一遍老师课（约 ${lecMin} 分钟）</a>` : "";
    $("#flRun").innerHTML = n ? `<div class="card fl-sum"><b>这一轮：${ok} / ${n} 对</b>${n - ok ? `<span class="small muted">　做错的真题按 1 → 3 → 7 天自动回到「防忘复习」</span>` : ""}</div>` : "";
    $("#flFin").innerHTML = a.done
      ? `<div class="card fl-fin"><b>✓ 这一节已学完（${esc(a.done)}）</b><div class="row"><span class="spacer"></span>${again()}<button class="btn primary" id="flGoOn">继续 →</button></div></div>`
      : `<div class="card fl-fin"><button class="btn primary fl-go" id="flComplete">✓ 完成本节</button><p class="small muted">${hasLec ? "书本、老师课、讲义、真题" : "书本、讲义、真题"}都过了一遍，明天开始按 1、3、7、14、30、60 天复习。</p></div>`;
    const goOn = $("#flGoOn"); if (goOn) goOn.onclick = goNext;
    const cp = $("#flComplete");
    if (cp) cp.onclick = () => {
      a.s3 ||= today(); a.done = today(); a.step = curSteps.length;
      completeAI(id); C.touchDay(); C.save();
      $("#flFin").innerHTML = `<div class="card fl-fin"><b>✓ 本节学完了！</b>${hasLec ? `<p class="small muted">想巩固可以再听一遍老师课；以后在「随身听 → 老师课复听」里也能找到。</p>` : ""}
          <div class="row"><span class="spacer"></span>${again()}<button class="btn primary" id="flGoOn2">继续 →</button></div></div>`;
      $("#flGoOn2").onclick = goNext;
    };
  };
  if (!info.items.length) return finish([]);
  keyRun = runItems(info.items, { box: $("#flRun"), title: "本节验收", onDone: finish });
}

// ---------- 老师课播放器（单节第 2 步、随身听共用）：正常带画面 +「🎧 随身听」开关（M）；笔记、问 AI、自己调范围、播放记录 ----------
function mountLecFor(lb, id) {
  const p = C.P(id);
  let ctl = null;
  const notes = () => (p.tnotes || []).filter((x) => x.src === "lec");
  mountLecture(lb, id, {
    esc, ai: C.ai(), walkToggle: true,
    onNote: (i) => {
      ctl?.pause();
      const seg = i != null ? ctl?.seg(i) : null, k = i ?? ctl?.segAt(ctl.time()), s = seg || ctl?.seg(k);
      const text = prompt(`在这一句记笔记：\n「${s?.text || ""}」`);
      if (!text?.trim()) return;
      (p.tnotes ||= []).push({ id: Date.now(), t: s?.t ?? ctl?.time() ?? 0, seg: k, q: s?.text || "", text: text.trim(), created: today(), src: "lec" });
      C.touchDay(); C.save(); ctl?.mark(new Set(notes().map((x) => x.seg)));
    },
    onAsk: (i) => {
      if (!ctl?.seg(i)) return; ctl.pause();
      const ks = [-3, -2, -1, 0, 1, 2].filter((k) => ctl.seg(i + k));
      const segs = ks.map((k) => ({ text: ctl.seg(i + k).text, start: ctl.seg(i + k).t }));
      if (!$("#flAsk")) { const out = document.createElement("div"); out.className = "fl-ai-out md"; out.id = "flAsk"; out.hidden = true; lb.after(out); }
      askLine(id, segs, ks.indexOf(0));
    },
    noted: () => new Set(notes().map((x) => x.seg)),
    getFix: () => p.lec || null, setFix: (x) => { if (x) p.lec = x; else delete p.lec; C.save(); },
    track: (n) => listenTracker(id, "v", n),
  }).then((c) => { ctl = c; });
  keyRun = { keydown(e) { if (e.key.toLowerCase() === "m" && lb.lecSetWalk) { e.preventDefault(); lb.lecSetWalk(!lb.classList.contains("lec-walk")); return true; } return false; } };
  return { ctl: () => ctl };
}

// ---------- 老师课：带画面看（第一次是主线的第 2 步；?again=1 是学完后的复听）----------
async function lecStepView(id, box, M) {
  const a = aiW(id), p = C.P(id), r = lecRange(id, M);
  const qs = new URLSearchParams(location.hash.split("?")[1] || "");
  const from = qs.get("from"), again = qs.get("again") === "1" || !!a.done; // 学完的节再来看 = 复听
  box.innerHTML = `<div class="card fl-lec">
      <div class="fl-lead-h"><b>🎓 友次老师讲这一节（约 ${lecMins(r)} 分钟）${again ? " · 复听" : ""}</b><span class="small muted">看着画面听（板书、图都在画面里），字幕跟着走、可加中文。边走边听点「🎧 随身听」（M）：盖住画面、字幕放大（YouTube 要亮着屏幕）。</span></div>
      <div id="flLecBox" class="fl-lecbox"></div></div>
    <div class="row fl-foot"><span class="small muted" id="flLecSt">${again ? (a.lecAgain ? `上次复听：${esc(a.lecAgain)}` : "") : a.lecDone ? `✓ 已看过（${esc(a.lecDone)}）` : "看完点右边，去读讲义"}</span><span class="spacer"></span>
      <button class="btn primary" id="flLecDone">${again ? "✓ 听完了" : a.lecDone ? "去读讲义 →" : "✓ 看完了，去读讲义 →"}</button></div>`;
  const lec = mountLecFor($("#flLecBox"), id);
  // 听到 80% 也提示可以打勾
  const tm = setInterval(() => { if (!box.isConnected) return clearInterval(tm); if (!again && !a.lecDone && cover(C.P(id), "v") >= 0.8) $("#flLecSt").textContent = "已看了八成以上，可以往下了"; }, 5000);
  $("#flLecDone").onclick = () => {
    lec.ctl()?.pause();
    if (again) { a.lecDone ||= today(); a.lecAgain = today(); C.touchDay(); C.save(); location.hash = from === "walk" ? "#/go/walk/lec" : `#/go/p/${id}/${curSteps.length}`; return; }
    advanceStep(id, "lecDone");
  };
}

// ================= 齿轮 1 · 每日防忘复习 =================
async function viewReviewRun() {
  $("#app").innerHTML = `<div class="fl-wrap"><h1>① 防忘复习</h1><div class="card"><div class="empty small">准备中…</div></div></div>`;
  const { D, byPt } = await kx();
  const left = revLeft();
  const tried = triedKeys();
  // 一个单元 = 一道到期错题，或者一节到期复习（2〜3 项）
  const units = [];
  for (const k of dueWrongKeys()) {
    if (k.includes("#")) { const x = D.stById[k]; if (x) units.push({ items: [{ type: "ox", x, tag: "错题" }] }); }
    else { const q = D.byId[k]; if (q) units.push({ items: [{ type: "q", q, tag: "错题" }] }); }
  }
  for (const pt of duePoints()) {
    const id = pt.id, deck = await deckOf(id), st = S().points[id]?.cardStat || {};
    const limbs = spread((byPt.get(id) || []).filter((x) => !x.lc && !tried.has(x.key) && unlocked(x, null)), 2).map((x) => ({ type: "ox", x, tag: "复习抽考" }));
    const cards = deck.map((c, i) => ({ c, i })).filter((o) => !st[o.i]?.known).concat(deck.map((c, i) => ({ c, i })).filter((o) => st[o.i]?.known))
      .slice(0, 3 - limbs.length).map((o) => ({ type: "card", id, i: o.i, c: o.c, tag: "复习抽考" }));
    let items = [...limbs, ...cards];
    if (!items.length) items = shuffle(await pointNumbers(id)).slice(0, 2).map((r) => ({ type: "num", id, r, tag: "复习抽考" }));
    if (items.length) units.push({ id, items });
  }
  const items = [];
  for (const u of units) { if (items.length + u.items.length > left && items.length) break; for (const it of u.items) { it.unit = u; items.push(it); } }
  const box = document.createElement("div");
  const wrap = $("#app .fl-wrap");
  if (!items.length) {
    wrap.innerHTML = `<h1>① 防忘复习</h1><div class="card"><div class="empty">${revLeft() ? "今天没有要复习的。" : `今天的复习已经到上限（${REV_MAX} 项 / 15 分钟），剩下的明天继续。`}</div><div class="row"><span class="spacer"></span><button class="btn primary" id="flGoOn">继续 →</button></div></div>`;
    $("#flGoOn").onclick = () => { dayRec().revDone = 1; dayRec().t = Date.now(); C.save(); goNext(); };
    return;
  }
  const nPts = new Set(items.filter((it) => it.unit.id).map((it) => it.unit.id)).size;
  wrap.innerHTML = `<h1>① 防忘复习</h1><p class="small muted" style="margin-top:0">到期错题 + 到期的节抽考（优先没做过的真题，其次没记住的闪卡）。全对的节间隔往后推，有错的回炉。每天最多 ${REV_MAX} 项 / 15 分钟。</p>`;
  wrap.append(box);
  const deepIds = new Set();
  keyRun = runItems(items, { box, title: `复习${nPts ? `（含 ${nPts} 节抽考）` : ""}`,
    onAnswer: (it, ok, ms) => {
      bump("rev"); bump("revMs", Math.round(ms));
      const u = it.unit; if (!u.id) return;
      u.res = [...(u.res || []), ok];
      if (u.res.length === u.items.length) { // 这一节抽考做完：按真实对错打分（和传统复习共用一套间隔和「已掌握」标准）
        const wrong = u.res.filter((x) => !x).length;
        rate(u.id, wrong === 0 ? "good" : wrong === 1 ? "vague" : "forgot");
        const a = aiW(u.id); a.miss = wrong ? (a.miss || 0) + 1 : 0;
        if (a.miss >= 2 && C.ai()) deepIds.add(u.id);
        C.save();
      }
    },
    stopIf: () => (dayRec().revMs || 0) >= REV_MS ? "time" : "",
    onDone: (res, why) => {
      keyRun = null;
      const d = dayRec(); if (why === "") d.revDone = 1; d.t = Date.now(); C.save(); // 只有自然做完才算今天复习完；「结束本轮」不锁死
      if (why === "quit") try { localStorage.setItem(REV_SKIP, today()); } catch {} // 但这一次先跳过，去新课 / 真题推进
      const ok = res.filter(Boolean).length;
      box.innerHTML = `<div class="card fl-sum"><b>复习：${ok} / ${res.length} 对</b>${why === "time" ? `<p class="small muted">今天的复习时间到了（15 分钟），剩下的明天继续。</p>` : ""}
        ${[...deepIds].map((id) => `<div class="fl-deep"><p class="small">「${ja(POINT_BY_ID[id].title)}」连续两次复习出错，换个角度再考一次：</p><div class="fl-check" data-deep="${id}"></div></div>`).join("")}
        <div class="row"><span class="spacer"></span><button class="btn primary" id="flGoOn">继续 →</button></div></div>`;
      box.querySelectorAll("[data-deep]").forEach((el) => mountUnderstand(el.dataset.deep, el, true));
      $("#flGoOn").onclick = goNext;
    } });
}

// ================= 真题推进 =================
let extraOx = 0; // 「再刷 10 肢」
async function viewOx() {
  $("#app").innerHTML = `<div class="fl-wrap"><h1>③ 真题推进</h1><div class="card"><div class="empty small">准备中…</div></div></div>`;
  const pool = await oxPool(), { D } = await kx(), tried = triedKeys();
  const n = extraOx || oxLeft(); extraOx = 0;
  const wrap = $("#app .fl-wrap");
  const doneAll = D.stmts.filter((x) => tried.has(x.key) && x.vpts.length).length, total = D.stmts.filter((x) => x.vpts.length).length;
  const head = `<h1>③ 真题推进</h1><div class="card fl-oxh"><div class="row"><span class="small">全部真题肢</span><div class="fl-bar"><i style="width:${(doneAll / total) * 100}%"></i></div><span class="small num">${doneAll} / ${total}</span></div>
    <p class="small muted" style="margin:6px 0 0">只出所挂的节全部学过的肢（跨章的等相关章学完自动解锁）；法改正肢排在最后，作答前会提醒。已解锁还没做：${pool.length} 肢。</p></div>`;
  if (!n || !pool.length) {
    wrap.innerHTML = head + `<div class="card"><div class="empty">${pool.length ? `今天的 ${cfg().ox} 肢已经做完。` : "已解锁的真题都做完了，学新课会解锁更多。"}</div>
      <div class="row"><span class="spacer"></span>${pool.length ? `<button class="btn" id="flMore">再刷 10 肢</button>` : ""}<button class="btn primary" id="flGoOn">继续 →</button></div></div>`;
    $("#flGoOn").onclick = goNext;
    if ($("#flMore")) $("#flMore").onclick = () => { extraOx = 10; viewOx(); };
    return;
  }
  const box = document.createElement("div");
  wrap.innerHTML = head; wrap.append(box);
  keyRun = runItems(pool.slice(0, n).map((x) => ({ type: "ox", x })), { box, title: "真题推进",
    onAnswer: () => bump("ox"),
    onDone: (res) => {
      keyRun = null;
      const ok = res.filter(Boolean).length;
      box.innerHTML = `<div class="card fl-sum"><b>真题推进：${ok} / ${res.length} 对</b><p class="small muted">做错的按 1 → 3 → 7 天回到「防忘复习」。</p>
        <div class="row"><span class="spacer"></span><button class="btn" id="flMore">再刷 10 肢</button><button class="btn primary" id="flGoOn">继续 →</button></div></div>`;
      $("#flGoOn").onclick = goNext;
      $("#flMore").onclick = () => { extraOx = 10; viewOx(); };
    } });
}

// ================= 进度 =================
async function viewProg() {
  const M = await lecMapsAll();
  const html = BOOKS.map((b) => {
    if (!b.courses.length) return `<div class="card"><h2 style="margin:0">${esc(b.title)} <span class="small muted">待导入</span></h2></div>`;
    const pts = POINTS.filter((p) => p.book === b.id);
    const done = pts.filter((p) => mainDone(p.id)).length, lec = pts.filter((p) => lecRange(p.id, M)), lecD = lec.filter((p) => aiOf(p.id).lecDone).length;
    return `<div class="card bk-${b.id}"><div class="row"><h2 style="margin:0">${esc(b.title)}</h2><span class="spacer"></span><span class="small">学完 <b>${done}/${pts.length}</b>　🎓 老师课看过 <b>${lecD}/${lec.length}</b></span></div>
      ${b.courses.map((c) => `<div class="fl-course"><div class="small fl-course-t">第${c.n}コース ${ja(c.title)}</div><div class="fl-chips">${pts.filter((p) => p.course === c.n).map((p) => {
        const a = aiOf(p.id), hl = !!lecRange(p.id, M);
        const cls = a.done ? "done" : a.step ? "doing" : "";
        return `<a class="fl-chip ${cls}" href="#/go/p/${p.id}" title="${esc(p.title)}${a.done ? ` · 学完 ${a.done}` : a.step ? ` · 学到第 ${a.step} 步` : ""}${hl ? (a.lecDone ? " · 老师课已看" : " · 老师课未看") : ""}"><span lang="ja">${esc(p.title)}</span>${hl ? `<i class="fl-lec ${a.lecDone ? "on" : ""}">🎓</i>` : ""}</a>`; }).join("")}</div></div>`).join("")}</div>`;
  }).join("");
  $("#app").innerHTML = `<div class="fl-wrap"><h1>进度</h1>
    <div class="legend small fl-legend"><span><i class="fl-chip done"></i> 学完</span><span><i class="fl-chip doing"></i> 学到一半</span><span><i class="fl-chip"></i> 未开始</span><span><i class="fl-lec on">🎓</i> 老师课看过</span><span><i class="fl-lec">🎓</i> 有老师课、还没看</span></div>
    ${html}</div>`;
}

// ================= 随身听 =================
// 老师课列表（按コース分组；cur = 正在播的那节，高亮）
function lecListHtml(M, shown, cur) {
  const st = (p) => { const a = aiOf(p.id); return !mainDone(p.id) ? `<span class="small muted">未学</span>` : a.lecAgain ? `<span class="small fl-ok">复听 ${esc(a.lecAgain)}</span>` : a.lecDone ? `<span class="small fl-ok">看过 ${esc(a.lecDone)}</span>` : `<span class="small muted">学完 · 老师课没看</span>`; };
  const row = (p) => `<a class="hrow fl-wrow ${p.id === cur ? "on" : ""}" href="#/go/walk/lec/${p.id}"><span class="hl" style="flex:1" lang="ja">${esc(p.title)}</span><span class="small muted">${lecMins(lecRange(p.id, M))} 分</span>${st(p)}<span class="btn sm">${p.id === cur ? "♪ 在播" : "🎓 听"}</span></a>`;
  return [...new Set(shown.map((p) => `${p.book}:${p.course}`))].map((k) => { const ps = shown.filter((p) => `${p.book}:${p.course}` === k), p0 = ps[0];
    return `<div class="fl-wgroup"><div class="small fl-course-t">${esc(p0.bookTitle)} 第${p0.course}コース <span lang="ja">${esc(p0.courseTitle)}</span></div>${ps.map(row).join("")}</div>`; }).join("");
}
// 电脑上（宽屏）播放器两种样子：平时贴在屏幕最底下的播放条（am-dock），点开铺满屏幕看歌词（am-full）；手机上不变
// 纯 CSS 换排版、不挪 DOM（老师课的 YouTube 播放器挪位置会重新加载）
const AM_UP = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>`;
const AM_DOWN = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`;
function bindDock(am, onShow) {
  const set = (on) => {
    localStorage.setItem("takken.amFull", on ? "1" : "0");
    am.classList.toggle("am-full", on); am.classList.toggle("am-dock", !on);
    const x = am.querySelector(".am-x"); x.innerHTML = on ? AM_DOWN : AM_UP; x.title = on ? "收起（Esc）" : "展开歌词"; x.setAttribute("aria-label", x.title);
    document.documentElement.classList.toggle("am-open", on);
    requestAnimationFrame(() => onShow?.());
  };
  set(localStorage.getItem("takken.amFull") === "1");
  am.querySelector(".am-x").onclick = () => set(!am.classList.contains("am-full"));
  am.querySelector(".am-meta").onclick = () => { if (matchMedia("(min-width: 961px)").matches && !am.classList.contains("am-full")) set(true); };
  return { esc: () => (am.classList.contains("am-full") ? (set(false), true) : false) };
}

// 播放器图标（Apple Music 风格的实心圆角图形）
const AM_ICON = {
  play: `<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M7.5 4.8v14.4c0 .9 1 1.5 1.8 1l11.4-7.2a1.2 1.2 0 0 0 0-2L9.3 3.8c-.8-.5-1.8.1-1.8 1z"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><rect x="5.5" y="4" width="4.6" height="16" rx="1.4"/><rect x="13.9" y="4" width="4.6" height="16" rx="1.4"/></svg>`,
  prev: `<svg viewBox="0 0 28 24" width="28" height="24" fill="currentColor"><path d="M13 5.4v13.2c0 .8-.9 1.3-1.6.8L2.2 12.8a1 1 0 0 1 0-1.6l9.2-6.6c.7-.5 1.6 0 1.6.8z"/><path d="M25 5.4v13.2c0 .8-.9 1.3-1.6.8l-9.2-6.6a1 1 0 0 1 0-1.6l9.2-6.6c.7-.5 1.6 0 1.6.8z"/></svg>`,
  next: `<svg viewBox="0 0 28 24" width="28" height="24" fill="currentColor"><path d="M3 5.4v13.2c0 .8.9 1.3 1.6.8l9.2-6.6a1 1 0 0 0 0-1.6L4.6 4.6C3.9 4.1 3 4.6 3 5.4z"/><path d="M15 5.4v13.2c0 .8.9 1.3 1.6.8l9.2-6.6a1 1 0 0 0 0-1.6l-9.2-6.6c-.7-.5-1.6 0-1.6.8z"/></svg>`,
  back: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.6 9A8 8 0 1 1 4 12"/><path d="M4.2 4.6V9h4.4"/><text x="12.4" y="15.6" font-size="7.6" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="-apple-system,system-ui,sans-serif">10</text></svg>`,
  fwd: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19.4 9A8 8 0 1 0 20 12"/><path d="M19.8 4.6V9h-4.4"/><text x="11.6" y="15.6" font-size="7.6" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="-apple-system,system-ui,sans-serif">10</text></svg>`,
};
// ================= 常驻随身听 =================
// 播放器放在页面外面的 #walkDock（body 末尾）：换页不停，看讲义、做题时照样在底下播；
// 只有别处开始播放（朗读原文、讲解视频）时才自动退出，也可以点 × 关掉。
//   电脑（≥961px）：所有页面底部同一条播放条（am-dock），点开铺满屏幕看歌词（am-full）
//   手机：在随身听页面，播放器叠在页面里的占位块（#walkSlot）上，看起来就在页面里
//         （老师课是 YouTube iframe，挪 DOM 位置会重新加载，所以只改定位不挪节点）；
//         在别的页面缩成底部迷你条，点它回随身听
let W = null; // { kind: "read"|"lec", key, href, src?, id?, audio?, playing(), destroy(), keys(e), collapse() }
const WIDE = () => matchMedia("(min-width: 961px)").matches;
function dockRoot() {
  let d = document.getElementById("walkDock");
  if (!d) {
    d = document.createElement("div"); d.id = "walkDock"; document.body.append(d);
    new ResizeObserver(() => placeDock()).observe(d);
    new MutationObserver(() => placeDock()).observe(document.getElementById("app"), { childList: true }); // 换页（页面内容换掉）后重新摆
    // 迷你条（手机、别的页面）：点播放键 / × 以外的地方回随身听
    d.addEventListener("click", (e) => {
      if (!W || !document.documentElement.classList.contains("walk-mini") || e.target.closest(".am-pp, .am-close")) return;
      e.preventDefault(); e.stopPropagation(); location.hash = W.href;
    }, true);
  }
  return d;
}
export function closeWalk() {
  if (!W) return;
  const w = W; W = null;
  try { w.destroy(); } catch {}
  const d = dockRoot(); d.innerHTML = "";
  document.documentElement.classList.remove("am-open");
  placeDock();
}
function placeDock() {
  const d = dockRoot(), slot = document.getElementById("walkSlot"), html = document.documentElement;
  const mine = !!(W && slot && slot.dataset.key === W.key);
  const inline = mine && !WIDE();
  d.classList.toggle("wd-inline", inline);
  d.classList.toggle("wd-bar", !!W && !inline);
  html.classList.toggle("has-walk", !!W);
  html.classList.toggle("walk-mini", !!W && !inline && !WIDE());
  if (slot) slot.style.height = inline ? `${d.offsetHeight}px` : "0px";
  if (inline) { const r = slot.getBoundingClientRect(); Object.assign(d.style, { top: `${r.top + scrollY}px`, left: `${r.left + scrollX}px`, width: `${r.width}px` }); }
  else Object.assign(d.style, { top: "", left: "", width: "" });
}
addEventListener("resize", () => placeDock());
addEventListener("hashchange", () => W?.collapse?.());
// 别处开始播放：朗读原文等 <audio>/<video>，或讲解视频（lecture.js 发 takken:media）→ 退出随身听
document.addEventListener("play", (e) => { if (W && e.target instanceof HTMLMediaElement && e.target !== W.audio) closeWalk(); }, true);
addEventListener("takken:media", (e) => { if (W && e.detail?.owner !== "walk") closeWalk(); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && W && document.documentElement.classList.contains("am-open")) { e.preventDefault(); W.collapse?.(); } });
const walkKeys = { keydown: (e) => W?.keys?.(e) ?? false };

const ICON_X = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
const SENT_NAV = `<button class="am-btn fl-one-nav prev" data-w="sprev" title="上一句（↑）" aria-label="上一句"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>
  <button class="am-btn fl-one-nav next" data-w="snext" title="下一句（↓）" aria-label="下一句"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></button>`;
const walkZh = () => localStorage.getItem("takken.walkZh") !== "0";
const walkView = () => localStorage.getItem("takken.walkView") === "one" ? "one" : "all";
const mmss = (t) => { t = Math.max(0, Math.floor(t || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

// 两种播放器共用的外壳：art = 封面那一块的 HTML，speeds = 倍速选项，extra = 额外的开关（老师课的「画面」）
function amShell({ cls = "", art, speeds, extra = "" }) {
  return `<div class="am ${cls} am-dock">
    <div class="am-head">${art}
      <div class="am-meta"><div class="am-t" data-w="t" lang="ja"></div><div class="am-s" data-w="s"></div><div class="small muted am-msg" data-w="msg"></div></div></div>
    <div class="fl-lyr-wrap" data-lv="${walkView()}"><div class="fl-lyr" data-w="lyr"><div class="empty small">加载中…</div></div>
      <button class="btn sm fl-lyr-back" data-w="lback" hidden>↓ 回到当前句</button>${SENT_NAV}</div>
    <div class="am-scrub"><div class="am-bar" data-w="bar" role="slider" tabindex="0" aria-label="播放进度" aria-valuemin="0"><div class="am-fill" data-w="fill"></div></div>
      <div class="am-times"><span data-w="cur">0:00</span><span data-w="rem">--:--</span></div></div>
    <div class="am-ctl">
      <button class="am-btn" data-w="prev" title="上一节" aria-label="上一节">${AM_ICON.prev}</button>
      <button class="am-btn" data-w="back" title="后退 10 秒（←）" aria-label="后退 10 秒">${AM_ICON.back}</button>
      <button class="am-btn am-pp" data-w="pp" title="播放 / 暂停（空格）" aria-label="播放">${AM_ICON.play}</button>
      <button class="am-btn" data-w="fwd" title="前进 10 秒（→）" aria-label="前进 10 秒">${AM_ICON.fwd}</button>
      <button class="am-btn" data-w="next" title="下一节" aria-label="下一节">${AM_ICON.next}</button></div>
    <div class="am-foot">
      <span class="am-seg" data-w="lv" title="字幕：全文滚动 / 只看当前一句"><button class="am-pill ${walkView() === "all" ? "on" : ""}" data-lv="all">全文</button><button class="am-pill ${walkView() === "one" ? "on" : ""}" data-lv="one">单句</button></span>
      <select class="am-pill" data-w="rate" title="倍速">${speeds.map((s) => `<option value="${s}" ${s === Number(localStorage.getItem("rate") || 1) ? "selected" : ""}>${s}×</option>`).join("")}</select>
      <button class="am-pill ${walkZh() ? "on" : ""}" data-w="zh" title="字幕下面显示中文">中文</button>
      <button class="am-pill ${furiOn() ? "on" : ""}" data-w="furi" title="汉字上方显示假名">假名</button>${extra}
      <button class="am-btn am-x"></button></div>
    <button class="am-btn am-close" data-w="close" title="关闭随身听" aria-label="关闭随身听">${ICON_X}</button></div>`;
}

// 歌词 + 进度条 + 按钮的共用逻辑。src 提供：segs() → [{ i, t, text, zh?, rb? }]（i = 句号）、time()、dur 范围 { start, end }、
// seek(t)、toggle()、playing()；返回 { paint, mark, drawBar, setPP, sentKeys }
function amWire(root, src) {
  const q = (k) => root.querySelector(`[data-w="${k}"]`);
  const lyr = q("lyr"), back = q("lback"), bar = q("bar"), fill = q("fill"), pp = q("pp");
  let last = null, hold = 0, drag = null, segs = [];
  const lineHtml = (s) => `<div class="fl-ly" data-i="${s.i}"><div class="ja" lang="ja">${furiOn() && s.rb ? ruby(s.rb) : esc(s.text)}</div>${walkZh() && s.zh ? `<div class="zh">${esc(s.zh)}</div>` : ""}</div>`;
  const center = (el, smooth) => lyr.scrollTo({ top: el.offsetTop - lyr.clientHeight / 2 + el.offsetHeight / 2, behavior: smooth ? "smooth" : "auto" });
  const curIdx = () => { const t = src.time(); let k = -1; segs.forEach((s, j) => { if (s.t <= t + 0.05) k = j; }); return k; };
  function mark(force = false) {
    if (!segs.length) return;
    const k = Math.max(0, curIdx()); // 开播前也先亮第一句（播放条、单句模式要有字）
    if (k === last && !force) return;
    last = k;
    lyr.querySelectorAll(".fl-ly").forEach((el, j) => { el.classList.toggle("on", j === k); el.classList.toggle("past", j < k); });
    const el = lyr.children[k];
    if (el && Date.now() > hold && walkView() === "all") center(el, !force);
  }
  const paint = (list) => { if (list) segs = list; lyr.innerHTML = segs.length ? segs.map(lineHtml).join("") : `<div class="empty small">没有字幕。</div>`; last = null; mark(true); };
  const userScroll = () => { if (walkView() === "one") return; hold = Date.now() + 5000; back.hidden = false; };
  lyr.addEventListener("wheel", userScroll, { passive: true });
  lyr.addEventListener("touchmove", userScroll, { passive: true });
  back.onclick = () => { hold = 0; back.hidden = true; mark(true); };
  lyr.onclick = (e) => { const l = e.target.closest(".fl-ly"); if (!l) return; hold = 0; back.hidden = true; const s = segs[[...lyr.children].indexOf(l)]; if (s) src.seek(s.t, true); };
  const goSent = (d) => { if (!segs.length) return; const k = Math.min(segs.length - 1, Math.max(0, (last ?? 0) + d)); hold = 0; back.hidden = true; src.seek(segs[k].t, true); };
  q("sprev").onclick = () => goSent(-1);
  q("snext").onclick = () => goSent(1);
  q("lv").onclick = (e) => {
    const b = e.target.closest("[data-lv]"); if (!b) return;
    localStorage.setItem("takken.walkView", b.dataset.lv);
    q("lv").querySelectorAll("[data-lv]").forEach((x) => x.classList.toggle("on", x === b));
    lyr.parentElement.dataset.lv = b.dataset.lv; hold = 0; back.hidden = true; mark(true);
  };
  q("zh").onclick = (e) => { localStorage.setItem("takken.walkZh", walkZh() ? "0" : "1"); e.currentTarget.classList.toggle("on", walkZh()); paint(); };
  q("furi").onclick = (e) => { localStorage.setItem("takken.furi", furiOn() ? "0" : "1"); e.currentTarget.classList.toggle("on", furiOn()); paint(); };
  // 进度条（细条，按住拖动变粗；左边已播、右边剩余）
  function drawBar() {
    const { start, end } = src.range(), len = Math.max(0, end - start), rel = Math.min(len, Math.max(0, (drag != null ? start + drag * len : src.time()) - start));
    fill.style.width = len ? `${(rel / len) * 100}%` : "0%";
    q("cur").textContent = mmss(rel); q("rem").textContent = len ? `-${mmss(len - rel)}` : "--:--";
    bar.setAttribute("aria-valuemax", String(Math.round(len))); bar.setAttribute("aria-valuenow", String(Math.round(rel)));
  }
  const ratioAt = (e) => { const b = bar.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)); };
  bar.onpointerdown = (e) => { const { start, end } = src.range(); if (!(end > start)) return; bar.setPointerCapture(e.pointerId); bar.classList.add("drag"); drag = ratioAt(e); drawBar(); };
  bar.onpointermove = (e) => { if (drag == null) return; drag = ratioAt(e); drawBar(); };
  bar.onpointerup = bar.onpointercancel = () => { if (drag == null) return; const { start, end } = src.range(), t = start + drag * (end - start); drag = null; bar.classList.remove("drag"); src.seek(t); hold = 0; back.hidden = true; mark(true); };
  bar.onkeydown = (e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); src.skip(e.key === "ArrowLeft" ? -10 : 10); } };
  let shown = null;
  const setPP = () => { const on = src.playing(); if (on === shown) return; shown = on; pp.innerHTML = on ? AM_ICON.pause : AM_ICON.play; pp.setAttribute("aria-label", on ? "暂停" : "播放"); src.onPP?.(on); };
  pp.onclick = () => src.toggle();
  q("back").onclick = () => src.skip(-10);
  q("fwd").onclick = () => src.skip(10);
  q("close").onclick = () => { closeWalk(); if (location.hash.startsWith("#/go/walk")) dispatchEvent(new HashChangeEvent("hashchange")); }; // 在随身听页面关掉 = 停下，重新摆一个没在播的
  const tick = () => { if (!bar.isConnected) return; if (hold && Date.now() > hold) { hold = 0; back.hidden = true; mark(true); } else mark(); if (drag == null) drawBar(); setPP(); };
  const keys = (e) => {
    if (e.key === " ") { e.preventDefault(); src.toggle(); return true; }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); src.skip(e.key === "ArrowLeft" ? -10 : 10); return true; }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); goSent(e.key === "ArrowUp" ? -1 : 1); return true; }
    return false;
  };
  const dock = bindDock(root.querySelector(".am"), () => { hold = 0; back.hidden = true; mark(true); });
  return { paint, mark, drawBar, tick, setPP, keys, collapse: dock.esc, q };
}

// ---------- 书本朗读播放器 ----------
function startRead(list, src, i0 = 0, auto = false) {
  closeWalk();
  const root = dockRoot();
  root.innerHTML = amShell({ art: `<div class="am-art" data-w="art"></div>`, speeds: [0.8, 1, 1.25, 1.5] }) ;
  root.querySelector(".am").insertAdjacentHTML("beforeend", `<audio preload="auto"></audio>`);
  const audio = root.querySelector("audio");
  let i = 0, segs = [], heard = null;
  const rateNow = () => Number(ui.q("rate").value);
  const ui = amWire(root, {
    time: () => audio.currentTime || 0,
    range: () => ({ start: 0, end: audio.duration || 0 }),
    seek: (t, play) => { audio.currentTime = t + 0.01; if (play) audio.play().catch(() => {}); },
    skip: (d) => { audio.currentTime = Math.min(audio.duration || 1e9, Math.max(0, audio.currentTime + d)); },
    toggle: () => (audio.paused ? audio.play().catch(() => {}) : audio.pause()),
    playing: () => !audio.paused,
  });
  ui.q("rate").onchange = () => { audio.playbackRate = rateNow(); localStorage.setItem("rate", String(rateNow())); };
  // 预载：下一节的音频地址提前拿好（线上版要从仓库下载）。播完时同步换 src 并立刻 play()，
  // 不在中间 await，iOS Safari 锁屏时才会接着播下一节
  let pre = { i: -1, url: null };
  const prefetch = (k) => { pre = { i: k, url: null }; if (list[k]) loadAudio(list[k].id).then((u) => { if (pre.i === k) pre.url = u; }).catch(() => {}); };
  const hl = () => { const box = document.querySelector(`#app .fl-wlist[data-key="${CSS.escape(w.key)}"]`); box?.querySelectorAll(".fl-wi").forEach((a) => a.classList.toggle("on", Number(a.dataset.wi) === i)); };
  const play = async (k, go = true) => {
    if (k < 0 || k >= list.length || W !== w) return;
    i = k; w.i = k;
    const pt = list[k];
    let url = pre.i === k ? pre.url : null;
    if (!url) {
      ui.q("msg").textContent = ENV.local ? "" : "音频下载中…";
      url = await loadAudio(pt.id).catch(() => null);
      if (W !== w || i !== k) return;
    }
    if (!url) { ui.q("msg").textContent = "这一节没有音频，跳过"; return play(k + 1, go); }
    audio.src = url; audio.playbackRate = rateNow();
    if (go) audio.play().catch(() => {});
    // 下面都不急：界面、锁屏信息、歌词和播放记录
    ui.q("msg").textContent = "";
    ui.q("t").textContent = pt.title;
    ui.q("s").innerHTML = `第${pt.course}コース <span lang="ja">${esc(pt.courseTitle)}</span> · ${k + 1} / ${list.length}`;
    const art = ui.q("art"); art.innerHTML = `<b lang="ja">${esc(pt.bookTitle.slice(0, 1))}</b>`; art.dataset.book = pt.book; art.title = pt.bookTitle;
    hl();
    setMedia(pt, { previoustrack: () => play(i - 1), nexttrack: () => play(i + 1) });
    segs = []; heard = null; ui.paint([]); ui.q("lyr").innerHTML = `<div class="empty small">歌词加载中…</div>`;
    Promise.all([loadPoint(pt.id), subsOf(pt.id).catch(() => ({}))]).then(([d, sub]) => {
      if (W !== w || i !== k) return;
      const G = sub.gloss?.read, R = sub.furi?.read;
      segs = d.segments || [];
      heard = listenTracker(pt.id, "a", segs.length);
      ui.paint(segs.map((s, j) => ({ i: j, t: s.start, text: s.text, zh: G?.[j]?.ja === s.text ? G[j].zh : "", rb: R?.[j]?.ja === s.text ? R[j].rb : null })));
      ui.q("lyr").scrollTop = 0;
    }).catch(() => { if (W === w && i === k) ui.q("lyr").innerHTML = `<div class="empty small">原文加载失败</div>`; });
    prefetch(k + 1);
  };
  audio.onended = () => play(i + 1);
  audio.onseeking = () => heard?.reset();
  audio.onplay = () => ui.setPP();
  audio.onpause = () => { ui.setPP(); heard?.reset(); flushProg(); };
  audio.onloadedmetadata = () => ui.drawBar();
  audio.ontimeupdate = () => {
    const t = audio.currentTime, j = segs.findIndex((s) => t >= s.start && t < s.end);
    heard?.tick(t, j, segs[j]?.start ?? t, segs[j]?.end ?? t, !audio.paused, audio.playbackRate);
    ui.tick();
  };
  ui.q("prev").onclick = () => play(i - 1);
  ui.q("next").onclick = () => play(i + 1);
  const w = W = { kind: "read", key: `read:${src}`, src, href: "#/go/walk", audio, list, i: 0, play,
    playing: () => !audio.paused, keys: ui.keys, collapse: ui.collapse,
    destroy: () => { audio.ontimeupdate = audio.onended = audio.onpause = audio.onplay = null; audio.pause(); audio.removeAttribute("src"); try { audio.load(); } catch {} flushProg(); } };
  play(i0, auto);
  placeDock();
  return w;
}

// ---------- 老师课播放器（YouTube 小窗当封面）----------
function startLec(id, M, auto = false) {
  closeWalk();
  const pt = POINT_BY_ID[id], r0 = lecRange(id, M), a = aiW(id), done = mainDone(id), p = C.P(id);
  const lsrc = localStorage.getItem("takken.walkLec") || "all";
  const all = POINTS.filter((x) => lecRange(x.id, M) && (lsrc !== "done" || mainDone(x.id) || x.id === id));
  const at = all.findIndex((x) => x.id === id), prevP = all[at - 1], nextP = all[at + 1];
  const picOn = () => localStorage.getItem("takken.lecPic") === "1";
  const root = dockRoot();
  root.innerHTML = amShell({ cls: "am-lec", speeds: [0.8, 1, 1.25, 1.5, 1.75, 2],
    art: `<div class="am-vid ${picOn() ? "pic" : ""}"><div class="fl-lecbox" data-w="lecbox"></div>
      <button class="am-vcover bk-${pt.book}" data-w="cover" title="播放 / 暂停"><b lang="ja">${esc(pt.bookTitle.slice(0, 1))}</b><span data-w="covert">🎓 老师课</span></button></div>`,
    extra: `<button class="am-pill ${picOn() ? "on" : ""}" data-w="pic" title="老师画板书时打开看画面">画面</button>` });
  let ctl = null, ended = false;
  const rg = () => ctl?.range() || { start: r0.start, end: r0.end };
  const toggle = () => { if (!ctl) return; if (ctl.playing()) ctl.pause(); else if (ended) { ended = false; ctl.seek(rg().start); } else ctl.play(); };
  const ui = amWire(root, {
    time: () => ctl?.time() ?? r0.start,
    range: rg,
    seek: (t) => { if (!ctl) return; ended = false; ctl.seek(t, true); },
    skip: (d) => { if (!ctl) return; const { start, end } = rg(); ctl.seek(Math.min(end - 1, Math.max(start, ctl.time() + d)), ctl.playing()); },
    toggle, playing: () => !!ctl?.playing(),
    onPP: (on) => { ui && (ui.q("covert").textContent = on ? "❚❚ 暂停" : "▶ 播放"); if (on) ended = false; },
  });
  ui.q("t").textContent = pt.title;
  ui.q("s").innerHTML = `第${pt.course}コース <span lang="ja">${esc(pt.courseTitle)}</span> · 约 ${lecMins(r0)} 分钟 · ${at + 1} / ${all.length}`;
  ui.q("msg").textContent = done ? (a.lecAgain ? `上次复听 ${a.lecAgain}` : "") : "还没学：先听着熟悉";
  ui.q("cover").onclick = toggle;
  ui.q("pic").onclick = (e) => { localStorage.setItem("takken.lecPic", picOn() ? "0" : "1"); e.currentTarget.classList.toggle("on", picOn()); root.querySelector(".am-vid").classList.toggle("pic", picOn()); };
  ui.q("rate").onchange = (e) => { localStorage.setItem("rate", e.target.value); ctl?.setRate(e.target.value); };
  const markDone = () => { if (done) { a.lecDone ||= today(); a.lecAgain = today(); C.touchDay(); C.save(); } };
  // 换节：在老师课页面就跟着换页面，不在就只换底下的播放器
  const go = (x, play) => {
    if (!x) return;
    const w2 = startLec(x.id, M, play);
    if (location.hash.startsWith("#/go/walk/lec/")) location.hash = w2.href;
  };
  ui.q("prev").disabled = !prevP; ui.q("next").disabled = !nextP;
  ui.q("prev").onclick = () => go(prevP, ctl?.playing());
  ui.q("next").onclick = () => go(nextP, ctl?.playing());
  const w = W = { kind: "lec", key: `lec:${id}`, id, href: `#/go/walk/lec/${id}`, audio: null,
    playing: () => !!ctl?.playing(), keys: ui.keys, collapse: ui.collapse, markDone, pause: () => ctl?.pause(),
    destroy: () => { try { ctl?.pause(); } catch {} } };
  mountLecture(ui.q("lecbox"), id, {
    esc, ai: false, bare: true, owner: "walk", onNote: () => {}, onAsk: () => {}, noted: () => new Set(),
    getFix: () => p.lec || null, setFix: (x) => { if (x) p.lec = x; else delete p.lec; C.save(); },
    track: (n) => listenTracker(id, "v", n),
    onReady: () => { if (auto && W === w) ctl?.play(); },
    onTick: () => { if (W === w) ui.tick(); },
    onEnd: () => {
      if (W !== w) return;
      ended = true; markDone();
      if (nextP) { ui.q("msg").textContent = "本节讲完了，接着下一节…"; setTimeout(() => { if (W === w && ended) go(nextP, true); }, 1500); }
      else ui.q("msg").textContent = "本节讲完了。";
    },
  }).then((c) => {
    if (W !== w || !c) return;
    ctl = c;
    const S0 = { gloss: null, furi: null };
    const segsOf = (S) => ctl.segIdx().map((k) => { const s = ctl.seg(k), g = S.gloss?.lec?.[k], f = S.furi?.lec?.[k]; return { i: k, t: s.t, text: s.text, zh: g?.ja === s.text ? g.zh : "", rb: f?.ja === s.text ? f.rb : null }; });
    ui.paint(segsOf(S0));
    subsOf(id).then((S) => { if (W === w) ui.paint(segsOf(S)); }).catch(() => {});
  });
  placeDock();
  return w;
}

// ---------- 页面：老师课（播放器在底下 / 手机叠在 #walkSlot 上）----------
async function viewWalkLec(id) {
  const M = await lecMapsAll(), done = mainDone(id);
  if (!lecRange(id, M)) { location.hash = "#/go/walk/lec"; return; }
  if (W?.key !== `lec:${id}`) startLec(id, M);
  const lsrc = localStorage.getItem("takken.walkLec") || "all";
  const all = POINTS.filter((x) => lecRange(x.id, M) && (lsrc !== "done" || mainDone(x.id) || x.id === id));
  const tabs = `<div class="seg fl-tabs"><a class="btn" href="#/go/walk">📖 书本朗读</a><a class="btn on" href="#/go/walk/lec">🎓 老师课</a></div>`;
  $("#app").innerHTML = `<div class="fl-wrap fl-walkpg">${tabs}
    <div class="card fl-walk fl-music"><div class="walk-slot" id="walkSlot" data-key="lec:${id}"></div>
      <div class="row fl-whint"><span class="small muted">点字幕从那句播；讲完这一节自动接下一节。换到别的页面也继续播，底下有播放条。YouTube 播放时屏幕要亮着。</span><span class="spacer"></span>
        ${done ? `<a class="small" href="#/go/p/${id}">学习页 →</a><button class="btn sm" id="flLecDone">✓ 听完了</button>` : ""}</div>
      <details class="fl-wq" ${localStorage.getItem("takken.walkQ") !== "0" ? "open" : ""}><summary><b>老师课列表</b> <span class="small muted">${all.length} 节</span></summary>${lecListHtml(M, all, id)}</details></div></div>`;
  $("#app").querySelector(".fl-wq").ontoggle = (e) => localStorage.setItem("takken.walkQ", e.target.open ? "1" : "0");
  if ($("#flLecDone")) $("#flLecDone").onclick = () => { if (W?.key === `lec:${id}`) { W.pause(); W.markDone(); } location.hash = "#/go/walk/lec"; };
  keyRun = walkKeys;
  placeDock();
}

// ---------- 页面：随身听（书本朗读 / 老师课列表）----------
async function viewWalk(tab) {
  const M = await lecMapsAll();
  const tabs = `<div class="seg fl-tabs"><a class="btn ${tab === "read" ? "on" : ""}" href="#/go/walk">📖 书本朗读</a><a class="btn ${tab === "lec" ? "on" : ""}" href="#/go/walk/lec">🎓 老师课</a></div>`;
  if (tab === "lec") {
    // 有老师课的节全部列出（学没学都能听），按コース分组；学完的标出看过 / 复听日期
    const all = POINTS.filter((p) => lecRange(p.id, M));
    const lsrc = localStorage.getItem("takken.walkLec") || "all";
    const shown = lsrc === "done" ? all.filter((p) => mainDone(p.id)) : all;
    const groups = lecListHtml(M, shown, W?.kind === "lec" ? W.id : null);
    $("#app").innerHTML = `<div class="fl-wrap fl-walkpg">${tabs}
      <div class="card"><div class="row"><h2 style="margin:0">老师课</h2><span class="spacer"></span>
        <span class="seg"><button class="btn sm ${lsrc === "all" ? "on" : ""}" data-lsrc="all">全部 ${all.length} 节</button><button class="btn sm ${lsrc === "done" ? "on" : ""}" data-lsrc="done">学完的 ${all.filter((p) => mainDone(p.id)).length} 节</button></span></div>
      <p class="small muted">想听哪节点哪节，没学的也能先听。换到别的页面也继续播；在别处播放朗读或讲解视频时，随身听会自动停下。</p>
      ${groups || `<div class="empty small">还没有学完的、有老师课的节。</div>`}</div></div>`;
    $("#app").querySelectorAll("[data-lsrc]").forEach((b) => b.onclick = () => { localStorage.setItem("takken.walkLec", b.dataset.lsrc); viewWalk("lec"); });
    if (W) keyRun = walkKeys;
    placeDock();
    return;
  }
  const src = localStorage.getItem("takken.walkSrc") || "7d";
  const learned = POINTS.filter((p) => mainDone(p.id) || studied(p.id));
  const since = C.addDays(-7);
  // 范围：最近 7 天学过 / 全部已学 / 全部 92 节 / 任意一个コース（学没学都行）
  const listOf = (s) => s === "7d" ? learned.filter((p) => (aiOf(p.id).done || S().points[p.id]?.learnedOn || "") >= since)
    : s === "all" ? learned : s === "every" ? POINTS : POINTS.filter((p) => `${p.book}:${p.course}` === s);
  const courses = [...new Set(POINTS.map((p) => `${p.book}:${p.course}`))];
  const list = listOf(src), key = `read:${src}`;
  const qOpen = localStorage.getItem("takken.walkQ") !== "0";
  const srcSel = `<label class="small fl-src">范围<select class="btn sm" id="flSrc">
        <option value="7d" ${src === "7d" ? "selected" : ""}>最近 7 天学过的</option><option value="all" ${src === "all" ? "selected" : ""}>全部已学（${learned.length} 节）</option>
        <option value="every" ${src === "every" ? "selected" : ""}>全部 ${POINTS.length} 节（含没学的）</option>
        <optgroup label="选一个コース（学没学都行）">
        ${courses.map((k) => { const [b, n] = k.split(":"); const c = BOOK_BY_ID[b].courses.find((x) => x.n === Number(n)); const ps = POINTS.filter((p) => `${p.book}:${p.course}` === k), d = ps.filter((p) => mainDone(p.id)).length; return `<option value="${k}" ${src === k ? "selected" : ""}>${esc(BOOK_BY_ID[b].title)} 第${n}コース ${esc(c.title)}（${d}/${ps.length} 已学）</option>`; }).join("")}</optgroup>
</select></label>`;
  // 播放器：同一个范围的朗读在播 → 接着用；老师课在播 → 不打断，点列表里的节才换成朗读；否则准备好（不自动播）
  const sameList = W?.kind === "read" && W.key === key && W.list.length === list.length;
  if (list.length && !sameList && W?.kind !== "lec") startRead(list, src);
  const lecOn = W?.kind === "lec";
  $("#app").innerHTML = `<div class="fl-wrap fl-walkpg">${tabs}
    <div class="card fl-walk fl-music">
      ${list.length ? `<div class="walk-slot" id="walkSlot" data-key="${esc(key)}"></div>
        ${lecOn ? `<p class="small fl-whint">🎓 底下正在放老师课。点下面任意一节就换成书本朗读。</p>` : ""}
        <details class="fl-wq" ${qOpen || lecOn ? "open" : ""}><summary><b>播放列表</b> <span class="small muted">${list.length} 节</span></summary>
        <div class="fl-wq-top">${srcSel}</div>
        <div class="fl-wlist" data-key="${esc(key)}">${list.map((p, i) => `<a href="javascript:void 0" class="fl-wi ${W?.key === key && W.i === i ? "on" : ""}" data-wi="${i}"><span class="small muted">${i + 1}</span> ${ptName(p.id)}${mainDone(p.id) ? "" : ` <span class="small muted">· 未学</span>`}</a>`).join("")}</div></details>`
      : `<div class="fl-wq-top">${srcSel}</div><div class="empty small">${learned.length ? "这个范围里没有已学的节，换一个范围。" : "还没有学完的节。可以在上面选「全部 92 节」或任意一个コース先听。"}</div>`}
      ${list.length ? `<p class="small muted fl-whint">点字幕从那句重播；全文模式往上翻能找回刚才那句。播完自动下一节，锁屏也能继续；换到别的页面也不停。</p>` : ""}</div></div>`;
  $("#flSrc").onchange = (e) => { localStorage.setItem("takken.walkSrc", e.target.value); viewWalk("read"); };
  if (list.length) {
    $("#app").querySelector(".fl-wq").ontoggle = (e) => localStorage.setItem("takken.walkQ", e.target.open ? "1" : "0");
    $("#app").querySelector(".fl-wlist").onclick = (e) => {
      const a = e.target.closest("[data-wi]"); if (!a) return;
      const k = Number(a.dataset.wi);
      if (W?.key === key) W.play(k); else { startRead(list, src, k, true); viewWalk("read"); }
    };
  }
  if (W) keyRun = walkKeys;
  placeDock();
}

