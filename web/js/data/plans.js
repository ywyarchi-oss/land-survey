// 都市計畫區範本：彰化縣 20 區、臺中市 143 區（沿用建築初期評估系統整理的資料）
// 雲林縣尚無範本，使用者提供土管要點後加在這裡。
import { CHANGHUA } from "./changhua.js";
import { TAICHUNG } from "./taichung.js";
import { PLAN_EXTRA } from "./plan_extra.js";

export const PLAN_AREAS = [...CHANGHUA, ...TAICHUNG];

export const plansOf = county => PLAN_AREAS.filter(p => p.county === county);

export function findPlan(county, name) {
  if (!name) return null;
  const list = PLAN_AREAS.filter(p => !county || p.county === county);
  const exact = list.find(p => p.name === name);
  if (exact) return exact;
  const n = String(name);
  let best = null, bl = 0;
  for (const p of list) for (const a of [p.name, ...(p.aliases || [])]) if (a && (n.includes(a) || a.includes(n)) && a.length > bl) { best = p; bl = a.length; }
  return best;
}

// 分區種類：住宅、商業、工業、農業、保護、其他
export function zoneKind(zone) {
  const z = String(zone || "");
  if (/住/.test(z)) return "住宅";
  if (/商/.test(z)) return "商業";
  if (/工業|產業/.test(z)) return "工業";
  if (/農業/.test(z)) return "農業";
  if (/保護|保育/.test(z)) return "保護";
  return "其他";
}

// 規則是否適用（同建築初期評估系統）
export function ruleApplies(r, ctx) {
  if (r.zones && r.zones.length && !r.zones.includes(ctx.zone)) return false;
  if (r.zoneKind && !String(ctx.zone || "").includes(r.zoneKind)) return false;
  const w = r.when || {};
  if (w.dev && !ctx.dev) return false;
  if (w.baseMin && !(ctx.base >= w.baseMin)) return false;
  if (w.roadMin != null && !(ctx.roadW >= w.roadMin)) return false;
  if (w.roadMax != null && !(ctx.roadW != null && (ctx.roadW < w.roadMax || ctx.lane))) return false;
  return true;
}
export const pickRule = (rules, ctx) => (rules || []).find(r => ruleApplies(r, ctx)) || null;

// 依規則算停車數
export function planParkingCount(rule, floor) {
  if (floor <= 0) return 0;
  if (rule.free != null) { const x = Math.max(0, floor - rule.free), q = Math.floor(x / rule.step), r = x - q * rule.step; return q + (r > rule.remainder ? 1 : 0); }
  if (rule.first) return 1 + Math.ceil(Math.max(0, floor - rule.first) / rule.step);
  const q = Math.floor(floor / rule.step), r = floor - q * rule.step;
  return Math.max(1, q + (r > rule.remainder ? 1 : 0));
}
// 停車算式文字（報告用）
export function parkingFormula(rule, floor) {
  const f = floor.toFixed(2);
  if (rule.free != null) return `(樓地板面積${f}−${rule.free})/${rule.step}，餘數超過${rule.remainder}㎡加1`;
  if (rule.first) return `樓地板面積${f}：${rule.first}㎡以下1部，超過部分每${rule.step}㎡加1部`;
  return `(樓地板面積${f}/${rule.step})= ${(floor / rule.step).toFixed(2)}`;
}

export function planYard(plan, zone) { return plan ? ((plan.yardZones || {})[zone] || plan.yard || null) : null; }

// 範本以外的補充欄位（高度、屋頂、圍牆、側院、容許使用等），依計畫區名稱比對
export function planExtra(plan, zone) {
  if (!plan) return {};
  const out = {};
  for (const e of PLAN_EXTRA) {
    if (e.county && e.county !== plan.county) continue;
    if (!e.match.some(m => plan.name.includes(m))) continue;
    Object.assign(out, e.all || {});
    const zk = zoneKind(zone);
    if (e.byKind && e.byKind[zk]) Object.assign(out, e.byKind[zk]);
    if (e.byZone && e.byZone[zone]) Object.assign(out, e.byZone[zone]);
  }
  return out;
}

// 分區比對用：國字數字轉阿拉伯數字、「之」轉「-」、去空白（市府資料「第一之B種住宅區」＝範本「第1-B種住宅區」）
export const zoneKey = z => String(z || "").replace(/\s/g, "").replace(/[一二三四五六七八九]/g, c => "一二三四五六七八九".indexOf(c) + 1).replace(/之/g, "-").replace(/臺/g, "台");
// 在計畫區範本裡找同一個分區，回傳範本用的名稱
export const planZone = (plan, z) => plan && plan.zones ? Object.keys(plan.zones).find(k => zoneKey(k) === zoneKey(z)) || null : null;

// 分區簡稱：第1-B種住宅區 → 1-B；第二之A種住宅區 → 2-A；住宅區 → 住宅區
const CN = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
export function zoneShort(zone) {
  const z = String(zone || "");
  const m = z.match(/^第(.+?)種/);
  if (!m) return z;
  return m[1].replace(/[一二三四五六七八九]/g, c => CN[c]).replace(/之/g, "-");
}
