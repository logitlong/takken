// 字号调节（顶栏「Aa」）：两个独立的档位，每台设备各自记住
//   全站字号：整页按比例放大缩小（CSS zoom，和浏览器缩放一样，排版跟着变）
//   字幕字号：只调字幕和原文句子（视频下面的字幕、书本朗读原文、随身听歌词、大字当前句）
// index.html 开头的脚本先把两个值写到 <html> 上，避免页面先按默认大小闪一下
const ZOOMS = [0.85, 0.9, 1, 1.1, 1.2, 1.3];
const SUBS = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.35, 1.5];
const K = { zoom: "takken.zoom", sub: "takken.subK" };
const get = (k, def) => { const v = Number(localStorage.getItem(k)); return v > 0 ? v : def; };
function apply() {
  const r = document.documentElement.style;
  r.setProperty("--zoom", get(K.zoom, 1));
  r.setProperty("--sub-k", get(K.sub, 1));
}
const pct = (v) => `${Math.round(v * 100)}%`;
function step(list, cur, d) { const i = list.findIndex((x) => Math.abs(x - cur) < 0.001); return list[Math.max(0, Math.min(list.length - 1, (i < 0 ? list.indexOf(1) : i) + d))]; }

export function initFontSize(btn) {
  apply();
  if (!btn) return;
  btn.textContent = "Aa";
  let pop = null;
  const close = () => { pop?.remove(); pop = null; document.removeEventListener("pointerdown", outside, true); };
  const outside = (e) => { if (pop && !pop.contains(e.target) && e.target !== btn) close(); };
  const row = (key, label, list, def, hint) => `<div class="fz-row"><div><b>${label}</b><div class="small muted">${hint}</div></div>
    <div class="fz-ctl"><button class="btn sm" data-fz="${key}:-1" aria-label="${label}变小">A−</button><span class="fz-v" id="fzv-${key}">${pct(get(K[key], def))}</span><button class="btn sm" data-fz="${key}:1" aria-label="${label}变大">A+</button></div></div>`;
  const render = () => {
    pop.innerHTML = `${row("sub", "字幕字号", SUBS, 1, "视频下面的字幕、朗读原文、随身听")}${row("zoom", "全站字号", ZOOMS, 1, "整个页面一起放大缩小")}
      <div class="row" style="margin-top:6px"><span class="small muted">每台设备各自记住</span><span class="spacer"></span><button class="btn sm" data-fz="reset">恢复默认</button></div>`;
  };
  btn.onclick = () => {
    if (pop) return close();
    pop = document.createElement("div"); pop.className = "fz-pop"; render();
    document.body.append(pop);
    const b = btn.getBoundingClientRect(), z = get(K.zoom, 1);
    pop.style.top = `${(b.bottom + 6) / z}px`; pop.style.right = `${Math.max(8, innerWidth - b.right) / z}px`;
    pop.onclick = (e) => {
      const t = e.target.closest("[data-fz]"); if (!t) return;
      if (t.dataset.fz === "reset") { localStorage.removeItem(K.zoom); localStorage.removeItem(K.sub); }
      else {
        const [key, d] = t.dataset.fz.split(":"), list = key === "zoom" ? ZOOMS : SUBS;
        const v = step(list, get(K[key], 1), Number(d));
        v === 1 ? localStorage.removeItem(K[key]) : localStorage.setItem(K[key], String(v));
      }
      apply(); render();
    };
    setTimeout(() => document.addEventListener("pointerdown", outside, true));
  };
}
