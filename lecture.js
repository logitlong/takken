// 讲解视频：作者的 YouTube 讲义视频，按ポイント切好时间，嵌在知识点页左栏。
// 数据：data/lecture/<科目>.json（校对后的字幕 { video, segments: [{ t, text }] }，tools/lecture-fix.mjs 生成）
//       data/lecture/<科目>.points.json（每节起止 { points: { id: { start, end } } }，tools/lecture-align.mjs 生成）
// 视频不下载，直接嵌 YouTube 播放器，手机上也能看。
import { POINTS, POINT_BY_ID } from "./toc.js?v=67bceeef83";
import { loadData } from "./store.js?v=67bceeef83";
import { fitBar } from "./toolbar.js?v=67bceeef83";
import { subsOf, glossToggleHtml, applySubs, bindSubsToggle, onSubsChange } from "./gloss.js?v=67bceeef83";

const SPEEDS = [0.8, 1, 1.25, 1.5, 1.75, 2];
const cache = {};
async function lectureOf(book) {
  return (cache[book] ||= Promise.all([loadData(`lecture/${book}.json`), loadData(`lecture/${book}.points.json`)])
    .then(([lec, map]) => (lec?.segments?.length && map?.points ? { ...lec, points: map.points } : null))
    .catch(() => null)
    .then((L) => { if (!L) delete cache[book]; return L; })); // 读不到不记住，下次（或点重试）重新读
}
export async function lectureRange(id) {
  const pt = POINT_BY_ID[id]; if (!pt) return null;
  const L = await lectureOf(pt.book);
  return L?.points[id] ? { L, ...L.points[id] } : null;
}

let ytReady;
function loadYT() {
  return (ytReady ||= new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => { ytReady = null; reject(new Error("YouTube 播放器加载失败（网络？）")); };
    document.head.appendChild(s);
  }));
}

const fmt = (t) => { t = Math.max(0, Math.floor(t)); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return `${h ? h + ":" + String(m).padStart(2, "0") : m}:${String(s).padStart(2, "0")}`; };

// 在 box 里放视频 + 本节字幕。
// ctx: { esc, ai, onNote(segIndex), onAsk(segIndex), noted: () => Set(segIndex),
//        getFix: () => {start,end}|null, setFix(range|null), onRemount(ctl),
//        audioOnly: AI 学习模式的「纯音复听」——画面缩成角落小窗（YouTube 要求播放器可见、至少 200×200，所以不隐藏），
//                   大字显示当前一句，多 ±10 秒和「显示画面」按钮 }
// 自动对齐的时间可能不准：用户可以自己调这一节的起止（存进学习记录 p.lec，会同步）
export async function mountLecture(box, id, ctx) {
  const { esc } = ctx;
  const pt = POINT_BY_ID[id];
  box.innerHTML = `<div class="empty">加载中…</div>`;
  ctx.toolSlot?.replaceChildren();
  const L = await lectureOf(pt.book);
  if (!box.isConnected) return null;
  // 有コース的科目都有讲解视频数据；读不到一般是网络断了、本机服务没开或令牌失效，不是没导入
  if (!L) {
    box.innerHTML = `<div class="empty">读不到${esc(pt.bookTitle)}的讲解视频数据（网络断了，或本机服务没开）。<br><button class="btn sm" style="margin-top:8px">重试</button></div>`;
    box.querySelector("button").onclick = () => mountLecture(box, id, ctx).then((c) => ctx.onRemount?.(c));
    return null;
  }
  const auto = L.points[id] || null;
  const url = (t) => `https://www.youtube.com/watch?v=${L.video}&t=${Math.floor(t)}s`;
  const remount = () => { clearInterval(timer); try { player?.destroy(); } catch {} return mountLecture(box, id, ctx).then((c) => ctx.onRemount?.(c)); };
  let r = ctx.getFix() || auto;
  let timer = 0, player = null;
  if (!r) {
    const same = POINTS.filter((p) => p.book === pt.book && p.course === pt.course && L.points[p.id]);
    box.innerHTML = `<div class="lec-none">
      <p>讲解视频（速習講義）没有单独讲这一节——作者只挑重点讲，这一节请以原文朗读和中文讲义为准。</p>
      ${same.length ? `<p class="small">同一コース里有讲解的：${same.map((p) => `<a href="#/p/${p.id}" lang="ja">${esc(p.title)}</a>`).join("、")}</p>` : ""}
      <p class="small">如果你在视频里找到了讲这一节的地方：<button class="btn sm" id="lecManual">✎ 手动设置范围</button></p>
      <p class="small muted"><a href="${url(0)}" target="_blank" rel="noopener">在 YouTube 打开整部视频 ↗</a>　${esc(L.by || "")}「${esc(L.title || "")}」</p></div>`;
    const ready = new Promise((res) => { box.querySelector("#lecManual").onclick = res; });
    await ready;
    // 从前一个有讲解的节结束处开始找
    const prev = POINTS.slice(0, POINTS.indexOf(pt)).reverse().find((p) => p.book === pt.book && L.points[p.id]);
    const s0 = prev ? L.points[prev.id].end : 0;
    r = { start: s0, end: s0 + 300, draft: true };
  }

  const rate = Number(localStorage.getItem("rate") || 1);
  const stopOn = localStorage.getItem("takken.lecStop") !== "0";
  const nextWith = POINTS.slice(POINTS.indexOf(pt) + 1).find((p) => p.book === pt.book && L.points[p.id]);
  box.classList.toggle("lec-mini", !!ctx.audioOnly);
  // bare（AI 随身听的音乐播放器）：这里只放视频，字幕、按钮由外面自己画；靠 onTick / onEnd / onReady 和 ctl 联动
  box.classList.toggle("lec-bare", !!ctx.bare);
  // walkToggle（AI 学习模式）：正常播放器 + 「🎧 随身听」开关——和司法站一样，画面盖住、播放器缩成顶上一条，字幕放大
  const walkOn = () => !!ctx.walkToggle && localStorage.getItem("takken.lecWalk") === "1";
  box.classList.toggle("lec-walk", walkOn());
  const ctlBtns = ctx.audioOnly || ctx.walkToggle;
  // subsPick（传统模式）：字幕显示三选一——视频下面的大字（当前一句）/ 字幕列表 / 都显示，所有节通用
  const SUBS_K = "takken.lecSubs", subsMode = () => { const v = localStorage.getItem(SUBS_K); return v === "cap" || v === "list" ? v : "both"; };
  const applySubsMode = () => { if (!ctx.subsPick) return; for (const k of ["cap", "list", "both"]) box.classList.toggle(`lec-sub-${k}`, subsMode() === k); };
  applySubsMode();
  box.innerHTML = `
    <div class="lec-video"><div id="ytp"></div>${ctx.walkToggle ? `<button class="lec-cover" id="lecCover" title="播放 / 暂停"><span>🎧</span><span class="small" id="lecCoverT">随身听</span></button>` : ""}</div>
    <div class="lec-cap" id="lecCap" aria-live="off"></div>
    <div class="lec-grip" id="lecGrip" title="上下拖动：调视频和字幕各占多大（双击恢复）"></div>
    <div class="small muted" id="lecMsg"></div>
    <div class="row lec-bar">
      ${ctx.walkToggle ? `<button class="btn sm ${walkOn() ? "on" : ""}" id="lecWalk" title="随身听：盖住画面只听声音，字幕放大（M）">${walkOn() ? "× 退出随身听" : "🎧 随身听"}</button>` : ""}
      ${ctlBtns ? `<button class="btn sm" id="lecPlay" title="播放 / 暂停">▶︎ / ❚❚</button><button class="btn sm" id="lecBack" title="后退 10 秒">−10 秒</button><button class="btn sm" id="lecFwd" title="前进 10 秒">+10 秒</button>` : ""}
      ${ctx.subsPick ? `<span class="seg lec-subs" title="字幕显示：视频下面的大字（当前一句）/ 字幕列表 / 两个都显示">${[["cap", "大字"], ["list", "列表"], ["both", "都显示"]].map(([k, t]) => `<button class="btn sm ${subsMode() === k ? "on" : ""}" data-lsub="${k}">${t}</button>`).join("")}</span>` : ""}
      <button class="btn sm note-here" id="lecNote" title="看到不懂就点，会先暂停（快捷键 N）">✎ <span id="lecNoteT">${fmt(r.start)}</span></button>
      <select class="btn sm lec-rate" id="lecRate" title="播放速度">${SPEEDS.map((s) => `<option value="${s}" ${s === rate ? "selected" : ""}>${s}×</option>`).join("")}</select>
      ${glossToggleHtml()}
      <button class="btn sm lec-range" id="lecEditBtn"><span id="lecRange"></span> ✎</button>
      <label class="small muted lec-chk" title="播到本节结尾时自动暂停"><input type="checkbox" id="lecStop" ${stopOn || ctx.bare ? "checked" : ""}> 讲完停</label>
      <label class="small muted lec-chk" title="字幕跟着播放位置滚动"><input type="checkbox" id="lecFollow" checked> 跟随</label>
      ${ctx.audioOnly ? `<button class="btn sm" id="lecShow" title="老师画板书、需要看画面时点开">显示画面</button><button class="btn sm" id="lecList" title="展开本节字幕列表">字幕列表</button>` : ""}</div>
    <div class="lec-edit" id="lecEdit" hidden>
      ${["s", "e"].map((k) => `<div class="lec-edit-row"><b>${k === "s" ? "开始" : "结束"}</b>
        <input id="le-${k}" class="btn sm lec-edit-t" inputmode="numeric" spellcheck="false">
        <button class="btn sm" data-le="${k}:now">设为当前播放位置</button><button class="btn sm" data-le="${k}:-5">−5 秒</button><button class="btn sm" data-le="${k}:5">+5 秒</button>
        <button class="btn sm" data-le="${k}:play">${k === "s" ? "▶ 从这里播" : "▶ 播结尾前 10 秒"}</button></div>
        <div class="small lec-edit-q" id="le-${k}q" lang="ja"></div>`).join("")}
      <div class="row lec-edit-foot"><span class="small muted">边播边找：播到这一节开始 / 结束的地方，点「设为当前播放位置」。也可以直接改时间（如 1:23:45）。</span><span class="spacer"></span>
        <button class="btn sm" id="leReset" title="丢掉自己调的，回到自动对齐的时间">恢复自动</button><button class="btn sm" id="leCancel">取消</button><button class="btn sm primary" id="leSave">保存</button></div>
    </div>
    <div class="lec-end" id="lecEnd" hidden>本节讲完了。${nextWith && !ctx.audioOnly ? `<a href="#/p/${nextWith.id}">下一段讲解：<span lang="ja">${esc(nextWith.title)}</span> →</a>` : ""}<button class="btn sm" id="lecGoOn">接着往下看</button></div>
    <div class="lec-vsplit" id="lecVsplit" title="左右拖动：调视频和字幕各占多宽（双击恢复）"></div>
    <div class="transcript" id="ltr"></div>`;


  let ready = false, pending = null, armed = true, last = -1, idx = [], heard = null;
  // 控制条放到左栏标题那一行（ctx.toolSlot），不占视频和字幕之间的位置
  const slot = ctx.toolSlot;
  if (slot) { slot.replaceChildren(box.querySelector(".lec-bar")); fitBar(slot.firstChild); }
  const q = (s) => box.querySelector(s) || slot?.querySelector(s);
  const segEnd = (i) => L.segments[i + 1]?.t ?? r.end;
  const footHtml = `<p class="small muted lec-foot">${esc(L.by || "")}讲解。字幕由 YouTube 自动字幕经 AI 校对，可能仍有个别错字，以教材为准。点任意一句从那里播放${ctx.ai ? "，看不懂点句子后面的「问」让 AI 讲意思、单词和语法" : ""}。<a href="${url(r.start)}" target="_blank" rel="noopener">在 YouTube 打开 ↗</a></p>`;
  const lineHtml = (i) => `<div class="line" data-li="${i}"><span class="ts">${fmt(L.segments[i].t)}</span><span lang="ja" class="tx">${esc(L.segments[i].text)}</span>${ctx.ai ? `<button class="ln-note ln-ask" data-lask="${i}" title="问 AI：这句什么意思、词和语法">问</button>` : ""}<button class="ln-note" data-lnote="${i}" title="在这一句记笔记">✎</button></div>`;
  // 本节字幕：开始时间落在 [start, end) 里的句子
  const renderRange = () => {
    idx = [];
    L.segments.forEach((s, i) => { if (s.t >= r.start - 0.5 && s.t < r.end) idx.push(i); });
    const mine = !!ctx.getFix();
    const el = q("#lecRange");
    el.innerHTML = `${fmt(r.start)}〜${fmt(r.end)}${mine ? `<span class="lec-mine" title="已手动调整">✎</span>` : ""}`;
    q("#lecEditBtn").title = `点这里调整范围（自动对齐不准时用）。本节讲解在视频里的范围：${fmt(r.start)}〜${fmt(r.end)}（${Math.max(1, Math.round((r.end - r.start) / 60))} 分钟）${mine ? "，已手动调整" : ""}`;
    q("#ltr").innerHTML = (idx.map(lineHtml).join("") || `<div class="empty small">这段时间里没有字幕。</div>`) + footHtml;
    heard = ctx.track?.(idx.length) || null; // 播放记录（progress.js），句号用本节里的第几句
    last = -1;
    ctl.mark(ctx.noted());
    putGloss();
  };
  // 假名注音 + 每句下面的中文翻译 / 词 / 语法（按讲解字幕句号存；手动扩大的范围里没生成的句子只有原文）
  let S = null;
  const putGloss = () => { if (S) applySubs(q("#ltr"), S, "lec", (l) => l.dataset.li); putCap(); };
  // 「听懂」方式下视频正下方的大字幕：当前这一句（跟字幕列表一样带假名 / 中文 / 词·语法）
  const putCap = () => { const c = q("#lecCap"), tx = q("#ltr .line.cur .tx"); if (c) c.innerHTML = tx ? tx.innerHTML : ""; };
  const ctl = {
    time: () => player?.getCurrentTime?.() ?? r.start,
    playing: () => player?.getPlayerState?.() === 1,
    seek: (t, play = true) => { if (!ready) { pending = t; return; } armed = t < r.end - 1; q("#lecEnd").hidden = true; player.seekTo(t, true); if (play) player.playVideo(); },
    pause: () => player?.pauseVideo?.(),
    play: () => player?.playVideo?.(),
    seg: (i) => L.segments[i],
    segAt: (t) => { let k = idx[0] ?? 0; for (const i of idx) if (L.segments[i].t <= t) k = i; return k; },
    mark: (set) => box.querySelectorAll("#ltr .line").forEach((l) => l.classList.toggle("has-note", set.has(Number(l.dataset.li)))),
    range: () => ({ start: r.start, end: r.end }),
    segIdx: () => idx.slice(),
    setRate: (v) => player?.setPlaybackRate?.(Number(v)),
  };
  renderRange();
  onSubsChange(box, putGloss);
  subsOf(id).then((x) => { S = x; if (box.isConnected) putGloss(); });

  // ----- 调整范围 -----
  const parseT = (v) => { const p = String(v).trim().split(/[:：]/).map(Number); if (!p.length || p.some((x) => !Number.isFinite(x) || x < 0)) return null; return p.reduce((a, x) => a * 60 + x, 0); };
  const dur = () => player?.getDuration?.() || L.segments.at(-1).t + 10;
  let draft = null;
  const showDraft = () => {
    for (const k of ["s", "e"]) {
      const t = draft[k], inp = q(`#le-${k}`);
      if (document.activeElement !== inp) inp.value = fmt(t);
      // 开始处：从这一刻起的第一句；结束处：这一刻之前的最后一句
      const i = k === "s" ? L.segments.findIndex((x) => x.t >= t - 0.5) : L.segments.findLastIndex((x) => x.t < t);
      q(`#le-${k}q`).textContent = i >= 0 ? `${k === "s" ? "第一句" : "最后一句"}（${fmt(L.segments[i].t)}）：${L.segments[i].text}` : "";
    }
    q("#leSave").disabled = !(draft.e > draft.s + 5);
  };
  const openEdit = () => { draft = { s: r.start, e: r.end }; q("#lecEdit").hidden = false; q("#lecEditBtn").hidden = true; q("#leReset").hidden = !ctx.getFix(); showDraft(); };
  const closeEdit = () => { q("#lecEdit").hidden = true; q("#lecEditBtn").hidden = false; draft = null; };
  q("#lecEditBtn").onclick = openEdit;
  q("#leCancel").onclick = () => { if (r.draft) return remount(); closeEdit(); };
  q("#leSave").onclick = () => {
    r = { start: Math.round(draft.s), end: Math.round(draft.e) };
    ctx.setFix({ ...r }); closeEdit(); renderRange();
  };
  q("#leReset").onclick = () => {
    if (!confirm("丢掉自己调的范围，回到自动对齐的时间？")) return;
    ctx.setFix(null);
    if (!auto) return remount();
    r = auto; closeEdit(); renderRange();
  };
  for (const k of ["s", "e"]) q(`#le-${k}`).onchange = (e) => { const t = parseT(e.target.value); if (t != null && draft) { draft[k] = Math.min(t, dur()); } showDraft(); };
  q("#lecEdit").onclick = (e) => {
    const b = e.target.closest("[data-le]"); if (!b || !draft) return;
    const [k, act] = b.dataset.le.split(":");
    if (act === "now") draft[k] = Math.round(ctl.time());
    else if (act === "play") { armed = false; ctl.seek(k === "s" ? draft.s : Math.max(0, draft.e - 10)); }
    else draft[k] = Math.max(0, Math.min(dur(), draft[k] + Number(act)));
    showDraft();
  };
  if (r.draft) openEdit();

  bindSubsToggle(slot || box);
  // 「听懂」方式下视频和字幕之间的竖条：拖动调视频那一栏占多宽（存起来，所有节通用）
  const vs = q("#lecVsplit"), setLv = (f) => { box.style.setProperty("--lv", `${f * 10}fr`); box.style.setProperty("--lt", `${(1 - f) * 10}fr`); }; // ×10：一边碰到最小宽度时 fr 合计不能小于 1，否则右边会空出一块
  const lv0 = Number(localStorage.getItem("takken.lecLv")); if (lv0) setLv(lv0);
  vs.onpointerdown = (e) => {
    e.preventDefault(); vs.setPointerCapture(e.pointerId); box.classList.add("dragging");
    const R = box.getBoundingClientRect(); let f = 0;
    vs.onpointermove = (m) => { f = Math.min(.72, Math.max(.35, (m.clientX - R.left) / R.width)); setLv(f.toFixed(3)); };
    vs.onpointerup = () => { vs.onpointermove = vs.onpointerup = null; box.classList.remove("dragging"); if (f) localStorage.setItem("takken.lecLv", f.toFixed(3)); };
  };
  vs.ondblclick = () => { box.style.removeProperty("--lv"); box.style.removeProperty("--lt"); localStorage.removeItem("takken.lecLv"); };
  if (ctx.subsPick) q(".lec-subs").onclick = (e) => {
    const b = e.target.closest("[data-lsub]"); if (!b) return;
    localStorage.setItem(SUBS_K, b.dataset.lsub); applySubsMode();
    q(".lec-subs").querySelectorAll("[data-lsub]").forEach((x) => x.classList.toggle("on", x === b));
    putCap(); q("#ltr .line.cur")?.scrollIntoView({ block: "center" });
  };
  q("#lecStop").onchange = (e) => localStorage.setItem("takken.lecStop", e.target.checked ? "1" : "0");
  q("#lecNote").onclick = () => ctx.onNote();
  q("#lecGoOn").onclick = () => { armed = false; q("#lecEnd").hidden = true; player?.playVideo(); };
  if (ctlBtns) {
    q("#lecPlay").onclick = () => (ctl.playing() ? ctl.pause() : ctl.play());
    q("#lecBack").onclick = () => ctl.seek(Math.max(r.start, ctl.time() - 10), ctl.playing());
    q("#lecFwd").onclick = () => ctl.seek(ctl.time() + 10, ctl.playing());
  }
  if (ctx.walkToggle) {
    const setWalk = (on) => {
      localStorage.setItem("takken.lecWalk", on ? "1" : "0");
      box.classList.toggle("lec-walk", on);
      const b = q("#lecWalk"); b.classList.toggle("on", on); b.textContent = on ? "× 退出随身听" : "🎧 随身听";
      box.querySelector(".transcript .line.on")?.scrollIntoView({ block: "center" });
    };
    q("#lecWalk").onclick = () => setWalk(!box.classList.contains("lec-walk"));
    q("#lecCover").onclick = () => (ctl.playing() ? ctl.pause() : ctl.play());
    box.lecSetWalk = setWalk; // 给键盘 M 用
  }
  if (ctx.audioOnly) {
    q("#lecShow").onclick = (e) => { const on = box.classList.toggle("lec-big"); e.target.textContent = on ? "收起画面" : "显示画面"; };
    q("#lecList").onclick = (e) => { const on = box.classList.toggle("lec-list"); e.target.textContent = on ? "收起字幕" : "字幕列表"; };
  }
  q("#ltr").onclick = (e) => {
    const n = e.target.closest("[data-lnote]"); if (n) { ctx.onNote(Number(n.dataset.lnote)); return; }
    const a = e.target.closest("[data-lask]"); if (a) { ctx.onAsk(Number(a.dataset.lask)); return; }
    const l = e.target.closest(".line"); if (l) ctl.seek(L.segments[l.dataset.li].t);
  };
  q("#lecRate").onchange = (e) => { player?.setPlaybackRate?.(Number(e.target.value)); localStorage.setItem("rate", e.target.value); };
  // 视频和字幕之间的分隔条：拖动改视频最高占左栏多少（存起来，所有节通用）
  const grip = q("#lecGrip"), setVf = (f) => box.style.setProperty("--lec-vf", f);
  const vf0 = Number(localStorage.getItem("takken.lecVf")); if (vf0) setVf(vf0);
  grip.onpointerdown = (e) => {
    const card = box.closest(".study-l"); if (!card) return;
    e.preventDefault(); grip.setPointerCapture(e.pointerId); box.classList.add("dragging");
    const top = q(".lec-video").getBoundingClientRect().top, H = card.clientHeight;
    grip.onpointermove = (m) => { const f = Math.min(.75, Math.max(.25, (m.clientY - top) / H)); setVf(f.toFixed(3)); };
    grip.onpointerup = () => { grip.onpointermove = grip.onpointerup = null; box.classList.remove("dragging");
      const v = box.style.getPropertyValue("--lec-vf"); if (v) localStorage.setItem("takken.lecVf", v); };
  };
  grip.ondblclick = () => { box.style.removeProperty("--lec-vf"); localStorage.removeItem("takken.lecVf"); };

  const tick = () => {
    if (!box.isConnected) { clearInterval(timer); try { player?.destroy(); } catch {} return; }
    if (!player?.getCurrentTime) return;
    const t = player.getCurrentTime();
    q("#lecNoteT").textContent = fmt(t);
    // 调整范围时不自动停，方便往后找
    if (!draft && ctl.playing() && armed && q("#lecStop").checked && t >= r.end) {
      player.pauseVideo(); armed = false; q("#lecEnd").hidden = false; ctx.onEnd?.();
    }
    const i = idx.find((k) => t >= L.segments[k].t && t < segEnd(k)) ?? -1;
    if (heard && !draft) { const k = idx.indexOf(i); heard.tick(t, k, i >= 0 ? L.segments[i].t : t, i >= 0 ? segEnd(i) : t, ctl.playing(), player.getPlaybackRate?.() || 1); }
    ctx.onTick?.(t, i, ctl.playing());
    if (i === last) return;
    last = i;
    const tr = q("#ltr");
    tr.querySelector(".cur")?.classList.remove("cur");
    if (i < 0) return putCap();
    const el = tr.querySelector(`[data-li="${i}"]`);
    el?.classList.add("cur");
    putCap();
    if (el && q("#lecFollow").checked) tr.scrollTo({ top: el.offsetTop - tr.offsetTop - tr.clientHeight / 3, behavior: "smooth" });
  };

  try {
    const YT = await loadYT();
    if (!box.isConnected) return null;
    player = new YT.Player(q("#ytp"), {
      videoId: L.video, width: "100%", height: "100%",
      playerVars: { start: Math.floor(r.start), rel: 0, playsinline: 1, modestbranding: 1 },
      events: {
        onReady: () => { ready = true; player.setPlaybackRate(Number(localStorage.getItem("rate") || 1)); if (pending != null) { ctl.seek(pending); pending = null; } ctx.onReady?.(); },
        onStateChange: (e) => { if (e.data === 1) dispatchEvent(new CustomEvent("takken:media", { detail: { owner: ctx.owner || "page" } })); if (e.data === 1 && player.getCurrentTime() < r.end - 1) { armed = true; q("#lecEnd").hidden = true; } },
      },
    });
    timer = setInterval(tick, 300);
  } catch (e) { q("#lecMsg").innerHTML = `${esc(e.message)} —— <a href="${url(r.start)}" target="_blank" rel="noopener">在 YouTube 打开</a>`; }
  return ctl;
}
