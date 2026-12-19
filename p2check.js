// Phase 2 达标检测：只读学习记录、不调 AI。网页首页卡片（flow.js）和本机服务的 macOS 通知（server.mjs）共用，口径只有这一份。
// 三条同时满足才算达标（设计见 docs/AI学习模式-Phase2-方案.md）：
//   ① 完整学完任意 1 个コース，或累计主线学完 ≥ 6 节
//   ② 做题答错（kkLog）+ 闪卡没记住（cardLog）≥ 10 条 —— 薄弱点档案要有东西可分析
//   ③ 学习日 ≥ 3 天（S.days 或 daylog 里有记录的日期）
export const P2_DOC = "docs/AI学习模式-Phase2-方案.md";
const learned = (p) => !!p?.ai?.done || p?.status === "learned" || p?.status === "mastered";
const secs = (o) => (o?.a || 0) + (o?.v || 0) + (o?.r || 0) + (o?.q || 0);

// ptsOf(key)：过去问 key → 相关节 id 数组（网页里用题库查；本机服务不传，只是不算「错得最多的节」）
export function p2Status(S, POINTS, ptsOf = null) {
  const P = S.points || {}, byId = Object.fromEntries(POINTS.map((p) => [p.id, p]));
  const done = POINTS.filter((p) => learned(P[p.id]));
  const courses = {};
  for (const p of POINTS) (courses[`${p.book}:${p.course}`] ||= []).push(p);
  const full = Object.values(courses).filter((ps) => ps.every((p) => learned(P[p.id])));
  const kk = S.kkLog || [], cards = S.cardLog || [];
  const kkWrong = kk.filter((e) => !e[1]).length, cardWrong = cards.filter((e) => !e[2]).length;
  const dl = S.daylog || {};
  const studyDays = Object.keys(dl).filter((d) => Object.values(dl[d] || {}).some((o) => secs(o) > 0));
  const days = new Set([...Object.keys(S.days || {}).filter((d) => S.days[d] > 0), ...studyDays]).size;
  const totalSec = studyDays.reduce((s, d) => s + Object.values(dl[d]).reduce((t, o) => t + secs(o), 0), 0);
  const miss = {};
  if (ptsOf) for (const [k, ok] of kk) if (!ok) for (const id of ptsOf(k) || []) miss[id] = (miss[id] || 0) + 1;
  for (const [id, , ok] of cards) if (!ok && byId[id]) miss[id] = (miss[id] || 0) + 1;
  const top = Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => ({ id, n, name: byId[id] ? `${byId[id].bookTitle} ${byId[id].courseTitle}・${byId[id].title}` : id }));
  const conds = [
    { ok: full.length > 0 || done.length >= 6, label: "学完 1 个完整コース，或主线学完 ≥ 6 节", cur: full.length ? `已学完 ${full.length} 个コース` : `${done.length} / 6 节` },
    { ok: kkWrong + cardWrong >= 10, label: "做题答错 + 闪卡没记住 ≥ 10 条", cur: `${kkWrong + cardWrong} / 10 条` },
    { ok: days >= 3, label: "学习日 ≥ 3 天", cur: `${days} / 3 天` },
  ];
  return {
    ok: conds.every((c) => c.ok), started: !!S.flow?.p2?.done, conds,
    sum: {
      done: done.length, total: POINTS.length,
      courses: full.map((ps) => `${ps[0].bookTitle} 第${ps[0].course}コース（${ps[0].courseTitle}）`),
      days, avgMin: studyDays.length ? Math.round(totalSec / 60 / studyDays.length) : 0,
      kkN: kk.length, kkAcc: kk.length ? Math.round((100 * (kk.length - kkWrong)) / kk.length) : null,
      cardN: cards.length, cardWrong, top,
    },
  };
}

// 「一键复制」的启动指令：带齐真实摘要，留空位补 iPhone 实测感受
export function p2Prompt(st, today) {
  const s = st.sum;
  return `开始做宅建学习站 AI 学习模式 Phase 2。请先读 ${P2_DOC}（设计已经敲定），再结合下面我的真实使用摘要核对一遍、说说要不要调整，然后按文档顺序做：齿轮 3 コース末贯通 → 齿轮 4 周末实战 → public/profile.js 薄弱点档案。做完照旧先给我「改动清单 + 重点审查的地方」，审查通过再提交、发布。

【Phase 1 真实使用摘要（${today} 网页自动生成）】
- 主线学完：${s.done} / ${s.total} 节${s.courses.length ? `；完整学完的コース：${s.courses.join("、")}` : ""}
- 学习日：${s.days} 天，有学习时长记录的日子平均每天 ${s.avgMin} 分钟
- 过去问作答：${s.kkN} 次${s.kkAcc != null ? `，正确率 ${s.kkAcc}%` : ""}；闪卡自测：${s.cardN} 次，没记住 ${s.cardWrong} 次
- 错得最多的节：${s.top.length ? s.top.map((t, i) => `${i + 1}. ${t.name}（${t.n} 次）`).join("；") : "（暂无）"}

【iPhone 实测感受（随身听锁屏连播 / 讲师课小窗）】
（在这里补一句：）

【Phase 1 用下来想调的地方（可不填）】
`;
}
