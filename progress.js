// 学习进度：每一节学到哪了，按真实的学习动作判定（不是「点开页面」就算）。
//
// 状态：new 未学 → learning 学习中 → learned 学过 → mastered 已掌握
//   学习中：朗读或讲解视频真的播过（至少一句完整播过）
//   学过：  ① 听懂：朗读或讲解视频有 80% 的句子完整播过（拖进度条跳过的不算）
//          ② 讲义：中文讲义读到最后，并且累计读了 30 秒以上
//          两步都完成 → 自动变成「学过」，第二天开始按 1、3、7、14、30、60 天复习
//   已掌握：复习时连续 2 次「记得」，并且这一节闪卡 + 真题正确率 ≥ 70%（至少做过 5 次）
//   可以手动改成 未学 / 学习中 / 学过（以前没有播放记录的节用）；已掌握只能靠上面的条件达成
//
// 数据（都在学习记录里，会同步）：
//   p.prog = { a: [朗读听完的句号], an: 朗读总句数, v: [讲解字幕听完的句号], vn: 本节讲解总句数, rd: 读讲义秒数, end: 读到最后, d1/d2: ①②完成日期 }
//   p.started / p.learnedOn / p.masteredOn：日期；p.review = { step, due, ok: 连续「记得」次数 }
//   S.daylog[日期][节id] = { a: 听朗读秒, v: 看视频秒, r: 读讲义秒, q: 做题·自测秒（AI 学习模式记的）, ev: [事件] }   事件：start s1 s2 learned mastered rv:good|vague|forgot
export const STEP1 = 0.8, READ_MIN = 30, ACC = 0.7, ACC_MIN_N = 5, STREAK = 2;
export const ST_LABEL = { new: "未学", learning: "学习中", learned: "学过", mastered: "已掌握" };
export const INTV = [1, 3, 7, 14, 30, 60];
const STUDIED = new Set(["learned", "mastered"]);
export const isStudied = (st) => STUDIED.has(st);

let C; // { S, P, today, addDays, save, touchDay }
export function initProgress(ctx) { C = ctx; }

const prog = (p) => (p.prog ||= {});
const day = (id) => { const L = (C.S().daylog ||= {}); return ((L[C.today()] ||= {})[id] ||= {}); };
function event(id, e) { const d = day(id); d.ev ||= []; if (!d.ev.includes(e)) d.ev.push(e); }

// 覆盖率：0〜1
export const cover = (p, k) => { const g = p?.prog; const n = g?.[k + "n"]; return n ? Math.min(1, (g[k]?.length || 0) / n) : 0; };
export const step1 = (p) => cover(p, "a") >= STEP1 || cover(p, "v") >= STEP1;
export const step2 = (p) => !!(p?.prog?.end && (p.prog.rd || 0) >= READ_MIN);
// 这一节闪卡 + 真题（站内过去问按节记的 + 手动记的）累计
export function accOf(p) {
  let ok = 0, n = 0;
  for (const c of Object.values(p?.cardStat || {})) { ok += c.ok || 0; n += (c.ok || 0) + (c.ng || 0); }
  if (p?.quiz) { ok += p.quiz.ok || 0; n += (p.quiz.ok || 0) + (p.quiz.ng || 0); }
  if (p?.kq) { ok += p.kq.ok || 0; n += p.kq.n || 0; }
  return { ok, n, r: n ? ok / n : 0 };
}
export function masteryLeft(p) {
  const out = [];
  const s = p?.review?.ok || 0;
  if (s < STREAK) out.push(`复习连续「记得」${s}/${STREAK} 次`);
  const a = accOf(p);
  if (a.n < ACC_MIN_N) out.push(`闪卡/真题至少做 ${ACC_MIN_N} 次（已做 ${a.n}）`);
  else if (a.r < ACC) out.push(`闪卡/真题正确率 ${Math.round(a.r * 100)}%，要 ≥ ${ACC * 100}%`);
  return out;
}

// 状态往前推（只往前，不会自动往回退）
export function advance(id) {
  const p = C.P(id), st = p.status || "new";
  // 两步各自第一次完成的那天记一笔（每日记录用）
  if (step1(p) && !p.prog?.d1) { prog(p).d1 = C.today(); event(id, "s1"); }
  if (step2(p) && !p.prog?.d2) { prog(p).d2 = C.today(); event(id, "s2"); }
  if (st === "new" && ((p.prog?.a?.length || 0) + (p.prog?.v?.length || 0) > 0 || (p.prog?.rd || 0) >= 10)) {
    p.status = "learning"; p.started ||= C.today(); event(id, "start"); C.touchDay();
  }
  if ((p.status === "learning" || p.status === "new") && step1(p) && step2(p)) markLearned(id);
  if (p.status === "learned" && !masteryLeft(p).length) { p.status = "mastered"; p.masteredOn = C.today(); event(id, "mastered"); }
}
function markLearned(id) {
  const p = C.P(id);
  p.status = "learned"; p.learnedOn = C.today();
  p.review ||= { step: 0, due: C.addDays(INTV[0]), ok: 0 };
  event(id, "learned"); C.touchDay();
}

// 手动改状态（以前学过但没有播放记录的节用）。已掌握不能手动设。
export function setStatus(id, st) {
  const p = C.P(id);
  if (st === "mastered") return;
  if (st === "learned") { if (!isStudied(p.status)) markLearned(id); }
  else { p.status = st; if (st === "new") p.review = null; if (st === "learning") p.started ||= C.today(); }
  C.touchDay(); C.save();
}
// 复习打分
export function rate(id, how) {
  const p = C.P(id), r = (p.review ||= { step: 0, due: C.today(), ok: 0 });
  if (how === "good") { r.step = Math.min(r.step + 1, INTV.length - 1); r.due = C.addDays(INTV[r.step]); r.ok = (r.ok || 0) + 1; }
  if (how === "vague") { r.due = C.addDays(Math.max(1, Math.round(INTV[r.step] / 2))); r.ok = 0; }
  if (how === "forgot") { r.step = 0; r.due = C.addDays(1); r.ok = 0; if (p.status === "mastered") p.status = "learned"; }
  if (!isStudied(p.status)) markLearned(id);
  event(id, "rv:" + how);
  advance(id); C.touchDay(); C.save();
}

// ----- 播放 / 阅读记录 -----
// 一句「完整播过」：正常播放（不是拖动跳过）累计播了这句时长的 60% 以上
// 用法：const tr = listenTracker(id, "a"|"v", total)；播放中每次 timeupdate 调 tr.tick(当前时间, 句号, 句起, 句止, 正在播)
const pend = new Map(); // 节 → 待写入的秒数（攒几秒写一次，免得每 0.3 秒存一次）
let flushTimer = 0;
function flushSoon() { if (!flushTimer) flushTimer = setTimeout(flush, 5000); }
export function flush() {
  clearTimeout(flushTimer); flushTimer = 0;
  if (!pend.size) return;
  for (const [key, sec] of pend) { const [id, k] = key.split("|"); const d = day(id); d[k] = Math.round((d[k] || 0) + sec); if (k === "r") { const p = C.P(id); prog(p).rd = Math.round((p.prog.rd || 0) + sec); advance(id); } }
  pend.clear();
  C.save();
}
addEventListener("pagehide", flush);
addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
const addSec = (id, k, s) => { pend.set(id + "|" + k, (pend.get(id + "|" + k) || 0) + s); flushSoon(); };
// 做题 / AI 自测的用时（AI 学习模式：两次操作之间的间隔，调用方已经封顶）记进当天这一节的 q
export function addTime(id, k, sec) { if (sec > 0 && C.P && id) addSec(id, k, sec); }
// AI 学习模式「✓ 完成本节」：书 + 讲义 + 真题走完，直接算「学过」（第二天开始复习）
export function completeAI(id) { const p = C.P(id); if (!isStudied(p.status)) markLearned(id); advance(id); C.save(); }

export function listenTracker(id, k, total) {
  const p = C.P(id); prog(p)[k + "n"] = total;
  const heard = new Set(p.prog[k] || []);
  const acc = new Map(); let lastT = null;
  return {
    tick(t, seg, s0, s1, playing, rate = 1) {
      const dt = lastT == null ? 0 : t - lastT; lastT = t;
      if (!playing || dt <= 0 || dt > 1.5 * Math.max(1, rate)) return; // 暂停、往回拖、往前跳都不算
      addSec(id, k, dt / Math.max(rate, 0.1)); // 真实花的时间
      if (seg == null || seg < 0 || heard.has(seg)) return;
      const a = (acc.get(seg) || 0) + dt; acc.set(seg, a);
      if (a >= 0.6 * Math.max(0.5, s1 - s0)) {
        heard.add(seg);
        const P = C.P(id); prog(P)[k] = [...heard].sort((x, y) => x - y); P.prog[k + "n"] = total;
        advance(id);
        C.save();
      }
    },
    reset() { lastT = null; },
  };
}
// 讲义：可见时每秒累计阅读时间；读到最后（末尾那一行进入视野）记一次
export function readTracker(id, visible, box) {
  const sentinel = document.createElement("div"); sentinel.className = "read-end"; box.append(sentinel);
  const io = new IntersectionObserver((es) => {
    if (!es.some((e) => e.isIntersecting) || !visible() || (box.textContent || "").length < 200) return;
    const p = C.P(id);
    if (!p.prog?.end) { prog(p).end = true; advance(id); C.save(); }
  });
  io.observe(sentinel);
  const timer = setInterval(() => {
    if (!box.isConnected) { clearInterval(timer); io.disconnect(); return; }
    if (!document.hidden && visible()) {
      addSec(id, "r", 1);
      const p = C.P(id);
      if (p.prog?.end && !step2(p) && (p.prog.rd || 0) + (pend.get(id + "|r") || 0) >= READ_MIN) flush();
    }
  }, 1000);
}
// 做题 / 闪卡之后：可能达到已掌握
export function touched(id) { advance(id); }
// 站内过去问按节累计（quiz.js 作答时调）
export function addQuiz(id, ok) { const p = C.P(id); const q = (p.kq ||= { ok: 0, n: 0 }); q.n++; if (ok) q.ok++; advance(id); }
