// 自動測試：node tests/run.mjs（必須全部通過）
import { compute, zoneGroups } from "../web/js/engine.js";
import { XITUN } from "../web/js/sample.js";
import { judgeUse } from "../web/js/data/uses.js";
import { renderReport } from "../web/js/report.js";
import { zoneShort, findPlan, PLAN_AREAS } from "../web/js/data/plans.js";
import { autoEnv } from "../web/js/env.js";

let pass = 0, fail = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : fail++; console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : `\n    得到：${JSON.stringify(got)}\n    應為：${JSON.stringify(want)}`}`); };
const has = (name, text, part) => eq(name, String(text).includes(part), true);
const clone = o => JSON.parse(JSON.stringify(o));

// ── 驗收案例：西屯福順段 191、192（範本報告）
const F = compute(XITUN);
eq("基地面積合計", +F.area.toFixed(2), 818.62);
eq("最大建築面積 409.31", +F.maxBldg.toFixed(2), 409.31);
eq("容積：分區不同分開算 199.52 + 1,435.17", F.groups.map(g => +g.farArea.toFixed(2)), [199.52, 1435.17]);
eq("最大容積 1,634.69", +F.maxFar.toFixed(2), 1634.69);
eq("土地類別", F.landType.text, "第2-A、1-B住宅區");
eq("地段地號", F.landno.text, "福順段 191(1-B)、192(2-A)地號");
eq("案名自動產生", F.title.text, "台中市西屯區　福順段　店鋪設立法令調查");
eq("前院", F.front.text, "6 M。其中應留設4 M無遮簷人行步道。");
eq("後院", F.rear.text, "3M。");
has("側院分地號", F.side.text, "191(1-B)：1.5M");
eq("汽車停車算式", F.car.text, "(樓地板面積280.84/150)= 1.87");
eq("汽車停車 2 部", F.carN, 2);
eq("裝卸免設", F.loadingN, 0);
has("雨水 36.84", F.rain.text, "36.84");
has("固碳照公式 135.07", F.green.text, "0.5*818.62*(1-50%)*0.66=135.07");
has("免都審", F.urbanDesign.text, "故免都市設計審議審查");
eq("評估結果 OK", F.result, "OK");
has("結論：停車", F.conclusion.text, "本案法定汽車停車位為2台。");
has("結論：退縮", F.conclusion.text, "退縮：前院6 M(含4M無遮簷人行道)、側院1.5M(僅191地號)、後院3M。");
has("結論：禁限建放最後", F.conclusion.text.split("\n").at(-1), "航空、海岸、山區、軍事禁限建範圍需發文確認");
has("活動斷層文字", F.env_fault.text, "本案距離大甲活動斷層(第一類)約8km，距離車籠埔斷層(第一類)約10km。");
eq("地質敏感紅字", F.env_geo.red, true);
eq("參考法令代號 A～M", F.refs.map(r => r.key).join(""), "ABCDEFGHIJKLM");
eq("報告 3 頁", (renderReport(F, XITUN).match(/class="page"/g) || []).length, 3);

// ── 分區相同合併、不同分開
const same = clone(XITUN); same.lots[0].zone = "第二之A種住宅區"; same.lots[0].far = 220; same.lots[0].plan = same.lots[1].plan;
eq("分區相同合併為一組", zoneGroups(same).length, 1);
eq("分區相同：容積 818.62×220%", +compute(same).maxFar.toFixed(2), 1800.96);

// ── NG 判斷
const big = clone(XITUN); big.uses[0].totalFloor = 1200;
eq("店鋪超過 1,000 ㎡（大型商店）→ NG", compute(big).result, "NG");
const food = clone(XITUN); food.uses[0].group = "B-3";
eq("土管限制飲食店 → NG", compute(food).result, "NG");
has("只有部分分區允許時註明地號", compute(food).conclusion.text, "不可設置");
const over = clone(XITUN); over.uses[0].bldg = 500;
eq("建築面積超過 → NG", compute(over).result, "NG");
const far = clone(XITUN); far.uses[0].gfa = 2000;
eq("容積超過 → NG", compute(far).result, "NG");
const small = clone(XITUN); small.lots = [{ ...small.lots[0], area: 120 }];
eq("未達最小開發規模 → NG", compute(small).result, "NG");
const ovr = clone(XITUN); ovr.overrides = { front: "人工修改" };
eq("人工修正取代系統值", compute(ovr).front.text, "人工修改");

// ── 臨接道路（可多條；舊資料 front／side 相容）
{
  const r3 = clone(XITUN); r3.roads.push({ name: "福順路", width: 8, role: "背面道路" });
  eq("三條道路都列在基地位置", compute(r3).location.text, "台中市西屯區　(面前道路)安和路 (25M)　/　(側面道路)福安東路 (10M)　/　(背面道路)福順路 (8M)");
  const old = clone(XITUN); delete old.roads; old.front = { name: "安和路", width: 25 }; old.side = { name: "福安東路", width: 10 };
  eq("舊資料 front／side 仍可用", [compute(old).location.text, compute(old).front.text], [compute(XITUN).location.text, compute(XITUN).front.text]);
}

// ── 臨路自動判斷（合成地形：兩筆地號並排，南側 12 m 計畫道路、東側 6 m 現有巷道在住宅區內）
import { detectRoads, snapWidth } from "../web/js/roads.js";
{
  const la = 24.18, lo = 120.62, kx = 111320 * Math.cos(la * Math.PI / 180), ky = 110574;
  const ll = ([x, y]) => [lo + x / kx, la + y / ky];
  const rect = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(ll)];
  const inR = (pt, rings) => { const r = rings[0]; let ins = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) ins = !ins; } return ins; };
  const road12 = rect(-100, -12, 200, 0), lane6 = rect(40, -12, 46, 100);
  const res = await detectRoads([{ landno: "1", rings: rect(0, 0, 20, 30) }, { landno: "2", rings: rect(20, 0, 40, 30) }], {
    zoneAt: async (x, y) => inR([x, y], road12) ? { zone: "道路用地", rings: road12, attrs: {} } : { zone: "第二種住宅區" },
    parcelAt: async (x, y) => inR([x, y], lane6) ? { attrs: { AA08: "道" }, rings: lane6 } : { attrs: { AA08: "建" } },
    ways: [{ name: "甲路", pts: [ll([-100, -6]), ll([200, -6])] }, { name: "乙巷", pts: [ll([43, -12]), ll([43, 100])] }]
  });
  eq("臨路：找到兩條路，最寬為面前道路", res.roads.map(r => [r.name, r.width, r.role]), [["甲路", 12, "面前道路"], ["乙巷", 6, "側面道路"]]);
  eq("臨路：本案地號之間的共用邊不算", res.roadEdges, 3);
  // 道路不畫範圍：只有兩側住宅區，中間 15 m 空隙
  const resGap = await detectRoads([{ landno: "9", rings: rect(0, 0, 20, 30) }], {
    zones: [{ zone: "第二種住宅區", attrs: {}, rings: rect(-50, 0, 80, 60) }, { zone: "第二種住宅區", attrs: {}, rings: rect(-50, -75, 80, -15) }],
    parcelAt: async () => ({ attrs: {} }), ways: [{ name: "丙路", pts: [ll([-50, -7.5]), ll([80, -7.5])] }]
  });
  // 北側 30 m 空隙是鐵路（開放街圖有鐵路、沒有道路）→ 不列入
  const resRail = await detectRoads([{ landno: "9", rings: rect(0, 0, 20, 30) }], {
    zones: [{ zone: "第二種住宅區", attrs: {}, rings: rect(-50, 0, 80, 30) }, { zone: "第二種住宅區", attrs: {}, rings: rect(-50, -75, 80, -15) }, { zone: "第二種住宅區", attrs: {}, rings: rect(-50, 60, 80, 100) }],
    parcelAt: async () => ({ attrs: {} }),
    ways: [{ type: "road", name: "丙路", pts: [ll([-50, -7.5]), ll([80, -7.5])] }, { type: "rail", name: "縱貫線", pts: [ll([-50, 45]), ll([80, 45])] }]
  });
  eq("臨路：鐵路空隙不算道路", [resRail.roads.map(r => r.name), resRail.skipped.map(k => k.why)], [["丙路"], ["鐵路"]]);
  eq("臨路：分區之間的道路空隙量出 15 m", resGap.roads.map(r => [r.name, r.width]), [["丙路", 15]]);
  // 巷道寬窄不一（12～15 m）：沿邊多點量測取平均
  const quad = pts => [[...pts, pts[0]].map(ll)];
  const resSkew = await detectRoads([{ landno: "8", rings: quad([[0, 0], [30, 0], [30, 30], [0, 30]]) }], {
    zones: [{ zone: "第二種住宅區", attrs: {}, rings: quad([[-50, 0], [80, 0], [80, 60], [-50, 60]]) }, { zone: "第二種住宅區", attrs: {}, rings: quad([[-50, -12], [10, -12], [20, -15], [30, -13], [80, -13], [80, -60], [-50, -60]]) }],
    parcelAt: async () => ({ attrs: {} }), ways: [{ name: "丁巷", pts: [ll([-50, -6]), ll([80, -6])] }]
  });
  const sk = resSkew.roads[0];
  eq("臨路：寬窄不一的巷道取平均（12～15 m 之間）", sk.raw > 12 && sk.raw < 15 && sk.range.n >= 3, true);
  eq("路寬對到常見寬度", [snapWidth(11.7), snapWidth(9.1), snapWidth(15.3)], [12, 9.1, 15]);
}

// ── 用途判斷
eq("住宅區工廠不允許", judgeUse({ group: "C-2", totalFloor: 100 }, { urban: true, zone: "第二種住宅區" }).s, "ng");
eq("商業區店鋪允許", judgeUse({ group: "G-3", totalFloor: 3000 }, { urban: true, zone: "第二種商業區" }).s, "ok");
eq("丁種建築用地住宅不允許", judgeUse({ group: "H-2", totalFloor: 100 }, { urban: false, landUse: "丁種建築用地" }).s, "ng");
eq("農牧用地不得建築", judgeUse({ group: "G-3", totalFloor: 100 }, { urban: false, landUse: "農牧用地" }).s, "ng");

// ── 非都市土地
const nu = clone(XITUN); nu.lots = [{ landno: "1434", area: 1828.85, urban: false, district: "特定農業區", landUse: "甲種建築用地", bc: 60, far: 240 }];
const FN = compute(nu);
eq("非都市：最大容積", +FN.maxFar.toFixed(2), 4389.24);
eq("非都市：退縮不適用", FN.front.text, "非都市土地，不適用。");

// ── 其他
eq("分區簡稱", ["第1-B種住宅區", "第二之A種住宅區", "第三之一種商業區", "住宅區"].map(zoneShort), ["1-B", "2-A", "3-1", "住宅區"]);
{ const { planZone, plansOf } = await import("../web/js/data/plans.js");
  const hit = plansOf("臺中市").filter(p => planZone(p, "第一之B種住宅區"));
  eq("市府分區名稱「第一之B種」對到範本「第1-B種」（單元二）", hit.map(p => planZone(p, "第一之B種住宅區") + "@" + p.name.includes("單元二")), ["第1-B種住宅區@true"]); }
eq("範本數量（彰化 20＋臺中 143）", PLAN_AREAS.length, 163);
eq("找計畫區", !!findPlan("臺中市", "台中市都市計畫（整體開發地區單元一）細部計畫"), true);
eq("航空自動判斷：西屯近台中機場", autoEnv({ lat: 24.16, lon: 120.64 }, {}).limit.pick.air, "near");
eq("航空自動判斷：彰化市遠離機場", autoEnv({ lat: 24.08, lon: 120.54 }, {}).limit.pick.air, "no");

// ── 土地登記謄本解析（依電子謄本的格式，內容為虛構測試資料）
import { parseTranscript } from "../web/js/transcript.js";
{
  const page = (no, area, extra = "") => `土地登記第二類謄本（地號全部）
西屯區測試段 ${no}地號
列印時間：民國115年12月14日14時32分 頁次：1
資料管轄機關：臺中市測試地政事務所 謄本核發機關：臺中市測試地政事務所
*************** 土地標示部 ****************
登記日期：民國085年07月23日 登記原因：地籍圖重測
面 積：******${area}平方公尺
使用分區：（空白） 使用地類別：（空白）
民國115年01月 公告土地現值：***11,300元／平方公尺
地上建物建號：（空白）
其他登記事項：重測前：舊測試段１２３之４地號
************** 土地所有權部 ***************
（0001）登記次序：0003
登記日期：民國113年06月11日 登記原因：買賣
所有權人：測試開發股份有限公司
權利範圍：全部 *********1分之1*********
當期申報地價：115年01月****1,120.0元／平方公尺
其他登記事項：（空白）
${extra}〈 本謄本列印完畢 〉`;
  const lots = parseTranscript([page("0100-0000", "1,234.56"), page("0100-0002", "88.10"), page("0200-0000", "500.00", "************** 土地他項權利部 ***************\n（0001）登記次序：0004-000\n權利種類：最高限額抵押權\n權利人：測試銀行\n擔保債權總金額：新臺幣****1,200,000元正\n")]);
  eq("謄本：地號", lots.map(l => l.landno), ["100", "100-2", "200"]);
  eq("謄本：縣市、鄉鎮、地段", [lots[0].county, lots[0].town, lots[0].section], ["臺中市", "西屯區", "測試段"]);
  eq("謄本：面積", lots.map(l => l.area), [1234.56, 88.1, 500]);
  eq("謄本：都市土地使用分區空白", [lots[0].district, lots[0].landUse], ["", ""]);
  eq("謄本：公告現值", [lots[0].value, lots[0].valueDate], [11300, "115年1月"]);
  eq("謄本：所有權人與權利範圍", [lots[0].owners[0].name, lots[0].owners[0].share], ["測試開發股份有限公司", "1分之1"]);
  eq("謄本：重測前地號（全形轉半形）", lots[0].before, "舊測試段123之4地號");
  eq("謄本：他項權利", lots[2].rights.map(r => r.type), ["最高限額抵押權"]);
  const nu = parseTranscript([page("0012-0003", "1,000.00").replace("使用分區：（空白） 使用地類別：（空白）", "使用分區：特定農業區 使用地類別：甲種建築用地")]);
  eq("謄本：非都市土地使用分區", [nu[0].district, nu[0].landUse, nu[0].landno], ["特定農業區", "甲種建築用地", "12-3"]);
}

// ── 環境查詢自動判斷（使用 web/data/geo 的開放圖資；沒有圖資時略過）
import { existsSync, readFileSync } from "node:fs";
import { judge, setLoader, applyAuto, distanceM } from "../web/js/geo.js";
const GEO = new URL("../web/", import.meta.url).pathname;
eq("距離：點到點 1 度緯度約 110.6 km", Math.round(distanceM({ type: "Point", coordinates: [120, 25] }, [120, 24]) / 100) / 10, 110.6);
if (existsSync(GEO + "data/geo/sensitive_G.json")) {
  setLoader(async p => JSON.parse(readFileSync(GEO + p, "utf8")));
  const r = await judge([120.627, 24.180], "臺中市");          // 西屯安和路附近
  eq("西屯：地下水補注地質敏感區", r.geo.pick.geo, "water");
  eq("西屯：低度液化", r.geo.pick.liq, "low");
  eq("西屯：最近斷層為大甲斷層約 8 km", [r.fault.faults[0].name, r.fault.faults[0].km], ["大甲斷層", "8"]);
  eq("臺中不自動判斷山坡地（水保署圖資不含六都）", r.slope, undefined);
  const b = await judge([120.575, 24.07], "彰化縣");            // 八卦山
  eq("八卦山：山坡地", b.slope.pick.v, "yes");
  const env = applyAuto({ geo: { pick: { geo: "no" }, manual: true } }, r);
  eq("手動選過的項目不覆蓋", env.geo.pick.geo, "no");
  const c2 = clone(XITUN); c2.env = applyAuto({}, r);
  has("報告註明依開放圖資判斷", compute(c2).conclusion.text, "依政府開放圖資自動判斷");
} else console.log("（沒有圖資，略過環境自動判斷測試）");

console.log(`\n${pass} 項通過，${fail} 項失敗`);
process.exit(fail ? 1 : 0);
