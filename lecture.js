// 讲解视频：作者的 YouTube 讲义视频，按ポイント切好时间，嵌在知识点页左栏。
// 数据：data/lecture/<科目>.json（校对后的字幕 { video, segments: [{ t, text }] }，tools/lecture-fix.mjs 生成）
//       data/lecture/<科目>.points.json（每节起止 { points: { id: { start, end } } }，tools/lecture-align.mjs 生成）
// 视频不下载，直接嵌 YouTube 播放器，手机上也能看。
import { POINTS, POINT_BY_ID } from "./toc.js?v=c2ad5453cd";
import { loadData } from "./store.js?v=c2ad5453cd";

const SPEEDS = [0.8, 1, 1.25, 1.5, 1.75, 2];
const cache = {};
async function lectureOf(book) {
  return (cache[book] ||= Promise.all([loadData(`lecture/${book}.json`), loadData(`lecture/${book}.points.json`)])
    .then(([lec, map]) => (lec?.segments?.length && map?.points ? { ...lec, points: map.points } : null))
    .catch(() => null));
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
//        getFix: () => {start,end}|null, setFix(range|null), onRemount(ctl) }
// 自动对齐的时间可能不准：用户可以自己调这一节的起止（存进学习记录 p.lec，会同步）
export async function mountLecture(box, id, ctx) {
  const { esc } = ctx;
  const pt = POINT_BY_ID[id];
  box.innerHTML = `<div class="empty">加载中…</div>`;
  const L = await lectureOf(pt.book);
  if (!box.isConnected) return null;
  if (!L) { box.innerHTML = `<div class="empty">${esc(pt.bookTitle)}的讲解视频还没导入。</div>`; return null; }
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
  box.innerHTML = `
    <div class="lec-video"><div id="ytp"></div></div>
    <div class="small muted" id="lecMsg"></div>
    <div class="row lec-bar"><span class="small muted" id="lecRange"></span><button class="btn sm" id="lecEditBtn" title="自动对齐的时间不准时，自己调这一节从哪里到哪里">✎ 调整范围</button>
      <span class="spacer"></span><label class="small muted"><input type="checkbox" id="lecStop" ${stopOn ? "checked" : ""}> 本节讲完自动停</label>
      <label class="small muted"><input type="checkbox" id="lecFollow" checked> 自动滚动</label></div>
    <div class="lec-edit" id="lecEdit" hidden>
      ${["s", "e"].map((k) => `<div class="lec-edit-row"><b>${k === "s" ? "开始" : "结束"}</b>
        <input id="le-${k}" class="btn sm lec-edit-t" inputmode="numeric" spellcheck="false">
        <button class="btn sm" data-le="${k}:now">设为当前播放位置</button><button class="btn sm" data-le="${k}:-5">−5 秒</button><button class="btn sm" data-le="${k}:5">+5 秒</button>
        <button class="btn sm" data-le="${k}:play">${k === "s" ? "▶ 从这里播" : "▶ 播结尾前 10 秒"}</button></div>
        <div class="small lec-edit-q" id="le-${k}q" lang="ja"></div>`).join("")}
      <div class="row lec-edit-foot"><span class="small muted">边播边找：播到这一节开始 / 结束的地方，点「设为当前播放位置」。也可以直接改时间（如 1:23:45）。</span><span class="spacer"></span>
        <button class="btn sm" id="leReset" title="丢掉自己调的，回到自动对齐的时间">恢复自动</button><button class="btn sm" id="leCancel">取消</button><button class="btn sm primary" id="leSave">保存</button></div>
    </div>
    <div class="row"><span class="small muted">速度</span><div class="speeds">${SPEEDS.map((s) => `<button class="btn sm ${s === rate ? "on" : ""}" data-lsp="${s}">${s}×</button>`).join("")}</div></div>
    <div class="row note-here-row"><button class="btn sm note-here" id="lecNote">✎ 这里记一笔 <span class="small" id="lecNoteT">${fmt(r.start)}</span></button><span class="small muted">看到不懂就点，会先暂停</span></div>
    <div class="lec-end" id="lecEnd" hidden>本节讲完了。${nextWith ? `<a href="#/p/${nextWith.id}">下一段讲解：<span lang="ja">${esc(nextWith.title)}</span> →</a>` : ""}<button class="btn sm" id="lecGoOn">接着往下看</button></div>
    <div class="transcript" id="ltr"></div>
    <p class="small muted" style="margin:8px 0 0">${esc(L.by || "")}讲解。字幕由 YouTube 自动字幕经 AI 校对，可能仍有个别错字，以教材为准。点任意一句从那里播放${ctx.ai ? "，看不懂点句子后面的「问」让 AI 讲意思、单词和语法" : ""}。<a href="${url(r.start)}" target="_blank" rel="noopener">在 YouTube 打开 ↗</a></p>`;

  let ready = false, pending = null, armed = true, last = -1, idx = [];
  const q = (s) => box.querySelector(s);
  const segEnd = (i) => L.segments[i + 1]?.t ?? r.end;
  const lineHtml = (i) => `<div class="line" data-li="${i}"><span class="ts">${fmt(L.segments[i].t)}</span><span lang="ja" class="tx">${esc(L.segments[i].text)}</span>${ctx.ai ? `<button class="ln-note ln-ask" data-lask="${i}" title="问 AI：这句什么意思、词和语法">问</button>` : ""}<button class="ln-note" data-lnote="${i}" title="在这一句记笔记">✎</button></div>`;
  // 本节字幕：开始时间落在 [start, end) 里的句子
  const renderRange = () => {
    idx = [];
    L.segments.forEach((s, i) => { if (s.t >= r.start - 0.5 && s.t < r.end) idx.push(i); });
    const mine = !!ctx.getFix();
    q("#lecRange").innerHTML = `本节 ${fmt(r.start)}〜${fmt(r.end)}（${Math.max(1, Math.round((r.end - r.start) / 60))} 分钟）${mine ? `<span class="lec-mine">已手动调整</span>` : ""}`;
    q("#ltr").innerHTML = idx.map(lineHtml).join("") || `<div class="empty small">这段时间里没有字幕。</div>`;
    last = -1;
    ctl.mark(ctx.noted());
  };
  const ctl = {
    time: () => player?.getCurrentTime?.() ?? r.start,
    playing: () => player?.getPlayerState?.() === 1,
    seek: (t, play = true) => { if (!ready) { pending = t; return; } armed = t < r.end - 1; q("#lecEnd").hidden = true; player.seekTo(t, true); if (play) player.playVideo(); },
    pause: () => player?.pauseVideo?.(),
    play: () => player?.playVideo?.(),
    seg: (i) => L.segments[i],
    segAt: (t) => { let k = idx[0] ?? 0; for (const i of idx) if (L.segments[i].t <= t) k = i; return k; },
    mark: (set) => box.querySelectorAll("#ltr .line").forEach((l) => l.classList.toggle("has-note", set.has(Number(l.dataset.li)))),
  };
  renderRange();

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

  q("#lecStop").onchange = (e) => localStorage.setItem("takken.lecStop", e.target.checked ? "1" : "0");
  q("#lecNote").onclick = () => ctx.onNote();
  q("#lecGoOn").onclick = () => { armed = false; q("#lecEnd").hidden = true; player?.playVideo(); };
  q("#ltr").onclick = (e) => {
    const n = e.target.closest("[data-lnote]"); if (n) { ctx.onNote(Number(n.dataset.lnote)); return; }
    const a = e.target.closest("[data-lask]"); if (a) { ctx.onAsk(Number(a.dataset.lask)); return; }
    const l = e.target.closest(".line"); if (l) ctl.seek(L.segments[l.dataset.li].t);
  };
  box.querySelectorAll("[data-lsp]").forEach((b) => b.onclick = () => {
    player?.setPlaybackRate?.(Number(b.dataset.lsp)); localStorage.setItem("rate", b.dataset.lsp);
    box.querySelectorAll("[data-lsp]").forEach((x) => x.classList.toggle("on", x === b));
  });

  const tick = () => {
    if (!box.isConnected) { clearInterval(timer); try { player?.destroy(); } catch {} return; }
    if (!player?.getCurrentTime) return;
    const t = player.getCurrentTime();
    q("#lecNoteT").textContent = fmt(t);
    // 调整范围时不自动停，方便往后找
    if (!draft && ctl.playing() && armed && q("#lecStop").checked && t >= r.end) {
      player.pauseVideo(); armed = false; q("#lecEnd").hidden = false;
    }
    const i = idx.find((k) => t >= L.segments[k].t && t < segEnd(k)) ?? -1;
    if (i === last) return;
    last = i;
    const tr = q("#ltr");
    tr.querySelector(".cur")?.classList.remove("cur");
    if (i < 0) return;
    const el = tr.querySelector(`[data-li="${i}"]`);
    el?.classList.add("cur");
    if (el && q("#lecFollow").checked) tr.scrollTo({ top: el.offsetTop - tr.offsetTop - tr.clientHeight / 3, behavior: "smooth" });
  };

  try {
    const YT = await loadYT();
    if (!box.isConnected) return null;
    player = new YT.Player(q("#ytp"), {
      videoId: L.video, width: "100%", height: "100%",
      playerVars: { start: Math.floor(r.start), rel: 0, playsinline: 1, modestbranding: 1 },
      events: {
        onReady: () => { ready = true; player.setPlaybackRate(Number(localStorage.getItem("rate") || 1)); if (pending != null) { ctl.seek(pending); pending = null; } },
        onStateChange: (e) => { if (e.data === 1 && player.getCurrentTime() < r.end - 1) { armed = true; q("#lecEnd").hidden = true; } },
      },
    });
    timer = setInterval(tick, 300);
  } catch (e) { q("#lecMsg").innerHTML = `${esc(e.message)} —— <a href="${url(r.start)}" target="_blank" rel="noopener">在 YouTube 打开</a>`; }
  return ctl;
}
