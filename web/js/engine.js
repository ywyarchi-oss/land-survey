// 計算引擎：案件資料 → 報告內容
// 報告每一欄是 { text, src, verify }；verify = true 時畫面標示「待核對」（PDF 不顯示）
// 使用者在畫面修改過的欄位存在 case.overrides[欄位代號]，產生報告時取代系統值
import { findPlan, pickRule, planParkingCount, parkingFormula, planYard, planExtra, zoneShort, zoneKind } from "./data/plans.js";
import { REGION, NONURBAN_LAWS, ENV_REFS } from "./data/regional.js";
import { judgeUse, groupName, DEFS } from "./data/uses.js";
import { ENV_ITEMS, envText } from "./env.js";

export const PING = 0.3025;
export const r2 = x => Math.round((+x + Number.EPSILON) * 100) / 100;
export const f2 = x => r2(x).toFixed(2);
export const fmt = x => r2(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// β：植物固碳當量基準值（建築技術規則設計施工編第 302 條；建築基地綠化設計技術規範表 3）
export function betaOf(lot) {
  const z = String(lot.zone || "");
  if (/學校|文小|文中|文高|文大|公園/.test(z)) return 0.83;
  if (lot.urban !== false && /商|工業|產業/.test(z) && !/科學/.test(z)) return 0.5;
  return 0.66;
}

// 技規第 59 條（都市計畫內）：⚠ 待核對表格原文
function parkingByLaw(group, floor, urban = true) {
  const cls = /^(A-1|B-1|B-2|B-3|G-3)$/.test(group) ? 1 : /^H-/.test(group) ? 2 : /^C-/.test(group) ? 4 : 3;
  const t = (urban ? { 1: [300, 150], 2: [500, 150], 3: [500, 150], 4: [500, 250] } : { 1: [300, 300], 2: [500, 300], 3: [500, 300], 4: [500, 350] })[cls];
  const n = floor <= t[0] ? 0 : Math.ceil((floor - t[0]) / t[1]);
  return { n, text: floor <= t[0] ? `樓地板面積${f2(floor)} ≦${t[0]}㎡，免設。` : `(樓地板面積${f2(floor)}−${t[0]})/${t[1]}= ${((floor - t[0]) / t[1]).toFixed(2)}`, src: "技規§59", verify: true };
}

// 臨接道路：c.roads = [{ name, width, role: "面前道路"|"側面道路"|"背面道路" }]
// 舊資料只有 c.front／c.side，自動轉換
export const ROAD_ROLES = ["面前道路", "側面道路", "背面道路"];
export function roadsOf(c) {
  if (Array.isArray(c.roads)) return c.roads;
  return [c.front && { ...c.front, role: "面前道路" }, c.side && { ...c.side, role: "側面道路" }].filter(r => r && (r.name || r.width));
}
// 面前道路（決定退縮、停車的路寬）：標為面前道路的第一條；沒有就取最寬的
export function frontRoad(c) {
  const rs = roadsOf(c).filter(r => r.name || +r.width);
  return rs.find(r => (r.role || "面前道路") === "面前道路") || [...rs].sort((a, b) => (+b.width || 0) - (+a.width || 0))[0] || null;
}

// 依分區（＋建蔽、容積）分組：分區不同分開計算；分區相同合併
export function zoneGroups(c) {
  const map = new Map();
  for (const l of c.lots || []) {
    const key = l.urban === false ? `非都|${l.landUse}|${l.bc}|${l.far}` : `${l.zone}|${l.bc}|${l.far}`;
    if (!map.has(key)) map.set(key, { zone: l.zone, landUse: l.landUse, urban: l.urban !== false, bc: +l.bc || 0, far: +l.far || 0, area: 0, lots: [], plan: l.plan });
    const g = map.get(key);
    g.area += +l.area || 0;
    g.lots.push(l);
  }
  return [...map.values()];
}

export const lotLabel = (l, multiZone) => `${l.landno}${multiZone ? `(${zoneShort(l.urban === false ? l.landUse : l.zone)})` : ""}`;

// 報告欄位
export function compute(c) {
  const reg = REGION[c.county] || REGION["臺中市"];
  const groups = zoneGroups(c);
  const multi = groups.length > 1;
  const urban = groups.every(g => g.urban);
  const area = (c.lots || []).reduce((s, l) => s + (+l.area || 0), 0);
  const uses = (c.uses || []).filter(u => u.group || u.label);
  const sumUse = k => uses.reduce((s, u) => s + (+u[k] || 0), 0);
  const design = { bldg: sumUse("bldg"), gfa: sumUse("gfa"), floor: sumUse("totalFloor") || sumUse("gfa"), floors: Math.max(0, ...uses.map(u => +u.floors || 0)) };
  const main = [...groups].sort((a, b) => b.area - a.area)[0] || null;   // 面積最大的分區
  const mainPlan = main && main.urban ? findPlan(c.county, main.plan) : null;
  const extraOf = g => g && g.urban ? planExtra(findPlan(c.county, g.plan), g.zone) : {};
  const mainExtra = extraOf(main);
  const extraVerify = !!(mainPlan && mainExtra && Object.keys(mainExtra).length);
  const F = {};      // 報告欄位
  const envConcl = [];
  const put = (k, text, src = "", verify = false) => { F[k] = { text, src, verify }; };
  const ng = [], concl = [];

  // ── 表頭
  const secLots = (c.lots || []).map(l => lotLabel(l, multi)).join("、");
  const useMain = uses[0];
  put("caseNo", c.caseNo || "");
  put("title", c.title || `${reg.cityName}${c.town || ""}　${c.section || ""}　${useMain ? (useMain.purpose || groupName(useMain.group).split(" ")[1] || "") : ""}設立法令調查`);
  put("client", c.client || "");
  put("date", c.date || "");
  const road = (r, t) => r && r.name ? `(${t})${r.name}${r.width ? ` (${r.width}M)` : ""}` : "";
  put("location", [`${reg.cityName}${c.town || ""}`, roadsOf(c).map(r => road(r, r.role || "面前道路")).filter(Boolean).join("　/　")].filter(Boolean).join("　"));
  const fr = frontRoad(c), frontW = fr && +fr.width ? +fr.width : null;
  put("landno", `${c.section || ""} ${secLots}地號`);
  put("landCount", `(共${(c.lots || []).length}筆)`);
  put("areaNote", c.areaNote ? `(${c.areaNote})` : "");

  // ── 土地類別、強度
  const byArea = [...groups].sort((a, b) => b.area - a.area);
  let zonesText;
  if (!urban) zonesText = byArea.map(g => [g.lots[0].district, g.landUse].filter(Boolean).join("・")).join("、");
  else {
    const m = byArea.map(g => String(g.zone).match(/^第(.+?)種(.+)$/));
    zonesText = m.every(x => x && x[2] === m[0][2]) ? `第${byArea.map(g => zoneShort(g.zone)).join("、")}${m[0][2]}` : byArea.map(g => g.zone).join("、");
  }
  put("landType", zonesText);
  put("urbanText", urban ? "都市土地" : "非都市土地");
  const maxBldg = groups.reduce((s, g) => s + g.area * g.bc / 100, 0);
  const maxFar = groups.reduce((s, g) => s + g.area * g.far / 100, 0);
  F.groups = groups.map(g => ({ label: zoneShort(g.urban ? g.zone : g.landUse), bc: g.bc, far: g.far, area: g.area, farArea: g.area * g.far / 100, bldgArea: g.area * g.bc / 100 }));
  F.maxBldg = maxBldg; F.maxFar = maxFar; F.area = area; F.design = design;
  const intensitySrc = mainPlan ? "(B)" : urban ? "(A)" : "(A)";
  put("intensitySrc", intensitySrc, "", false);
  if (design.bldg > maxBldg + 1e-6) ng.push(`設計建築面積 ${fmt(design.bldg)} ㎡ 超過最大建築面積 ${fmt(maxBldg)} ㎡`);
  if (design.gfa > maxFar + 1e-6) ng.push(`設計容積面積 ${fmt(design.gfa)} ㎡ 超過最大容積 ${fmt(maxFar)} ㎡`);

  // ── 容許使用
  const kinds = [...new Set(groups.map(g => g.urban ? zoneKind(g.zone) : "非都"))];
  let useText;
  if (!urban) useText = `依非都市土地使用管制規則${groups.map(g => g.landUse).join("、")}容許使用項目管制。`;
  else if (mainExtra.useText && groups.every(g => extraOf(g).useText === mainExtra.useText)) useText = mainExtra.useText;
  else useText = groups.map(g => (multi ? `${zoneShort(g.zone)}：` : "") + (extraOf(g).useText || reg.useBase(zoneKind(g.zone)))).join("\n");
  put("useText", useText, mainExtra.useText ? "(B)" : "(A)", !!mainExtra.useText && extraVerify);
  put("useDefs", urban ? reg.defs : "", reg.defsSrc);
  // 用途判斷：每個用途 × 每個分區
  F.useResults = uses.map(u => {
    const per = groups.map(g => ({ g, r: judgeUse(u, { urban: g.urban, zone: g.zone, landUse: g.landUse }, extraOf(g)) }));
    const okLots = per.filter(p => p.r.s !== "ng");
    let s = per.some(p => p.r.s === "ng") ? "ng" : per.some(p => p.r.s === "cond") ? "cond" : "ok";
    const why = [...new Set(per.filter(p => p.r.why && p.r.s !== "ok").map(p => p.r.why))].join("；");
    let note = "";
    if (s === "ng" && okLots.length) note = `僅 ${okLots.flatMap(p => p.g.lots.map(l => l.landno)).join("、")} 地號分區允許設置`;
    return { use: u, s, why, note };
  });
  for (const x of F.useResults) {
    const name = x.use.label || groupName(x.use.group);
    const fl = +x.use.totalFloor || 0;
    if (x.s === "ng") { ng.push(`${name}：${x.why}`); concl.push(`${name}：${x.why}${x.note ? `（${x.note}）` : ""}，不可設置。`); }
    else if (x.s === "cond") concl.push(`${name}（${groupName(x.use.group)}）：${x.why}，需確認。`);
    else if (/^(G-3|B-2)$/.test(x.use.group) && urban) concl.push(`本案面積未達大型商場標準，原則可設置。`);
    else if (x.use.group === "B-3" && urban) concl.push(`本案面積未達大型飲食店標準（${DEFS["大型飲食店"]}㎡），原則可設置。`);
    else concl.push(`本案${name}原則可設置。`);
    void fl;
  }

  // ── 最小開發規模
  if (!urban) put("minScale", "非都市土地，不適用。");
  else if (mainExtra.minScale) {
    put("minScale", mainExtra.minScale.text, "(B)", extraVerify);
    if (mainExtra.minScale.area && area < mainExtra.minScale.area) ng.push(`基地面積 ${fmt(area)} ㎡ 未達最小開發規模 ${mainExtra.minScale.area} ㎡`);
  } else put("minScale", "無規定。", "", !!mainPlan);

  // ── 退縮
  if (!urban) {
    put("front", "非都市土地，不適用。"); put("rear", ""); put("side", "");
  } else {
    const ctx = g => ({ zone: g.zone, dev: !!c.dev, base: area, roadW: frontW });
    const fronts = groups.map(g => {
      const plan = findPlan(c.county, g.plan); const rule = plan ? pickRule(plan.setback, ctx(g)) : null; const yd = planYard(plan, g.zone) || {};
      let t;
      if (rule && rule.arcade) t = `面臨${(rule.when || {}).roadMin || 7}M以上計畫道路，應設騎樓或${rule.m}M無遮簷人行道。`;
      else if (rule) t = yd.front ? `${r2(rule.m + yd.front)} M。其中應留設${rule.m} M無遮簷人行步道。` : `${rule.m} M。${rule.note ? rule.note.replace(/。?$/, "。") : ""}`;
      else t = yd.front ? `${yd.front} M。` : "無規定。";
      return { g, t, rear: yd.rear, side: extraOf(g).sideYard, plan };
    });
    const same = (k) => fronts.every(f => f[k] === fronts[0][k]);
    const lotsOf = f => f.g.lots.map(l => lotLabel(l, multi)).join("、");
    put("front", same("t") ? fronts[0].t : fronts.map(f => `${lotsOf(f)}：${f.t}`).join("　/　"), "(B)", !fronts[0].plan);
    const rearT = f => f.rear ? `${f.rear}M。` : "無規定。";
    put("rear", same("rear") ? rearT(fronts[0]) : fronts.map(f => `${lotsOf(f)}：${rearT(f)}`).join(" / "), "(B)");
    const sideT = f => f.side ? `${f.side}M` : "無規定";
    put("side", same("side") ? `${sideT(fronts[0])}。` : fronts.map(f => `${lotsOf(f)}：${sideT(f)}`).join("　/　") + "。", "(B)", extraVerify);
    F.setbackSummary = { front: fronts[0].t, fronts, multi };
  }

  // ── 開放空間、高度、屋頂、汽車出入口
  const ex = (k, dflt) => mainExtra[k] || dflt;
  put("openSpace", ex("openSpace", urban ? "本案無須開放空間獎勵。" : "非都市土地，不適用。"), "", urban);
  put("height", urban ? ex("height", "無規定。") : "非都市土地，不適用。", urban ? "(B)" : "", urban && (extraVerify || !mainExtra.height));
  put("roof", urban ? ex("roof", "無規定。") : "非都市土地，不適用。", urban ? "(B)" : "", urban && (extraVerify || !mainExtra.roof));
  put("carEntry", ex("carEntry", "無規定，依技規。"));

  // ── 停車
  const fl = design.floor;
  let car;
  const pRule = mainPlan ? pickRule(mainPlan.parking, { zone: main.zone, dev: !!c.dev, base: area, roadW: frontW }) : null;
  if (pRule) car = { n: planParkingCount(pRule, fl), text: parkingFormula(pRule, fl), src: reg.parkingSrc, verify: false };
  else car = parkingByLaw((useMain || {}).group || "H-2", fl, urban);
  put("car", car.text, car.src, car.verify); F.carN = car.n;
  put("motor", reg.motor); F.motorN = 0;
  put("bike", reg.bike); F.bikeN = 0;
  const lf = reg.loadingFree;
  put("loading", fl <= lf ? `樓地板面積${f2(fl)} ≦${lf}㎡，免設。` : `樓地板面積${f2(fl)} ＞${lf}㎡，應設置裝卸位。`, "", fl > lf);
  F.loadingN = fl <= lf ? 0 : 1;
  put("parkingSrc", "(B)");

  // ── 第 2 頁
  put("buildLine", reg.buildLine, "(D)", true);
  // 綠化固碳
  const ap = +c.ap || 0;
  let carbon, carbonText;
  if (area <= 300) { carbon = 0; carbonText = "基地面積≦300㎡，免檢討。"; }
  else {
    const parts = groups.map(g => ({ a: g.area - ap * (g.area / area), r: g.bc, b: g.urban ? betaOf(g) : betaOf({ zone: g.landUse, urban: false }) }));
    const sameRB = parts.every(p => p.r === parts[0].r && p.b === parts[0].b);
    const terms = sameRB ? [{ a: parts.reduce((s, p) => s + p.a, 0), r: parts[0].r, b: parts[0].b }] : parts;
    carbon = terms.reduce((s, p) => s + 0.5 * p.a * (1 - p.r / 100) * p.b, 0);
    carbonText = `固碳當量：${terms.map(p => `0.5*${f2(p.a)}*(1-${p.r}%)*${p.b}`).join("+")}=${f2(carbon)} kg/(㎡·yr)`;
  }
  F.carbon = carbon;
  put("green", [...reg.green(ap), carbonText].map((t, i) => `${i + 1}.${t}`).join("\n"), reg.greenSrc, !reg.wall);
  put("rain", urban ? `雨水儲留最小貯留量：　　${fmt(area)}　*　0.045　=　${fmt(area * 0.045)}　　m³` : "非都市土地，免設。", "技規§4-3");
  F.rainVol = area * 0.045;
  put("wall", reg.wall || "（當地圍牆規定待建檔，請依土管要點填寫）", reg.wallSrc, !reg.wall);
  F.sign = reg.sign; put("signSrc", reg.signSrc);

  // ── 第 3 頁
  put("excavation", ex("excavation", "無規定，依技規。"));
  for (const it of ENV_ITEMS) {
    const v = envText(it, (c.env || {})[it.id]);
    put("env_" + it.id, v.text, it.src, v.unknown);
    F["env_" + it.id].red = v.red;
    envConcl.push(v.concl || "");
    if (v.byGeo) F.usedGeo = true;
    if (v.ng) ng.push(v.ng);
  }
  // 都市設計審議
  const ud = reg.urbanDesign;
  if (!urban) put("urbanDesign", "非都市土地，不適用。");
  else if (!ud) put("urbanDesign", "（當地都市設計審議門檻待建檔，請依土管要點填寫）", "(B)", true);
  else {
    const need = [];
    if (design.floors > ud.floors) need.push(`樓層超過${ud.floors}層`);
    if (groups.some(g => zoneKind(g.zone) === "住宅") && area > ud["住宅"]) need.push(`住宅區基地面積超過${fmt(ud["住宅"])}㎡`);
    if (groups.some(g => zoneKind(g.zone) === "商業") && area > ud["商業"]) need.push(`商業區基地面積超過${fmt(ud["商業"])}㎡`);
    if (design.floor > ud.totalFloor) need.push(`總樓地板面積超過${fmt(ud.totalFloor)}㎡`);
    const limitArea = groups.some(g => zoneKind(g.zone) === "商業") ? ud["商業"] : ud["住宅"];
    const verdict = need.length ? `→本案${need.join("、")}，需送都市設計審議審查。` : `→本案建築基地面積<${limitArea.toLocaleString("en-US")} ㎡，故免都市設計審議審查。`;
    put("urbanDesign", `${ud.text}\n\n${verdict}`, ud.src);
    F.udNeed = need.length > 0;
    concl.splice(Math.min(1, concl.length), 0, need.length ? "本案需送都市設計審議審查。" : "本案免都市設計審議審查。");
  }
  // 綠化提醒（範本第 3 點）
  if (urban && reg.wall) concl.push("綠化檢討以實設空地為基準計算綠化面積與喬木數量，建築面積越小，需綠化越多。");
  if (useMain) concl.push(`本案法定汽車停車位為${car.n}台。`);
  if (urban && F.front) {
    const fr = F.setbackSummary;
    const frontShort = fr.fronts[0].t.replace(/ M。其中應留設(.+?) M無遮簷人行步道。/, " M(含$1M無遮簷人行道)").replace(/。$/, "");
    const sideLots = fr.fronts.filter(f => f.side).map(f => `${f.side}M(僅${f.g.lots.map(l => l.landno).join("、")}地號)`);
    const parts = [`前院${frontShort}`];
    if (sideLots.length) parts.push(`側院${sideLots.join("、")}`);
    if (fr.fronts[0].rear) parts.push(`後院${fr.fronts[0].rear}M`);
    concl.push(`退縮：${parts.join("、")}。`);
  }
  concl.push(...[...envConcl.slice(1), envConcl[0]].filter(Boolean));
  if (F.usedGeo) concl.push("環境、災害項目依政府開放圖資自動判斷，僅供參考，以主管機關公告為準。");   // 禁限建（第一項）放最後，同範本
  // 評估結果
  const okNg = ng.length ? "NG" : "OK";
  F.result = okNg; F.ngReasons = ng;
  put("conclusion", [...ng.filter(x => !concl.some(c => c.includes(x))).map(x => `【NG】${x}。`), ...concl].map((t, i) => `${i + 1}.${t}`).join("\n"));

  // 參考法令
  const laws = urban ? reg.laws : NONURBAN_LAWS.concat(reg.laws.filter(l => /招牌|建築管理/.test(l.name)).map((l, i) => ({ ...l, key: String.fromCharCode(67 + i) })));
  const envStart = laws.length;
  F.refs = [...laws, ...ENV_REFS.map((e, i) => ({ key: String.fromCharCode(65 + envStart + i), date: "", name: e.name, url: e.url }))];
  // 環境欄位的代號跟著參考清單
  for (const it of ENV_ITEMS) {
    const keys = it.refs.map(id => { const r = F.refs.find(x => x.name === (ENV_REFS.find(e => e.id === id) || {}).name); return r ? `(${r.key})` : ""; }).filter(Boolean);
    if (F["env_" + it.id]) F["env_" + it.id].src = keys.join("\n");
  }

  // 人工修正
  for (const [k, v] of Object.entries(c.overrides || {})) if (F[k] && typeof v === "string") { F[k] = { ...F[k], text: v, overridden: true, verify: false }; }
  if (c.overrides && c.overrides.result) F.result = c.overrides.result;
  return F;
}
