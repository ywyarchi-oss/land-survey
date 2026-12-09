// 環境查詢自動判斷：讀 web/data/geo/ 的開放圖資（由 GitHub Actions 每月更新），依基地座標判斷
// 結果只填入使用者還沒手動選過的項目；所有結果標示「依開放圖資判斷，僅供參考」
let loader = async path => { const r = await fetch(path); if (!r.ok) throw new Error(`${path} ${r.status}`); return r.json(); };
export function setLoader(fn) { loader = fn; }
const cache = new Map();
const load = p => { if (!cache.has(p)) cache.set(p, loader("data/geo/" + p).catch(() => null)); return cache.get(p); };

// ── 幾何（經緯度，短距離用等距投影換成公尺）
const M_LAT = 110574, mLon = lat => 111320 * Math.cos(lat * Math.PI / 180);
function inRing(pt, ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
const inPoly = (pt, poly) => inRing(pt, poly[0]) && !poly.slice(1).some(h => inRing(pt, h));
export function contains(geom, pt) {
  if (!geom) return false;
  if (geom.type === "Polygon") return inPoly(pt, geom.coordinates);
  if (geom.type === "MultiPolygon") return geom.coordinates.some(p => inPoly(pt, p));
  return false;
}
function segDist(p, a, b, kx) {
  const ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * M_LAT, bx = (b[0] - p[0]) * kx, by = (b[1] - p[1]) * M_LAT;
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}
// 點到圖形的距離（公尺）；在面內為 0
export function distanceM(geom, pt) {
  if (!geom) return Infinity;
  const kx = mLon(pt[1]);
  if (geom.type === "Point") return Math.hypot((geom.coordinates[0] - pt[0]) * kx, (geom.coordinates[1] - pt[1]) * M_LAT);
  if (contains(geom, pt)) return 0;
  const lines = geom.type === "Polygon" ? geom.coordinates : geom.type === "MultiPolygon" ? geom.coordinates.flat() : geom.type === "LineString" ? [geom.coordinates] : geom.type === "MultiLineString" ? geom.coordinates : [];
  let d = Infinity;
  for (const l of lines) for (let i = 1; i < l.length; i++) d = Math.min(d, segDist(pt, l[i - 1], l[i], kx));
  return d;
}

const kmText = m => { const km = m / 1000; return km < 1 ? km.toFixed(1) : km < 10 ? (Math.round(km * 2) / 2).toString() : Math.round(km).toString(); };
const faultName = f => String(f.properties._title || f.properties["名稱"] || f.properties.NAME || f.properties._name || "活動斷層").replace(/^.*?(\S+斷層).*$/, "$1");

// 判斷一個點；回傳 { 項目: { pick, detail, auto } }
export async function judge(pt, county) {
  const out = {}, notes = [];
  const [G, Fz, liq, slope, arch, mon, hb] = await Promise.all(["sensitive_G.json", "sensitive_F.json", "liq.json", "slope.json", "arch.json", "monument.json", "histbldg.json"].map(load));
  const tile = `${Math.floor(pt[0] * 10)}_${Math.floor(pt[1] * 10)}`;
  const Lt = await load(`sensitive_L/${tile}.json`);
  const Lidx = await load("sensitive_L/index.json");

  // 地質敏感區
  const geo = {};
  if (G || Fz) {
    const inG = G && G.features.find(f => contains(f.geometry, pt));
    const inF = Fz && Fz.features.find(f => contains(f.geometry, pt));
    const inL = Lt && Lt.features.find(f => contains(f.geometry, pt));
    geo.geo = inF ? "fault" : inG ? "water" : inL ? "slide" : (Lidx ? "no" : null);
    if (inG) notes.push(`地下水補注：${inG.properties._title || ""}`);
    if (inF) notes.push(`活動斷層敏感區：${faultName(inF)}`);
  }
  // 土壤液化
  if (liq) {
    const hit = liq.features.filter(f => contains(f.geometry, pt)).map(f => f.properties["分級"] || f.properties.classify);
    const lv = hit.some(x => /高/.test(x)) ? "high" : hit.some(x => /中/.test(x)) ? "mid" : hit.some(x => /低/.test(x)) ? "low" : "none";
    geo.liq = lv;
  }
  if (Object.keys(geo).length) out.geo = { pick: geo, auto: "地質敏感區、土壤液化：依地調中心開放圖資自動判斷" + (notes.length ? `（${notes.join("；")}）` : "") };

  // 活動斷層：與活動斷層地質敏感區範圍的距離，取最近兩條
  if (Fz) {
    const ds = Fz.features.map(f => ({ name: faultName(f), m: distanceM(f.geometry, pt) })).sort((a, b) => a.m - b.m);
    const seen = new Set(), list = [];
    for (const d of ds) { if (seen.has(d.name) || d.m > 30000) continue; seen.add(d.name); list.push(d); if (list.length === 2) break; }
    if (list.length) out.fault = { faults: list.map(d => ({ name: d.name, cls: "", km: kmText(d.m) })), auto: "活動斷層：依活動斷層地質敏感區範圍計算距離（30 km 內最近兩條；類別請自行補）" };
    else out.fault = { text: "本案 30 km 範圍內無已公告之活動斷層地質敏感區。", auto: "活動斷層：依活動斷層地質敏感區範圍計算" };
  }
  // 山坡地（水保署圖資不含六都：臺中市需人工查詢）
  if (slope && county !== "臺中市") {
    const inS = slope.features.find(f => contains(f.geometry, pt));
    out.slope = { pick: { v: inS ? "yes" : "no" }, auto: "山坡地：依水保署山坡地範圍圖自動判斷" };
  }
  // 文化資產：500 m 內最近的考古遺址、古蹟、歷史建築
  const near = [];
  for (const [fc, kind] of [[arch, "考古遺址"], [mon, "古蹟"], [hb, "歷史建築"]]) if (fc) for (const f of fc.features) { const m = distanceM(f.geometry, pt); if (m <= 500) near.push({ kind, name: f.properties.caseName || "", m }); }
  if (arch || mon || hb) {
    near.sort((a, b) => a.m - b.m);
    const a = near.find(x => x.kind === "考古遺址");
    out.heritage = {
      pick: { v: near.length ? "near" : "no" },
      detail: near.slice(0, 3).map(x => `${x.kind}「${x.name}」約${Math.round(x.m / 10) * 10}m`).join("、"),
      nearKind: a ? "考古遺址" : near[0] ? near[0].kind : "",
      auto: "文化資產：依文資局開放資料，500 m 內" + (near.length ? `有 ${near.length} 處` : "無")
    };
  }
  return out;
}

// 把判斷結果寫進案件（使用者手動選過的項目不覆蓋）
export function applyAuto(env, res) {
  const e = JSON.parse(JSON.stringify(env || {}));
  for (const [id, r] of Object.entries(res)) {
    const cur = e[id] = e[id] || {};
    if (cur.manual) { cur.auto = (r.auto || "") + "（已手動修改，未套用）"; continue; }
    if (r.pick) cur.pick = { ...(cur.pick || {}), ...Object.fromEntries(Object.entries(r.pick).filter(([, v]) => v)) };
    if (r.faults) cur.faults = r.faults;
    if (r.text) cur.text = r.text;
    if (r.detail != null) cur.detail = r.detail;
    if (r.nearKind != null) cur.nearKind = r.nearKind;
    cur.auto = r.auto; cur.byGeo = true;
  }
  return e;
}
