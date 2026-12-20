// 导图 + 大纲（RemNote 式）
// 一节一棵树：中文讲义（### / #### / 列表）+ 老师怎么讲（带视频时间）+ 闪卡。不用另外生成，打开就有。
// 两种看法是同一棵树：导图（markmap，快捷键照 iThoughts，和司法考试学习站一样）/ 大纲（照综合日语的 RemNote 式：一行一行折叠、卡片就在笔记里、「练这一支」）。
// 每节课页右栏「导图」标签；整科 / 一门コース在 #/map/<科目>[/<コース>]。
import { BOOKS, BOOK_BY_ID, POINTS, POINT_BY_ID } from "./toc.js?v=57ce775a06";
import { loadGen, loadData } from "./store.js?v=57ce775a06";

let C; // { P, esc, md, gradeCard(id, i, ok), lecSeek(t) }
export function initMindmap(ctx) {
  C = ctx;
  C.toast = (msg) => { const el = document.createElement("div"); el.className = "mm-toast"; el.textContent = msg; document.body.appendChild(el); setTimeout(() => el.remove(), 1800); };
}

const inl = (s) => DOMPurify.sanitize(marked.parseInline(String(s || "")));
const plain = (h) => String(h).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const hms = (t) => t.split(":").map(Number).reduce((a, x) => a * 60 + x, 0);
const fmt = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };
const IC = {
  chev: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>`,
  card: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="4" y="6" width="16" height="12" rx="2"/><path d="M8 4h10a2 2 0 0 1 2 2"/></svg>`,
  play: `<svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>`,
  home: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>`,
};

// ---------------- 树 ----------------
// 节点：{ id, h: 行内 HTML, kids, t?: 讲解视频秒数, card?: { pid, i }, back?: 答案 markdown, link?: "#/p/…", hd?: 来自标题, sec?: 分区 }
const N = (id, h, o = {}) => ({ id, h, kids: [], ...o });

// Markdown（讲义 / 老师怎么讲）→ 树：标题按层级，列表按缩进，段落挂在当前标题下
function mdTree(text, pre, parent) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  const lv = lines.map((l) => /^(#{1,6})\s/.exec(l)?.[1].length).filter(Boolean);
  const top = lv.length ? Math.min(...lv) : 1;
  let n = 0, hs = [parent], list = [], fence = null, realD = 0, hasA = false, hasB = false, table = null;
  const head = () => hs.filter(Boolean).at(-1);
  const mk = (raw, o = {}) => {
    let s = raw.trim(), t;
    s = s.replace(/\s*⏱\s*(\d+:\d{2}(?::\d{2})?)/g, (_, x) => { t ??= hms(x); return ""; });
    return N(`${pre}:${n++}`, inl(s), { src: s, ...(t != null ? { t } : {}), ...o });
  };
  for (let li0 = 0; li0 < lines.length; li0++) {
    const line = lines[li0];
    if (!/^\s*\|/.test(line.replace(/^\s*>\s?/, ""))) table = null;
    if (fence) { if (/^\s*```/.test(line)) { if (fence.length) head().kids.push(mk(fence.join("　"), { cls: "pre" })); fence = null; } else if (line.trim()) fence.push(line.trim()); continue; }
    if (/^\s*```/.test(line)) { fence = []; list = []; continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const d = h[1].length - top + 1, node = mk(h[2], { hd: 1, sec: d === 1 ? 1 : 0 });
      hs.length = d; (hs.slice(0, d).filter(Boolean).at(-1) || parent).kids.push(node); hs[d] = node; list = []; realD = d; hasA = hasB = false;
      continue;
    }
    // 整行加粗的段落当成小标题，分三层：「**1．代理とは：…**」 › 「**① …**」 › 其他加粗短句（「**B 没有顕名时：**」）。
    // 带编号的一定是标题（哪怕以「？」结尾）；不带编号的，句号 / 感叹号结尾或太长的是强调句，不算标题。
    const bh = /^\s*\*\*([^*]+)\*\*\s*[:：]?\s*$/.exec(line);
    if (bh && !line.startsWith(" ")) {
      const t = bh[1].trim();
      const kind = /^[0-9０-９]+\s*[．.、]/.test(t) ? 1 : /^([①-⑳]|[（(][0-9０-９]+[)）])/.test(t) ? 2 : /[。！]$/.test(t) || t.length > 40 ? 0 : 3;
      if (kind) {
        const d = realD + (kind === 1 ? 1 : kind === 2 ? (hasA ? 2 : 1) : 1 + (hasA ? 1 : 0) + (hasB ? 1 : 0));
        if (kind === 1) { hasA = true; hasB = false; } else if (kind === 2) hasB = true;
        const node = mk(`**${t}**`, { hd: 1, lv: kind });
        hs.length = d; (hs.slice(0, d).filter(Boolean).at(-1) || parent).kids.push(node); hs[d] = node; list = [];
        continue;
      }
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { list = []; continue; }
    let l = line.replace(/^\s*>\s?/, (m) => (m ? "" : m));
    if (!l.trim()) continue;
    // 表格：表头不单独成行；每一行是一个节点（第一格），其余各格作为「表头：内容」挂在下面。两列的表直接写成「甲：乙」。
    if (/^\s*\|/.test(l)) {
      const isSep = (x) => /^\s*\|?[\s:|-]+\|?\s*$/.test(x || "") && /-/.test(x || "");
      if (isSep(l)) continue;
      const cells = l.trim().replace(/^\||\|$/g, "").split("|").map((x) => x.trim());
      const box = list.at(-1)?.node || head();
      if (!table && isSep((lines[li0 + 1] || "").replace(/^\s*>\s?/, ""))) { table = { head: cells }; continue; }
      const H = table?.head || [];
      if (cells.length <= 2) { box.kids.push(mk(cells.filter(Boolean).join("：").replace(/\s*<br\s*\/?>\s*/gi, " ／ "))); continue; }
      const row = mk(cells[0] || cells.find(Boolean) || "");
      cells.slice(1).forEach((c, j) => {
        if (!c) return;
        const hd = H[j + 1] ? H[j + 1].replace(/\*\*/g, "") : "", parts = c.split(/\s*<br\s*\/?>\s*/i).filter(Boolean);
        if (parts.length < 2) { row.kids.push(mk(hd ? `${hd}：${parts[0] || c}` : c)); return; }
        const sub = hd ? mk(hd) : row;                     // 一格里用 <br> 分了几条的，每条一个节点
        parts.forEach((x) => sub.kids.push(mk(x)));
        if (hd) row.kids.push(sub);
      });
      box.kids.push(row);
      continue;
    }
    const li = /^(\s*)(?:[*+-]|\d+[.)])\s+(.*)$/.exec(l);
    if (li) {
      const ind = li[1].length;
      while (list.length && list.at(-1).ind >= ind) list.pop();
      const node = mk((/^\s*\d+[.)]/.test(l) ? l.trim() : li[2]).replace(/^>\s?/, ""));   // 「- > 引用」里的 > 不要
      (list.at(-1)?.node || head()).kids.push(node);
      list.push({ ind, node });
      continue;
    }
    // 普通段落：缩进的接在上一个列表项下面，否则挂在标题下
    if (list.length && /^\s+/.test(l)) list.at(-1).node.kids.push(mk(l));
    else { list = []; head().kids.push(mk(l)); }
  }
  return parent;
}

// 这一节的闪卡（和课程页闪卡标签同一套序号：重新生成过的用学习记录里的，否则仓库的 + 讲师闪卡）
function pointCards(id, g, ln) {
  const p = C.P(id);
  return p.cards?.length ? p.cards : [...(g?.cards || []), ...(ln?.cards || [])];
}
function pointTree(id, g, ln, prefix = id) {
  const pt = POINT_BY_ID[id];
  const root = N(prefix, `第${pt.n}ポイント <span lang="ja">${C.esc(pt.title)}</span>`, { pid: id, link: `#/p/${id}` });
  const ex = C.P(id).explain || g?.explain || "";
  if (ex) mdTree(ex, prefix + ":x", root);
  if (ln?.md) {
    const lec = N(prefix + ":lec", "🎬 老师怎么讲", { sec: 1, hd: 1 });
    mdTree(ln.md, prefix + ":l", lec);
    // 「老师怎么讲」里的 ### 是第二层
    lec.kids.forEach((k) => (k.sec = 0));
    root.kids.push(lec);
  }
  const cards = pointCards(id, g, ln);
  if (cards.length) {
    const by = new Map();
    cards.forEach((c, i) => { const t = c.tag || "其他"; if (!by.has(t)) by.set(t, []); by.get(t).push([c, i]); });
    const cn = N(prefix + ":cd", `🃏 闪卡`, { sec: 1, hd: 1 });
    for (const [t, list] of by) cn.kids.push(N(`${prefix}:cd:${t}`, C.esc(t), { kids: list.map(([c, i]) => N(`${prefix}:c${i}`, inl(c.q), { src: c.q, card: { pid: id, i }, back: c.a || "" })) }));
    root.kids.push(cn);
  }
  return root;
}

// 一个范围内的所有节（整科 / 一门コース）
const scopePoints = (bk, cn) => POINTS.filter((p) => p.book === bk && (!cn || p.course === cn));
const cache = {};
async function loadPointData(id) {
  return (cache[id] ||= Promise.all([loadGen(id).catch(() => ({ explain: "", cards: [] })), loadData(`gen/lecture/${id}.json`).catch(() => null)])
    .then(([g, ln]) => ({ g, ln })));
}
async function loadScope(pts, onProg) {
  let done = 0; const out = {};
  const q = [...pts];
  const worker = async () => { for (let p; (p = q.shift());) { out[p.id] = await loadPointData(p.id); onProg?.(++done, pts.length); } };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}
function scopeTree(bk, cn, data) {
  const b = BOOK_BY_ID[bk];
  const course = (c) => {
    const pts = scopePoints(bk, c.n);
    return N(`${bk}:c${c.n}`, `第${c.n}コース <span lang="ja">${C.esc(c.title)}</span>`, { sec: 1, hd: 1, kids: pts.map((pt) => { const d = data[pt.id] || {}; return Object.assign(pointTree(pt.id, d.g, d.ln), { hd: 1 }); }) });
  };
  if (cn) { const c = b.courses.find((x) => x.n === cn); const r = course(c); r.h = `<b>${C.esc(b.title)}</b> › ${r.h}`; return r; }
  return N(bk, `<b>${C.esc(b.title)}</b>（${C.esc(b.zh)}）`, { kids: b.courses.map(course) });
}

// 卡片状态 / 计数
const peek = (c) => C.P(c.pid).cardStat?.[c.i] || {};
function cardChip(c) {
  const s = peek(c);
  if (s.known) return `<span class="ol-cs ok" title="上次记住了（对 ${s.ok || 0} · 错 ${s.ng || 0}）">${IC.card}记住了</span>`;
  if (s.ng) return `<span class="ol-cs ng" title="上次没记住（错 ${s.ng} 次）">${IC.card}没记住 ×${s.ng}</span>`;
  return `<span class="ol-cs new" title="还没练过">${IC.card}新卡</span>`;
}
function countCards(n) {
  let c = n.card ? 1 : 0, w = n.card && !peek(n.card).known ? 1 : 0;
  for (const x of n.kids) { const [a, b] = countCards(x); c += a; w += b; }
  n.cc = c; n.cw = w; return [c, w];
}

// ---------------- 导图（markmap） ----------------
let markmapReady = null;
const loadScript = (src) => new Promise((ok, bad) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
function loadMarkmap() {
  return (markmapReady ||= (async () => {
    await loadScript("https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js");
    await loadScript("https://cdn.jsdelivr.net/npm/markmap-view@0.18.12/dist/browser/index.js");
    await loadScript("https://cdn.jsdelivr.net/npm/markmap-lib@0.18.12/dist/browser/index.iife.js");
  })().catch((e) => { markmapReady = null; throw e; }));
}
// 树 → markmap 用的 Markdown（每行一个节点；时间写成 #lt= 链接，节写成 #/p/ 链接）
function treeMd(root, { pruneToHeadings = false, noTime = false } = {}) {
  const one = (s) => String(s).replace(/\s*\n\s*/g, " ").replace(/^(\d+)([.)])\s/, "$1\\$2 ").replace(/^([#+*-]\s|>)/, "\\$1");
  const label = (n) => {
    let s = n.src != null ? one(n.src) : one(plain(n.h));
    if (n.link) s = `[${plain(n.h).replace(/[[\]]/g, "")}](${n.link})`;
    if (n.t != null && !noTime) s += ` [▶ ${fmt(n.t)}](#lt=${n.t})`;
    return s;
  };
  const out = [`# ${label(root)}`];
  // 整科 / コース的导图：每节下面只挂「一句话」+ 各条规则（#### 标题），不挂讲义的模板小标题
  const digest = (pt) => {
    const out = [];
    const rule = pt.kids.find((k) => k.sec && /规则|規則/.test(plain(k.h)));
    const sub = (rule?.kids || []).filter((k) => k.hd);
    const one = pt.kids.find((k) => k.sec && /一句话/.test(plain(k.h)));
    if (one?.kids[0]) out.push({ ...one.kids[0], kids: [], src: "💡 " + (one.kids[0].src || plain(one.kids[0].h)) });
    return [...out, ...(sub.length ? sub : pt.kids.filter((k) => k.sec && k !== one && k.id.includes(":x:"))).map((k) => ({ ...k, kids: [] }))];
  };
  const walk = (n, d) => {
    if (pruneToHeadings && n.pid) {
      for (const k of digest(n)) out.push(`${"  ".repeat(d)}- ${label(k)}`);
      return;
    }
    for (const k of n.kids) {
      if (pruneToHeadings && !k.hd) continue;
      out.push(`${"  ".repeat(d)}- ${label(k)}`);
      if (k.back && !pruneToHeadings) out.push(`${"  ".repeat(d + 1)}- ${one(String(k.back).split(/\n\s*\n|\n/)[0]).slice(0, 120)}`);
      walk(k, d + 1);
    }
  };
  walk(root, 0);
  return out.join("\n");
}
function palette() {
  const cs = getComputedStyle(document.documentElement);
  return ["--accent", "--c-kenri", "--c-gyoho", "--c-hourei", "--c-zei", "--warn", "--good"].map((v) => cs.getPropertyValue(v).trim() || "#d85a30");
}

// 导图快捷键（照 iThoughts，和司法考试学习站一样）
function mapKeys(mm, box, { embedded, onSeek }) {
  let sel = null;
  const kids = (n) => (n.payload?.fold ? [] : n.children || []);
  const visible = () => { const out = [], parent = new Map(); const walk = (n) => { out.push(n); for (const c of kids(n)) { parent.set(c, n); walk(c); } }; walk(mm.state.data); return { out, parent }; };
  const mid = (n) => { const r = n.state.rect; return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const PAD = { left: 40, right: 40, top: 40, bottom: 60 };
  const select = async (n, how = "ensure") => {
    sel = n || null; mm.options.autoFit = !sel;
    await mm.setHighlight(sel);
    if (sel && how === "ensure") mm.ensureVisible(sel, PAD);
  };
  const fitNodes = (nodes) => {
    const rs = nodes.map((n) => n.state.rect);
    const x1 = Math.min(...rs.map((r) => r.x)), y1 = Math.min(...rs.map((r) => r.y)), x2 = Math.max(...rs.map((r) => r.x + r.width)), y2 = Math.max(...rs.map((r) => r.y + r.height));
    const { width: W, height: H } = mm.svg.node().getBoundingClientRect();
    const pad = 40, k = Math.min(2, (W - pad * 2) / (x2 - x1 || 1), (H - pad * 2) / (y2 - y1 || 1));
    mm.svg.transition().duration(300).call(mm.zoom.transform, d3.zoomIdentity.translate((W - (x2 - x1) * k) / 2 - x1 * k, (H - (y2 - y1) * k) / 2 - y1 * k).scale(k));
  };
  const subtree = (n) => { const a = []; const w = (x) => { a.push(x); kids(x).forEach(w); }; w(n); return a; };
  const showLevels = async (base, L) => {
    const w = (n, d) => { if (n.children?.length) { n.payload = { ...n.payload, fold: d < L ? 0 : 1 }; n.children.forEach((c) => w(c, d + 1)); } };
    w(base, 0); mm.state.highlight = sel || undefined;
    await mm.renderData();
    if (sel) fitNodes(subtree(base)); else mm.fit();
  };
  const vertical = (dir) => {
    const { out, parent } = visible(), p = parent.get(sel);
    if (p) { const sib = kids(p), i = sib.indexOf(sel) + dir; if (sib[i]) return sib[i]; }
    const m = mid(sel); let best = null, bd = Infinity;
    for (const n of out) { if (n === sel) continue; const c = mid(n), dy = (c.y - m.y) * dir; if (dy <= 1) continue; const d = dy + Math.abs(c.x - m.x) * 2; if (d < bd) { bd = d; best = n; } }
    return best;
  };
  const linkOf = (n) => /href="(#[^"]+)"/.exec(n.content || "")?.[1] || null;
  const svg = mm.svg.node();
  // 点节点文字 = 选中（圆点照旧展开 / 折叠，链接照旧）
  svg.addEventListener("click", (e) => {
    const g = e.target.closest?.(".markmap-node");
    if (!g || e.target.closest("circle, a")) return;
    const d = d3.select(g).datum(), n = d?.data || d;
    if (n?.state) select(n, "none");
  });
  svg.addEventListener("mousedown", (e) => { if (!e.target.closest?.(".markmap-node") && sel) select(null); });
  const follow = (h) => { if (h.startsWith("#lt=")) { onSeek?.(+h.slice(4)); return; } location.hash = h; };
  svg.addEventListener("click", (e) => { const a = e.target.closest?.("a[href^='#']"); if (!a) return; e.preventDefault(); e.stopPropagation(); follow(a.getAttribute("href")); }, true);
  return {
    sel: () => sel,
    key(e) {
      if (!mm.state.data) return false;
      const big = box.classList.contains("big");
      if (embedded && !sel && !big) return false;   // 嵌在课程页里：没选中节点时不抢别的按键
      const mod = e.metaKey || e.ctrlKey, k = e.key;
      if (mod && e.code === "Digit0") { if (e.shiftKey && sel) fitNodes(subtree(sel)); else mm.fit(); return true; }
      if (mod && (k === "=" || k === "+")) { mm.rescale(1.25); return true; }
      if (mod && k === "-") { mm.rescale(0.8); return true; }
      if (mod || e.altKey) return false;
      if (k === "Escape" && sel) { select(null); return true; }
      if (k.startsWith("Arrow")) {
        if (!sel) { select(mm.state.data); return true; }
        if (e.shiftKey) return false;
        let next = null;
        if (k === "ArrowRight") {
          // 折着的先展开，高亮直接设到第一个子节点，只重画一次
          if (sel.payload?.fold && sel.children?.length) { const p = sel; sel = mm.state.highlight = p.children[0]; mm.toggleNode(p).then(() => mm.ensureVisible(sel, PAD)); return true; }
          next = kids(sel)[0];
        } else if (k === "ArrowLeft") next = visible().parent.get(sel);
        else next = vertical(k === "ArrowUp" ? -1 : 1);
        if (next) select(next);
        return true;
      }
      // 中文输入法下「.」是「。」，也按物理键位判断
      if (k === "." || k === "。" || (e.code === "Period" && !e.shiftKey)) { if (sel?.children?.length) mm.toggleNode(sel); return true; }
      const digit = /^Digit([0-9])$/.exec(e.code)?.[1] ?? (/^[0-9]$/.test(k) ? k : null);
      if (digit && digit !== "0" && !e.shiftKey) { showLevels(sel || mm.state.data, +digit); return true; }
      if (digit === "0" && !e.shiftKey) { mm.fit(); return true; }
      if (k === "Enter" && sel) { const h = linkOf(sel); if (h) follow(h); else C.toast("这个节点没有视频时间 / 链接"); return true; }
      return false;
    },
  };
}

async function drawMap(box, root, { embedded, onSeek, pruneToHeadings, expand = 2 }) {
  box.innerHTML = `<svg class="mm-svg"></svg>
    <div class="map-tools">
      <button class="btn sm" data-mt="home" title="一键归位：整张图回到画面中间（0，或双击空白处）">${IC.home}归位</button>
      <button class="btn sm" data-mt="reset" title="恢复成最初的展开层级">收起</button>
    </div>`;
  const svg = box.querySelector("svg");
  try { await loadMarkmap(); } catch { box.innerHTML = `<div class="empty">导图组件加载失败（需要联网）</div>`; return null; }
  if (!svg.isConnected) return null;
  const { root: data } = new markmap.Transformer().transform(treeMd(root, { pruneToHeadings, noTime: !onSeek }));
  const base = { color: palette(), colorFreezeLevel: 2, initialExpandLevel: expand, maxWidth: 300, spacingVertical: 8, duration: 300 };
  const opts = markmap.deriveOptions ? markmap.deriveOptions(base) : base;
  const mm = markmap.Markmap.create(svg, { ...opts, autoFit: true }, data);
  // 画布被藏起来时宽高是 0，归位会算出 NaN；等它重新有大小再归位
  let fitLater = false;
  const fit0 = mm.fit.bind(mm);
  mm.fit = (...a) => { const r = svg.getBoundingClientRect(); if (!r.width || !r.height) { fitLater = true; return Promise.resolve(); } return fit0(...a); };
  const ro = new ResizeObserver(() => { const r = svg.getBoundingClientRect(); if (fitLater && r.width && r.height) { fitLater = false; mm.fit(); } });
  ro.observe(svg);
  try { mm.svg.on("dblclick.zoom", null); } catch {}
  svg.addEventListener("dblclick", (e) => { if (!e.target.closest?.(".markmap-node")) mm.fit(); });
  const keys = mapKeys(mm, box.closest(".mm-wrap") || box, { embedded, onSeek });
  box.querySelector('[data-mt="home"]').onclick = () => mm.fit();
  box.querySelector('[data-mt="reset"]').onclick = () => { ro.disconnect(); try { mm.destroy(); } catch {} box.dispatchEvent(new CustomEvent("mm-redraw")); };
  return { mm, keys, fit: () => mm.fit(), destroy: () => { ro.disconnect(); try { mm.destroy(); } catch {} } };
}

// ---------------- 大纲（RemNote 式） ----------------
const OLFOLD = {};   // 这次打开期间手动展开 / 折叠的状态
function drawOutline(box, root, { scopeKey, level0 = 2, onSeek, isEmbedded }) {
  countCards(root);
  const fold = (OLFOLD[scopeKey] ||= {}), byId = new Map(), parent = new Map();
  const walk = (n, d, p) => { n.d = d; byId.set(n.id, n); if (p) parent.set(n, p); n.kids.forEach((c) => walk(c, d + 1, n)); };
  walk(root, 0, null);
  let level = level0, sel = null, q = "", PR = null;
  let MASK = localStorage.getItem("takken.olMask") || "a";   // a = 遮答案，none = 都显示
  const rev = new Set();
  const isOpen = (n) => n.kids.length && (fold[n.id] ?? n.d < level);
  box.innerHTML = `<div class="ol-bar">
      <input class="ol-q" placeholder="搜索（/）" autocomplete="off">
      <span class="ol-sumbox"></span><span class="spacer"></span>
      <div class="seg ol-mask" title="大纲里的闪卡要不要遮住答案">${[["a", "遮答案"], ["none", "都显示"]].map(([v, t]) => `<button data-mask="${v}" class="${MASK === v ? "on" : ""}">${t}</button>`).join("")}</div>
      <span class="ol-lv">展开到 ${[1, 2, 3, 4].map((n) => `<button data-lv="${n}">${n}</button>`).join("")}<button data-lv="9">全部</button></span></div>
    <div class="ol" tabindex="-1"></div><div class="olpr" hidden></div>`;
  const ol = box.querySelector(".ol"), prEl = box.querySelector(".olpr"), inp = box.querySelector(".ol-q"), sumEl = box.querySelector(".ol-sumbox");
  const text = (n) => (plain(n.h) + " " + (n.back || "")).toLowerCase();
  const hit = new Set();
  const markHits = () => { hit.clear(); if (!q) return; const w = (n) => { let m = text(n).includes(q); for (const c of n.kids) if (w(c)) m = true; if (m) hit.add(n); return m; }; w(root); };
  const visKids = (n) => (q ? n.kids.filter((c) => hit.has(c)) : isOpen(n) ? n.kids : []);
  const tBtn = (n) => (n.t != null ? `<button class="ol-t" data-t="${n.t}" title="在讲解视频里看这一段">${IC.play}${fmt(n.t)}</button>` : "");
  const row = (n) => {
    const kids = visKids(n), open = kids.length > 0, can = n.kids.length > 0;
    const masked = n.back != null && MASK !== "none" && !rev.has(n.id);
    return `<div class="ol-n ${n.sec ? "sec" : ""}"><div class="ol-r ${n === sel ? "sel" : ""} ${n.card ? "ol-card" : ""} ${n.cls ? "ol-" + n.cls : ""}" data-id="${C.esc(n.id)}">
      <button class="ol-tg ${can ? (open ? "open" : "") : "leaf"}" tabindex="-1">${can ? IC.chev : "<i></i>"}</button>
      <div class="ol-c"><span class="ol-h">${n.h}</span>${tBtn(n)}
        ${n.card ? cardChip(n.card) : ""}${!n.card && n.cc && (!open || n.sec || n.pid || n.kids.some((c) => c.card)) ? `<button class="ol-pr" data-pr="${C.esc(n.id)}" title="把这一支下面的闪卡一张张练一遍（P）">${IC.card}练这 ${n.cc} 张${n.cw ? ` · <b>${n.cw}</b> 没记住/新` : ""}</button>` : ""}
        ${n.link && n !== root ? `<a class="ol-a" href="${n.link}">${IC.play}去学这一节</a>` : ""}
        ${n.back != null ? `<div class="ol-back md ${masked ? "ol-m" : ""}" ${masked ? `data-rev title="点一下翻开（空格）"` : ""}>${masked ? "<span>点一下看答案</span>" : C.md(n.back)}</div>` : ""}</div></div>
      ${open ? `<div class="ol-k">${kids.map(row).join("")}</div>` : ""}</div>`;
  };
  const render = () => {
    markHits();
    const top = q ? root.kids.filter((c) => hit.has(c)) : root.kids;
    ol.innerHTML = `<div class="ol-root">${root.h}</div>` + (top.map(row).join("") || `<div class="empty">没有找到「${C.esc(q)}」</div>`);
    sumEl.innerHTML = root.cc ? `<button class="btn sm primary" data-pr="${C.esc(root.id)}">${IC.card}练全部 ${root.cc} 张</button>${root.cw ? `<span class="small muted">没记住 / 新卡 <b>${root.cw}</b></span>` : ""}` : "";
  };
  const scrollSel = () => { const r = sel && ol.querySelector(`.ol-r[data-id="${CSS.escape(sel.id)}"]`); if (!r) return; const a = r.getBoundingClientRect(), o = ol.getBoundingClientRect(); if (a.top < o.top + 8) ol.scrollTop -= o.top + 8 - a.top; else if (a.bottom > o.bottom - 8) ol.scrollTop += a.bottom - o.bottom + 8; };
  const visibleList = () => [...ol.querySelectorAll(".ol-r")].map((r) => byId.get(r.dataset.id)).filter(Boolean);
  const setSel = (n) => { sel = n; ol.querySelectorAll(".ol-r.sel").forEach((r) => r.classList.remove("sel")); if (n) { ol.querySelector(`.ol-r[data-id="${CSS.escape(n.id)}"]`)?.classList.add("sel"); scrollSel(); } };
  const toggle = (n, v) => { if (!n?.kids.length) return; fold[n.id] = v ?? !isOpen(n); render(); setSel(n); };
  const reveal = (n) => { if (n?.back == null) return; rev.has(n.id) ? rev.delete(n.id) : rev.add(n.id); render(); setSel(n); };
  const follow = (n) => {
    if (n?.t != null && onSeek) return onSeek(n.t);
    if (n?.link) { location.hash = n.link; return; }
    if (n?.kids.length) return toggle(n);
    for (let p = parent.get(n); p; p = parent.get(p)) if (p.link) { location.hash = p.link; return; }   // 整科里：打开这一行所在的那一节
    C.toast("这一行没有视频时间 / 链接");
  };
  ol.onclick = (e) => {
    const pr = e.target.closest("[data-pr]"); if (pr) return practice(byId.get(pr.dataset.pr));
    const tb = e.target.closest("[data-t]"); if (tb) return onSeek ? onSeek(+tb.dataset.t) : follow(byId.get(tb.closest(".ol-r").dataset.id));
    if (e.target.closest("a")) return;
    const r = e.target.closest(".ol-r"); if (!r) return;
    const n = byId.get(r.dataset.id);
    if (e.target.closest("[data-rev]")) return reveal(n);
    if (e.target.closest(".ol-tg")) return toggle(n);
    setSel(n);
  };
  ol.ondblclick = (e) => { const r = e.target.closest(".ol-r"); if (r && !e.target.closest("a, button, .ol-back")) toggle(byId.get(r.dataset.id)); };
  sumEl.onclick = (e) => { const b = e.target.closest("[data-pr]"); if (b) practice(byId.get(b.dataset.pr)); };
  box.querySelectorAll("[data-mask]").forEach((b) => (b.onclick = () => { MASK = b.dataset.mask; localStorage.setItem("takken.olMask", MASK); rev.clear(); box.querySelectorAll("[data-mask]").forEach((x) => x.classList.toggle("on", x === b)); render(); setSel(sel); }));
  box.querySelectorAll("[data-lv]").forEach((b) => (b.onclick = () => { level = +b.dataset.lv; for (const k in fold) delete fold[k]; render(); setSel(sel); }));
  inp.oninput = () => { q = inp.value.trim().toLowerCase(); render(); };
  inp.onkeydown = (e) => { if (e.key === "Escape") { inp.value = ""; q = ""; render(); inp.blur(); } if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); inp.blur(); setSel(visibleList()[0]); } };

  // ---- 练这一支：像 RemNote 的 Practice，就在大纲上一张张翻；结果和课程页的闪卡记录是同一份 ----
  const pathOf = (n) => { const a = []; for (let p = parent.get(n); p && p !== root; p = parent.get(p)) a.unshift(plain(p.h)); return a; };
  function practice(n) {
    if (!n) return;
    const cards = [], w = (x) => { if (x.card) cards.push(x); x.kids.forEach(w); }; w(n);
    if (!cards.length) return C.toast("这一支下面没有闪卡");
    const rank = (c) => { const s = peek(c.card); return s.known ? 2 : s.ng ? 0 : 1; };
    cards.sort((a, b) => rank(a) - rank(b));   // 没记住的先来，新卡其次，记住了的最后
    PR = { n, cards, i: 0, flip: false, ok: 0, miss: [] };
    drawPR();
  }
  function closePR() { PR = null; prEl.hidden = true; prEl.innerHTML = ""; countCards(root); render(); setSel(sel); }
  function gradePR(ok) { const c = PR.cards[PR.i]; C.gradeCard(c.card.pid, c.card.i, ok); if (ok) PR.ok++; else PR.miss.push(c); PR.i++; PR.flip = false; drawPR(); }
  function flipPR() { if (!PR || PR.i >= PR.cards.length) return; PR.flip = !PR.flip; drawPR(); }
  function drawPR() {
    if (!PR) return;
    prEl.hidden = false;
    const L = PR.cards.length;
    const head = `<div class="prh"><span class="prt">${IC.card}练：${C.esc(plain(PR.n.h))}</span><span class="spacer"></span><span class="muted">${Math.min(PR.i + 1, L)} / ${L}</span><button class="btn sm" data-px title="回到大纲（Esc）">✕</button></div>
      <div class="bar"><div class="m" style="width:${PR.i / L * 100}%"></div></div>`;
    if (PR.i >= L) {
      prEl.innerHTML = `<div class="prw">${head}<div class="prc done"><div class="prbig">练完了：记住 <b>${PR.ok}</b> / ${L}</div>
        <div class="muted small">结果和课程页「闪卡」是同一份记录。</div></div>
        <div class="row" style="justify-content:center">${PR.miss.length ? `<button class="btn primary" data-again>再练没记住的 ${PR.miss.length} 张</button>` : ""}<button class="btn" data-px>回到大纲 <kbd>Esc</kbd></button></div></div>`;
      prEl.querySelectorAll("[data-px]").forEach((b) => (b.onclick = closePR));
      const ag = prEl.querySelector("[data-again]"); if (ag) ag.onclick = () => { PR = { ...PR, cards: PR.miss, i: 0, ok: 0, miss: [], flip: false }; drawPR(); };
      return;
    }
    const c = PR.cards[PR.i];
    prEl.innerHTML = `<div class="prw">${head}
      <div class="prc flash ${PR.flip ? "flipped" : ""}" data-flip><div class="prp">${pathOf(c).map(C.esc).join("<i>›</i>")}</div>
        <div class="flash-q">${c.h}</div>
        ${PR.flip ? `<div class="flash-a md">${C.md(c.back)}</div>` : `<div class="flash-hint">先在心里回答，再点卡片或按空格翻面</div>`}
        <div class="prs">${cardChip(c.card)}</div></div>
      <div class="row" style="justify-content:center"><button class="btn" data-g="0">没记住 <kbd>1</kbd></button><button class="btn" data-fl>${PR.flip ? "翻回正面" : "翻面"} <kbd>空格</kbd></button><button class="btn primary" data-g="1">记住了 <kbd>2</kbd></button></div></div>`;
    prEl.querySelector("[data-px]").onclick = closePR;
    prEl.querySelector("[data-flip]").onclick = (e) => { if (!e.target.closest("a")) flipPR(); };
    prEl.querySelector("[data-fl]").onclick = flipPR;
    prEl.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => gradePR(b.dataset.g === "1")));
  }
  render();
  return {
    sel: () => sel || PR,
    key(e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return false;
      const k = e.key;
      if (PR) {
        if (k === "Escape") { closePR(); return true; }
        if (PR.i >= PR.cards.length) { if (k === "Enter") (prEl.querySelector("[data-again]") || prEl.querySelector("[data-px]"))?.click(); return true; }
        if (k === " " || k === "Enter") { flipPR(); return true; }
        if (k === "1") { gradePR(false); return true; }
        if (k === "2") { gradePR(true); return true; }
        return true;
      }
      if (isEmbedded && !sel) return false;   // 课程页里：先点一行才接管按键
      if (k === "/") { inp.focus(); return true; }
      if (k === "Escape") { if (sel) { setSel(null); return true; } return false; }
      if (/^[1-9]$/.test(k)) { level = +k; for (const x in fold) delete fold[x]; render(); setSel(sel); return true; }
      if (k === "ArrowDown" || k === "ArrowUp") {
        const L = visibleList(), i = sel ? L.indexOf(sel) : -1;
        setSel(L[k === "ArrowDown" ? Math.min(L.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1)]); return true;
      }
      if (!sel) return false;
      if (k === "ArrowRight") { if (sel.kids.length && !isOpen(sel) && !q) toggle(sel, true); else { const c = visKids(sel)[0]; if (c) setSel(c); } return true; }
      if (k === "ArrowLeft") { if (isOpen(sel) && !q) toggle(sel, false); else { const p = parent.get(sel); if (p && p !== root) setSel(p); } return true; }
      if (k === "Enter") { follow(sel); return true; }
      if (k === " ") { if (sel.back != null) reveal(sel); else if (sel.cc) practice(sel); return true; }
      if (k === "p" || k === "P") { practice(sel.card ? parent.get(sel) : sel); return true; }
      return false;
    },
  };
}

// ---------------- 快捷键表 + 键盘分发 ----------------
const KEYS = [
  ["导图（iThoughts 风格，先点一个节点）", [["← → ↑ ↓", "在节点之间移动（→ 进入下一层，← 回到上一层）"], [".", "展开 / 折叠选中的分支"], ["1 – 9", "选中节点往下只显示 N 层（没选中时是整张图）"], ["0", "整张图归位（也可以双击空白处）"], ["⌘ ⇧ 0", "缩放到选中的分支"], ["⌘ ＝ / －", "放大 / 缩小"], ["Enter", "跳到这个节点的讲解视频时间 / 打开这一节"], ["Esc", "取消选中（再按一次关闭大图）"]]],
  ["大纲（RemNote 式，先点一行）", [["↑ ↓", "上一行 / 下一行"], ["→", "展开；已展开就进到第一个子项"], ["←", "折叠；已折叠就回到上一层"], ["空格", "翻开 / 盖回这张闪卡的答案（不是卡片时：练这一支）"], ["P", "练这一支（选中卡片时练它所在的那一组）"], ["Enter", "跳到讲解视频时间 / 打开这一节"], ["1 – 9", "只展开到第 N 层"], ["/", "搜索（只留下含这个词的行）"], ["Esc", "取消选中"]]],
  ["练习时", [["空格", "翻面"], ["1 / 2", "没记住 / 记住了"], ["Esc", "回到大纲"]]],
  ["两种都能用", [["M", "导图 ⇄ 大纲"], ["?", "打开 / 关掉这张表"]]],
];
const keysHtml = () => `<div class="mm-keys" hidden><div class="row"><b>导图 / 大纲快捷键</b><span class="spacer"></span><button class="btn sm" data-kx>✕</button></div>
  ${KEYS.map(([t, ks]) => `<h4>${t}</h4>${ks.map(([k, d]) => `<div class="mk"><span>${k.split(" ").map((x) => (/^[–/]$/.test(x) ? ` ${x} ` : `<kbd>${C.esc(x)}</kbd>`)).join("")}</span><span>${d}</span></div>`).join("")}`).join("")}</div>`;

// 大图开着的时候页面是锁住不滚的；从大图里按 Enter / 点链接跳走时要解开，不然新页面滚不动
window.addEventListener("hashchange", () => document.body.classList.remove("mm-big-on"));

let active = null;  // { alive(), key(e) }
document.addEventListener("keydown", (e) => {
  if (!active) return;
  if (!active.alive()) return;   // 标签藏起来时先不接管，切回来还要用
  if (e.isComposing || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
  if (active.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);

// 一块「导图 / 大纲」：wrap 里放工具条 + 画布；返回时已经接上键盘
function mountBoth(wrap, makeRoot, { scopeKey, embedded, onSeek, mapPrune, level0, expand = 3, extraBar = "" }) {
  let mode = localStorage.getItem("takken.mapMode") || "map";
  let view = null;
  wrap.classList.add("mm-wrap");
  wrap.innerHTML = `<div class="mm-bar"><div class="seg" data-modes><button data-mode="map">导图</button><button data-mode="ol">大纲</button></div>
      ${embedded ? "" : `<span class="small muted mm-hint"></span>`}<span class="spacer"></span>${extraBar}
      <button class="btn sm" data-big title="放大成全屏看（Esc 关闭）">放大</button><button class="btn sm" data-keys title="快捷键（?）">?</button></div>
    <div class="mm-body"></div>${keysHtml()}<button class="btn sm mm-close" data-big0>✕ 关闭大图</button>`;
  const body = wrap.querySelector(".mm-body"), keys = wrap.querySelector(".mm-keys");
  const HINT = { map: "点圆点展开 / 折叠，滚轮缩放，拖动平移；点节点文字后用方向键、<kbd>.</kbd>、<kbd>1</kbd>–<kbd>9</kbd>", ol: "一行一行看，闪卡就在笔记里；点一行后用方向键，<kbd>空格</kbd> 翻答案，<kbd>P</kbd> 练这一支" };
  const setBig = (on) => { wrap.classList.toggle("big", on); document.body.classList.toggle("mm-big-on", on); setTimeout(() => view?.fit?.(), 60); };
  const draw = async () => {
    view?.destroy?.(); view = null;
    wrap.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
    const hintEl = wrap.querySelector(".mm-hint"); if (hintEl) hintEl.innerHTML = HINT[mode];
    wrap.querySelector("[data-keys]").title = plain(HINT[mode]) + "　· 全部快捷键（?）";
    body.className = "mm-body " + mode;
    const root = makeRoot();
    if (mode === "map") view = await drawMap(body, root, { embedded, onSeek, pruneToHeadings: mapPrune, expand });
    else view = drawOutline(body, root, { scopeKey, level0, onSeek, isEmbedded: embedded });
  };
  body.addEventListener("mm-redraw", draw);
  const setMode = (m) => { mode = m; localStorage.setItem("takken.mapMode", m); draw(); };
  wrap.querySelector("[data-modes]").onclick = (e) => { const b = e.target.closest("[data-mode]"); if (b && b.dataset.mode !== mode) setMode(b.dataset.mode); };
  wrap.querySelector("[data-big]").onclick = () => setBig(true);
  wrap.querySelector("[data-big0]").onclick = () => setBig(false);
  wrap.querySelector("[data-keys]").onclick = () => (keys.hidden = !keys.hidden);
  keys.querySelector("[data-kx]").onclick = () => (keys.hidden = true);
  active = {
    alive: () => wrap.isConnected && wrap.getClientRects().length > 0,   // 大图是 position: fixed，offsetParent 会是 null，所以用 getClientRects
    key(e) {
      const big = wrap.classList.contains("big"), engaged = !embedded || big || !!view?.keys?.sel?.() || !!view?.sel?.();
      if (!keys.hidden && (e.key === "Escape" || e.key === "?")) { keys.hidden = true; return true; }
      if (view) { const h = view.keys || view; if (h.key(e)) return true; }
      if (e.key === "Escape" && big) { setBig(false); return true; }
      if (!engaged || e.metaKey || e.ctrlKey || e.altKey) return false;
      if (e.key === "?" ) { keys.hidden = !keys.hidden; return true; }
      if (e.key === "m" || e.key === "M") { setMode(mode === "map" ? "ol" : "map"); return true; }
      return false;
    },
  };
  draw();
  return { redraw: draw, destroy: () => view?.destroy?.() };
}

// ---------------- 课程页右栏「导图」标签 ----------------
export function mountPointMap(box, id, { g, ln }) {
  if (!g) { box.innerHTML = `<div class="empty">讲义加载中…</div>`; return; }
  if (!(C.P(id).explain || g.explain) && !ln?.md) { box.innerHTML = `<div class="empty">这一节的讲义还没生成，导图跟着讲义来。</div>`; return; }
  const pt = POINT_BY_ID[id];
  return mountBoth(box, () => pointTree(id, g, ln), {
    scopeKey: id, embedded: true, onSeek: (t) => C.lecSeek(t), level0: 2, expand: 2,
    extraBar: `<a class="btn sm" href="#/map/${pt.book}/${pt.course}" title="看整门コース的导图">整门コース</a>`,
  });
}

// ---------------- 整科 / 一门コース：#/map/<科目>[/<コース>] ----------------
export async function viewMindmap(bk, cn) {
  const b = BOOK_BY_ID[bk] || BOOKS.find((x) => x.courses.length) || BOOKS[0];
  cn = +cn || 0;
  if (cn && !b.courses.some((c) => c.n === cn)) cn = 0;
  const tabs = `<div class="book-tabs">${BOOKS.map((x) => `<a class="book-tab bk-${x.id} ${x.id === b.id ? "on" : ""} ${x.courses.length ? "" : "off"}" href="#/map/${x.id}"><b>${C.esc(x.title)}</b><span class="small">${x.courses.length ? `${x.courses.length} 个コース` : "待导入"}</span></a>`).join("")}</div>`;
  const app = document.querySelector("#app");
  if (!b.courses.length) { app.innerHTML = `<h1>导图 · 大纲</h1>${tabs}<div class="card"><p style="margin:0">这一科的教材内容还没导入。</p></div>`; return; }
  app.innerHTML = `<h1>导图 · 大纲</h1>${tabs}
    <div class="mm-courses bk-${b.id}"><a href="#/map/${b.id}" class="${cn ? "" : "on"}">整科</a>${b.courses.map((c) => `<a href="#/map/${b.id}/${c.n}" class="${c.n === cn ? "on" : ""}">${c.n} <span lang="ja">${C.esc(c.title)}</span></a>`).join("")}</div>
    <div class="card mm-page" id="mmPage"><div class="empty" id="mmLoad">加载讲义…</div></div>`;
  const pts = scopePoints(b.id, cn), at = location.hash;
  app.querySelector(".mm-courses a.on")?.scrollIntoView({ block: "nearest", inline: "center" });   // 手机上コース是一行横向滚动
  const data = await loadScope(pts, (d, n) => { const el = document.querySelector("#mmLoad"); if (el) el.textContent = `加载讲义 ${d} / ${n}…`; });
  const page = document.querySelector("#mmPage");
  if (!page || location.hash !== at) return;
  page.innerHTML = "";
  mountBoth(page, () => scopeTree(b.id, cn, data), {
    scopeKey: `${b.id}:${cn}`, embedded: false, level0: 2, mapPrune: true, expand: cn ? 3 : 2,
    // 整科里点时间：打开那一节，跳到讲解视频那里
    onSeek: null,
  });
}
