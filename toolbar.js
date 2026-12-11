// 工具条自适应：永远一行，放不下的按钮从最后一个开始收进「⋯」，变宽了再一个个放回来。
// bar 里按钮的先后顺序就是优先级（越靠前越常用，最后才收）。按钮是移动不是复制，事件都还在。
export function fitBar(bar) {
  if (!bar || bar.dataset.fit) return;
  bar.dataset.fit = "1";
  bar.classList.add("fit-bar");
  const items = [...bar.children];
  const more = document.createElement("details");
  more.className = "bar-more";
  more.innerHTML = `<summary class="btn sm" title="更多">⋯</summary><div class="bar-more-pop"></div>`;
  const pop = more.lastElementChild;
  bar.append(more);
  const fit = () => {
    if (!bar.isConnected) return ro.disconnect();
    if (!bar.clientWidth) return; // 所在的栏没显示（切到另一个标签了），先不动
    more.open = false;
    for (const el of items) more.before(el); // 全部放回原位，量每个按钮的宽度
    more.hidden = false;
    const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
    const w = items.map((el) => el.getBoundingClientRect().width);
    const moreW = more.getBoundingClientRect().width;
    const avail = bar.clientWidth;
    let total = w.reduce((a, x) => a + x, 0) + gap * (items.length - 1);
    if (total <= avail) { more.hidden = true; return; }
    total += gap + moreW;
    for (let k = items.length - 1; k > 0 && total > avail; k--) { total -= w[k] + gap; pop.prepend(items[k]); }
  };
  const ro = new ResizeObserver(() => fit());
  ro.observe(bar);
  bar.addEventListener("fit", fit);
  // 点「⋯」外面收起
  document.addEventListener("click", function off(e) {
    if (!bar.isConnected) return document.removeEventListener("click", off);
    if (more.open && !more.contains(e.target)) more.open = false;
  });
  fit();
  return fit;
}
