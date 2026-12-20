import { BOOKS, BOOK_BY_ID, POINTS, POINT_BY_ID, EXAM_DATE, DOJO_URL, DOJO_FIELDS, EXAM_TOTAL, PASS_HINT } from "./toc.js?v=7a22864357";
import { ENV, DEFAULT_REPO, detectEnv, probeLocalAI, localNetPermission, apiKey, setApiKey, useApiFallback, ghCfg, setGhCfg, testToken, clearContentCache, loadPoint, loadAudio as fetchAudio, loadGen,
  loadLocalState, writeLocalState, stamp, stampBaseline, sync, syncNow } from "./store.js?v=7a22864357";
import { initKK, viewKK, viewBook, viewRun, viewWrong, viewDoubt, viewMock, fillPointCard, wrongKeys, dueWrongKeys, startDueWrong, startQ, lawChangeQs, predictScore, bookAccuracy, kkTotals, kkToday, lastMock, courseAccuracy, pointInfo, heat } from "./quiz.js?v=7a22864357";
import { initLearn, viewTerms, viewCompare, viewTraps } from "./learn.js?v=7a22864357";
import { mountLecture } from "./lecture.js?v=7a22864357";
import { fitBar } from "./toolbar.js?v=7a22864357";
import { initProgress, setStatus, rate, listenTracker, readTracker, touched, addQuiz, ST_LABEL, isStudied, cover, step1, step2, accOf, masteryLeft, STEP1, READ_MIN, flush as flushProg } from "./progress.js?v=7a22864357";
import { subsOf, glossToggleHtml, applySubs, bindSubsToggle, onSubsChange } from "./gloss.js?v=7a22864357";
import { loadData } from "./store.js?v=7a22864357";
import { SYSTEM, EXPLAIN_PROMPT, CARDS_PROMPT, UNDERSTAND_RULES, composePrompt, lectureSlice } from "./prompt.js?v=7a22864357";
import { streamClaude, testKey } from "./claudeapi.js?v=7a22864357";
import { initMindmap, mountPointMap, viewMindmap } from "./mindmap.js?v=7a22864357";
import { initExtras, lawHtml, linkLaws, viewNums, pointNumbers, viewLawChange, trendCard, mountTrend } from "./extras.js?v=7a22864357";
import { initFlow, viewFlow, isAI, bindModeBtn, flowBusy, FLOW_NAV, flowNavKey } from "./flow.js?v=7a22864357";
import { initFontSize } from "./fontsize.js?v=7a22864357";

// ---------------- 状态 ----------------
let S = { points: {}, stuck: [], days: {}, stuckDel: [] };
const SPEEDS = [0.8, 1, 1.25, 1.5, 1.75, 2];

const $ = (sel, el = document) => el.querySelector(sel);
const ja = (s) => `<span lang="ja">${esc(s)}</span>`; // 日文原文（コース/ポイント名等）
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// 中日文里 **（教材外补充）**法律、**「善意」**的 这种加粗，标准 Markdown 规则认不出来（紧挨全角标点），这里补一条规则
marked.use({ extensions: [{
  name: "strongCJK", level: "inline",
  start(src) { const i = src.indexOf("**"); return i < 0 ? undefined : i; },
  tokenizer(src) {
    const m = /^\*\*(?!\s)((?:[^*]|\*(?!\*))+?)(?<!\s)\*\*(?!\*)/.exec(src);
    if (m) return { type: "strong", raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) };
  },
}] });
const md = (s) => DOMPurify.sanitize(marked.parse(s || ""));
const today = () => new Date().toLocaleDateString("sv-SE");
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv-SE"); };
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
const fmtT = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

function P(id) {
  return (S.points[id] ||= { status: "new", imp: null, notes: "", explain: "", chat: [], review: null });
}
let saveTimer, pushTimer;
function save() {
  stamp(S);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; writeLocalState(S); }, 400);
  clearTimeout(pushTimer);
  if (ghCfg()) pushTimer = setTimeout(doSync, 4000);
  renderNav();
}
// 关页面/刷新时，还没写出去的保存立刻写掉
addEventListener("pagehide", () => { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; writeLocalState(S); } });
const getS = () => S;
const setS = (x) => { S = x; stampBaseline(S); writeLocalState(S); };
async function doSync() {
  clearTimeout(pushTimer);
  const changed = await syncNow(getS, setS);
  // 别的设备有新记录：不在知识点页 / AI 模式的学习页（避免打断音频/输入）时直接刷新页面
  if (changed && !location.hash.startsWith("#/p/") && !flowBusy()) route();
  else renderNav();
}
function touchDay() { S.days[today()] = (S.days[today()] || 0) + 1; }

// 题目页「问 AI 老师」：在做题页右边侧栏里直接问，不跳页（见下方「做题页侧栏」）
const askAI = (pts, text) => { openSide(pts, "chat"); sideSend(text); };
initKK({ S: () => S, save, touchDay: () => touchDay(), onAnswer: (ids, ok) => ids.forEach((id) => addQuiz(id, ok)), $: (s, el) => $(s, el), esc: (x) => esc(x), md: (x) => md(x), addDays: (n) => addDays(n), today: () => today(),
  lawHtml, linkLaws, ai: () => ENV.ai, askAI, mountSide: (el, pts) => mountSide(el, pts), openSide: (pts, tab) => openSide(pts, tab) });
initMindmap({ P: (id) => P(id), esc: (x) => esc(x), md: (x) => md(x), gradeCard: (id, i, ok) => gradeCardOf(id, i, ok), lecSeek: (t) => lecSeek(t) });
initLearn({ S: () => S, save, touchDay: () => touchDay(), $: (s, el) => $(s, el), esc: (x) => esc(x), md: (x) => md(x) });
initExtras({ S: () => S, $: (s, el) => $(s, el), esc: (x) => esc(x), md: (x) => md(x), today: () => today(), addDays: (n) => addDays(n), startQ });
// AI 学习模式（flow.js）：复用这里的保存、闪卡打分、AI 流式输出
initFlow({ S: () => S, P: (id) => P(id), save: () => save(), touchDay: () => touchDay(), today: () => today(), addDays: (n) => addDays(n), esc: (x) => esc(x), md: (x) => md(x), $: (s, el) => $(s, el),
  gradeCard: (id, i, ok) => gradeCardOf(id, i, ok), streamAI: (body, onText) => streamAI(body, onText), ai: () => ENV.ai, linkLaws, lawHtml });

const statusOf = (id) => S.points[id]?.status || "new";
// 重要度：教材コースマップ上印的（public/toc.js）固定不能改；教材没印的由自己在讲义页标（点「确定」才生效，之后要点「修改」才能改）
const impOf = (pt) => pt.imp || S.points[pt.id]?.imp || null;
// 重要度筛选（目录页、过去问页共用）：all | A | B | C | none
const IMPF = [["all", "全部"], ["A", "A"], ["B", "B"], ["C", "C"], ["none", "未标"]];
const impMatch = (imp, f) => f === "all" || (f === "none" ? !imp : imp === f);
const getImpF = () => { try { return localStorage.getItem("takken.impf") || "all"; } catch { return "all"; } };
const setImpF = (f) => { try { localStorage.setItem("takken.impf", f); } catch {} };
const dueList = () => POINTS.filter((pt) => { const r = S.points[pt.id]?.review; return r && r.due <= today(); });
const openStuck = () => S.stuck.filter((s) => !s.done);

// 状态判定、复习打分、播放 / 阅读记录：见 progress.js
initProgress({ S: () => S, P: (id) => P(id), today: () => today(), addDays: (n) => addDays(n), save: () => save(), touchDay: () => touchDay() });

// ---------------- 导航 ----------------
function renderNav() {
  const r = location.hash.split("/")[1] || "";
  const due = dueList().length, stuck = openStuck().length;
  bindModeBtn($("#modeBtn"));
  if (isAI()) { renderFlowNav(); renderSyncBtn(r); return; }
  const item = (h, label, n) => `<a href="#/${h}" class="${r === h ? "on" : ""}">${label}${n ? `<span class="badge">${n}</span>` : ""}</a>`;
  $("#nav").innerHTML = item("", "首页") + item("toc", "目录") + item("map", "导图") + item("review", "今日复习", due) + item("kk", "过去问", dueWrongKeys().length) + item("terms", "用语") + item("cmp", "对比表") + item("traps", "读题") + item("nums", "速记表") + item("lawchange", "法改正") + item("stuck", "卡点本", stuck) + item("stats", "统计");
  renderTabbar(r, due, stuck);
  renderSyncBtn(r);
}
// AI 学习模式：顶栏和手机底栏只留 今天 / 随身听 / 进度（其他功能在学习流程里按时出现，想自己选就切回传统模式）
function renderFlowNav() {
  const k = flowNavKey();
  $("#nav").innerHTML = FLOW_NAV.map(([h, l]) => `<a href="#/${h}" class="${k === h ? "on" : ""}">${l}</a>`).join("");
  const icon = { go: "home", "go/walk": "walk", "go/prog": "prog" };
  $("#tabbar").innerHTML = FLOW_NAV.map(([h, l]) => `<a href="#/${h}" class="${k === h ? "on" : ""}">${tabIcon(icon[h])}<span>${l}</span></a>`).join("")
    + `<a href="#/sync" class="${location.hash === "#/sync" ? "on" : ""}">${tabIcon("more")}<span>同步</span></a>`;
  $("#moreSheet").hidden = true;
}
function renderSyncBtn(r) {
  const sy = { off: "", syncing: "sync-ing", ok: "sync-ok", error: "sync-err" }[sync.state];
  const sb = $("#syncBtn");
  sb.classList.toggle("on", r === "sync");
  sb.title = `同步：${syncTip()}`;
  sb.innerHTML = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M7 18.5h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7 9.6 4.5 4.5 0 0 0 7 18.5z"/></svg>${sy ? `<i class="sync-dot ${sy}"></i>` : ""}`;
}

// 手机底部标签栏：常用 4 个 + 「更多」
const TAB_ICON = {
  home: '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z"/>',
  toc: '<path d="M5 5.5h14M5 12h14M5 18.5h9"/>',
  review: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.2h3.2"/><path d="M12 8.5V12l2.5 1.8"/>',
  kk: '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="m9 12 2 2 4-4.5"/>',
  more: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
  walk: '<path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2"/><rect x="4" y="13.5" width="4" height="6" rx="1.5"/><rect x="16" y="13.5" width="4" height="6" rx="1.5"/>',
  prog: '<path d="M5 19.5V13M10 19.5V9M15 19.5V11M20 19.5V5"/>',
};
const tabIcon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${TAB_ICON[k]}</svg>`;
const MORE = [["map", "导图・大纲"], ["terms", "法律用语"], ["cmp", "易混对比表"], ["traps", "题型・陷阱・读题"], ["nums", "数字・期限速记表"], ["lawchange", "法改正"], ["stuck", "卡点本"], ["stats", "统计"], ["sync", "同步与设备"]];
function renderTabbar(r, due, stuck) {
  const tb = $("#tabbar"); if (!tb) return;
  const t = (h, k, label, n) => `<a href="#/${h}" class="${r === h ? "on" : ""}">${tabIcon(k)}<span>${label}</span>${n ? `<i class="badge">${n}</i>` : ""}</a>`;
  const moreOn = MORE.some(([h]) => h === r);
  tb.innerHTML = t("", "home", "首页") + t("toc", "toc", "目录") + t("review", "review", "复习", due) + t("kk", "kk", "过去问", dueWrongKeys().length)
    + `<button class="${moreOn ? "on" : ""}" id="moreBtn">${tabIcon("more")}<span>${moreOn ? MORE.find(([h]) => h === r)[1].replace("数字・期限", "") : "更多"}</span>${stuck ? `<i class="badge">${stuck}</i>` : ""}</button>`;
  const sh = $("#moreSheet");
  sh.innerHTML = `<div class="more-in">${MORE.map(([h, l]) => `<a href="#/${h}" class="${r === h ? "on" : ""}">${l}${h === "stuck" && stuck ? `<span class="badge">${stuck}</span>` : ""}</a>`).join("")}</div>`;
  sh.hidden = true;
  $("#moreBtn").onclick = () => { sh.hidden = !sh.hidden; };
  sh.onclick = (e) => { if (e.target === sh || e.target.closest("a")) sh.hidden = true; };
}

// ---------------- 首页 ----------------
function bookStat(b) {
  const pts = POINTS.filter((p) => p.book === b.id);
  const n = (st) => pts.filter((p) => statusOf(p.id) === st).length;
  return { pts, total: pts.length, m: n("mastered"), d: n("learned"), l: n("learning") };
}
// ---------------- 每日学习记录 ----------------
// 数据：S.daylog（听朗读 / 看视频 / 读讲义的秒数和事件，progress.js 记）+ 闪卡 S.cardLog + 做题 S.kkLog + 模考 + 笔记
const dateOf = (sec) => new Date(sec * 1000).toLocaleDateString("sv-SE");
const EV = { start: ["开始学", ""], s1: ["① 听懂完成", "ok"], s2: ["② 讲义读完", "ok"], learned: ["✓ 学过", "ok2"], mastered: ["★ 已掌握", "ok3"],
  "rv:good": ["复习·记得", ""], "rv:vague": ["复习·模糊", "warn"], "rv:forgot": ["复习·忘了", "bad"] };
function dayData(d) {
  const L = S.daylog?.[d] || {}, rows = new Map();
  const row = (id) => { if (!rows.has(id)) rows.set(id, { id, a: 0, v: 0, r: 0, q: 0, ev: [], card: 0, cardOk: 0, notes: 0 }); return rows.get(id); };
  for (const [id, x] of Object.entries(L)) { if (!POINT_BY_ID[id]) continue; const o = row(id); o.a = x.a || 0; o.v = x.v || 0; o.r = x.r || 0; o.q = x.q || 0; o.ev = x.ev || []; }
  for (const [id, , ok, t] of S.cardLog || []) if (POINT_BY_ID[id] && dateOf(t) === d) { const o = row(id); o.card++; o.cardOk += ok; }
  for (const [id, p] of Object.entries(S.points)) {
    if (!POINT_BY_ID[id]) continue;
    const n = (p.tnotes || []).filter((x) => x.created === d).length; if (n) row(id).notes = n;
    if (p.started === d && !L[id]) row(id).ev.push("start"); // 以前（没有播放记录时）的「开始学」
  }
  let q = 0, qOk = 0; for (const [, ok, t] of S.kkLog || []) if (dateOf(t) === d) { q++; qOk += ok; }
  const mocks = (S.mocks || []).filter((m) => dateOf(m.t) === d);
  const secs = [...rows.values()].reduce((n, o) => n + o.a + o.v + o.r + o.q, 0);
  return { rows: [...rows.values()].sort((x, y) => POINTS.indexOf(POINT_BY_ID[x.id]) - POINTS.indexOf(POINT_BY_ID[y.id])), q, qOk, mocks, secs, any: rows.size || q || mocks.length };
}
const minsOf = (sec) => (sec >= 60 ? `${Math.round(sec / 60)} 分钟` : sec ? "不到 1 分钟" : "");
function dayHtml(d) {
  const x = dayData(d);
  if (!x.any) return `<div class="empty small">${d === today() ? "今天还没有学习记录。听朗读 / 看讲解视频 / 读讲义都会自动记下来。" : "这一天没有学习记录。"}</div>`;
  const m = (sec) => (sec ? `${Math.max(1, Math.round(sec / 60))} 分` : "");
  const sum = [x.secs ? `学习 <b>${minsOf(x.secs)}</b>` : "", x.rows.length ? `<b>${x.rows.length}</b> 节` : "", x.q ? `做题 <b>${x.q}</b>（对 ${Math.round((x.qOk / x.q) * 100)}%）` : "",
    ...x.mocks.map((mk) => `模考 ${esc(mk.title)} <b>${mk.score}/${mk.n}</b>`)].filter(Boolean).join(" · ");
  return `<div class="day-sum small">${sum}</div><div class="day-rows">${x.rows.map((o) => { const pt = POINT_BY_ID[o.id];
    const bits = [o.v ? `🎬 视频 ${m(o.v)}` : "", o.a ? `🎧 朗读 ${m(o.a)}` : "", o.r ? `📖 讲义 ${m(o.r)}` : "", o.q ? `✍ 做题·自测 ${m(o.q)}` : "", o.card ? `🃏 闪卡 ${o.card} 张（记得 ${o.cardOk}）` : "", o.notes ? `✎ 笔记 ${o.notes} 条` : ""].filter(Boolean);
    return `<div class="day-row"><a href="#/p/${o.id}" class="day-pt"><span class="small muted">${esc(BOOK_BY_ID[pt.book].title)} 第${pt.course}コース</span> ${ja(pt.title)}</a>
      <div class="day-bits small">${bits.map((b) => `<span>${b}</span>`).join("")}${o.ev.map((e) => EV[e] ? `<span class="ev ${EV[e][1]}">${EV[e][0]}</span>` : "").join("")}</div></div>`; }).join("")}</div>`;
}

// ---------------- AI 学习规划（首页） ----------------
// 四层：总规划（到考试）→ 本月 → 本周 → 今天。电脑上用本机 Claude 生成（手机没有 AI，只看、打勾）；存在 S.aiPlan，会同步
// S.aiPlan = { master, month, week, day, pendingMaster: {plan, note, t}, changes: [{t, d, text, note, levels}] }
// 都用图表展示：总规划=时间轴，本月=目标进度条+周条，本周=7 天看板，今天=时间条+任务
const AI_KIND = { learn: "学新课", review: "复习", cards: "闪卡", quiz: "做题", wrong: "错题", mock: "模考", other: "其他" };
const AIP_TABS = [["day", "今天"], ["week", "本周"], ["month", "本月"], ["master", "总规划"]];
const AIP_NAME = { day: "今天", week: "本周", month: "本月", master: "总规划" };
const aiPlan = () => (S.aiPlan ||= {});
const isDate = (x) => /^\d{4}-\d\d-\d\d$/.test(x || "");
const md3 = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
const wkOf = (d) => "日一二三四五六"[new Date(d).getDay()];
const aiPlanHref = (t) => t.point && POINT_BY_ID[t.point] ? `#/p/${t.point}${t.kind === "review" ? "/review" : ""}` : { review: "#/review", quiz: "#/kk", wrong: "#/kk/wrong", mock: "#/kk" }[t.kind] || "";
// 有些任务看学习记录就知道做没做：学新课（这节学过了）、复习这节（那天打过分）、这节闪卡（那天练了 5 张以上）
function autoDone(t, d = today()) {
  const p = t.point && S.points[t.point]; if (!p) return false;
  if (t.kind === "learn") return isStudied(p.status);
  if (t.kind === "review") return (S.daylog?.[d]?.[t.point]?.ev || []).some((e) => e.startsWith("rv:"));
  if (t.kind === "cards") return (S.cardLog || []).filter((e) => e[0] === t.point && dateOf(e[3]) === d).length >= 5;
  return false;
}
const taskDone = (t) => t.done || autoDone(t);
function taskSub(t) { // 学新课的任务顺便显示 ①② 进度
  const p = t.point && S.points[t.point];
  if (t.kind !== "learn" || !p || isStudied(p.status)) return "";
  return ` · ① 听懂 ${step1(p) ? "✓" : Math.round(Math.max(cover(p, "a"), cover(p, "v")) * 100) + "%"} ② 讲义 ${step2(p) ? "✓" : "—"}`;
}
const dayPlan = () => (aiPlan().day?.d === today() ? aiPlan().day : null);
const weekPlan = () => { const w = aiPlan().week; return w && w.days?.some((x) => x.d >= today()) ? w : null; };
const monthPlan = () => { const m = aiPlan().month; return m && m.to >= today() ? m : null; };
const tipsOf = (x) => (Array.isArray(x?.tips) ? x.tips : x?.say ? [x.say] : []);
const minsAt = (d) => Math.round(Object.values(S.daylog?.[d] || {}).reduce((n, x) => n + (x.a || 0) + (x.v || 0) + (x.r || 0) + (x.q || 0), 0) / 60);

// ----- AI 返回的 JSON 整理成固定格式 -----
const str = (x) => String(x ?? "").trim();
const normTask = (x) => ({ text: str(x.text), point: POINT_BY_ID[x.point] ? x.point : "", kind: AI_KIND[x.kind] ? x.kind : "other", mins: Number(x.mins) || 0 });
const normTips = (j) => (Array.isArray(j.tips) ? j.tips : j.say ? [j.say] : []).map(str).filter(Boolean).slice(0, 5);
const NORM = {
  day(j) { const tasks = (j.tasks || []).filter((x) => x?.text).map((x) => ({ ...normTask(x), done: false })); if (!tasks.length) throw new Error("没有排出任务"); return { d: today(), tips: normTips(j), tasks }; },
  week(j) { const days = (j.days || []).filter((x) => isDate(x?.d)).map((x) => ({ d: x.d, focus: str(x.focus), mins: Number(x.mins) || 0, items: (x.items || []).map((it) => typeof it === "string" ? { text: it, point: "", kind: "other" } : normTask(it)).filter((it) => it.text) }));
    if (!days.length) throw new Error("没有排出每天的安排"); return { from: today(), tips: normTips(j), days }; },
  month(j) { const weeks = (j.weeks || []).filter((x) => isDate(x?.from) && isDate(x?.to)).map((x) => ({ from: x.from, to: x.to, focus: str(x.focus) }));
    const targets = (j.targets || []).filter((x) => x?.text).map((x) => ({ text: str(x.text), points: (x.points || []).filter((id) => POINT_BY_ID[id]) }));
    if (!targets.length && !weeks.length) throw new Error("没有排出本月目标");
    return { from: today(), to: weeks.length ? weeks.at(-1).to : addDays(30), tips: normTips(j), targets, weeks }; },
  master(j) { const phases = (j.phases || []).filter((x) => x?.title && isDate(x.from) && isDate(x.to)).map((x) => ({ from: x.from, to: x.to, title: str(x.title),
      books: (x.books || []).filter((b) => BOOK_BY_ID[b]), goals: (x.goals || []).map(str).filter(Boolean), mins: Number(x.mins) || 0, minsWeekend: Number(x.minsWeekend) || 0 }));
    if (!phases.length) throw new Error("没有排出阶段");
    return { tips: normTips(j), phases, milestones: (j.milestones || []).filter((x) => isDate(x?.d) && x.text).map((x) => ({ d: x.d, text: str(x.text) })), habits: (j.habits || []).map(str).filter(Boolean) }; },
};

async function planContext() {
  const [{ m: freq, nExams }, acc] = await Promise.all([pointInfo().catch(() => ({ m: new Map(), nExams: 0 })), courseAccuracy().catch(() => [])]);
  const now = new Date(), A = aiPlan();
  const lines = [`今天：${today()}（周${wkOf(today())}），现在 ${now.toTimeString().slice(0, 5)}；考试：${EXAM_DATE}（还有 ${daysBetween(today(), EXAM_DATE)} 天）`];
  lines.push(`\n【科目】` + BOOKS.map((b) => { const x = bookStat(b); return `${b.id} ${b.title}（本试 ${b.examQ} 题）：${x.total ? `已导入 ${x.total} 节，学过 ${x.m + x.d}，学习中 ${x.l}` : "教材还没导入"}`; }).join("；"));
  lines.push(`\n【所有节】格式：id | 科目 コース › ポイント | 重要度 | 近${nExams}场出题场数 | 状态 | ①听懂进度 ②讲义 | 下次复习 | 闪卡+真题正确率`);
  for (const pt of POINTS) {
    const p = S.points[pt.id] || {}, f = freq.get(pt.id), a = accOf(p), r = p.review;
    lines.push(`${pt.id} | ${BOOK_BY_ID[pt.book].title} 第${pt.course}コース ${pt.courseTitle} › ${pt.title} | ${impOf(pt) || "-"} | ${f ? f.nEx : 0} | ${ST_LABEL[p.status || "new"]} | ①${Math.round(Math.max(cover(p, "a"), cover(p, "v")) * 100)}% ②${step2(p) ? "✓" : "-"} | ${r ? r.due : "-"} | ${a.n ? `${a.ok}/${a.n}` : "-"}`);
  }
  lines.push(`\n【过去问按コース正确率】\n` + acc.filter((x) => x.n).map((x) => `${x.b.title} 第${x.c.n}コース ${x.c.title}：${x.ok}/${x.n}`).join("\n"));
  const kt = kkToday();
  lines.push(`\n【今天】到期复习 ${dueList().length} 节；到期错题 ${dueWrongKeys().length} 个（错题本共 ${wrongKeys().length}）；今天已做 ○× ${kt.ox} 肢、四选一 ${kt.q} 题`);
  const st = openStuck(); if (st.length) lines.push(`【没解决的卡点】\n` + st.slice(0, 15).map((x) => `- ${POINT_BY_ID[x.pointId]?.title || ""}：${String(x.text).slice(0, 80)}`).join("\n"));
  lines.push(`\n【最近 14 天学习记录】`);
  for (let i = 13; i >= 0; i--) { const d = addDays(-i), x = dayData(d); if (!x.any) continue;
    lines.push(`${d}：${minsOf(x.secs) || "—"}；${x.rows.map((o) => `${POINT_BY_ID[o.id].title}${o.ev.length ? `(${o.ev.map((e) => EV[e]?.[0] || e).join(",")})` : ""}`).join("、")}${x.q ? `；做题 ${x.q}（对 ${x.qOk}）` : ""}`); }
  const lm = lastMock(); lines.push(lm ? `最近模考：${dateOf(lm.t)} ${lm.title} ${lm.score}/${lm.n}` : "还没做过模考");
  if (A.master) lines.push(`\n【已有总规划】${tipsOf(A.master).join("；")}\n` + A.master.phases.map((x) => `${x.from}〜${x.to} ${x.title}（${x.books?.join(",") || ""}；平日 ${x.mins} 分 / 周末 ${x.minsWeekend} 分）：${(x.goals || []).join("；")}`).join("\n")
    + (A.master.milestones?.length ? `\n里程碑：${A.master.milestones.map((m) => `${m.d} ${m.text}`).join("；")}` : "") + (A.master.habits?.length ? `\n习惯：${A.master.habits.join("；")}` : ""));
  const m = monthPlan(); if (m) lines.push(`\n【已有本月规划】${m.from}〜${m.to}\n目标：${m.targets.map((t) => `${t.text}（${t.points.filter((id) => isStudied(statusOf(id))).length}/${t.points.length} 节已学过）`).join("；")}\n` + m.weeks.map((w) => `${w.from}〜${w.to} ${w.focus}`).join("\n"));
  const w = weekPlan(); if (w) lines.push(`\n【已有本周规划】\n` + w.days.map((x) => `${x.d} ${x.focus}（计划 ${x.mins} 分钟${x.d < today() ? `，实际 ${minsAt(x.d)} 分钟` : ""}）：${x.items.map((it) => `${it.point && autoDone(it, x.d) ? "[已完成]" : ""}${it.text}`).join("；")}`).join("\n"));
  const dp = dayPlan(); if (dp) lines.push(`\n【今天已有的规划和完成情况】\n` + dp.tasks.map((t) => `${taskDone(t) ? "[已完成]" : "[未完成]"} ${t.text}`).join("\n"));
  if (A.changes?.length) lines.push(`\n【以前的调整记录】\n` + A.changes.slice(-10).map((c) => `${c.d}：${c.note}`).join("\n"));
  return lines.join("\n");
}

// ----- 进度偏离：这周到昨天为止，计划的事做了多少、时间学了多少 -----
function driftInfo() {
  const w = weekPlan(); if (!w) return null;
  const past = w.days.filter((x) => x.d < today()); if (!past.length) return null;
  const items = past.flatMap((x) => x.items.filter((it) => it.point && ["learn", "review", "cards"].includes(it.kind)).map((it) => autoDone(it, x.d) || (it.kind === "learn" && isStudied(statusOf(it.point)))));
  const done = items.filter(Boolean).length, plan = past.reduce((n, x) => n + x.mins, 0), real = past.reduce((n, x) => n + minsAt(x.d), 0);
  const ahead = w.days.filter((x) => x.d > today()).flatMap((x) => x.items).filter((it) => it.kind === "learn" && it.point && isStudied(statusOf(it.point))).length;
  if ((items.length >= 2 && done / items.length < 0.5) || (plan >= 60 && real < plan * 0.5))
    return { kind: "behind", text: `这周到昨天：计划的课 ${done}/${items.length} 项完成，时间 ${real}/${plan} 分钟`, ask: `这周进度落后了（计划的课 ${done}/${items.length} 项完成，计划 ${plan} 分钟、实际只学了 ${real} 分钟），请按实际情况调整。` };
  if (ahead >= 2) return { kind: "ahead", text: `进度比计划快：后面几天的 ${ahead} 节课已经学过了`, ask: `这周进度比计划快（后面几天的 ${ahead} 节已经学过），请往后多排一些。` };
  return null;
}

// ----- 图表 -----
const kindBar = (tasks) => { const tot = tasks.reduce((n, t) => n + (t.mins || 0), 0) || 1;
  return `<div class="aip-tbar">${tasks.map((t) => `<i class="k-${t.kind} ${taskDone(t) ? "done" : ""}" style="flex:${t.mins || 5}" title="${esc(t.text)}（${t.mins} 分钟）"></i>`).join("")}</div>`; };
const kindLegend = (tasks) => `<div class="aip-legend small">${[...new Set(tasks.map((t) => t.kind))].map((k) => `<span><i class="k-${k}"></i>${AI_KIND[k]} ${tasks.filter((t) => t.kind === k).reduce((n, t) => n + t.mins, 0)} 分</span>`).join("")}</div>`;
const tipsHtml = (x) => { const t = tipsOf(x); return t.length ? `<ul class="aip-tips">${t.map((y) => `<li>${esc(y)}</li>`).join("")}</ul>` : ""; };
const bookTags = (ids) => (ids || []).map((b) => `<span class="aip-bk bk-${b}">${esc(BOOK_BY_ID[b].title)}</span>`).join("");

function dayView(dp) {
  const doneMin = dp.tasks.filter(taskDone).reduce((n, t) => n + t.mins, 0), all = dp.tasks.reduce((n, t) => n + t.mins, 0);
  return `<div class="aip-sum"><b>${doneMin}</b> / ${all} 分钟 · ${dp.tasks.filter(taskDone).length}/${dp.tasks.length} 项 <span class="muted small">· 今天实际学了 ${minsAt(today())} 分钟</span></div>
    ${kindBar(dp.tasks)}${kindLegend(dp.tasks)}
    <div class="plan">${dp.tasks.map((t, i) => { const h = aiPlanHref(t), done = taskDone(t), auto = !t.done && autoDone(t);
      return `<div class="plan-row ${done ? "done" : ""}"><button class="plan-ck aip-ck" data-aip="${i}" ${auto ? `disabled title="看学习记录已经完成了"` : `title="点一下打勾 / 取消"`}></button>
      <i class="aip-kd k-${t.kind}"></i><div style="flex:1;min-width:0"><div>${esc(t.text)}</div><div class="small muted">${AI_KIND[t.kind]}${t.mins ? ` · ${t.mins} 分钟` : ""}${auto ? " · 已自动完成" : taskSub(t)}</div></div>${h && !done ? `<a class="btn sm" href="${h}">去做</a>` : ""}</div>`; }).join("")}</div>
    ${tipsHtml(dp)}`;
}
function weekView(wp) {
  const max = Math.max(1, ...wp.days.map((x) => Math.max(x.mins, x.d <= today() ? minsAt(x.d) : 0)));
  return `<div class="aip-week">${wp.days.map((x) => { const real = x.d <= today() ? minsAt(x.d) : null;
    return `<div class="aip-wd ${x.d === today() ? "on" : x.d < today() ? "past" : ""}">
      <div class="aip-wd-h"><b>${x.d === today() ? "今天" : md3(x.d)}</b><span class="muted">周${wkOf(x.d)}</span></div>
      <div class="aip-mb" title="计划 ${x.mins} 分钟${real !== null ? `，实际 ${real} 分钟` : ""}"><i class="plan" style="width:${(x.mins / max) * 100}%"></i>${real !== null ? `<i class="real" style="width:${(real / max) * 100}%"></i>` : ""}</div>
      <div class="aip-mn small muted">${real !== null ? `${real} / ` : ""}${x.mins} 分</div>
      <div class="aip-wd-f">${esc(x.focus)}</div>
      ${x.items.map((it) => { const ok = it.point && (autoDone(it, x.d) || (it.kind === "learn" && isStudied(statusOf(it.point)))); const h = aiPlanHref(it);
        return `<${h ? `a href="${h}"` : "div"} class="aip-it k-${it.kind} ${ok ? "ok" : ""}" title="${AI_KIND[it.kind]}">${ok ? "✓ " : ""}${esc(it.text)}</${h ? "a" : "div"}>`; }).join("")}</div>`; }).join("")}</div>
    <div class="aip-legend small"><span><i class="mb-plan"></i>计划时间</span><span><i class="mb-real"></i>实际学的</span>${Object.entries(AI_KIND).filter(([k]) => wp.days.some((x) => x.items.some((it) => it.kind === k))).map(([k, v]) => `<span><i class="k-${k}"></i>${v}</span>`).join("")}</div>
    ${tipsHtml(wp)}`;
}
function monthView(m) {
  const span = Math.max(1, daysBetween(m.from, m.to) + 1);
  return `<div class="aip-sub small muted">${md3(m.from)} 〜 ${md3(m.to)}</div>
    <div class="aip-targets">${m.targets.map((t) => { const n = t.points.length, d = t.points.filter((id) => isStudied(statusOf(id))).length;
      return `<div class="aip-tg"><div class="aip-tg-t">${esc(t.text)}</div>${n ? `<div class="aip-tg-b"><i style="width:${(d / n) * 100}%"></i></div><span class="aip-tg-v">${d}/${n} 节</span>` : `<span class="aip-tg-v muted">—</span>`}</div>`; }).join("")}</div>
    <div class="aip-weeks">${m.weeks.map((w) => { const on = w.from <= today() && today() <= w.to;
      return `<div class="aip-wk ${on ? "on" : w.to < today() ? "past" : ""}" style="flex:${daysBetween(w.from, w.to) + 1}"><div class="small muted">${md3(w.from)}–${md3(w.to)}</div><div>${esc(w.focus)}</div></div>`; }).join("")}</div>
    ${tipsHtml(m)}`;
}
let aipPhase = null;
function masterView(mp, pending) {
  const t0 = [today(), ...mp.phases.map((x) => x.from)].sort()[0], t1 = [EXAM_DATE, ...mp.phases.map((x) => x.to)].sort().at(-1);
  const span = Math.max(1, daysBetween(t0, t1));
  const X = (d) => Math.max(0, Math.min(100, (daysBetween(t0, d) / span) * 100));
  const ticks = []; for (let d = new Date(t0.slice(0, 7) + "-01"); d.toLocaleDateString("sv-SE") <= t1; d.setMonth(d.getMonth() + 1)) { const s = d.toLocaleDateString("sv-SE"); if (s >= t0) ticks.push(s); }
  const curI = mp.phases.findIndex((x) => x.from <= today() && today() <= x.to);
  const sel = mp.phases[aipPhase ?? (curI >= 0 ? curI : 0)] || mp.phases[0];
  return `${pending ? `<div class="aip-pend-tag">AI 建议的新版本（还没采用）</div>` : ""}
    <div class="gantt">
      <div class="g-axis">${ticks.map((d) => `<span style="left:${X(d)}%">${+d.slice(5, 7)}月</span>`).join("")}</div>
      <div class="g-ms">${(mp.milestones || []).map((m) => `<i style="left:${X(m.d)}%" title="${md3(m.d)} ${esc(m.text)}"></i>`).join("")}</div>
      ${mp.phases.map((x, i) => { const l = X(x.from), w = Math.max(2, X(x.to) - X(x.from)), narrow = w < 22; // 条太窄就把名字写在旁边
        return `<div class="g-row"><div class="g-bar ${x.books?.[0] ? `bk-${x.books[0]}` : ""} ${x === sel ? "sel" : ""} ${x.to < today() ? "past" : ""}" data-phase="${i}"
        style="left:${l}%;width:${w}%" title="${md3(x.from)}〜${md3(x.to)} ${esc(x.title)}">${narrow ? "" : `<span>${esc(x.title)}</span>`}</div>
        ${narrow ? `<span class="g-lbl" data-phase="${i}" style="${l + w > 70 ? `right:${100 - l + 1}%` : `left:${l + w + 1}%`}">${esc(x.title)}</span>` : ""}</div>`; }).join("")}
      <div class="g-now" style="left:${X(today())}%"><span>今天</span></div>
      <div class="g-exam" style="left:${X(EXAM_DATE)}%"><span>考试</span></div>
    </div>
    ${(mp.milestones || []).length ? `<div class="aip-ms small">${mp.milestones.map((m) => `<span class="${m.d < today() ? "past" : ""}">◆ ${md3(m.d)} ${esc(m.text)}</span>`).join("")}</div>` : ""}
    ${sel ? `<div class="aip-ph-card"><div class="row"><b>${esc(sel.title)}</b>${bookTags(sel.books)}<span class="spacer"></span><span class="small muted">${md3(sel.from)} 〜 ${md3(sel.to)}</span></div>
      <div class="aip-ph-m small"><span>平日 <b>${sel.mins || "—"}</b> 分钟/天</span><span>周末 <b>${sel.minsWeekend || "—"}</b> 分钟/天</span></div>
      <ul class="aip-goals">${sel.goals.map((g) => `<li>${esc(g)}</li>`).join("")}</ul></div>` : ""}
    ${mp.habits?.length ? `<div class="aip-habits small"><b>每天的习惯</b>${mp.habits.map((h) => `<span>✓ ${esc(h)}</span>`).join("")}</div>` : ""}
    ${tipsHtml(mp)}`;
}

let aipTab = null, aipBusy = "";
function aiPlanHtml() {
  const A = aiPlan(), canGen = ENV.aiMode === "local";
  aipTab ||= "day";
  const P0 = { day: dayPlan(), week: weekPlan(), month: monthPlan(), master: A.master };
  const dp = P0.day, nDone = dp ? dp.tasks.filter(taskDone).length : 0;
  const tabs = `<div class="seg aip-tabs">${AIP_TABS.map(([k, v]) => `<button data-aipt="${k}" class="${aipTab === k ? "on" : ""}">${v}${k === "day" && dp ? ` ${nDone}/${dp.tasks.length}` : ""}${!P0[k] ? ` <span class="muted">·未做</span>` : ""}</button>`).join("")}</div>`;
  const empty = {
    day: canGen ? `今天还没规划。${A.master ? "" : "建议先做「总规划」，之后每天、每周、每月都会照着它排。"}` : "今天还没规划。到电脑上打开首页就会生成。",
    week: canGen ? "还没有本周规划。" : "还没有本周规划（在电脑上生成）。",
    month: canGen ? "还没有本月规划。" : "还没有本月规划（在电脑上生成）。",
    master: canGen ? "还没有总规划。AI 会看四个科目（含还没导入的）、你现在的进度和速度，排出到考试的阶段时间轴。可以先在下面说说你的情况，例如：平日每天 1.5 小时、周末 4 小时。" : "还没有总规划（在电脑上生成）。",
  }[aipTab];
  const pm = A.pendingMaster;
  const body = aipBusy ? `<div class="empty small">AI 正在读你的学习记录和课程清单，${aipBusy}…</div>`
    : aipTab === "master" && pm ? masterView(pm.plan, true)
    : P0[aipTab] ? { day: dayView, week: weekView, month: monthView, master: masterView }[aipTab](P0[aipTab]) : `<div class="empty small">${empty}</div>`;
  const drift = driftInfo();
  const anyPlan = A.master || P0.month || P0.week || dp;
  return `<div class="card aip"><div class="row aip-head"><h2 style="margin:0">学习规划</h2>${tabs}</div>
    ${pm ? `<div class="aip-banner"><span>📝 AI 建议改总规划：${esc(pm.note)}</span><span class="spacer"></span>${aipTab !== "master" ? `<button class="btn sm" data-aipt="master">看看</button>` : ""}<button class="btn sm primary" id="pmYes">采用</button><button class="btn sm" id="pmNo">不改</button></div>` : ""}
    ${drift ? `<div class="aip-banner ${drift.kind}"><span>${drift.kind === "behind" ? "📉" : "🚀"} ${esc(drift.text)}</span><span class="spacer"></span>${canGen ? `<button class="btn sm" id="driftGo" data-ask="${esc(drift.ask)}">让 AI 调整</button>` : ""}</div>` : ""}
    <div id="aipBody">${body}</div>
    ${canGen ? `<div class="aip-in"><textarea id="aipWish" rows="1" placeholder="${anyPlan ? "有新情况？跟 AI 说一声" : "每天能学多久？（可不填）"}"></textarea>
      <div class="aip-btns">${anyPlan ? `<button class="btn primary" id="aipAdj" ${aipBusy ? "disabled" : ""} title="AI 判断影响到哪几层（今天 / 本周 / 本月 / 总规划），只改需要改的">调整规划</button>` : ""}
      <button class="btn ${anyPlan ? "" : "primary"}" id="aipGo" ${aipBusy ? "disabled" : ""}>${P0[aipTab] ? "重做" : "生成"}${AIP_NAME[aipTab]}</button></div></div>` : ""}
    ${A.changes?.length ? `<details class="aip-log small"><summary class="muted">调整记录（${A.changes.length}）</summary>${A.changes.slice().reverse().map((c) => `<div><span class="muted">${md3(c.d)}</span> ${esc(c.note)}${c.levels?.length ? ` <span class="muted">· 改了${c.levels.map((l) => AIP_NAME[l]).join("、")}</span>` : ""}</div>`).join("")}</details>` : ""}
  </div>`;
}
const BUSY = { master: "排到考试的总规划（要半分钟左右）", month: "排本月", week: "排本周", day: "排今天", adjust: "判断这个情况要改哪几层" };
async function askPlan(scope, wish) {
  const context = await planContext();
  const res = await fetch(`${ENV.aiBase}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "plan", scope, context, wish }) });
  const text = await res.text();
  if (text.includes("⚠️") && !text.includes("{")) throw new Error(text.slice(text.indexOf("⚠️")));
  try { return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch { throw new Error(text.includes("⚠️") ? text.slice(text.indexOf("⚠️")) : "AI 返回的格式不对，再试一次"); }
}
function putLevel(k, j, wish) {
  const A = aiPlan(), t = Date.now(), v = { ...NORM[k](j), wish, t };
  if (k === "day") { // 重新调整时，已完成的任务保留在前面
    const kept = dayPlan()?.tasks.filter(taskDone).map((x) => ({ ...x, done: true })) || [];
    v.tasks = [...kept, ...v.tasks.filter((x) => !kept.some((y) => y.text === x.text))];
  }
  A[k] = v;
}
async function runAiPlan(scope, wish = "") {
  aipBusy = BUSY[scope]; aipTab = scope === "adjust" ? aipTab : scope; rerenderPlan();
  let err = "";
  try {
    const j = await askPlan(scope, wish), A = aiPlan();
    if (scope === "adjust") {
      const levels = ["day", "week", "month", "master"].filter((k) => j[k] && typeof j[k] === "object");
      if (!levels.length) throw new Error("AI 觉得不需要改规划：" + str(j.note));
      for (const k of levels.filter((k) => k !== "master")) putLevel(k, j[k], wish);
      if (levels.includes("master")) A.pendingMaster = { plan: { ...NORM.master(j.master), wish, t: Date.now() }, note: str(j.note), t: Date.now() };
      (A.changes ||= []).push({ t: Date.now(), d: today(), text: wish, note: str(j.note) || "调整规划", levels });
      aipTab = levels.find((k) => k !== "master") || "master";
    } else {
      putLevel(scope, j, wish);
      if (scope === "master") delete A.pendingMaster;
    }
    save();
  } catch (e) { err = e.message; }
  aipBusy = "";
  if (location.hash.replace(/^#\/?/, "") === "") viewHome(); // 顶部的今日任务圆环也要跟着变
  if (err && $("#aipBody")) $("#aipBody").insertAdjacentHTML("afterbegin", `<div class="empty small bad">规划失败：${esc(err)}</div>`);
  return !err;
}
function rerenderPlan() { const w = $("#aipWrap"); if (w) w.innerHTML = aiPlanHtml(); }
function bindPlan() {
  const wrap = $("#aipWrap");
  wrap.onclick = (e) => {
    const tb = e.target.closest("[data-aipt]"); if (tb) { aipTab = tb.dataset.aipt; aipPhase = null; return rerenderPlan(); }
    const ph = e.target.closest("[data-phase]"); if (ph) { aipPhase = +ph.dataset.phase; return rerenderPlan(); }
    const ck = e.target.closest("[data-aip]"); if (ck && !ck.disabled) { const t = dayPlan().tasks[ck.dataset.aip]; t.done = !t.done; aiPlan().day.t = Date.now(); save(); return viewHome(); }
    if (aipBusy) return;
    const wish = () => $("#aipWish")?.value.trim() || "";
    if (e.target.closest("#aipGo")) return runAiPlan(aipTab, wish());
    if (e.target.closest("#aipAdj")) { if (!wish()) { $("#aipWish").focus(); $("#aipWish").placeholder = "先说说是什么新情况"; return; } return runAiPlan("adjust", wish()); }
    const dg = e.target.closest("#driftGo"); if (dg) return runAiPlan("adjust", dg.dataset.ask + (wish() ? "\n" + wish() : ""));
    const A = aiPlan();
    if (e.target.closest("#pmYes")) { A.master = A.pendingMaster.plan; A.master.t = Date.now(); delete A.pendingMaster; save(); return rerenderPlan(); }
    if (e.target.closest("#pmNo")) { delete A.pendingMaster; (A.changes ||= []).push({ t: Date.now(), d: today(), text: "", note: "没有采用总规划的修改建议", levels: [] }); save(); return rerenderPlan(); }
  };
}
// 电脑上：有总规划后，每天第一次打开首页自动补齐缺的层（本月 → 本周 → 今天），每天只自动一次
async function autoPlan() {
  for (const k of ["month", "week", "day"]) {
    if ({ month: monthPlan, week: weekPlan, day: dayPlan }[k]()) continue;
    if (!(await runAiPlan(k)) || location.hash.replace(/^#\/?/, "") !== "") return;
  }
}
let aipAutoTried = "";
function viewHome() {
  const left = daysBetween(today(), EXAM_DATE);
  const next = POINTS.find((p) => statusOf(p.id) === "learning") || POINTS.find((p) => statusOf(p.id) === "new");
  const studied = POINTS.filter((p) => isStudied(statusOf(p.id))).length;
  const kt = kkTotals(), ktd = kkToday();
  const td = dayData(today());
  const dp = dayPlan(), nDone = dp ? dp.tasks.filter(taskDone).length : 0, nAll = dp?.tasks.length || 0;
  const due = dueList().length, wrong = dueWrongKeys().length;
  const lm = lastMock(), mockAgo = lm ? Math.floor((Date.now() / 1000 - lm.t) / 86400) : null;

  let streak = 0; for (let i = S.days[today()] ? 0 : 1; S.days[addDays(-i)]; i++) streak++; // 今天还没学也不算断
  const rest = nAll - nDone, C = 2 * Math.PI * 42;
  const FIRE = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c1 3.5-1.5 5-1.5 7.5 0 1.4 1 2.5 2.3 2.5 1.6 0 2.4-1.3 2.2-3.2C17.6 10.6 19 13 19 15.5 19 19.1 15.9 22 12 22s-7-2.9-7-6.5C5 10 10.5 8 12 2z"/></svg>`;
  const nb = next ? BOOK_BY_ID[next.book] : null;
  const np = next ? P(next.id) : null;
  $("#app").innerHTML = `
  <div class="hero">
    <div class="hero-today">
      <div class="ring ${dp && !rest ? "full" : ""}"><svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="42" fill="none" stroke-width="11"/>
        <circle class="fg" cx="50" cy="50" r="42" fill="none" stroke-width="11" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - (nAll ? nDone / nAll : 0))}"/></svg>
        <div class="ring-t">${dp ? `${nDone}/${nAll}` : "—"}<small>今日任务</small></div></div>
      <div style="min-width:0">
        <div class="hero-msg">${!dp ? "今天还没规划" : rest ? `今天还差 ${rest} 项，加油` : "今天的任务全部完成！"}</div>
        <div class="chips">
          <span class="chip fire">${FIRE}连续 <b>${streak}</b> 天</span>
          <span class="chip">距考试 <b>${left}</b> 天</span>
          <span class="chip">今天学了 <b>${td.secs ? Math.max(1, Math.round(td.secs / 60)) : 0}</b> 分钟</span>
          <span class="chip">已学 <b>${studied}</b> / ${POINTS.length} 节</span>
          ${kt.n ? `<span class="chip">过去问 <b>${Math.round((kt.ok / kt.n) * 100)}%</b></span>` : ""}
        </div>
        <div class="chips due-chips">
          <a class="chip ${due ? "warn" : ""}" href="#/review">复习到期 <b>${due}</b> 节</a>
          <a class="chip ${wrong ? "warn" : ""}" href="#/kk/wrong">错题到期 <b>${wrong}</b> 个</a>
          <a class="chip" href="#/kk">今天做题 <b>${ktd.ox + ktd.q}</b></a>
          <a class="chip" href="#/kk">模考 ${lm ? `${mockAgo === 0 ? "今天" : `${mockAgo} 天前`}` : "还没做过"}</a>
        </div>
      </div>
    </div>
    ${next ? `<a class="hero-go" href="#/p/${next.id}"><span class="k">${statusOf(next.id) === "learning" ? "接着学" : "下一节"} · ${esc(nb.title)} 第${next.course}コース</span>
      <span class="t">${ja(next.title)}</span><span class="s">${statusOf(next.id) === "learning" ? `① 听懂 ${step1(np) ? "✓" : Math.round(Math.max(cover(np, "a"), cover(np, "v")) * 100) + "%"} · ② 讲义 ${step2(np) ? "✓" : "未完成"}` : ja(next.courseTitle)}</span><span class="arrow">→</span></a>`
      : `<div class="hero-go"><span class="t">已导入的部分全部学过了！</span><span class="s">等新科目导入后继续</span></div>`}
  </div>
  <div class="home-main">
    <div id="aipWrap">${aiPlanHtml()}</div>
    <div class="card">
      <div class="row"><h2 style="margin:0">今天学了什么</h2><span class="spacer"></span><a class="small" href="#/stats">看每天的记录 →</a></div>
      <div id="todayLog" style="margin-top:8px">${dayHtml(today())}</div>
    </div>
  </div>
  <h2 class="sec-h">四科进度 <a class="muted small" href="#/stats">详细统计 →</a></h2>
  ${stLegend()}
  <div class="sb-grid">${BOOKS.map((b) => { const x = bookStat(b);
    return `<a class="sb-card bk-${b.id} ${x.total ? "" : "off"}" href="#/toc/${b.id}">
      <div class="row"><b class="sb-t">${esc(b.title)}</b><span class="spacer"></span><span class="small sb-q">${b.examQ} 题</span></div>
      ${x.total ? `<div class="sb-big">${Math.round(((x.m + x.d) / x.total) * 100)}<small>%</small></div>
        ${stBar(x)}
        <div class="small sb-sub">学过 ${x.d + x.m}（已掌握 ${x.m}）· 学习中 ${x.l} · 共 ${x.total} 节</div>`
      : `<div class="sb-empty">教材待导入</div><div class="small sb-sub">${esc(b.qNo)}</div>`}</a>`; }).join("")}</div>
  ${stRules()}`;
  bindPlan();
  if (ENV.aiMode === "local" && aiPlan().master && !aipBusy && aipAutoTried !== today()) { aipAutoTried = today(); autoPlan(); }
}
// 四档状态：进度条、图例、判定规则（首页、目录、统计共用）
const stBar = (x) => `<div class="sb-bar st4"><i class="m" style="width:${(x.m / x.total) * 100}%"></i><i class="d" style="width:${(x.d / x.total) * 100}%"></i><i class="l" style="width:${(x.l / x.total) * 100}%"></i></div>`;
const stLegend = () => `<div class="legend st-legend small"><span><i class="st mastered"></i>已掌握</span><span><i class="st learned"></i>学过</span><span><i class="st learning"></i>学习中</span><span><i class="st"></i>未学</span></div>`;
const stRules = () => `<details class="card st-rules small"><summary><b>状态怎么判定</b>（不是点开就算）</summary>
  <ul>
    <li><b>学习中</b>：朗读或讲解视频真的播放过（至少完整听过一句）。</li>
    <li><b>学过</b>：① 听懂——朗读或讲解视频有 ${STEP1 * 100}% 的句子完整播过（拖进度条跳过的不算）；② 讲义——中文讲义读到最后、累计 ${READ_MIN} 秒以上。两步都完成自动变成「学过」，第二天开始按 1、3、7、14、30、60 天复习。以前学过但没有播放记录的节，可以在讲义页右上角手动标「学过」。</li>
    <li><b>已掌握</b>：复习时连续 2 次「记得」，并且这一节闪卡 + 真题正确率 ≥ 70%（至少做 5 次）。由系统判定，不能手动标；复习点「忘了」或相关真题做错会退回。</li>
  </ul></details>`;

// ---------------- 目录（四科） ----------------
function viewToc(bookId) {
  const b = BOOK_BY_ID[bookId] || BOOKS[0];
  const tabs = `<div class="book-tabs">${BOOKS.map((x) => { const st = bookStat(x);
    return `<a class="book-tab bk-${x.id} ${x.id === b.id ? "on" : ""} ${st.total ? "" : "off"}" href="#/toc/${x.id}"><b>${esc(x.title)}</b>
      <span class="small">${st.total ? `${st.m}/${st.total} 已掌握` : "待导入"} · ${x.examQ} 题</span></a>`; }).join("")}</div>`;
  if (!b.courses.length) {
    $("#app").innerHTML = `<h1>目录</h1>${tabs}<div class="card"><h2>${esc(b.title)}（${esc(b.zh)}）</h2>
      <p style="margin:0">这一科的教材内容（朗读、原文、讲义、闪卡）还没导入。</p>
      <p class="small muted" style="margin:8px 0 0">本试 ${b.examQ} 题（${esc(b.qNo)}）${b.note ? ` · ${esc(b.note)}` : ""}。导入后会和権利関係一样，按コース › ポイント 排列。</p></div>`;
    return;
  }
  const st = bookStat(b);
  const nowCourse = (POINTS.find((p) => p.book === b.id && statusOf(p.id) === "learning") || POINTS.find((p) => p.book === b.id && statusOf(p.id) === "new"))?.course;
  const studiedN = st.m + st.d;
  const SC = 2 * Math.PI * 16, nExamsHint = 8;
  $("#app").innerHTML = `<h1>目录</h1>${tabs}
  <div class="toc-head bk-${b.id}"><div class="sb-big">${Math.round((studiedN / st.total) * 100)}<small>%</small></div>
    <div style="flex:1;min-width:180px"><b>${esc(b.title)}</b>（${esc(b.zh)}）${b.volume ? ` · ${b.volume}` : ""}<div class="small">${b.courses.length} 个コース · ${st.total} 个ポイント · 学过 ${studiedN}（已掌握 ${st.m}）· 本试 ${b.examQ} 题（${esc(b.qNo)}）</div>
    ${stBar(st)}</div></div>
  <details class="toc-help" open><summary>怎么看这一页</summary>
    <div class="toc-help-grid">
      <div><b>第1コース … p.1 · 学过 0/6</b><br>p.1 = 这门コース从教材第 1 页开始；0/6 = 这门コース 6 个ポイント里学过 0 个（①听懂 ②讲义 都完成）。</div>
      <div><b>左边的小圆点</b><br><i class="st mastered"></i> 已掌握　<i class="st learned"></i> 学过　<i class="st learning"></i> 学习中　<i class="st"></i> 还没学；<span class="due-tag">复习</span> = 今天到了复习的日子。</div>
      <div><b>重要度</b><br><span class="imp A">A</span> 最重要，必考　<span class="imp B">B</span> 重要　<span class="imp C">C</span> 一般，有余力再看。教材コースマップ上印了的固定不变；没印的在讲义页自己标。上面「按重要度看」可以只看某一类。</div>
      <div><b>出题场数（近 R2〜R7 共 ${nExamsHint} 场考试）</b><br><span class="freq hot">7/8场</span> = 8 场考试里有 7 场考到这个ポイント。红色 = 高频（6 场以上），橙色 = 常考（4〜5 场），灰色 = 偶尔考。</div>
    </div></details>
  <div class="impf-bar"><span class="small muted">按重要度看</span><div class="seg" id="tocImpF">${IMPF.map(([k, v]) => `<button data-f="${k}">${v}</button>`).join("")}</div><span class="small muted" id="tocImpN"></span></div>
  <div class="route bk-${b.id}">
  ${b.courses.map((c) => {
    const pts = POINTS.filter((p) => p.book === b.id && p.course === c.n);
    const done = pts.filter((p) => isStudied(statusOf(p.id))).length;
    const cls = done === pts.length ? "done" : c.n === nowCourse ? "now" : "";
    return `<div class="course ${cls}">
      <div class="stop"><svg viewBox="0 0 37 37"><circle class="bg" cx="18.5" cy="18.5" r="16" stroke-width="2"/>${done && done < pts.length ? `<circle class="fg" cx="18.5" cy="18.5" r="16" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${SC}" stroke-dashoffset="${SC * (1 - done / pts.length)}"/>` : ""}</svg><span>${done === pts.length ? "✓" : c.n}</span></div>
      <div class="course-h"><b>第${c.n}コース ${ja(c.title)}</b>${cls === "now" ? `<span class="now-tag">学到这里</span>` : ""}<span class="muted small" title="教材第 ${c.p} 页起；${pts.length} 个ポイント里学过 ${done} 个">教材 p.${c.p} · 学过 ${done}/${pts.length}</span><a class="course-map small" href="#/map/${b.id}/${c.n}" title="这门コース的导图 / 大纲">导图</a></div>
      <div class="plist">${pts.map((pt) => {
        const imp = impOf(pt), r = S.points[pt.id]?.review;
        return `<a class="pitem" href="#/p/${pt.id}" data-pid="${pt.id}" data-imp="${imp || ""}"><i class="st ${statusOf(pt.id)}"></i>
          <span class="t">${"❶❷❸❹❺❻❼❽"[pt.n - 1]} ${ja(pt.title)}</span>
          ${r && r.due <= today() ? `<span class="due-tag">复习</span>` : ""}
          ${imp ? `<span class="imp ${imp}" title="${pt.imp ? "教材" : "自己标的"}重要度 ${imp}（A 最重要 → C 一般）">${imp}</span>` : ""}</a>`;
      }).join("")}</div></div>`;
  }).join("")}</div>`;
  const applyF = (f) => {
    document.querySelectorAll("#tocImpF [data-f]").forEach((x) => x.classList.toggle("on", x.dataset.f === f));
    let n = 0;
    document.querySelectorAll(".route .course").forEach((c) => {
      let any = false;
      c.querySelectorAll(".pitem").forEach((a) => { const ok = impMatch(a.dataset.imp, f); a.hidden = !ok; if (ok) { any = true; n++; } });
      c.hidden = !any;
    });
    $("#tocImpN").textContent = f === "all" ? "" : `${n} 个ポイント`;
    const empty = $(".route .impf-empty");
    if (!n && !empty) $(".route").insertAdjacentHTML("beforeend", `<div class="empty impf-empty">没有${f === "none" ? "未标重要度" : ` ${f} 类`}的ポイント。</div>`);
    else if (n && empty) empty.remove();
  };
  applyF(getImpF());
  $("#tocImpF").onclick = (e) => { const b = e.target.closest("[data-f]"); if (b) { setImpF(b.dataset.f); applyF(b.dataset.f); } };
  pointInfo().then(({ m, nExams }) => {
    document.querySelectorAll(".pitem[data-pid]").forEach((a) => {
      const h = heat(m.get(a.dataset.pid), nExams);
      if (h && h.cls) a.querySelector(".t").insertAdjacentHTML("afterend", `<span class="freq ${h.cls}" title="${h.tip}">${h.label}</span>`);
    });
  }).catch(() => {});
}

// ---------------- 知识点页 ----------------
let cur = null; // { id, segments, streaming }

function renderImp(pt, editing = false, pick = null) {
  const box = $("#impBox"); if (!box) return;
  const mine = S.points[pt.id]?.imp;
  if (pt.imp) { box.innerHTML = `<span class="imp-tag imp ${pt.imp}" title="教材コースマップ上印的重要度，不能改">重要度 ${pt.imp} · 教材</span>`; return; }
  if (mine && !editing) {
    box.innerHTML = `<span class="imp-tag imp ${mine}" title="自己标的重要度（A 最重要 → C 一般）">重要度 ${mine}</span><button class="btn sm imp-edit" id="impEdit">修改</button>`;
    $("#impEdit").onclick = () => renderImp(pt, true, mine);
    return;
  }
  box.innerHTML = `<span class="small muted">重要度</span>
    <div class="seg" id="impSeg">${["A", "B", "C"].map((x) => `<button data-imp="${x}" class="${pick === x ? "on learning" : ""}">${x}</button>`).join("")}</div>
    <button class="btn sm primary" id="impOk" ${pick ? "" : "disabled"}>确定</button>${mine ? `<button class="btn sm" id="impCancel">取消</button>` : ""}`;
  $("#impSeg").onclick = (e) => { const b = e.target.closest("[data-imp]"); if (b) renderImp(pt, true, b.dataset.imp); };
  $("#impOk").onclick = () => { if (!pick) return; P(pt.id).imp = pick; save(); renderImp(pt); };
  if ($("#impCancel")) $("#impCancel").onclick = () => renderImp(pt);
}

// 讲义页顶部：这一节两步的完成情况 + 状态（未学 / 学习中 / 学过 / 已掌握）
function renderStepBox(id) {
  const p = P(id), st = p.status || "new";
  const a = cover(p, "a"), v = cover(p, "v"), s1 = step1(p), s2 = step2(p), acc = accOf(p);
  const pc = (x) => Math.round(x * 100) + "%";
  const t1 = `① 听懂：朗读 ${pc(a)}${p.prog?.vn ? ` · 视频 ${pc(v)}` : ""}（任一达到 ${STEP1 * 100}% 算完成；拖进度条跳过的不算）`;
  const t2 = `② 讲义：${p.prog?.end ? "已读到最后" : "还没读到最后"} · 读了 ${Math.round((p.prog?.rd || 0) / 6) / 10} 分钟（要读到最后且 ≥ ${READ_MIN} 秒）`;
  const left = masteryLeft(p);
  $("#stepBox").innerHTML = `<span class="step ${s1 ? "ok" : ""}" title="${esc(t1)}">① 听懂 ${s1 ? "✓" : pc(Math.max(a, v))}</span><span class="step ${s2 ? "ok" : ""}" title="${esc(t2)}">② 讲义 ${s2 ? "✓" : p.prog?.end ? "…" : "—"}</span>`;
  $("#stSeg").innerHTML = ["new", "learning", "learned", "mastered"].map((k) => `<button data-st="${k}" class="${st === k ? "on " + k : ""} ${k === "mastered" && st !== k ? "auto" : ""}"
    title="${k === "mastered" ? (st === k ? "已掌握" : `由系统判定：${esc(left.join("；") || "已达到条件")}${acc.n ? `（闪卡/真题 ${acc.ok}/${acc.n}）` : ""}`) : k === "learned" ? "①② 两步完成后自动变成学过；以前学过的可以手动标" : ""}">${ST_LABEL[k]}</button>`).join("");
}
async function viewPoint(id, opts = {}) {
  const pt = POINT_BY_ID[id];
  if (!pt) return viewToc();
  const p = P(id);
  const idx = POINTS.indexOf(pt);
  const prev = POINTS[idx - 1], next = POINTS[idx + 1];
  const isDue = p.review && p.review.due <= today();
  cur = { id, segments: [], streaming: false, gen: null };

  $("#app").innerHTML = `
  <div class="crumbs row"><span><a href="#/toc/${pt.book}">${pt.bookTitle}</a> › 第${pt.course}コース ${ja(pt.courseTitle)} › 教材 ${pt.volume} p.${pt.page}</span><span class="spacer"></span>
    <span class="pager-top">${prev ? `<a href="#/p/${prev.id}" title="${esc(prev.title)}">← 上一节</a>` : ""}${next ? `<a href="#/p/${next.id}" title="${esc(next.title)}">下一节 →</a>` : ""}</span></div>
  <div class="phead">
    <div class="spacer"><h1>第${pt.n}ポイント　${ja(pt.title)}</h1></div>
    <div class="row">
      <span id="impBox" class="imp-box"></span><span id="lecStress"></span>
      <span id="stepBox" class="step-box"></span>
      <div class="seg" id="stSeg"></div>
    </div>
  </div>
  ${isDue || opts.review ? `<div class="review-bar"><div class="row"><b>复习这一节</b><span class="small muted">先让 AI 考你几个问题，答完后给自己打分：</span>${ENV.ai ? `<button class="btn sm" id="reviewAsk">让 AI 考我</button>` : ""}<span class="spacer"></span>
    <button class="btn sm" data-rate="forgot">忘了</button><button class="btn sm" data-rate="vague">模糊</button><button class="btn sm primary" data-rate="good">记得</button></div></div>` : ""}
  <div class="lay-bar"><span class="small muted">学习方式</span>
    <div class="seg lay-seg" id="laySeg">${LAYS.map(([k, t]) => `<button data-lay="${k}">${t}</button>`).join("")}</div>
    <span class="small muted" id="layHint"></span></div>
  <div class="study">
    <section class="card study-l">
      <div class="study-h"><div class="seg" id="leftSeg"><button data-left="audio">原文朗读</button><button data-left="lec">讲解视频</button></div>
        <span class="small muted" id="leftHint"></span><div class="left-tools" id="leftToolsA" hidden></div><div class="left-tools" id="leftTools" hidden></div></div>
      <div id="tab-audio" class="study-audio"><div class="empty">加载中…</div></div>
      <div id="tab-lec" class="study-audio" hidden></div>
    </section>
    <div class="study-split" id="studySplit" title="左右拖动：调两栏宽窄（双击恢复）"></div>
    <section class="card study-r">
      <div class="tabs study-tabs">
        <button data-tab="explain">中文讲义</button><button data-tab="map">导图</button><button data-tab="cards">闪卡</button><button data-tab="kk">真题</button><button data-tab="notes">笔记</button><button data-tab="chat">AI 老师</button>
      </div>
      <div class="study-body">
        <div id="tab-explain" hidden><div id="lecNotesBox"></div><div id="explainBox"></div><div id="numBox" class="num-box" hidden></div></div>
        <div id="tab-map" class="tab-map" hidden></div>
        <div id="tab-cards" hidden></div>
        <div id="tab-kk" hidden>
          <div class="row" style="margin-bottom:8px"><b>本节真题</b><span class="spacer"></span>${ENV.ai ? `<button class="btn sm" id="wrongQ">做错了？让 AI 讲</button>` : ""}</div>
          <div id="kkBox"><div class="empty">加载题库…</div></div>
          <details style="margin-top:14px"><summary class="small muted">外部网站（宅建試験ドットコム）</summary>
            ${pt.dojo ? `<p class="small" style="margin:8px 0">本节对应「${pt.dojo.n}. ${esc(pt.dojo.name)}」分野。跳过去后点书签栏的 <b>📌 宅建</b> 直接开始；做完再点一次，一問一答的对错会自动记回来。${dojoSummary(pt)}</p>` : ""}
            <div class="row">
              <button class="btn sm" data-dojo="marubatu">一問一答（○×）↗</button>
              <button class="btn sm" data-dojo="kakomon">过去问（四选一）↗</button>
              <span class="small muted">手动记：</span>
              <span class="tally"><button class="btn sm" data-tally="ok" title="记一次对">对 <b>${p.quiz?.ok || 0}</b></button><button class="btn sm" data-dec="ok" title="点错了，减一">−</button></span>
              <span class="tally"><button class="btn sm" data-tally="ng" title="记一次错">错 <b>${p.quiz?.ng || 0}</b></button><button class="btn sm" data-dec="ng" title="点错了，减一">−</button></span>
            </div>
          </details>
        </div>
        <div id="tab-notes" hidden>
          <div class="tn-h"><b>听课笔记</b><span class="small muted">听原文或看讲解视频时哪里不懂，点左边「✎ 这里记一笔」（或按 <kbd>N</kbd>），笔记就记在那一刻。点笔记前面的时间可以跳回去重听（🎬 是讲解视频里记的）。</span></div>
          <div class="tn-new" id="tnNew" hidden>
            <div class="tn-quote"><span class="tn-t" id="tnT"></span><span lang="ja" id="tnQ"></span></div>
            <textarea id="tnInput" rows="2" placeholder="这里哪里不懂 / 想记什么？（Enter 保存，Shift+Enter 换行，Esc 取消）"></textarea>
            <div class="row"><span class="small muted" id="tnHint"></span><span class="spacer"></span><button class="btn sm" id="tnCancel">取消</button><button class="btn sm primary" id="tnSave">保存</button></div>
          </div>
          <div id="tnList"></div>
          <div class="tn-h tn-h2"><b>整体笔记</b><span class="small muted">用自己的话写这一节的要点。自动保存，AI 回答时会参考（音频笔记也会）。</span></div>
          <textarea id="notes" rows="8" placeholder="用自己的话写下这一节的要点。">${esc(p.notes)}</textarea>
        </div>
        <div id="tab-chat" class="chat" hidden>
          <div class="row chat-top">
            <div class="quick" ${ENV.ai ? "" : "hidden"}>
              <button class="btn sm" data-q="again">换个例子再讲</button>
              <button class="btn sm" data-q="quiz">出 3 道题</button>
              <button class="btn sm" data-q="teach">我讲给你听</button>
              <button class="btn sm" data-q="compare">易混点对比</button>
              <button class="btn sm" data-q="review">复习提问</button>
            </div><span class="spacer"></span><button class="btn sm" id="clearChat">清空</button>
          </div>
          <div class="msgs" id="msgs"></div>
          ${ENV.ai ? `<div class="composer">
            <textarea id="input" rows="2" placeholder="哪里不懂？直接问。（Enter 发送，Shift+Enter 换行）"></textarea>
            <button class="btn primary" id="send">发送</button>
          </div>` : `<div class="no-ai-note">这台设备不连接 AI。上面是在电脑上问过的对话记录；要问 AI，请到电脑上打开这一节。<br>不懂的地方可以先 <a href="#/stuck">记进卡点本</a>。</div>`}
        </div>
      </div>
    </section>
  </div>`;

  // 事件
  $("#stSeg").onclick = (e) => {
    const b = e.target.closest("[data-st]"); if (!b) return;
    if (b.dataset.st === "mastered") { const left = masteryLeft(P(id)); if (left.length) alert("「已掌握」由系统判定，不能手动设。还差：\n· " + left.join("\n· ")); return; }
    if (b.dataset.st === (P(id).status || "new")) return;
    if (b.dataset.st === "new" && !confirm("改成「未学」？这一节的复习安排会清掉（播放和阅读记录保留）。")) return;
    setStatus(id, b.dataset.st); renderStepBox(id);
  };
  renderStepBox(id);
  const stepTimer = setInterval(() => { if (cur?.id !== id || !$("#stepBox")) return clearInterval(stepTimer); renderStepBox(id); }, 3000);
  document.querySelectorAll("[data-rate]").forEach((b) => b.onclick = () => {
    rate(id, b.dataset.rate);
    const nextDue = dueList()[0];
    location.hash = nextDue ? `#/p/${nextDue.id}/review` : "#/review";
  });
  renderImp(pt);
  // 右栏标签：记住上次看的是哪个（问 AI / 复习时直接打开 AI 老师）
  const TABS = ["explain", "map", "cards", "kk", "notes", "chat"];
  const showTab = (t) => {
    document.querySelectorAll(".study-tabs [data-tab]").forEach((x) => x.classList.toggle("on", x.dataset.tab === t));
    TABS.forEach((k) => $("#tab-" + k).hidden = k !== t);
    if (t === "chat") $("#msgs").scrollTop = 1e9;
    if (t === "map") renderPointMap();
  };
  document.querySelectorAll(".study-tabs [data-tab]").forEach((b) => b.onclick = () => {
    showTab(b.dataset.tab);
    try { localStorage.setItem("takken.ptab", b.dataset.tab); } catch {}
  });
  let firstTab = "explain";
  try { firstTab = localStorage.getItem("takken.ptab") || "explain"; } catch {}
  showTab(opts.ask || opts.review ? "chat" : TABS.includes(firstTab) ? firstTab : "explain");
  // 从别处要打开右栏（问 AI、记笔记）：「听懂」时右栏是收起的，切到「对照」
  cur.showTab = (t) => { if (cur.lay === "listen") setLay("split"); showTab(t); };
  // 左栏：原文朗读 / 讲解视频（记住上次选的）
  const LEFT_HINT = { audio: "听一句、对照右边讲义看一句", lec: "作者讲解：例子、口诀和考试重点" };
  const showLeft = (m) => {
    cur.left = m;
    document.querySelectorAll("#leftSeg [data-left]").forEach((x) => x.classList.toggle("on", x.dataset.left === m));
    $("#tab-audio").hidden = m !== "audio"; $("#tab-lec").hidden = m !== "lec";
    $("#leftHint").textContent = LEFT_HINT[m];
    $("#leftHint").hidden = true; $("#leftTools").hidden = m !== "lec"; $("#leftToolsA").hidden = m !== "audio";
    // 刚显示出来的工具条重新排一次（隐藏时量不到宽度）
    document.querySelectorAll(".left-tools:not([hidden]) .fit-bar").forEach((b) => b.dispatchEvent(new Event("fit")));
    if (m === "lec") { $("#audio")?.pause(); if (!cur.lecMounted) { cur.lecMounted = true; mountLecture($("#tab-lec"), id, { esc, ai: ENV.ai, walkToggle: true, subsPick: true, onNote: openNote, toolSlot: $("#leftTools"), track: (n) => listenTracker(id, "v", n),
      getFix: () => P(id).lec || null, setFix: (r) => { if (r) P(id).lec = r; else delete P(id).lec; save(); },
      onRemount: (c) => { if (cur?.id === id) cur.lec = c; }, onAsk: (i) => { const L = cur.lec; L.pause(); askLine("讲解视频", L.seg(i).t, (k) => L.seg(i + k)?.text); }, noted: () => notedSegs("lec") }).then((c) => { if (cur?.id === id) cur.lec = c; }); } }
    else cur.lec?.pause();
    try { localStorage.setItem("takken.left", m); } catch {}
  };
  $("#leftSeg").onclick = (e) => { const b = e.target.closest("[data-left]"); if (b) showLeft(b.dataset.left); };
  // 从讲义 / 笔记跳到视频某处：「讲义」时左栏是收起的，切到「对照」
  cur.showLeft = (m) => { if (cur.lay === "read") setLay("split"); showLeft(m); };
  let firstLeft = "audio";
  try { firstLeft = localStorage.getItem("takken.left") === "lec" ? "lec" : "audio"; } catch {}
  showLeft(firstLeft);
  initSplit();
  // 学习方式：每一节记住自己学到哪一步（新的节从「听懂」开始）
  const setLay = (k) => {
    cur.lay = k;
    $(".study").dataset.lay = k;
    document.querySelectorAll("#laySeg [data-lay]").forEach((x) => x.classList.toggle("on", x.dataset.lay === k));
    $("#layHint").textContent = LAY_HINT[k];
    if (k === "read") { $("#audio")?.pause(); cur.lec?.pause(); }
    try { localStorage.setItem("takken.lay." + id, k); } catch {}
  };
  $("#laySeg").onclick = (e) => { const b = e.target.closest("[data-lay]"); if (b) setLay(b.dataset.lay); };
  let lay0 = "listen";
  try { lay0 = localStorage.getItem("takken.lay." + id) || "listen"; } catch {}
  setLay(LAYS.some(([k]) => k === lay0) ? lay0 : "listen");
  // 读讲义：讲义标签开着、右栏看得见时累计阅读时间；读到最后记一次（② 讲义）
  readTracker(id, () => !$("#tab-explain").hidden && cur.lay !== "listen" && !!$("#explainMd"), $("#tab-explain"));
  initTnotes();
  if ($("#reviewAsk")) $("#reviewAsk").onclick = () => { showTab("chat"); send(QUICK.review); };
  // 手动记：点按钮 +1，点旁边的「−」减一（点错了可以改回来，不会减到 0 以下）
  const tally = (k, d) => {
    const q = (P(id).quiz ||= { ok: 0, ng: 0 });
    q[k] = Math.max(0, (q[k] || 0) + d);
    if (d > 0) touchDay();
    save();
    document.querySelector(`[data-tally="${k}"] b`).textContent = q[k];
  };
  document.querySelectorAll("[data-tally]").forEach((b) => b.onclick = () => tally(b.dataset.tally, 1));
  document.querySelectorAll("[data-dec]").forEach((b) => b.onclick = () => tally(b.dataset.dec, -1));
  document.querySelectorAll("[data-dojo]").forEach((b) => b.onclick = () => openDojo(b.dataset.dojo, pt.dojo?.n));
  if ($("#wrongQ")) $("#wrongQ").onclick = () => {
    $("#input").value = "我做错了一道真题：\n【题目】\n\n【我的答案】\n【正确答案】\n请告诉我错在哪里、对应这一节的哪条规则，以及下次怎么避免。";
    showTab("chat"); $("#input").rows = 7; $("#input").focus();
  };
  fillPointCard(id, $("#kkBox"));
  pointNumbers(id).then((rows) => {
    const box = $("#numBox"); if (!box || !rows.length || cur?.id !== id) return;
    box.hidden = false;
    box.innerHTML = `<div class="row"><h2 style="margin:0">本节数字</h2><span class="spacer"></span><a class="small" href="#/nums/${pt.book}">整科速记表 →</a></div>
      <div class="nums">${rows.map((r) => `<div class="num-row"><div class="num-item">${esc(r.item)}${r.cond ? `<div class="small muted">${esc(r.cond)}</div>` : ""}</div>
        <div class="num-val">${esc(r.value)}</div><div class="num-meta small">${r.jp ? `<span class="muted">${esc(r.jp)}</span>` : ""}${r.trap ? `<div class="num-trap">${esc(r.trap)}</div>` : ""}</div></div>`).join("")}</div>`;
  }).catch(() => {});
  $("#notes").oninput =(e) => { P(id).notes = e.target.value; save(); };
  $("#clearChat").onclick = () => { if (confirm("清空这一节的对话？")) { P(id).chat = []; save(); renderMsgs(); } };
  if (ENV.ai) {
    document.querySelectorAll("[data-q]").forEach((b) => b.onclick = () => send(QUICK[b.dataset.q]));
    $("#send").onclick = () => send($("#input").value);
    $("#input").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send($("#input").value); } };
    if (opts.ask?.send) send(opts.ask.text);
    else if (opts.ask) { $("#input").value = opts.ask; $("#input").focus(); }
  }

  renderExplain();
  renderCards();
  renderMsgs();
  loadAudio(id);
  // 「老师怎么讲」（tools/lecture-notes.mjs 从讲解视频整理）：讲义上方一段 + 几张「讲师」闪卡 + 讲师眼中的重要度
  const lnP = loadData(`gen/lecture/${id}.json`).catch(() => null);
  lnP.then((ln) => { if (cur?.id === id) renderLecNotes(ln); });
  Promise.all([loadGen(id), lnP]).then(([g, ln]) => {
    if (cur?.id !== id) return;
    cur.gen = g;
    const before = JSON.stringify(p);
    // 和仓库里的内容一样的，就不再重复存进学习记录
    if (p.explain && p.explain === g.explain) p.explain = "";
    if (p.cards?.length && JSON.stringify(p.cards.map((c) => c.q)) === JSON.stringify(g.cards.map((c) => c.q))) {
      p.cardStat ||= {};
      p.cards.forEach((c, i) => { if (c.ok || c.ng || c.known) p.cardStat[i] = { ok: c.ok || 0, ng: c.ng || 0, known: !!c.known }; });
      delete p.cards;
    }
    if (JSON.stringify(p) !== before) save();
    // 讲师闪卡接在后面（序号在原有闪卡之后，不影响已有的记忆记录）
    if (ln?.cards?.length) cur.gen = { ...g, cards: [...g.cards, ...ln.cards] };
    cur.mapSrc = { g, ln };
    renderExplain(); renderCards();
    if (!$("#tab-map")?.hidden) renderPointMap();
  }).catch((e) => { if (cur?.id === id) { cur.gen = { explain: "", cards: [], error: e.message }; cur.mapSrc = { g: cur.gen, ln: null }; renderExplain(); renderCards(); if (!$("#tab-map")?.hidden) renderPointMap(); } });
}

const QUICK = {
  again: "我还是不太理解。请换一个更生活化的例子，把这一节最核心的内容再讲一遍。",
  quiz: "请针对这一节出 3 道宅建真题风格的题（○×题或四选一）。先只出题，不要给答案，等我作答。",
  teach: "我要把这一节的内容讲给你听，你扮演严格的考官：听完后指出我讲错的、讲漏的地方，并打分（满分 10 分）。请先简短提示我可以开始了。",
  compare: "这一节有哪些容易混淆的概念（包括和其他章节的概念）？请做成对比表，并说明考试中怎么区分。",
  review: "现在是复习时间。请对这一节进行复习提问：一次只问一个问题，问理解型问题（不要只问定义），不要给答案，等我回答后再批改并问下一个。共问 3 个。",
};

// ----- 宅建試験ドットコム（一問一答道場 / 過去問道場） -----
// 那个网站只接受「从它自己页面」点的出題開始，所以用一个书签「📌 宅建」在它的页面上帮你操作：
// ① 从本站按钮跳过去（网址带 #tk=分野号）→ 点书签：提交它自己的出题表单，直接从这个分野开始
// ② 其他时候（做完一批题）→ 点书签：读出你浏览器里一問一答的答题记录（它自己存的 MB_RESULT），
//    带着打开本站 #/import/…，本站去重后记进学习记录。过去问的成绩存在它的服务器上，读不到。
const bookmarklet = () => `javascript:(()=>{` +
  `if(location.hostname!=='takken-siken.com'){alert('这个书签要在宅建試験ドットコム的页面上点。');return}` +
  `const m=location.hash.match(/tk=(\\d+)/);` +
  `if(m){` +
    `const k=/kakomon/.test(location.pathname)?'kakomon':'marubatu';` +
    `const c=document.getElementById('configform');` +
    `let T=c?[...c.querySelectorAll('[name="times[]"]:checked')].map(e=>e.value):[];` +
    `if(!T.length)T=['26','25','24','23','22','21-2','21-1','20-2','20-1','19','18','17','16','15','14','13','12'];` +
    `const f=document.createElement('form');f.method='post';f.action='/'+k+'.php';` +
    `const a=(n,v)=>{const i=document.createElement('input');i.type='hidden';i.name=n;i.value=v;f.appendChild(i)};` +
    `T.forEach(t=>a('times[]',t));a('fields[]','1');a('categories[]','1_'+m[1]);` +
    `if(k==='kakomon'){[1,2,3,4,5].forEach(l=>a('level[]',l));a('mode','1');a('qno','0')}else{a('settingChange','1');a('requestCount','1')}` +
    `(document.body||document.documentElement).appendChild(f);f.submit();return}` +
  `const d=(localStorage.getItem('MB_RESULT')||'').split('|').map(x=>x.split(',')).filter(x=>x.length===4&&/^1_\\d+$/.test(x[2])).map(x=>[x[0],x[1],x[2].slice(2),x[3]].join(',')).join(';');` +
  `if(!d){alert('这台设备上还没有一問一答（権利関係）的答题记录。\\n（过去问的成绩存在对方服务器上，读不到，请在学习站手动记。）');return}` +
  `window.open(${JSON.stringify(location.origin + location.pathname)}+'#/import/'+encodeURIComponent(d),'_blank')})()`;
// 书签装在浏览器里，所以「装没装」按设备记（localStorage），不跟着学习记录同步
const BM_KEY = "takken.bm";
function bmInstalled() { try { return localStorage.getItem(BM_KEY) === "1"; } catch { return false; } }
function setBmInstalled(v) { try { v ? localStorage.setItem(BM_KEY, "1") : localStorage.removeItem(BM_KEY); } catch {} }
const isTouch = () => matchMedia("(pointer: coarse)").matches && !matchMedia("(pointer: fine)").matches;
function bmSetupHtml() {
  return `<ol class="bm-steps">
    <li>按 <kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd>（Windows 是 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd>）显示书签栏</li>
    <li>把这个按钮<b>拖到书签栏</b>上 → <a class="bm-link" href="${esc(bookmarklet())}" onclick="alert('不要点它，把它拖到书签栏上。');return false">📌 宅建</a></li>
    <li>跳过去：课程页点「一問一答」或「过去问」按钮 → 到那边点 <b>📌 宅建</b>，自动选好这一节的分野开始出题（两种都可以）</li>
    <li>记回来：<b>一問一答</b>做完一批，再点一次 <b>📌 宅建</b>，对错自动记回来；<b>过去问</b>的成绩存在对方服务器上，书签读不到，做完在课程页「真题练习」里手动记「对 / 错」</li>
  </ol>`;
}
// 新设备（这个浏览器还没确认装过书签）：弹窗提示先装书签。手机/平板拖不了书签，不弹。
let bmAsked = false;
function maybeAskBookmark() {
  if (bmAsked || bmInstalled() || isTouch() || $(".modal-bg")) return;
  bmAsked = true;
  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="bmTitle">
    <h2 id="bmTitle" style="margin-top:0">新设备：先装做题书签</h2>
    <p class="small muted" style="margin-top:0">做真题要靠这个书签：跳到宅建試験ドットコム后自动选好分野，做完一批还能把一問一答的对错记回来。每个浏览器装一次就行。</p>
    ${bmSetupHtml()}
    <div class="row" style="justify-content:flex-end;margin-top:12px">
      <button class="btn" id="bmLater">稍后</button>
      <button class="btn primary" id="bmYes">已经装好了</button>
    </div></div>`;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  bg.querySelector("#bmLater").onclick = close;
  bg.querySelector("#bmYes").onclick = () => { setBmInstalled(true); close(); route(); };
}
function openDojo(kind, n) {
  window.open(`https://takken-siken.com/${kind}.php${n ? `#tk=${n}` : ""}`, "_blank");
}

// ----- 学习方式：外语学习的顺序——先用日语听懂，再读中文讲义，最后熟了再左右对照 -----
const LAYS = [["listen", "① 听懂"], ["read", "② 讲义"], ["split", "③ 对照"]];
const LAY_HINT = {
  listen: "只看视频 / 朗读和字幕：先开「＋中文」听懂，再关掉翻译多听几遍",
  read: "听懂之后，安心读中文讲义、做闪卡和真题",
  split: "熟了以后左右对照：一边听日语一边看讲义",
};

// ----- 左右两栏中间的分隔条：拖动调左栏占多宽（存起来，所有节通用；双击恢复默认） -----
function initSplit() {
  const study = $(".study"), grip = $("#studySplit"); if (!study || !grip) return;
  const set = (f) => { study.style.setProperty("--sl", `${f * 10}fr`); study.style.setProperty("--sr", `${(1 - f) * 10}fr`); }; // ×10 同 lecture.js
  const f0 = Number(localStorage.getItem("takken.split")); if (f0) set(f0);
  grip.onpointerdown = (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId); study.classList.add("splitting");
    const R = study.getBoundingClientRect();
    let f = f0;
    grip.onpointermove = (m) => { f = Math.min(.75, Math.max(.25, (m.clientX - R.left) / R.width)); set(f.toFixed(3)); };
    grip.onpointerup = () => { grip.onpointermove = grip.onpointerup = null; study.classList.remove("splitting"); if (f) localStorage.setItem("takken.split", f.toFixed(3)); };
  };
  grip.ondblclick = () => { study.style.removeProperty("--sl"); study.style.removeProperty("--sr"); localStorage.removeItem("takken.split"); };
}

// ----- 音频 + 原文 -----
async function loadAudio(id) {
  const box = $("#tab-audio");
  let d;
  try { d = await loadPoint(id); }
  catch (e) { if (cur?.id === id) box.innerHTML = `<div class="empty">原文加载失败：${esc(e.message)}</div>`; return; }
  if (cur?.id !== id) return;
  cur.segments = d.segments || [];
  if (!d.audio && !cur.segments.length) {
    box.innerHTML = `<div class="empty">这一节的朗读音频还没切好。</div>`;
    return;
  }
  const rate = Number(localStorage.getItem("rate") || 1);
  box.innerHTML = `
    ${d.audio ? `<audio id="audio" controls preload="metadata"></audio><div class="small muted" id="audioMsg"></div>` : ""}
    <div class="transcript" id="tr">${cur.segments.map((s, i) => `<div class="line" data-i="${i}"><span class="ts">${fmtT(s.start)}</span><span lang="ja" class="tx">${esc(s.text)}</span>${ENV.ai ? `<button class="ln-note ln-ask" data-ask="${i}" title="问 AI：这句什么意思、词和语法">问</button>` : ""}<button class="ln-note" data-note="${i}" title="在这一句记笔记">✎</button></div>`).join("")}</div>
    <p class="small muted" style="margin:8px 0 0">原文由语音识别生成${d.fixed ? "，已经 AI 校对过法律用语和错字" : ""}，仍可能有个别错字，以教材为准。点击任意一句从那里播放，点句子后面的 ✎ 在这一句记笔记${ENV.ai ? "，看不懂点「问」让 AI 讲意思、单词和语法" : ""}。</p>`;
  renderTnMarks();
  // 假名注音 + 每句下面的中文翻译 / 词 / 语法（tools/furigana.py、tools/gloss.mjs 生成；还没生成的节就只有原文）
  // 控制条放在左栏标题那一行（和讲解视频一样），一行排开
  $("#leftToolsA").innerHTML = `<div class="row lec-bar">${d.audio ? `<button class="btn sm note-here" id="noteHere" title="听到不懂就点，会先暂停">✎ <span id="noteHereT">0:00</span></button>
    <select class="btn sm lec-rate" id="audRate" title="播放速度">${SPEEDS.map((s) => `<option value="${s}" ${s === rate ? "selected" : ""}>${s}×</option>`).join("")}</select>` : ""}
    ${glossToggleHtml()}${d.audio ? `<label class="small muted lec-chk" title="字幕跟着播放位置滚动"><input type="checkbox" id="follow" checked> 跟随</label>` : ""}</div>`;
  bindSubsToggle($("#leftToolsA"));
  fitBar($("#leftToolsA .lec-bar"));
  subsOf(id).then((S) => {
    if (cur?.id !== id) return;
    const tr = $("#tr"), put = () => applySubs(tr, S, "read", (l) => l.dataset.i);
    put(); onSubsChange(tr, put);
  });
  const audio = $("#audio");
  if (!audio) return;
  if (!ENV.local) $("#audioMsg").textContent = "音频下载中…（第一次打开这一节需要下载，之后会缓存）";
  fetchAudio(id).then((url) => {
    if (cur?.id !== id) return;
    $("#audioMsg").textContent = url ? "" : "这一节没有音频";
    if (url) { audio.defaultPlaybackRate = rate; audio.src = url; audio.playbackRate = rate; }
  }).catch((e) => { if (cur?.id === id) $("#audioMsg").textContent = `音频加载失败：${e.message}`; });
  audio.playbackRate = rate;
  $("#audRate").onchange = (e) => { audio.playbackRate = Number(e.target.value); localStorage.setItem("rate", e.target.value); };
  $("#noteHere").onclick = () => openNote();
  $("#tr").onclick = (e) => {
    const n = e.target.closest("[data-note]"); if (n) { openNote(Number(n.dataset.note)); return; }
    const a = e.target.closest("[data-ask]"); if (a) { const i = Number(a.dataset.ask), g = cur.segments; audio.pause(); askLine("原文朗读", g[i].start, (k) => g[i + k]?.text); return; }
    const l = e.target.closest(".line"); if (l) { audio.currentTime = cur.segments[l.dataset.i].start; audio.play(); }
  };
  let last = -1;
  const heard = listenTracker(id, "a", cur.segments.length);
  audio.onseeking = () => heard.reset();
  audio.onpause = () => { heard.reset(); flushProg(); };
  audio.ontimeupdate = () => {
    const t = audio.currentTime;
    $("#noteHereT").textContent = fmtT(t);
    let i = cur.segments.findIndex((s) => t >= s.start && t < s.end);
    heard.tick(t, i, cur.segments[i]?.start ?? t, cur.segments[i]?.end ?? t, !audio.paused, audio.playbackRate);
    if (i < 0) return;
    if (i === last) return;
    last = i;
    const tr = $("#tr");
    tr.querySelector(".cur")?.classList.remove("cur");
    const el = tr.querySelector(`[data-i="${i}"]`);
    el.classList.add("cur");
    document.querySelectorAll('.tn-item[data-src="audio"]').forEach((x) => x.classList.toggle("playing", Number(x.dataset.seg) === i));
    if ($("#follow").checked) tr.scrollTo({ top: el.offsetTop - tr.offsetTop - tr.clientHeight / 3, behavior: "smooth" });
  };
}

// ----- 字幕里点「问」：把这一句和前后文发给 AI 老师，讲意思、上下文、单词和语法 -----
// at(k)：相对这一句第 k 句的文字（负数是前文）
function askLine(src, t, at) {
  const ctx = (ks) => ks.map(at).filter(Boolean).join("\n");
  const text = `请帮我读懂这句日语（${src} ${fmtT(t)}）：\n「${at(0)}」\n\n` +
    `【前文】\n${ctx([-3, -2, -1]) || "（无）"}\n【后文】\n${ctx([1, 2]) || "（无）"}\n\n` +
    `请按顺序讲：\n1. 这句话的意思（自然的中文翻译）\n2. 放在前后文里怎么理解：${src === "讲解视频" ? "讲师" : "教材"}在这里想说明什么，和本节的法律知识有什么关系\n` +
    `3. 逐词拆解：每个词的读音（假名）和意思，法律用语特别标出\n4. 语法：句子里用到的语法和口语表达（如〜わけです、〜てしまう、〜ば），各是什么意思、怎么用\n` +
    `字幕是语音识别的，如果这句可能有错字，请指出正确写法。`;
  cur.showTab?.("chat");
  if (cur.streaming) { $("#input").value = text; $("#input").rows = 7; $("#input").focus(); return; }
  send(text);
}

// ----- 音频笔记：p.tnotes = [{ id, t: 秒, seg: 第几句, q: 那句原文, text, created, src? }] -----
// src: "lec" = 看讲解视频时记的（t 是视频里的秒数，seg 是讲解字幕的句号）；没有 src = 原文朗读
// 听到哪里不懂就记在那一刻；点时间跳回去重听，原文里有笔记的句子会标出来。
const segAt = (t) => { const g = cur.segments; let i = g.findIndex((s) => t >= s.start && t < s.end); if (i < 0) { i = g.findLastIndex((s) => s.start <= t); } return Math.max(0, i); };
const notedSegs = (src) => new Set((P(cur.id).tnotes || []).filter((n) => (n.src || "audio") === src).map((n) => n.seg));
function notesForAI(p) {
  const tn = (p.tnotes || []).map((n) => `- ${n.src === "lec" ? "[讲解视频] " : ""}${fmtT(n.t)}「${n.q}」：${n.text}`).join("\n");
  return [p.notes, tn && `【听原文 / 看讲解视频时记下的笔记】\n${tn}`].filter(Boolean).join("\n\n");
}
function openNote(i) {
  if (cur.left === "lec" && cur.lec) {
    const L = cur.lec, t = i != null ? L.seg(i).t : L.time(), seg = i != null ? i : L.segAt(t);
    cur.noteAt = { t, seg, q: L.seg(seg)?.text || "", src: "lec", edit: null, resume: L.playing() };
    L.pause();
    return showNoteBox();
  }
  const audio = $("#audio");
  const t = i != null ? cur.segments[i]?.start ?? 0 : audio?.currentTime || 0;
  const seg = i != null ? i : segAt(t);
  cur.noteAt = { t, seg, q: cur.segments[seg]?.text || "", edit: null, resume: audio && !audio.paused };
  if (audio && !audio.paused) audio.pause();
  showNoteBox();
}
function showNoteBox(edit) {
  const n = cur.noteAt; if (!n) return;
  cur.showTab?.("notes");
  $("#tnNew").hidden = false;
  $("#tnT").textContent = fmtT(n.t);
  $("#tnQ").textContent = n.q ?? cur.segments[n.seg]?.text ?? "";
  $("#tnHint").textContent = n.resume ? "保存后继续播放" : "";
  $("#tnInput").value = edit?.text || "";
  $("#tnInput").focus();
}
function closeNoteBox() {
  const n = cur.noteAt; cur.noteAt = null;
  $("#tnNew").hidden = true;
  if (n?.resume) n.src === "lec" ? cur.lec?.play() : $("#audio")?.play();
}
function saveNote() {
  const n = cur.noteAt, text = $("#tnInput").value.trim(), p = P(cur.id);
  if (!n) return;
  if (text) {
    p.tnotes ||= [];
    if (n.edit) Object.assign(p.tnotes.find((x) => x.id === n.edit) || {}, { text });
    else p.tnotes.push({ id: Date.now(), t: Math.round(n.t * 10) / 10, seg: n.seg, q: n.q || "", text, created: today(), ...(n.src === "lec" ? { src: "lec" } : {}) });
    p.tnotes.sort((a, b) => a.t - b.t);
    touchDay(); save();
  }
  closeNoteBox(); renderTnotes();
}
function renderTnotes() {
  const list = P(cur.id).tnotes || [];
  $("#tnList").innerHTML = list.length
    ? list.map((n) => `<div class="tn-item" data-k="${n.id}" data-seg="${n.seg}" data-src="${n.src || "audio"}">
        <button class="tn-t" data-seek="${n.t}" title="${n.src === "lec" ? "跳到讲解视频这里播放" : "跳到这里播放"}">${n.src === "lec" ? "🎬" : "▶"} ${fmtT(n.t)}</button>
        <div class="tn-body"><div class="tn-q" lang="ja">${esc(n.q)}</div><div class="tn-text">${esc(n.text).replace(/\n/g, "<br>")}</div></div>
        <div class="tn-acts">${ENV.ai ? `<button data-tnask title="把这一句和你的笔记发给 AI 老师">问 AI</button>` : ""}<button data-tnedit>改</button><button data-tndel>删</button></div></div>`).join("")
    : `<div class="empty small tn-empty">还没有笔记。边听（原文朗读或讲解视频）边记，复习时一眼就能看到当时卡在哪里。</div>`;
  renderTnMarks();
}
function renderTnMarks() {
  const has = notedSegs("audio");
  document.querySelectorAll("#tr .line").forEach((l) => l.classList.toggle("has-note", has.has(Number(l.dataset.i))));
  cur.lec?.mark(notedSegs("lec"));
}
function initTnotes() {
  renderTnotes();
  $("#tnSave").onclick = saveNote;
  $("#tnCancel").onclick = closeNoteBox;
  $("#tnInput").onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); saveNote(); }
    else if (e.key === "Escape") closeNoteBox();
  };
  $("#tnList").onclick = (e) => {
    const item = e.target.closest(".tn-item"); if (!item) return;
    const p = P(cur.id), n = (p.tnotes || []).find((x) => x.id === Number(item.dataset.k)); if (!n) return;
    const audio = $("#audio");
    if (e.target.closest("[data-seek]") && n.src === "lec") {
      cur.showLeft?.("lec");
      let tries = 0; const go = () => (cur.lec ? cur.lec.seek(n.t) : ++tries < 40 && setTimeout(go, 250)); go();
    } else if (e.target.closest("[data-seek]")) {
      cur.showLeft?.("audio");
      const el = document.querySelector(`#tr [data-i="${n.seg}"]`);
      if (el) $("#tr").scrollTo({ top: el.offsetTop - $("#tr").offsetTop - $("#tr").clientHeight / 3, behavior: "smooth" });
      if (audio) { audio.currentTime = n.t; audio.play(); }
    } else if (e.target.closest("[data-tndel]")) {
      if (confirm("删掉这条音频笔记？")) { p.tnotes = p.tnotes.filter((x) => x !== n); save(); renderTnotes(); }
    } else if (e.target.closest("[data-tnedit]")) {
      cur.noteAt = { t: n.t, seg: n.seg, q: n.q, edit: n.id, resume: false }; showNoteBox(n);
    } else if (e.target.closest("[data-tnask]")) {
      cur.showTab?.("chat");
      send(`我在${n.src === "lec" ? "看讲解视频" : "听原文"} ${fmtT(n.t)} 这一句：\n「${n.q}」\n我的笔记：${n.text}\n请结合这一节的内容帮我讲清楚。`);
    }
  };
}
// 快捷键 N：在当前播放位置记笔记
document.addEventListener("keydown", (e) => {
  if (e.key !== "n" && e.key !== "N") return;
  if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || !$("#tnList") || !(cur?.left === "lec" ? cur.lec : cur?.segments?.length)) return;
  e.preventDefault(); openNote();
});

// 快捷键 M：讲解视频切「🎧 随身听」（盖住画面、只看字幕）
document.addEventListener("keydown", (e) => {
  if (e.key !== "m" && e.key !== "M") return;
  if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  const box = $("#tab-lec");
  if (cur?.left !== "lec" || !box?.lecSetWalk || box.hidden) return;
  e.preventDefault(); box.lecSetWalk(!box.classList.contains("lec-walk"));
});

// ----- 老师怎么讲（讲解视频整理）-----
// ⏱h:mm:ss → 按钮，点了切到左栏讲解视频并跳到那里
const hms = (t) => { const [h, m, s] = t.split(":").map(Number); return h * 3600 + m * 60 + s; };
function lecSeek(t) {
  cur.showLeft?.("lec");
  let tries = 0; const go = () => (cur.lec ? cur.lec.seek(t) : ++tries < 40 && setTimeout(go, 250)); go();
}
function renderLecNotes(ln) {
  const box = $("#lecNotesBox"); if (!box) return;
  if (!ln?.md) { box.innerHTML = ""; return; }
  const open = localStorage.getItem("takken.lnOpen") !== "0";
  const html = md(ln.md).replace(/⏱(\d+:\d{2}:\d{2})/g, (_, t) => `<button class="lec-ts" data-lts="${hms(t)}" title="在讲解视频里看这一段">▶ ${t.replace(/^0:/, "")}</button>`);
  box.innerHTML = `<details class="lec-notes" ${open ? "open" : ""}><summary><b>🎬 老师怎么讲</b><span class="small muted">从作者讲解视频整理的比喻、例子和强调的考点 · 点 ▶ 跳到视频</span></summary>
    <div class="md" lang="zh">${html}</div>
    <p class="small muted" style="margin:8px 0 0">由 AI 根据讲解视频字幕整理，以视频和教材为准。另有 ${ln.cards?.length || 0} 张「讲师」闪卡在闪卡里。</p></details>`;
  box.querySelector("details").ontoggle = (e) => localStorage.setItem("takken.lnOpen", e.target.open ? "1" : "0");
  box.onclick = (e) => { const b = e.target.closest("[data-lts]"); if (b) lecSeek(Number(b.dataset.lts)); };
  linkLaws(box.querySelector(".md"));
  const st = ln.stress;
  if (st?.level) $("#lecStress").innerHTML = `<span class="imp-tag lec-stress imp ${st.level}" title="${esc(st.why)}">讲师强调 ${st.level}</span>`;
}

// ----- 中文讲义 -----
function renderExplain() {
  const p = P(cur.id), box = $("#explainBox");
  if (cur.streaming === "explain") return;
  if (!cur.gen && !p.explain) { box.innerHTML = `<div class="empty">讲义加载中…</div>`; return; }
  const text = p.explain || cur.gen?.explain;
  box.innerHTML = text
    ? `<div class="md" id="explainMd">${md(text)}</div>${ENV.ai ? `<div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn sm" id="regen">重新生成讲义</button></div>` : ""}`
    : `<div class="empty"><p>${cur.gen?.error ? `讲义加载失败：${esc(cur.gen.error)}` : "这一节的中文讲义还没生成。"}</p>${ENV.ai ? `<button class="btn primary" id="regen">生成中文讲义</button>` : ""}</div>`;
  if ($("#regen")) $("#regen").onclick = genExplain;
  if ($("#explainMd")) linkLaws($("#explainMd"));
}
async function genExplain() {
  if (cur.streaming) return;
  const id = cur.id, box = $("#explainBox");
  cur.streaming = "explain";
  box.innerHTML = `<div class="md typing"></div>`;
  const out = box.firstChild;
  const text = await streamAI({ pointId: id, kind: "explain" }, (t) => { if (cur.id === id) out.innerHTML = md(t); });
  P(id).explain = text; save();
  if (cur.id === id) { cur.streaming = false; renderExplain(); }
}

// ----- 闪卡 -----
// 卡片内容：仓库里的 data/gen/<id>.cards.json（自己重新生成过的话用 p.cards）
// 记忆记录：p.cardStat = { 卡片下标: { ok, ng, known } }；cur.deck = { order: [卡片下标], i, flipped, mode }
const deckCards = () => (P(cur.id).cards?.length ? P(cur.id).cards : cur.gen?.cards || []);
const cs = (i) => ((P(cur.id).cardStat ||= {})[i] ||= {});
const csPeek = (i) => P(cur.id).cardStat?.[i] || {};
function renderCards() {
  const p = P(cur.id), box = $("#tab-cards");
  if (cur.streaming === "cards") return;
  updateCardTab();
  const cards = deckCards();
  if (!cards.length) {
    if (!cur.gen) { box.innerHTML = `<div class="empty">闪卡加载中…</div>`; return; }
    box.innerHTML = `<div class="empty"><p>${cur.gen.error ? `闪卡加载失败：${esc(cur.gen.error)}` : "这一节的闪卡还没生成。"}</p>
      ${ENV.ai ? `<button class="btn primary" id="genCards">生成闪卡</button><p class="small">大约需要 1～2 分钟。</p>` : ""}</div>`;
    if ($("#genCards")) $("#genCards").onclick = genCards;
    return;
  }
  if (!cur.deck) startDeck("all");
  const d = cur.deck, known = cards.filter((_, i) => csPeek(i).known).length;
  if (d.i >= d.order.length) {
    const weak = cards.length - known;
    box.innerHTML = `<div class="empty"><p style="font-size:28px;margin:0"></p><p>这一轮 ${d.order.length} 张练完了。<br>已记住 <b>${known}</b> / ${cards.length} 张。</p>
      <div class="row" style="justify-content:center">${weak ? `<button class="btn primary" data-deck="weak">再练没记住的 ${weak} 张</button>` : ""}
      <button class="btn" data-deck="all">全部重来</button><button class="btn" id="cardList">查看全部卡片</button></div></div>`;
  } else {
    const c = cards[d.order[d.i]], st = csPeek(d.order[d.i]);
    box.innerHTML = `
      <div class="row small muted" style="margin-bottom:10px">
        <span>第 <b>${d.i + 1}</b> / ${d.order.length} 张${d.mode === "weak" ? "（只练没记住的）" : ""}</span><span class="spacer"></span>
        <span>已记住 ${known}/${cards.length}</span>
      </div>
      <div class="bar" style="margin-bottom:12px"><div class="m" style="width:${(known / cards.length) * 100}%"></div></div>
      <div class="flash ${d.flipped ? "flipped" : ""}" id="flash" title="点击翻面（空格键）">
        <div class="flash-tag">${esc(c.tag || "")}${st.ng ? ` · 错过 ${st.ng} 次` : ""}</div>
        <div class="flash-q">${esc(c.q)}</div>
        ${d.flipped ? `<div class="flash-a md">${md(c.a)}</div>` : `<div class="flash-hint">先在心里回答，再点卡片或按空格翻面 · 1 没记住 · 2 记住了</div>`}
      </div>
      <div class="row" style="justify-content:center;margin-top:12px">
        <button class="btn" data-grade="ng">没记住 <kbd>1</kbd></button>
        <button class="btn" id="flipBtn">${d.flipped ? "翻回正面" : "翻面"} <kbd>空格</kbd></button>
        <button class="btn primary" data-grade="ok">记住了 <kbd>2</kbd></button>
      </div>
      <div class="row small" style="margin-top:14px"><span class="spacer"></span>
        <button class="btn sm" data-deck="all">从头练全部</button>
        <button class="btn sm" data-deck="weak">只练没记住的</button>
        <button class="btn sm" id="cardList">查看全部</button>
        ${ENV.ai ? `<button class="btn sm" id="askCard">这张不懂，问 AI</button>` : ""}
      </div>`;
    $("#flash").onclick = flipCard;
    if ($("#flipBtn")) $("#flipBtn").onclick = flipCard;
    box.querySelectorAll("[data-grade]").forEach((b) => b.onclick = () => gradeCard(b.dataset.grade));
    if ($("#askCard")) $("#askCard").onclick = () => { $("#input").value = `闪卡上这一张我不太懂：\n【问题】${c.q}\n【答案】${c.a}\n请再用例子讲一下为什么。`; $("#input").focus(); };
  }
  box.querySelectorAll("[data-deck]").forEach((b) => b.onclick = () => { startDeck(b.dataset.deck); renderCards(); });
  $("#cardList").onclick = renderCardList;
}
function startDeck(mode) {
  const cards = deckCards();
  let order = cards.map((_, i) => i);
  if (mode === "weak") order = order.filter((i) => !csPeek(i).known);
  if (!order.length) { order = cards.map((_, i) => i); mode = "all"; }
  // 没记住 / 错得多的排前面，其余保持教材顺序
  order.sort((x, y) => (!!csPeek(x).known - !!csPeek(y).known) || ((csPeek(y).ng || 0) - (csPeek(x).ng || 0)) || x - y);
  cur.deck = { order, i: 0, flipped: false, mode };
}
function flipCard() { cur.deck.flipped = !cur.deck.flipped; renderCards(); }
function gradeCardOf(id, i, ok) {
  const c = ((P(id).cardStat ||= {})[i] ||= {}), g = ok ? "ok" : "ng";
  c[g] = (c[g] || 0) + 1; c.known = ok;
  (S.cardLog ||= []).push([id, i, ok ? 1 : 0, Math.floor(Date.now() / 1000)]);
  touched(id); touchDay(); save();
  if (cur?.id === id) updateCardTab();
}
function gradeCard(g) {
  const d = cur.deck;
  gradeCardOf(cur.id, d.order[d.i], g === "ok");
  cur.mapDrawn = null;   // 大纲里的卡片状态过期了，下次打开「导图」标签重画
  d.i++; d.flipped = false; renderCards();
}
// 右栏「导图」：讲义 + 老师怎么讲 + 闪卡拼成一棵树（mindmap.js），第一次打开这个标签才画
function renderPointMap() {
  const box = $("#tab-map");
  if (!box || (cur.mapDrawn && cur.mapDrawn === cur.mapSrc)) return;
  cur.mapDrawn = cur.mapSrc;
  mountPointMap(box, cur.id, cur.mapSrc || {});
  if (!cur.mapSrc) cur.mapDrawn = null;
}
function updateCardTab() {
  const cards = deckCards(), b = document.querySelector('[data-tab="cards"]');
  if (b) b.innerHTML = `闪卡${cards.length ? ` <span class="small">${cards.filter((_, i) => csPeek(i).known).length}/${cards.length}</span>` : ""}`;
}
function renderCardList() {
  const cards = deckCards(), box = $("#tab-cards");
  box.innerHTML = `<div class="row" style="margin-bottom:10px"><b>全部 ${cards.length} 张</b><span class="spacer"></span>
      <button class="btn sm" id="backDeck">← 回去练习</button>${ENV.ai ? `<button class="btn sm" id="genCards">重新生成</button>` : ""}</div>
    <div class="card-list">${cards.map((c, i) => { const st = csPeek(i); return `<details class="cl ${st.known ? "known" : ""}"><summary><span class="muted small">${i + 1}.</span> ${esc(c.q)} ${st.known ? '<i class="rk ok">○</i>' : st.ng ? '<i class="rk ng">×</i>' : ""}</summary><div class="md">${md(c.a)}</div></details>`; }).join("")}</div>`;
  $("#backDeck").onclick = renderCards;
  if ($("#genCards")) $("#genCards").onclick = () => { if (confirm("重新生成会替换现在的闪卡（记忆记录也会清零），确定？")) genCards(); };
}
async function genCards() {
  if (cur.streaming) return;
  const id = cur.id, box = $("#tab-cards");
  cur.streaming = "cards";
  box.innerHTML = `<div class="empty"><p class="typing">AI 正在做闪卡…</p><p class="small" id="cardProg">已写 0 张</p></div>`;
  const text = await streamAI({ pointId: id, kind: "cards" }, (t) => {
    const n = (t.match(/"q"\s*:/g) || []).length;
    if (cur.id === id && $("#cardProg")) $("#cardProg").textContent = `已写 ${n} 张`;
  });
  let cards = null;
  try {
    const s = text.indexOf("["), e = text.lastIndexOf("]");
    cards = JSON.parse(text.slice(s, e + 1)).filter((c) => c && c.q && c.a).map((c) => ({ q: String(c.q), a: String(c.a), tag: String(c.tag || "") }));
  } catch {}
  if (cur.id === id) cur.streaming = false;
  if (!cards?.length) {
    if (cur.id === id) box.innerHTML = `<div class="empty"><p>闪卡生成失败了。</p><pre class="small" style="white-space:pre-wrap;text-align:left">${esc(text.slice(-400))}</pre><button class="btn primary" id="genCards">重试</button></div>`;
    if (cur.id === id) $("#genCards").onclick = genCards;
    return;
  }
  P(id).cards = cards; P(id).cardStat = {}; save();
  if (cur.id === id) { cur.deck = null; renderCards(); }
}
document.addEventListener("keydown", (e) => {
  if (!cur?.deck || $("#tab-cards")?.hidden || /INPUT|TEXTAREA/.test(document.activeElement?.tagName) || !$("#flash")) return;
  if (e.key === " ") { e.preventDefault(); flipCard(); }
  else if (e.key === "1") gradeCard("ng");
  else if (e.key === "2") gradeCard("ok");
});

// ----- 对话 -----
function renderMsgs() {
  const chat = P(cur.id).chat;
  $("#msgs").innerHTML = chat.length
    ? chat.map((m, i) => `<div class="msg ${m.role}"><div class="bubble ${m.role === "assistant" ? "md" : ""}">${m.role === "assistant" ? md(m.content) : esc(m.content).replace(/\n/g, "<br>")}</div>
      ${m.role === "assistant" ? `<div class="acts"><button data-stuck="${i}">记为卡点</button></div>` : ""}</div>`).join("")
    : `<div class="empty small">还没有对话。<br>不懂的地方直接问，或者点上面的按钮。</div>`;
  $("#msgs").querySelectorAll("[data-stuck]").forEach((b) => b.onclick = () => {
    const i = Number(b.dataset.stuck);
    const q = chat[i - 1]?.role === "user" ? chat[i - 1].content : "";
    const text = prompt("记下这个卡点（简单写哪里没懂）：", q.slice(0, 80));
    // 连同当初的提问和 AI 的回答一起存进卡点本
    if (text) { S.stuck.unshift({ id: Date.now(), pointId: cur.id, text, q, a: chat[i].content, created: today(), done: false }); save(); }
  });
  $("#msgs").scrollTop = 1e9;
}
async function send(text) {
  text = (text || "").trim();
  if (!text || cur.streaming) return;
  const id = cur.id, p = P(id);
  $("#input").value = "";
  p.chat.push({ role: "user", content: text });
  renderMsgs();
  cur.streaming = "chat";
  $("#send").disabled = true;
  const wrap = document.createElement("div");
  wrap.className = "msg assistant";
  wrap.innerHTML = `<div class="bubble md typing"></div>`;
  $("#msgs").querySelector(".empty")?.remove();
  $("#msgs").appendChild(wrap);
  const bubble = wrap.firstChild;
  const answer = await streamAI({ pointId: id, history: p.chat, notes: notesForAI(p) }, (t) => {
    if (cur.id !== id) return;
    bubble.innerHTML = md(t);
    const m = $("#msgs"); if (m.scrollHeight - m.scrollTop - m.clientHeight < 200) m.scrollTop = 1e9;
  });
  p.chat.push({ role: "assistant", content: answer });
  touchDay(); save();
  if (cur.id === id) { cur.streaming = false; $("#send").disabled = false; renderMsgs(); }
}
// 直连 API 时在浏览器里拼材料（和本机服务 server.mjs 的 buildPrompt 一样）
async function apiPrompt({ pointId, history = [], notes = "", kind }) {
  const pt = POINT_BY_ID[pointId];
  const hist = kind === "explain" ? [{ role: "user", content: EXPLAIN_PROMPT }]
    : kind === "cards" ? [{ role: "user", content: CARDS_PROMPT }] : history;
  const [txt, L, R, G] = await Promise.all([loadPoint(pointId).catch(() => null),
    loadData(`lecture/${pt.book}.json`), loadData(`lecture/${pt.book}.points.json`),
    kind === "understand" ? loadGen(pointId).catch(() => null) : null]);
  const lec = lectureSlice(L, S.points[pointId]?.lec || R?.points?.[pointId]);
  const full = composePrompt(pt, txt, lec, hist, notes, S.points[pointId]?.explain || G?.explain || "");
  // 材料部分固定不变（加缓存），之前的对话 + 这次的问题放后面
  let cut = full.indexOf("\n\n【之前的对话】");
  if (cut < 0) cut = full.lastIndexOf("\n\n【学生现在说】");
  return { material: full.slice(0, cut), rest: full.slice(cut + 2), effort: "medium" }; // 固定中等（API 模式也是 Opus 5.5）
}
async function streamAI(body, onText) {
  if (ENV.aiMode === "api") {
    let text = "", pending = false;
    try {
      const pr = await apiPrompt(body);
      const system = body.kind === "understand" ? `${SYSTEM}\n\n${UNDERSTAND_RULES}` : SYSTEM; // 和本机服务 server.mjs 一样
      text = await streamClaude({ key: apiKey(), system, ...pr }, (t) => {
        text = t;
        if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; onText(text); }); }
      });
    } catch (e) { text += `\n\n网络错误：${e.message}`; }
    onText(text);
    return text;
  }
  let text = "";
  try {
    const res = await fetch(`${ENV.aiBase}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const reader = res.body.getReader(), dec = new TextDecoder();
    let pending = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += dec.decode(value, { stream: true });
      if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; onText(text); }); }
    }
  } catch (e) { text += `\n\n网络错误：${e.message}`; }
  onText(text);
  if (ENV.ai) refreshAI(); // 每次问完都顺便更新右上角状态（出错会变色）
  return text;
}

// ---------------- 右上角 Claude 连接状态 ----------------
const AI_LABEL = {
  checking: ["checking", "Claude 检查中…", "正在检查本机 Claude 登录"],
  ok: ["ok", "Claude 已连接", "AI 走你的 Claude 套餐额度，可以正常提问"],
  limited: ["warn", "Claude 额度用完", "套餐额度暂时用完，过一会儿再试"],
  logged_out: ["bad", "Claude 未登录", "在终端运行一次 claude（Claude Code）用你的账号登录，然后点这里重新检查"],
  error: ["bad", "Claude 连不上", "检查失败"],
  offline: ["bad", "本地服务没开", "终端里运行 npm start 启动本机服务（线上版也靠它连 Claude）"],
};
async function refreshAI(force = false) {
  const el = $("#aiStatus");
  if (ENV.aiMode === "api") {
    el.className = "ai-dot ok"; el.querySelector(".txt").textContent = "Claude API";
    el.title = "这台设备用 API Key 直连 Claude（按量计费）。点这里去「同步」管理 Key";
    return;
  }
  if (force) { el.className = "ai-dot checking"; el.querySelector(".txt").textContent = "Claude 检查中…"; }
  let s;
  try { s = await fetch(`${ENV.aiBase}/api/ai-status${force ? "?force" : ""}`).then((r) => r.json()); }
  catch { s = { state: "offline" }; }
  const [cls, txt, tip] = AI_LABEL[s.state] || AI_LABEL.error;
  el.className = `ai-dot ${cls}`;
  el.querySelector(".txt").textContent = s.state === "ok" && s.plan ? `${txt} · ${s.plan}` : txt;
  el.title = `${tip}${s.detail ? `（${s.detail}）` : ""}\n点击重新检查`;
}
let aiTimer = 0;
function initAIStatus() {
  const el = $("#aiStatus");
  clearInterval(aiTimer);
  el.onclick = null;
  if (!ENV.ai) {
    el.className = "ai-dot off"; el.querySelector(".txt").textContent = "AI 未开启";
    el.title = "这台设备不连接 Claude。听原文、讲义、闪卡、做题、复习都能用。\n要用 AI：在电脑上开本机服务，或者点这里去「同步」填 Claude API Key。";
    el.onclick = () => { location.hash = "#/sync"; };
    return;
  }
  if (ENV.aiMode === "api") { el.onclick = () => { location.hash = "#/sync"; }; refreshAI(); return; }
  el.onclick = () => refreshAI(true);
  refreshAI();
  aiTimer = setInterval(refreshAI, 60_000);
}
// AI 开关变了（本机连上 / 填了或删了 Key）：刷新右上角和当前页面上的 AI 按钮
function aiChanged() {
  document.body.classList.toggle("no-ai", !ENV.ai);
  initAIStatus();
  if (!(cur?.streaming) && !flowBusy()) route();
}

// ---------------- 今日复习 ----------------
function viewReview() {
  const due = dueList();
  const upcoming = POINTS.filter((pt) => { const r = S.points[pt.id]?.review; return r && r.due > today(); })
    .sort((a, b) => S.points[a.id].review.due.localeCompare(S.points[b.id].review.due)).slice(0, 12);
  $("#app").innerHTML = `<h1>今日复习</h1>
  <p class="muted small" style="margin-top:0">「学过」的ポイント会在 1、3、7、14、30、60 天后再次出现。复习时让 AI 提问，然后根据自己答得怎么样打分；连续 2 次「记得」且闪卡 + 真题正确率 ≥ 70% 就变成「已掌握」。</p>
  <div class="card">${due.length ? `
    <div class="row" style="margin-bottom:10px"><b>今天要复习 ${due.length} 个</b><span class="spacer"></span><a class="btn primary" href="#/p/${due[0].id}/review">开始复习 →</a></div>
    <div class="plist">${due.map((pt) => `<a class="pitem" href="#/p/${pt.id}/review"><i class="st ${statusOf(pt.id)}"></i><span class="t">${ja(pt.courseTitle)} › ${ja(pt.title)}</span></a>`).join("")}</div>`
    : `<div class="empty">今天没有要复习的。</div>`}</div>
  ${(() => { const w = dueWrongKeys().length, all = wrongKeys().length;
    return all ? `<div class="card"><div class="row"><h2 style="margin:0">到期的错题</h2><span class="spacer"></span>${w ? `<button class="btn primary" id="doDueWrong">做 ${w} 个到期错题 →</button>` : `<span class="small muted">今天没有到期的</span>`}</div>
      <p class="small muted" style="margin:6px 0 0">错题本共 ${all} 个，按 1 → 3 → 7 天间隔再出现。<a href="#/kk/wrong">看错题本</a></p></div>` : ""; })()}
  ${upcoming.length ? `<div class="card"><h2>接下来</h2>${upcoming.map((pt) => `<div class="row small" style="padding:3px 0"><span class="muted" style="width:96px">${S.points[pt.id].review.due}</span><a href="#/p/${pt.id}">${ja(pt.courseTitle)} › ${ja(pt.title)}</a></div>`).join("")}</div>` : ""}`;
  if ($("#doDueWrong")) $("#doDueWrong").onclick = startDueWrong;
}

// ---------------- 卡点本 ----------------
// 卡点带着当初的问答（q/a）；以前记的卡点没存回答，就到那一节的对话里按提问文字找回来
function stuckQA(s) {
  if (s.a) return { q: s.q || "", a: s.a };
  const chat = S.points[s.pointId]?.chat || [];
  const key = (s.text || "").trim();
  if (!key) return null;
  const i = chat.findIndex((m, j) => m.role === "user" && chat[j + 1]?.role === "assistant" && (m.content.startsWith(key) || m.content.includes(key)));
  return i >= 0 ? { q: chat[i].content, a: chat[i + 1].content } : null;
}
// 筛选条件留在本机（换页回来还在）
let SF = { book: "", course: "", st: "open", q: "" };
try { SF = { ...SF, ...JSON.parse(localStorage.getItem("takken.stuckFilter") || "{}") }; } catch {}
const saveSF = () => { try { localStorage.setItem("takken.stuckFilter", JSON.stringify(SF)); } catch {} };
function viewStuck() {
  const all = S.stuck;
  const nOpen = all.filter((s) => !s.done).length;
  const books = BOOKS.filter((b) => b.courses.length);
  const courseOpts = (BOOK_BY_ID[SF.book]?.courses || []);
  $("#app").innerHTML = `<h1>卡点本</h1>
  <p class="muted small" style="margin-top:0">暂时想不通的地方记在这里。点「去问 AI」会回到那一节，并把问题填进输入框。</p>
  <div class="card">
    <div class="row stuck-add">
      <select id="newBook" class="btn">${BOOKS.map((b) => `<option value="${b.id}" ${b.courses.length ? "" : "disabled"}>${esc(b.title)}${b.courses.length ? "" : "（待导入）"}</option>`).join("")}</select>
      <select id="newCourse" class="btn" style="max-width:200px"></select>
      <select id="newPt" class="btn" style="max-width:220px"></select>
      <input id="newTxt" class="btn" style="flex:1;min-width:200px" placeholder="哪里没懂？">
      <button class="btn primary" id="addStuck">添加</button>
    </div>
  </div>
  <div class="card">
    <div class="stuck-filter">
      <input id="sfQ" class="btn" type="search" placeholder="关键词（卡点、我的提问、AI 回答里都会搜）" value="${esc(SF.q)}">
      <div class="seg" id="sfSt">${[["open", `未解决 ${nOpen}`], ["done", `已解决 ${all.length - nOpen}`], ["all", `全部 ${all.length}`]].map(([k, v]) => `<button data-st="${k}" class="${SF.st === k ? "on learning" : ""}">${v}</button>`).join("")}</div>
      <select id="sfBook" class="btn"><option value="">全部科目</option>${books.map((b) => `<option value="${b.id}" ${SF.book === b.id ? "selected" : ""}>${esc(b.title)}</option>`).join("")}</select>
      <select id="sfCourse" class="btn" ${courseOpts.length ? "" : "disabled"}><option value="">全部コース</option>${courseOpts.map((c) => `<option value="${c.n}" ${String(SF.course) === String(c.n) ? "selected" : ""}>第${c.n}コース ${esc(c.title)}</option>`).join("")}</select>
      ${SF.q || SF.book || SF.st !== "open" ? `<a href="javascript:void 0" id="sfReset" class="small">清除筛选</a>` : ""}
    </div>
    <div id="stuckList"></div>
  </div>`;
  renderStuckList();
  // 添加卡点：科目 → コース → ポイント 三级选择（默认跟着上面的筛选 / 上次选的）
  const fillCourse = () => {
    const b = BOOK_BY_ID[$("#newBook").value];
    $("#newCourse").innerHTML = b.courses.map((c) => `<option value="${c.n}">第${c.n}コース ${esc(c.title)}</option>`).join("");
  };
  const fillPt = () => {
    const pts = POINTS.filter((p) => p.book === $("#newBook").value && String(p.course) === $("#newCourse").value);
    $("#newPt").innerHTML = pts.map((p) => `<option value="${p.id}">${"❶❷❸❹❺❻❼❽"[p.n - 1] || p.n} ${esc(p.title)}</option>`).join("");
  };
  const last = POINT_BY_ID[S.stuck[0]?.pointId];
  const book0 = SF.book || last?.book || BOOKS.find((b) => b.courses.length).id;
  $("#newBook").value = book0; fillCourse();
  const c0 = SF.course || (last?.book === book0 ? last.course : "");
  if (c0) $("#newCourse").value = String(c0);
  fillPt();
  if (last && last.book === book0 && String(last.course) === $("#newCourse").value) $("#newPt").value = last.id;
  $("#newBook").onchange = () => { fillCourse(); fillPt(); };
  $("#newCourse").onchange = fillPt;
  const find = (id) => S.stuck.find((s) => s.id == id);
  $("#addStuck").onclick = () => { const t = $("#newTxt").value.trim(); if (!t) return; S.stuck.unshift({ id: Date.now(), pointId: $("#newPt").value, text: t, created: today(), done: false }); save(); viewStuck(); };
  // 关键词：只刷新列表，输入框不丢焦点
  $("#sfQ").oninput = (e) => { SF.q = e.target.value; saveSF(); renderStuckList(); };
  $("#sfSt").onclick = (e) => { const b = e.target.closest("[data-st]"); if (b) { SF.st = b.dataset.st; saveSF(); viewStuck(); } };
  $("#sfBook").onchange = (e) => { SF.book = e.target.value; SF.course = ""; saveSF(); viewStuck(); };
  $("#sfCourse").onchange = (e) => { SF.course = e.target.value; saveSF(); viewStuck(); };
  if ($("#sfReset")) $("#sfReset").onclick = () => { SF = { book: "", course: "", st: "open", q: "" }; saveSF(); viewStuck(); };
  $("#stuckList").onchange = (e) => { const c = e.target.closest("[data-done]"); if (c) { find(c.dataset.done).done = c.checked; save(); viewStuck(); } };
  $("#stuckList").onclick = (e) => {
    const del = e.target.closest("[data-del]"), ask = e.target.closest("[data-ask]");
    if (del && confirm("删除这个卡点？")) { S.stuck = S.stuck.filter((s) => s.id != del.dataset.del); S.stuckDel.push(Number(del.dataset.del)); save(); viewStuck(); }
    if (ask) { const s = find(ask.dataset.ask); pendingAsk = `我在这里卡住了：${s.text}\n请帮我讲清楚。`; location.hash = `#/p/${s.pointId}`; }
  };
}
function renderStuckList() {
  const kw = SF.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (s) => {
    const pt = POINT_BY_ID[s.pointId];
    if (SF.st === "open" && s.done) return false;
    if (SF.st === "done" && !s.done) return false;
    if (SF.book && pt?.book !== SF.book) return false;
    if (SF.course && String(pt?.course) !== String(SF.course)) return false;
    if (!kw.length) return true;
    const qa = stuckQA(s);
    const hay = [s.text, qa?.q, qa?.a, pt?.title, pt?.courseTitle].join("\n").toLowerCase();
    return kw.every((k) => hay.includes(k)); // 多个词用空格隔开 = 都要包含
  };
  const list = S.stuck.filter(hit);
  // 按 科目 › コース 分组，组内按ポイント顺序、再按时间新→旧
  const order = new Map(POINTS.map((p, i) => [p.id, i]));
  list.sort((a, b) => (order.get(a.pointId) ?? 1e9) - (order.get(b.pointId) ?? 1e9) || b.id - a.id);
  const groups = [];
  for (const s of list) {
    const pt = POINT_BY_ID[s.pointId];
    const g = pt ? `${pt.bookTitle} › 第${pt.course}コース ${pt.courseTitle}` : "其他";
    if (groups.at(-1)?.g !== g) groups.push({ g, items: [] });
    groups.at(-1).items.push(s);
  }
  const mark = (t) => { let h = esc(t); for (const k of kw) h = h.replace(new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/&/g, "&amp;").replace(/</g, "&lt;"), "gi"), (m) => `<mark>${m}</mark>`); return h; };
  $("#stuckList").innerHTML = !S.stuck.length ? `<div class="empty">还没有卡点。</div>`
    : !list.length ? `<div class="empty">没有符合条件的卡点。</div>`
    : `<p class="small muted" style="margin:4px 0 0">共 ${list.length} 条</p>` + groups.map(({ g, items }) => `<div class="stuck-group"><div class="stuck-gh">${esc(g)}<span class="muted small">　${items.length}</span></div>
      ${items.map((s) => { const pt = POINT_BY_ID[s.pointId], qa = stuckQA(s);
        const inQA = kw.length && qa && kw.some((k) => `${qa.q}\n${qa.a}`.toLowerCase().includes(k)) && !kw.every((k) => s.text.toLowerCase().includes(k));
        return `<div class="stuck-item ${s.done ? "done" : ""}">
        <input type="checkbox" data-done="${s.id}" ${s.done ? "checked" : ""} title="已解决">
        <div style="flex:1;min-width:0"><div class="txt">${mark(s.text)}</div><div class="small muted">${s.created} · <a href="#/p/${s.pointId}">${ja(pt?.title)}</a></div>
          ${qa ? `<details class="stuck-qa" ${inQA ? "open" : ""}><summary class="small">当初的问答${inQA ? "（关键词在这里）" : ""}</summary>
            ${qa.q ? `<div class="stuck-q"><b>我问：</b>${mark(qa.q).replace(/\n/g, "<br>")}</div>` : ""}
            <div class="stuck-a md">${md(qa.a)}</div></details>` : ""}</div>
        <button class="btn sm" data-ask="${s.id}">去问 AI</button><button class="btn sm" data-del="${s.id}">删除</button>
      </div>`; }).join("")}</div>`).join("");
}
let pendingAsk = null;

// ---------------- 做题页侧栏：讲义 + AI 老师 ----------------
// 开着的话，换下一题时保持打开，自动切到新题的相关ポイント；对话存在那个ポイント的聊天记录里（课程页也能看到）
const SIDE = { open: false, tab: "chat", pid: null, pts: [], busy: false, gen: {} };
try { SIDE.open = localStorage.getItem("takken.sideOpen") === "1"; } catch {}
function mountSide(el, pts) {
  SIDE.pts = pts.filter((p) => POINT_BY_ID[p]);
  if (!SIDE.pts.includes(SIDE.pid)) SIDE.pid = SIDE.pts[0] || null;
  renderSide();
}
function openSide(pts, tab) {
  SIDE.open = true; SIDE.tab = tab || SIDE.tab;
  try { localStorage.setItem("takken.sideOpen", "1"); } catch {}
  if (pts) mountSide(null, pts); else renderSide();
}
function renderSide() {
  const el = $("#kkSide"); if (!el) return;
  el.closest(".kk-split")?.classList.toggle("open", SIDE.open && !!SIDE.pid);
  if (!SIDE.open || !SIDE.pid) { el.innerHTML = ""; return; }
  const pt = POINT_BY_ID[SIDE.pid];
  el.innerHTML = `<div class="card side-card">
    <div class="row side-top">
      ${SIDE.pts.length > 1 ? `<select class="btn sm side-pt" id="sidePt">${SIDE.pts.map((id) => `<option value="${id}" ${id === SIDE.pid ? "selected" : ""}>${esc(POINT_BY_ID[id].courseTitle)} › ${esc(POINT_BY_ID[id].title)}</option>`).join("")}</select>`
        : `<b class="side-pt-t">${ja(pt.courseTitle)} › ${ja(pt.title)}</b>`}
      <span class="spacer"></span><a class="small" href="#/p/${pt.id}" title="打开这一节的课程页">课程页 ↗</a>
      <button class="icon-btn" id="sideClose" title="收起侧栏" aria-label="收起侧栏">✕</button>
    </div>
    <div class="tabs side-tabs"><button data-st="chat" class="${SIDE.tab === "chat" ? "on" : ""}">AI 老师</button><button data-st="explain" class="${SIDE.tab === "explain" ? "on" : ""}">讲义</button></div>
    <div id="sideBody" class="side-body"></div>
  </div>`;
  $("#sideClose").onclick = () => { SIDE.open = false; try { localStorage.setItem("takken.sideOpen", "0"); } catch {} renderSide(); };
  if ($("#sidePt")) $("#sidePt").onchange = (e) => { SIDE.pid = e.target.value; renderSide(); };
  el.querySelectorAll("[data-st]").forEach((b) => b.onclick = () => { SIDE.tab = b.dataset.st; renderSide(); });
  SIDE.tab === "chat" ? renderSideChat() : renderSideExplain();
}
function renderSideExplain() {
  const id = SIDE.pid, box = $("#sideBody");
  const show = (text) => { if (SIDE.pid !== id || SIDE.tab !== "explain" || !$("#sideBody")) return;
    $("#sideBody").innerHTML = text ? `<div class="md" id="sideMd">${md(text)}</div>` : `<div class="empty small">这一节的讲义还没生成。</div>`;
    if ($("#sideMd")) linkLaws($("#sideMd")); };
  const own = P(id).explain;
  if (own || SIDE.gen[id] !== undefined) return show(own || SIDE.gen[id]);
  box.innerHTML = `<div class="empty small">讲义加载中…</div>`;
  loadGen(id).then((g) => { SIDE.gen[id] = g.explain || ""; show(SIDE.gen[id]); }).catch((e) => { box.innerHTML = `<div class="empty small">讲义加载失败：${esc(e.message)}</div>`; });
}
function renderSideChat() {
  const id = SIDE.pid, chat = P(id).chat || [];
  $("#sideBody").innerHTML = `<div class="msgs side-msgs" id="sideMsgs">${chat.length
      ? chat.map((m) => `<div class="msg ${m.role}"><div class="bubble ${m.role === "assistant" ? "md" : ""}">${m.role === "assistant" ? md(m.content) : userMsgHtml(m.content)}</div></div>`).join("")
      : `<div class="empty small">做错了、没把握的题，点「问 AI 老师」会把题目自动带过来。<br>对话会存进这一节，课程页也能看到。</div>`}</div>
    ${ENV.ai ? `<div class="composer"><textarea id="sideIn" rows="2" placeholder="接着问…（Enter 发送，Shift+Enter 换行）"></textarea><button class="btn primary" id="sideSend" ${SIDE.busy ? "disabled" : ""}>发送</button></div>`
      : `<div class="no-ai-note">这台设备不连接 AI，只能看之前的对话。</div>`}`;
  const m = $("#sideMsgs"); m.scrollTop = 1e9;
  m.querySelectorAll(".md").forEach((x) => linkLaws(x));
  if (ENV.ai) {
    $("#sideSend").onclick = () => sideSend($("#sideIn").value);
    $("#sideIn").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sideSend($("#sideIn").value); } };
  }
}
// 自动带过去的题目很长：只显示第一行，点开看全文
function userMsgHtml(t) {
  const br = (x) => esc(x).replace(/\n/g, "<br>");
  if (t.length < 160 || !t.includes("\n")) return br(t);
  const i = t.indexOf("\n");
  return `<details class="q-fold"><summary>${esc(t.slice(0, i))}<span class="small">（题目已附上，点开看）</span></summary>${br(t.slice(i + 1))}</details>`;
}
async function sideSend(text) {
  text = (text || "").trim();
  if (!text || SIDE.busy || !SIDE.pid || !ENV.ai) return;
  const id = SIDE.pid, p = P(id);
  p.chat ||= [];
  SIDE.tab = "chat"; SIDE.busy = true;
  p.chat.push({ role: "user", content: text });
  renderSide();
  const m = $("#sideMsgs"); m.querySelector(".empty")?.remove();
  const wrap = document.createElement("div"); wrap.className = "msg assistant"; wrap.innerHTML = `<div class="bubble md typing"></div>`;
  m.appendChild(wrap); m.scrollTop = 1e9;
  const answer = await streamAI({ pointId: id, history: p.chat, notes: notesForAI(p) }, (t) => {
    const b = $("#sideMsgs")?.querySelector(".msg.assistant:last-child .bubble.typing"); if (!b) return;
    b.innerHTML = md(t); const mm = $("#sideMsgs"); if (mm.scrollHeight - mm.scrollTop - mm.clientHeight < 200) mm.scrollTop = 1e9;
  });
  p.chat.push({ role: "assistant", content: answer });
  SIDE.busy = false; touchDay(); save();
  if (SIDE.pid === id && SIDE.tab === "chat") renderSide();
}

// ---------------- 路由 ----------------
function route() {
  const [, r, id, mode] = location.hash.split("/");
  renderNav();
  window.scrollTo(0, 0);
  $("#app").onclick = null;
  if (!booted && r !== "sync") return viewSync();
  if (r === "go") return viewFlow(location.hash.split("?")[0].split("/").slice(2));
  if (!r && isAI()) { location.replace("#/go"); return; } // AI 模式的首页是「今天」
  if (r === "kk") return id === "run" ? viewRun() : id === "wrong" ? viewWrong() : id === "doubt" ? viewDoubt() : id === "mock" ? viewMock() : BOOK_BY_ID[id] ? viewBook(id) : viewKK();
  if (r === "toc") return viewToc(id);
  if (r === "map") return viewMindmap(id, mode);
  if (r === "nums") return viewNums(id);
  if (r === "terms") return viewTerms(id);
  if (r === "cmp") return viewCompare(id);
  if (r === "traps") return viewTraps();
  if (r === "lawchange") return lawChangeQs().catch(() => []).then(viewLawChange);
  if (r === "review") return viewReview();
  if (r === "stuck") return viewStuck();
  if (r === "sync") return viewSync();
  if (r === "stats") return viewStats();
  if (r === "import") return viewImport(location.hash.slice("#/import/".length));
  if (r === "p") { const ask = pendingAsk; pendingAsk = null; return viewPoint(id, { review: mode === "review", ask }); }
  return viewHome();
}
window.addEventListener("hashchange", route);

// ---------------- 同步设置 ----------------
function syncTip() {
  if (!ghCfg()) return "还没有填写令牌，学习记录只保存在这台设备";
  if (sync.state === "syncing") return "同步中…";
  if (sync.state === "error") return `同步失败：${sync.error}`;
  if (sync.state === "ok") return `已同步 ${new Date(sync.at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;
  return "";
}
function viewSync() {
  const c = ghCfg();
  const pts = Object.values(S.points);
  const learned = pts.filter((p) => p.status && p.status !== "new").length;
  const mastered = pts.filter((p) => p.status === "mastered").length;
  const cards = pts.reduce((n, p) => n + Object.values(p.cardStat || {}).filter((x) => x.known).length, 0);
  const chats = pts.reduce((n, p) => n + (p.chat?.length || 0), 0);
  $("#app").innerHTML = `<h1>同步</h1>
  <div class="card kv">
    <div><span>当前设备</span><b>${ENV.local ? "电脑 · 本地版（AI 走 Claude 套餐）" : ENV.aiMode === "local" ? "电脑 · 线上版（AI 借本机服务，走 Claude 套餐）" : ENV.aiMode === "api" ? "线上版（AI 走 API Key，按量计费）" : "其他设备（无 AI）"}</b></div>
    <div><span>同步</span><b>${esc(syncTip())}</b>${c ? `<button class="btn sm" id="syncNow">立即同步</button>` : ""}</div>
    <div><span>学习记录</span><b>${booted ? `学过 ${learned} 节 · 掌握 ${mastered} 节 · 闪卡记住 ${cards} 张 · 对话 ${chats} 条 · 学习 ${Object.keys(S.days).length} 天` : "—"}</b></div>
  </div>
  <div class="card">
    <div class="row">
      <input id="ghToken" class="btn" type="password" autocomplete="off" style="flex:1;min-width:220px" placeholder="${c ? "令牌已保存，要换就重新填" : "填写令牌"}">
      <button class="btn primary" id="ghSave">${c ? "更换" : "连接"}</button>
      ${c ? `<button class="btn" id="ghOut">删除令牌</button>` : ""}
    </div>
    <div class="small" id="ghMsg" style="margin-top:6px"></div>
  </div>
  ${ENV.local ? "" : `<div class="card">
    <div class="row"><h2 style="margin:0">AI（Claude API Key）</h2><span class="spacer"></span>
      <span class="small ${apiKey() ? "" : "muted"}">${apiKey() ? "这台设备已保存" : "这台设备还没填"}</span></div>
    <p class="small muted" style="margin:6px 0 8px">连不上电脑上的本机服务时（比如手机），用 API Key 直接问 Claude。按用量计费，跟 Claude 套餐分开；电脑上本机服务开着时仍然优先走套餐。
      Key 在 <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">platform.claude.com</a> 创建，只保存在这台设备的浏览器里，不会同步到仓库。建议在 Console 里给它设一个每月花费上限。</p>
    <div class="row">
      <input id="apiKey" class="btn" type="password" autocomplete="off" style="flex:1;min-width:220px" placeholder="${apiKey() ? "Key 已保存，要换就重新填" : "sk-ant-…"}">
      <button class="btn primary" id="keySave">${apiKey() ? "更换" : "保存"}</button>
      ${apiKey() ? `<button class="btn" id="keyOut">删除 Key</button>` : ""}
    </div>
    <div class="small" id="keyMsg" style="margin-top:6px"></div>
  </div>`}
  <div class="card">
    <div class="row"><h2 style="margin:0">定位书签</h2><span class="spacer"></span>
      <span class="small ${bmInstalled() ? "" : "muted"}">${bmInstalled() ? "这台设备已装好" : "这台设备还没装"}</span></div>
    ${isTouch() ? `<p class="small muted" style="margin:8px 0 0">手机 / 平板上拖不了书签，这一项请在电脑上装。</p>` : bmSetupHtml()}
    ${isTouch() ? "" : `<div class="row"><span class="spacer"></span>${bmInstalled()
      ? `<button class="btn sm" id="bmReset">书签丢了，重新装</button>`
      : `<button class="btn sm primary" id="bmMark">已经装好了</button>`}</div>`}
  </div>
  ${booted ? `<div class="card"><div class="row"><div style="flex:1"><b>清除学习记录</b><div class="small muted">从头开始学：进度、笔记、对话、闪卡记忆、复习计划、卡点全部清空${c ? "，所有设备一起清空" : ""}。讲义和闪卡内容不受影响。</div></div>
    <button class="btn danger" id="resetAll">清除</button></div></div>` : ""}
  ${ENV.local ? "" : `<p class="small muted"><a href="javascript:void 0" id="clearCache">清除本机内容缓存</a>（内容更新后用）</p>`}`;
  $("#ghSave").onclick = async () => {
    const token = $("#ghToken").value.trim();
    if (!token) return ($("#ghMsg").textContent = "请先填写令牌");
    const old = c;
    setGhCfg({ repo: c?.repo || DEFAULT_REPO, token });
    $("#ghMsg").textContent = "连接中…";
    try {
      await testToken();
      $("#ghMsg").textContent = "已连接，正在同步…";
      await doSync();
      if (!ENV.local && !booted) return boot2();
      viewSync();
    } catch (e) { setGhCfg(old); $("#ghMsg").textContent = `${e.message}`; }
  };
  if ($("#keySave")) $("#keySave").onclick = async () => {
    const k = $("#apiKey").value.trim();
    if (!k) return ($("#keyMsg").textContent = "请先填写 API Key");
    $("#keyMsg").textContent = "检查中…";
    try { await testKey(k); } catch (e) { return ($("#keyMsg").textContent = e.message); }
    setApiKey(k); useApiFallback(); aiChanged(); viewSync();
    $("#keyMsg").textContent = "已保存，可以问 AI 了";
  };
  if ($("#keyOut")) $("#keyOut").onclick = () => { if (confirm("从这台设备删除 API Key？")) { setApiKey(""); useApiFallback(); aiChanged(); viewSync(); } };
  if ($("#ghOut")) $("#ghOut").onclick = () => { if (confirm("从这台设备删除令牌？（仓库里的记录不受影响）")) { setGhCfg(null); viewSync(); renderNav(); } };
  if ($("#bmMark")) $("#bmMark").onclick = () => { setBmInstalled(true); viewSync(); };
  if ($("#bmReset")) $("#bmReset").onclick = () => { setBmInstalled(false); viewSync(); };
  if ($("#syncNow")) $("#syncNow").onclick = async () => { await doSync(); viewSync(); };
  if ($("#clearCache")) $("#clearCache").onclick = async () => { await clearContentCache(); alert("已清除"); };
  if ($("#resetAll")) $("#resetAll").onclick = async () => {
    if (!confirm("确定清除全部学习记录，从头开始？")) return;
    if (prompt("这一步不能撤销。请输入「清除」确认：") !== "清除") return;
    S = { points: {}, stuck: [], days: {}, stuckDel: [], bmOk: S.bmOk, bm2: S.bm2, dojoLog: [], kkLog: [], resetAt: Date.now(),
      flow: Object.fromEntries(["cfg", "p2"].filter((k) => S.flow?.[k]).map((k) => [k, S.flow[k]])) }; // AI 学习模式的设置（每天几节 / 几肢）和「已开始 Phase 2」不算学习记录，留着
    stampBaseline(S);
    writeLocalState(S);
    if (ghCfg()) await doSync();
    location.hash = "#/";
  };
}

// ---------------- 一問一答成绩（从书签导入） ----------------
// S.dojoLog = [[题号, 结果(1 对 / 2 错 / 0 跳过), 分野号, 时间(秒)], …]
const dojoLog = () => (S.dojoLog ||= []);
function dojoStats(filter = () => true) {
  let ok = 0, ng = 0;
  for (const [, r, c, t] of dojoLog()) if (filter(c, t)) { if (r === 1) ok++; else if (r === 2) ng++; }
  return { ok, ng, n: ok + ng };
}
function dojoSummary(pt) {
  if (!pt.dojo) return "";
  const s = dojoStats((c) => c === pt.dojo.n);
  return s.n ? `<span class="small muted" title="这个分野在一問一答里的成绩（来自书签导入）">一問一答 本分野 <b>${s.ok}/${s.n}</b> · ${Math.round((s.ok / s.n) * 100)}%</span>` : "";
}
function viewImport(raw) {
  setBmInstalled(true);
  const since = Math.floor((S.resetAt || 0) / 1000);
  const have = new Set(dojoLog().map((x) => `${x[0]}@${x[3]}`));
  const rows = decodeURIComponent(raw || "").split(";").map((x) => x.split(","))
    .filter((x) => x.length === 4 && /^\d+$/.test(x[2]) && /^\d+$/.test(x[3]))
    .map(([sid, r, c, t]) => [sid, Number(r), Number(c), Number(t)])
    .filter((x) => x[3] > since);
  const fresh = rows.filter((x) => !have.has(`${x[0]}@${x[3]}`));
  fresh.forEach((x) => { dojoLog().push(x); const d = new Date(x[3] * 1000).toLocaleDateString("sv-SE"); S.days[d] = (S.days[d] || 0) + 1; });
  dojoLog().sort((a, b) => a[3] - b[3]);
  if (fresh.length) save();
  history.replaceState(null, "", location.pathname + "#/import");
  const ok = fresh.filter((x) => x[1] === 1).length, ng = fresh.filter((x) => x[1] === 2).length, pass = fresh.length - ok - ng;
  const byCat = {};
  fresh.forEach(([, r, c]) => { const b = (byCat[c] ||= { ok: 0, ng: 0 }); if (r === 1) b.ok++; else if (r === 2) b.ng++; });
  $("#app").innerHTML = `<h1>一問一答成绩</h1>
  <div class="card">${fresh.length ? `
    <p style="margin-top:0">新记下 <b>${fresh.length}</b> 题：对 <b>${ok}</b>　错 <b>${ng}</b>${pass ? `　跳过 ${pass}` : ""}${ok + ng ? `　正确率 <b>${Math.round((ok / (ok + ng)) * 100)}%</b>` : ""}</p>
    ${Object.entries(byCat).map(([c, b]) => `<div class="hrow"><span class="hl">${c}. ${esc(DOJO_FIELDS[c] || "")}</span>
      <div class="hbar single">${b.ok + b.ng ? `<span style="display:flex;gap:2px;width:100%">${b.ok ? `<i class="ok" style="flex:${b.ok}"></i>` : ""}${b.ng ? `<i class="ng" style="flex:${b.ng}"></i>` : ""}</span>` : ""}</div>
      <span class="hv">${b.ok}/${b.ok + b.ng}</span></div>`).join("")}`
    : `<p style="margin:0">没有新的答题记录（${rows.length ? `这 ${rows.length} 条之前已经记过了` : "没有権利関係的一問一答记录"}）。</p>`}
  </div>
  <p class="small muted">累计一問一答 ${dojoStats().n} 题 · 对 ${dojoStats().ok} 题。去 <a href="#/stats">统计</a> 看全部。这个页面可以直接关掉。</p>`;
}

// ---------------- 统计 ----------------
// 统计：先看四科全貌，再按科目看各コース
let statsBook = (() => { try { return localStorage.getItem("takken.statsBook") || "kenri"; } catch { return "kenri"; } })();
let statsDay = null;
function viewStats() {
  const pts = (pt) => S.points[pt.id] || {};
  const all = POINTS.map((pt) => ({ pt, p: pts(pt) }));
  const cnt = (st) => all.filter((x) => (x.p.status || "new") === st).length;
  const mastered = cnt("mastered"), learned = cnt("learned"), learning = cnt("learning");
  const sum = (f, xs = all) => xs.reduce((n, x) => n + f(x.p), 0);
  const knownOf = (p) => Object.values(p.cardStat || {}).filter((c) => c.known).length;
  const known = sum(knownOf);
  const tries = sum((p) => Object.values(p.cardStat || {}).reduce((n, c) => n + (c.ok || 0) + (c.ng || 0), 0));
  const ds = dojoStats();
  const kt = kkTotals();
  const qOk = sum((p) => p.quiz?.ok || 0) + ds.ok + kt.ok, qNg = sum((p) => p.quiz?.ng || 0) + ds.ng + (kt.n - kt.ok);
  const stuckOpen = S.stuck.filter((x) => !x.done).length, stuckDone = S.stuck.length - stuckOpen;
  const dayKeys = Object.keys(S.days).sort();
  const first = dayKeys[0];
  let streak = 0; for (let i = S.days[today()] ? 0 : 1; S.days[addDays(-i)]; i++) streak++;
  // 每天的学习分钟（S.daylog 记的听 / 看 / 读）；有记录之前的日子只知道「学过」
  const total = Object.keys(S.daylog || {}).reduce((n, d) => n + minsAt(d), 0);
  const days = Array.from({ length: 30 }, (_, i) => { const d = addDays(i - 29); return { d, n: minsAt(d) }; });
  const dMax = Math.max(1, ...days.map((x) => x.n));
  const due = Array.from({ length: 14 }, (_, i) => { const d = addDays(i); return { d, n: all.filter((x) => x.p.review && (i === 0 ? x.p.review.due <= d : x.p.review.due === d)).length }; });
  const dueMax = Math.max(1, ...due.map((x) => x.n));
  const md2 = (d) => d.slice(5).replace("-", "/");
  const tile = (v, k, sub = "") => `<div class="stat"><div class="v">${v}${sub ? `<span class="muted small"> ${sub}</span>` : ""}</div><div class="k">${k}</div></div>`;
  const colChart = (data, max, label) => `<div class="cols">${data.map((x) =>
    `<div class="col" title="${x.d}：${label} ${x.n}"><div class="col-bar" style="height:${(x.n / max) * 100}%"></div>${x.n ? `<span class="col-v">${x.n}</span>` : ""}</div>`).join("")}</div>
    <div class="cols-x"><span>${md2(data[0].d)}</span><span>${md2(data[Math.floor(data.length / 2)].d)}</span><span>${md2(data.at(-1).d)}</span></div>`;
  // 学习日历：最近 16 周，一列一周（周一在上）；颜色深浅 = 学习分钟（没有分钟记录、但那天有学习动作的给最浅一档）
  const W = 16, t0 = new Date(today()); const dow = (t0.getDay() + 6) % 7;
  const cells = [];
  for (let i = W * 7 - 1 - (6 - dow); i >= -(6 - dow); i--) { const d = addDays(-i); const m = minsAt(d), act = S.days[d] || 0;
    const lv = d > today() ? -1 : m >= 90 ? 4 : m >= 45 ? 3 : m >= 15 ? 2 : m > 0 || act ? 1 : 0; cells.push({ d, m, act, lv }); }
  statsDay ||= today();

  $("#app").innerHTML = `<h1>学习记录</h1>
  <p class="muted small" style="margin-top:0">${first ? `从 ${first} 开始，已经学了 ${dayKeys.length} 天${streak ? `，连续 ${streak} 天` : ""}${total ? `，记录到的学习时长共 ${total >= 60 ? `${Math.floor(total / 60)} 小时 ${total % 60} 分` : `${total} 分钟`}` : ""}。` : "还没有学习记录。"}</p>
  <div class="stats">
    ${tile(learned + mastered, "学过的ポイント", `/ ${POINTS.length} · 已掌握 ${mastered}`)}
    ${tile(learning, "学习中")}
    ${tile(known, "闪卡已记住", `张 · 练 ${tries} 次`)}
    ${tile(qOk + qNg ? Math.round((qOk / (qOk + qNg)) * 100) + "%" : "—", "真题正确率", qOk + qNg ? `${qOk}/${qOk + qNg}` : "")}
    ${tile(stuckOpen, "没解决的卡点", stuckDone ? `· 已解决 ${stuckDone}` : "")}
  </div>
  <div class="grid-2 cal-2">
    <div class="card"><h2>学习日历</h2><p class="small muted" style="margin-top:-6px">颜色越深学得越久，点某一天看那天学了什么。</p>
      <div class="cal" style="grid-template-columns:repeat(${W}, 1fr)">${cells.map((c) => `<button class="cal-d lv${c.lv} ${c.d === statsDay ? "on" : ""}" data-day="${c.d}" ${c.lv < 0 ? "disabled" : ""} title="${c.d}${c.m ? `：${c.m} 分钟` : c.act ? "：有学习" : ""}"></button>`).join("")}</div>
      <div class="cal-x small muted"><span>${md2(cells[0].d)}</span><span class="legend"><span>少</span>${[0, 1, 2, 3, 4].map((l) => `<i class="cal-d lv${l}"></i>`).join("")}<span>多</span></span><span>${md2(today())}</span></div></div>
    <div class="card"><div class="row"><h2 style="margin:0" id="dayH"></h2><span class="spacer"></span><button class="btn sm" id="dayPrev">‹ 前一天</button><button class="btn sm" id="dayNext">后一天 ›</button></div>
      <div id="dayBody" style="margin-top:10px"></div></div>
  </div>
  <div class="card" id="predict"><h2>预测得分</h2><div class="empty">计算中…</div></div>
  <div class="grid-2">
    <div class="card"><h2>最近 30 天学习时长</h2><p class="small muted" style="margin-top:-6px">每天听朗读、看讲解视频、读讲义的分钟数（12/11 起开始记录）。</p>${colChart(days, dMax, "分钟")}</div>
    <div class="card"><h2>接下来 14 天要复习</h2><p class="small muted" style="margin-top:-6px">第一根包括今天和已经过期的。</p>${colChart(due, dueMax, "要复习")}</div>
  </div>
  ${trendCard()}
  <h2 class="sec-h" id="sbHead">分科详情</h2>
  <div class="book-tabs" id="sbTabs">${BOOKS.map((b) => { const x = bookStat(b);
    return `<a href="javascript:void 0" class="book-tab bk-${b.id}" data-sb="${b.id}"><b>${esc(b.title)}</b><span class="small">${x.total ? `学过 ${x.m + x.d}/${x.total}` : "待导入"}</span></a>`; }).join("")}</div>
  <div id="sbBody"></div>
  ${stRules()}`;
  mountTrend();
  const showDay = (d) => {
    statsDay = d;
    const wk = "日一二三四五六"[new Date(d).getDay()];
    $("#dayH").textContent = `${d === today() ? "今天" : d === addDays(-1) ? "昨天" : md2(d)}（周${wk}）学了什么`;
    $("#dayBody").innerHTML = dayHtml(d);
    document.querySelectorAll(".cal-d[data-day]").forEach((c) => c.classList.toggle("on", c.dataset.day === d));
    $("#dayNext").disabled = d >= today();
  };
  const shift = (n) => { const t = new Date(statsDay); t.setDate(t.getDate() + n); showDay(t.toLocaleDateString("sv-SE")); };
  $("#dayPrev").onclick = () => shift(-1); $("#dayNext").onclick = () => shift(1);
  showDay(statsDay);
  predictScore().then((rows) => {
    const box = $("#predict"); if (!box) return;
    const ok = rows.filter((x) => x.est !== null), allOk = ok.length === rows.length;
    const sm = ok.reduce((a, x) => a + x.est, 0), maxQ = ok.reduce((a, x) => a + x.b.examQ, 0);
    box.innerHTML = `<div class="row"><h2 style="margin:0">预测得分</h2><span class="spacer"></span>
      ${allOk ? `<b class="pred-total ${sm >= 38 ? "ok" : sm >= 33 ? "mid" : "ng"}">${Math.round(sm)} / ${EXAM_TOTAL}</b>` : ok.length ? `<span class="small muted">已有数据的科目：约 ${Math.round(sm)} / ${maxQ}</span>` : ""}</div>
      <p class="small muted" style="margin:4px 0 8px">每科用最近 30 次四选一（含模考）的正确率 × 本试题数估算；少于 10 次显示「数据不足」。${PASS_HINT}。</p>
      ${rows.map((x) => `<div class="hrow"><span class="hl">${esc(x.b.title)}</span>
        ${x.est !== null ? `<div class="hbar single"><i class="${x.acc >= 0.7 ? "ok" : "ng"}" style="width:${x.acc * 100}%"></i></div><span class="hv">${x.est.toFixed(1)} / ${x.b.examQ}</span>`
          : `<span class="small muted" style="flex:1">${!x.has ? "题库待导入" : `数据不足（已做 ${x.n}/10 题）`}</span><span class="hv">— / ${x.b.examQ}</span>`}</div>`).join("")}`;
  }).catch(() => {});
  const show = (id) => {
    statsBook = BOOK_BY_ID[id] ? id : "kenri";
    try { localStorage.setItem("takken.statsBook", statsBook); } catch {}
    document.querySelectorAll("#sbTabs .book-tab").forEach((t) => t.classList.toggle("on", t.dataset.sb === statsBook));
    renderStatsBook(statsBook, all, knownOf);
  };
  $("#app").onclick = (e) => {
    const t = e.target.closest("[data-sb]"); if (t) return show(t.dataset.sb);
    const c = e.target.closest(".cal-d[data-day]"); if (c) showDay(c.dataset.day);
  };
  show(statsBook);
}
function renderStatsBook(bookId, all, knownOf) {
  const b = BOOK_BY_ID[bookId], box = $("#sbBody");
  if (!b.courses.length) {
    box.innerHTML = `<div class="card bk-${b.id} sb-wait"><h2>${esc(b.title)}（${esc(b.zh)}）</h2>
      <p style="margin:0">这一科的教材音频还没到，コース和ポイント还没导入。导入后这里会显示各コース的掌握进度、闪卡和过去问正确率。</p>
      <p class="small muted" style="margin:8px 0 0">本试 ${b.examQ} 题（${esc(b.qNo)}）${b.note ? ` · ${esc(b.note)}` : ""}</p></div>`;
    return;
  }
  const courses = b.courses.map((c) => {
    const xs = all.filter((x) => x.pt.book === b.id && x.pt.course === c.n);
    return { c, total: xs.length, m: xs.filter((x) => x.p.status === "mastered").length, d: xs.filter((x) => x.p.status === "learned").length, l: xs.filter((x) => x.p.status === "learning").length,
      known: xs.reduce((n, x) => n + knownOf(x.p), 0) };
  });
  const kMax = Math.max(1, ...courses.map((x) => x.known));
  let dojo = "";
  if (b.id === "kenri") {
    const fields = Object.entries(DOJO_FIELDS).map(([n, name]) => {
      n = Number(n);
      const d = dojoStats((c) => c === n);
      const man = all.filter((x) => x.pt.dojo?.n === n).reduce((a, x) => ({ ok: a.ok + (x.p.quiz?.ok || 0), ng: a.ng + (x.p.quiz?.ng || 0) }), { ok: 0, ng: 0 });
      return { n, name, ok: d.ok + man.ok, ng: d.ng + man.ng };
    });
    const fMax = Math.max(1, ...fields.map((x) => x.ok + x.ng));
    dojo = `<div class="card"><h2>外部网站真题（宅建試験ドットコム分野）</h2>
      <div class="legend" style="margin:-4px 0 10px"><span><i class="dot" style="background:var(--good)"></i>对</span><span><i class="dot" style="background:var(--bad)"></i>错</span><span class="small">一問一答书签导入 + 手动记</span></div>
      ${fields.map((x) => `<div class="hrow" title="${esc(x.name)}：对 ${x.ok}，错 ${x.ng}"><span class="hl">${x.n}. ${esc(x.name)}</span>
        <div class="hbar">${x.ok + x.ng ? `<span style="display:flex;gap:2px;width:${((x.ok + x.ng) / fMax) * 100}%">${x.ok ? `<i class="ok" style="flex:${x.ok}"></i>` : ""}${x.ng ? `<i class="ng" style="flex:${x.ng}"></i>` : ""}</span>` : ""}</div>
        <span class="hv">${x.ok + x.ng ? `${x.ok}/${x.ok + x.ng}` : "—"}</span></div>`).join("")}</div>`;
  }
  box.innerHTML = `<div class="grid-2 ${dojo ? "quad" : "trio"} bk-${b.id}">
    <div class="card"><h2>各コース进度</h2>
      ${stLegend()}
      ${courses.map((x) => { const n = x.total - x.m - x.d - x.l; return `<div class="hrow" title="${esc(x.c.title)}：已掌握 ${x.m}，学过 ${x.d}，学习中 ${x.l}，未学 ${n}">
        <span class="hl">${x.c.n}. ${esc(x.c.title)}</span>
        <div class="hbar">${x.m ? `<i class="seg-m" style="flex:${x.m}"></i>` : ""}${x.d ? `<i class="seg-d" style="flex:${x.d}"></i>` : ""}${x.l ? `<i class="seg-l" style="flex:${x.l}"></i>` : ""}${n ? `<i class="seg-n" style="flex:${n}"></i>` : ""}</div>
        <span class="hv">${x.m + x.d}/${x.total}</span></div>`; }).join("")}</div>
    <div class="card"><h2>过去问正确率（按コース）</h2><p class="small muted" style="margin-top:-6px">站内过去问（四选一 + ○×）累计作答，70% 以上为绿色。</p><div id="kkAcc"><div class="empty">加载…</div></div></div>
    <div class="card"><h2>闪卡记住张数</h2>
      ${courses.map((x) => `<div class="hrow"><span class="hl">${x.c.n}. ${esc(x.c.title)}</span>
        <div class="hbar single">${x.known ? `<i style="width:${(x.known / kMax) * 100}%"></i>` : ""}</div><span class="hv">${x.known}</span></div>`).join("")}</div>
    ${dojo}
  </div>`;
  courseAccuracy().then((rows) => {
    const el = $("#kkAcc"); if (!el || statsBook !== bookId) return;
    el.innerHTML = rows.filter((x) => x.b.id === bookId).map((x) => { const r = x.n ? x.ok / x.n : 0;
      return `<div class="hrow" title="${esc(x.c.title)}：${x.ok}/${x.n}"><span class="hl">${x.c.n}. ${esc(x.c.title)}</span>
        <div class="hbar">${x.n ? `<i class="${r >= 0.7 ? "ok" : "ng"}" style="width:${r * 100}%;border-radius:4px"></i>` : ""}</div>
        <span class="hv">${x.n ? `${Math.round(r * 100)}%` : "—"}</span></div>`; }).join("");
  }).catch(() => { const el = $("#kkAcc"); if (el) el.textContent = "题库读取失败"; });
}

// ---------------- 主题 ----------------
function applyTheme() {
  const t = document.documentElement.dataset.theme
    || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  $("#themeBtn").innerHTML = t === "dark" ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>' : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
  $("#themeBtn").title = t === "dark" ? "切换到浅色" : "切换到深色";
  return t;
}
initFontSize($("#fontBtn"));
$("#themeBtn").onclick = () => {
  const next = applyTheme() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("takken.theme", next); } catch {}
  applyTheme();
};
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
applyTheme();

// ---------------- 全屏 ----------------
// 电脑上看讲解视频 / 讲义时把浏览器的地址栏、标签栏都藏掉，多出来的高度给左右两栏
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
function applyFs() {
  const on = !!fsEl();
  $("#fsBtn").innerHTML = on
    ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>'
    : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  $("#fsBtn").title = on ? "退出全屏（F 或 Esc）" : "全屏（F）";
  $("#fsBtn").classList.toggle("on", on);
}
function toggleFs() {
  const d = document, r = d.documentElement;
  if (fsEl()) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  else (r.requestFullscreen || r.webkitRequestFullscreen).call(r)?.catch?.(() => {});
}
if (document.fullscreenEnabled || document.webkitFullscreenEnabled) {
  $("#fsBtn").hidden = false;
  $("#fsBtn").onclick = toggleFs;
  document.addEventListener("fullscreenchange", applyFs);
  document.addEventListener("webkitfullscreenchange", applyFs);
  document.addEventListener("keydown", (e) => {
    if ((e.key !== "f" && e.key !== "F") || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    const a = document.activeElement;
    if (/INPUT|TEXTAREA|SELECT/.test(a?.tagName) || a?.isContentEditable) return;
    e.preventDefault(); toggleFs();
  });
  applyFs();
}

// ---------------- 启动 ----------------
let booted = false;
sync.onChange = () => { renderNav(); if (location.hash === "#/sync" && sync.state !== "syncing") viewSync(); };
async function boot2() {
  booted = true;
  S = await loadLocalState();
  stampBaseline(S);
  if (ghCfg()) await doSync();
  route();
  // 有了站内过去问，外部网站的书签不再主动弹窗（同步页里还能装）
}
(async () => {
  await detectEnv();
  if (!ENV.local) useApiFallback(); // 有 Key 先用 API，本机服务连上了再切回套餐
  document.body.classList.toggle("no-ai", !ENV.ai);
  initAIStatus();
  // 外部设备：没有令牌就只能先去填令牌
  if (!ENV.local && !ghCfg()) { renderNav(); location.hash = "#/sync"; viewSync(); return; }
  await boot2();
  // 线上版在电脑上：本机服务开着就切到「有 AI」；Chrome 还没给「本地网络访问」权限时提示一下
  if (!ENV.local && !isTouch()) localNetPermission().then((st) => {
    if (ENV.ai || (st !== "prompt" && st !== "denied")) return;
    const el = $("#aiStatus");
    el.className = "ai-dot warn";
    el.querySelector(".txt").textContent = st === "denied" ? "Chrome 拦住了本机 Claude" : "等你允许连接本机 Claude";
    el.title = st === "denied"
      ? "Chrome 拒绝了这个网站访问本机服务。点地址栏左边的图标 → 网站设置，把「此设备上的应用」（访问本机的应用和服务，不是「本地网络」）改成允许，然后刷新。"
      : "Chrome 会弹出「访问此设备上的其他应用和服务」，点允许就能用电脑上的 Claude。没看到弹窗：点地址栏左边的图标 → 本地网络访问 → 允许，然后刷新。";
  });
  if (!ENV.local) probeLocalAI().then((ok) => { if (ok) aiChanged(); });
  setInterval(() => { if (ghCfg() && document.visibilityState === "visible") doSync(); }, 120_000);
  document.addEventListener("visibilitychange", () => { if (ghCfg()) doSync(); });
})();
