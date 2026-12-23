// 自動查詢：地號定位、使用分區、行政區
// 來源：彰化縣、臺中市政府的都市計畫地理資訊服務（ArcGIS），國土測繪中心開放 API
// 結果一律標示「自動查得，待確認」；查不到時改手動輸入並提供連結
// ⚠ 第一次部署後要實測：各縣市服務可能改版、擋跨網域（CORS）；擋的話在設定頁填入代理網址（worker/）

export const SOURCES = {
  "彰化縣": {
    // 縣府防火牆會擋 query?where=…（2026-12-01 實測），改用 find：以 8 碼地號找全縣同號土地，再比對地段
    find: "https://urbangis.chcg.gov.tw/arcgis/rest/services/CHCGMap/LAND/MapServer/find",
    findField: "LANDNO8", findLayer: 0, secField: "SECNAME", townField: "TNAME",
    identify: "https://urbangis.chcg.gov.tw/arcgis/rest/services/CHCGMap/CITYPLANS/MapServer/identify", identifyLayer: 19,
    parcelIdentify: "https://urbangis.chcg.gov.tw/arcgis/rest/services/CHCGMap/LAND/MapServer/identify", parcelIdentifyLayer: 0,
    parcel: "https://urbangis.chcg.gov.tw/arcgis/rest/services/CHCGMap/LAND/MapServer/0/query",
    zone: "https://urbangis.chcg.gov.tw/arcgis/rest/services/CHCGMap/CITYPLANS/MapServer/19/query",
    site: "https://urbangis.chcg.gov.tw/",
    where: (sec, m, c, town) => [
      `SECNAME='${sec}' AND LANDNO8='${pad4(m)}${pad4(c)}'` + (town ? ` AND TNAME LIKE '%${town}%'` : ""),
      `SECNAME='${sec}' AND LANDNO8='${pad4(m)}${pad4(c)}'`,
      `SECNAME='${sec}' AND LAND_NO='${c && +c ? `${m}-${c}` : m}'`
    ],
    area: a => +a.AREA || null, zoneName: a => a.ZONENAME || a.ZONE,
    // 地籍圖層自帶非都市土地使用分區（AA11）與使用地類別（AA12）、地目（AA08）、公告土地現值（AA16，元/m²）
    nonurban: a => a.AA11 ? { district: a.AA11, landUse: a.AA12 || "", landClass: a.AA08 || "", value: +a.AA16 || null } : null
  },
  "臺中市": {
    parcel: "https://mcgbm.taichung.gov.tw/arcgis/rest/services/urpd_tccgupMap/MapServer/1/query",
    zone: "https://mcgbm.taichung.gov.tw/arcgis/rest/services/URBAN97/MapServer/1/query",
    site: "https://mcgbm.taichung.gov.tw/",
    where: (sec, m, c) => [
      `landdesc='${sec}' AND landmon='${pad4(m)}' AND landchild='${pad4(c)}'`,
      `landdesc='${sec}' AND landmon='${m}' AND landchild='${+c || 0}'`,
      `landdesc='${sec}' AND landmon=${+m} AND landchild=${+c || 0}`
    ],
    area: () => null,
    zoneName: a => { const k = Object.keys(a).find(k => /分區|ZONE/i.test(k)); return k ? a[k] : ""; }
  }
};
export const MANUAL_LINKS = [
  ["全國土地使用分區資料查詢系統", "https://luz.tcd.gov.tw/web/"],
  ["國土測繪圖資服務雲", "https://maps.nlsc.gov.tw/"],
  ["彰化縣都市計畫地理資訊", "https://urbangis.chcg.gov.tw/"],
  ["臺中市都市計畫查詢", "https://mcgbm.taichung.gov.tw/"],
  ["雲林縣城鄉發展資訊服務網", "http://urbangis.yunlin.gov.tw/YLCITYGIS/GISMAP.aspx"]
];
const pad4 = v => String(+v || 0).padStart(4, "0");

async function get(url, proxy, asText = false) {
  const tries = proxy ? [url, proxy + (proxy.includes("?") ? "&" : "?") + "url=" + encodeURIComponent(url)] : [url];
  let err;
  for (const u of tries) {
    try {
      const r = await fetch(u, { mode: "cors" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return asText ? await r.text() : await r.json();
    } catch (e) { err = e; }
  }
  throw err;
}

export function splitLandNo(no) { const [m, c] = String(no).split("-"); return [m, c || "0"]; }

const pickSection = (list, src, sec, town) => {
  const norm = x => String(x || "").replace(/\s/g, "");
  let c = list.filter(f => norm(f.attributes[src.secField]) === sec);
  if (c.length > 1 && town) c = c.filter(f => norm(f.attributes[src.townField]).includes(town));
  return c[0] || null;
};
// 取地號範圍「裡面」的一點（離邊界最遠的格點），避免不規則形狀時中心點落在隔壁分區
function inRing(pt, ring) { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) ins = !ins; } return ins; }
function edgeDist(pt, rings) {
  let d = Infinity;
  for (const r of rings) for (let i = 1; i < r.length; i++) {
    const [x1, y1] = r[i - 1], [x2, y2] = r[i], dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy || 1e-30;
    const t = Math.max(0, Math.min(1, ((pt[0] - x1) * dx + (pt[1] - y1) * dy) / L));
    d = Math.min(d, Math.hypot(pt[0] - x1 - t * dx, pt[1] - y1 - t * dy));
  }
  return d;
}
export const ringsCenter = rings => {
  const outer = (rings || [])[0] || [];
  if (!outer.length) return null;
  const xs = outer.map(p => p[0]), ys = outer.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const inside = pt => inRing(pt, outer) && !rings.slice(1).some(h => inRing(pt, h));
  let best = null, bd = -1;
  for (let i = 1; i < 30; i++) for (let j = 1; j < 30; j++) {
    const pt = [x0 + (x1 - x0) * i / 30, y0 + (y1 - y0) * j / 30];
    if (!inside(pt)) continue;
    const d = edgeDist(pt, rings); if (d > bd) { bd = d; best = pt; }
  }
  return best || outer.reduce((s, p) => [s[0] + p[0] / outer.length, s[1] + p[1] / outer.length], [0, 0]);
};

export async function findParcel({ county, town, section, landno }, proxy) {
  const src = SOURCES[county];
  if (!src) return { ok: false, why: `${county || "此縣市"}尚未串接地號查詢` };
  const [m, c] = splitLandNo(landno);
  const sec = section.replace(/\s/g, ""), tcore = (town || "").replace(/[鄉鎮市區]$/, "");
  if (src.find) {
    const url = `${src.find}?searchText=${pad4(m)}${pad4(c)}&contains=false&searchFields=${src.findField}&layers=${src.findLayer}&returnGeometry=true&sr=4326&f=json`;
    try {
      const j = await get(url, proxy);
      if (j.error) return { ok: false, why: "縣府服務回傳錯誤：" + (j.error.message || "") };
      const f = pickSection(j.results || [], src, sec, tcore);
      if (!f) return { ok: false, why: `查無「${sec}」${landno} 地號（全縣同號 ${(j.results || []).length} 筆，地段名稱不符）` };
      const rings = f.geometry && f.geometry.rings || [];
      return { ok: true, attrs: f.attributes, rings, center: ringsCenter(rings), regArea: src.area(f.attributes), nonurban: src.nonurban ? src.nonurban(f.attributes) : null, source: src.find.replace(/\/find$/, "") };
    } catch (e) { return { ok: false, why: "連線失敗（" + e.message + "），請改用手動填寫", err: true }; }
  }
  for (const w of src.where(sec, m, c, tcore)) {
    const url = `${src.parcel}?where=${encodeURIComponent(w)}&outFields=*&returnGeometry=true&outSR=4326&f=json`;
    try {
      const j = await get(url, proxy);
      if (j.error) continue;
      const f = (j.features || [])[0];
      if (!f) continue;
      const rings = f.geometry && f.geometry.rings || [];
      return { ok: true, attrs: f.attributes, rings, center: ringsCenter(rings), regArea: src.area(f.attributes), nonurban: null, source: src.parcel.replace(/\/query$/, "") };
    } catch (e) { return { ok: false, why: "連線失敗（" + e.message + "），可能被瀏覽器擋下，請改用手動填寫", err: true }; }
  }
  return { ok: false, why: "查無此地號（地段名稱或地號格式可能不同）" };
}

// 查整個地號範圍跨了哪些分區（只回傳分區名稱）
// 作法：在地號範圍內取幾個離邊界有一段距離的點分別查（直接用範圍查會把只碰到邊界的隔壁分區也算進來）
export async function zonesOfParcel(county, rings, proxy) {
  const src = SOURCES[county];
  if (!src || !src.zone || !rings || !rings.length) return null;
  const pts = interiorPoints(rings, 5);
  if (!pts.length) return null;
  try {
    const zs = await Promise.all(pts.map(([x, y]) => findZone(county, x, y, proxy).then(z => z.ok && z.zone ? z.zone : null)));
    return [...new Set(zs.filter(Boolean))];
  } catch { return null; }
}
// 地號範圍內離邊界至少「最遠距離的 40%」的點，平均分散取 n 個
function interiorPoints(rings, n) {
  const outer = rings[0] || [];
  if (!outer.length) return [];
  const xs = outer.map(p => p[0]), ys = outer.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const cand = [];
  for (let i = 1; i < 24; i++) for (let j = 1; j < 24; j++) {
    const pt = [x0 + (x1 - x0) * i / 24, y0 + (y1 - y0) * j / 24];
    if (inRing(pt, outer) && !rings.slice(1).some(h => inRing(pt, h))) cand.push({ pt, d: edgeDist(pt, rings) });
  }
  if (!cand.length) return [];
  const md = Math.max(...cand.map(c => c.d));
  const ok = cand.filter(c => c.d >= md * 0.4);
  const out = [ok.sort((a, b) => b.d - a.d)[0]];
  while (out.length < n && out.length < ok.length) {   // 每次挑離已選點最遠的
    let best = null, bd = -1;
    for (const c of ok) { const d = Math.min(...out.map(o => Math.hypot(c.pt[0] - o.pt[0], c.pt[1] - o.pt[1]))); if (d > bd) { bd = d; best = c; } }
    if (!best || bd === 0) break; out.push(best);
  }
  return out.map(c => c.pt);
}

// opt.geometry：一併取回分區範圍（臨路判斷量道路用地寬度用）
export async function findZone(county, lon, lat, proxy, opt = {}) {
  const src = SOURCES[county];
  if (!src) return { ok: false, why: `${county || "此縣市"}尚未串接分區查詢` };
  const d = 0.0005, rg = opt.geometry ? "true" : "false";
  const url = src.identify
    ? `${src.identify}?geometry=${lon},${lat}&geometryType=esriGeometryPoint&sr=4326&layers=all:${src.identifyLayer}&tolerance=0&mapExtent=${lon - d},${lat - d},${lon + d},${lat + d}&imageDisplay=400,400,96&returnGeometry=${rg}&f=json`
    : `${src.zone}?geometry=${lon},${lat}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=${rg}&outSR=4326&f=json`;
  try {
    const j = await get(url, proxy);
    const f = (j.results || j.features || [])[0];
    if (!f) return { ok: true, urban: false, why: "此位置不在都市計畫分區圖內，可能是非都市土地" };
    const a = f.attributes, pick = re => { const k = Object.keys(a).find(k => re.test(k)); return k ? a[k] : null; };
    return { ok: true, urban: true, zone: src.zoneName(a), bc: pick(/建蔽/), far: pick(/容積率|容積$/), plan: pick(/計畫|PLAN/i), attrs: a, rings: (f.geometry && f.geometry.rings) || null, source: src.zone.replace(/\/query$/, "") };
  } catch (e) { return { ok: false, why: "連線失敗（" + e.message + "）", err: true }; }
}

// 一個範圍內所有分區（含範圍形狀），臨路判斷量「分區之間的道路空隙」用
export async function zonesNear(county, bbox, proxy) {
  const src = SOURCES[county];
  if (!src) return null;
  const [w, s, e, n] = bbox;
  const env = `${w},${s},${e},${n}`;
  const url = src.identify
    ? `${src.identify}?geometry=${encodeURIComponent(JSON.stringify({ xmin: w, ymin: s, xmax: e, ymax: n, spatialReference: { wkid: 4326 } }))}&geometryType=esriGeometryEnvelope&sr=4326&layers=all:${src.identifyLayer}&tolerance=0&mapExtent=${env}&imageDisplay=800,800,96&returnGeometry=true&f=json`
    : `${src.zone}?geometry=${env}&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=true&outSR=4326&f=json`;
  try {
    const j = await get(url, proxy);
    if (j.error) return null;
    return (j.results || j.features || []).filter(f => f.geometry && f.geometry.rings).map(f => ({ zone: src.zoneName(f.attributes) || "", attrs: f.attributes, rings: f.geometry.rings }));
  } catch { return null; }
}

// 某一點上的地籍（臨路判斷：找相鄰的「道」地目土地）
export async function findParcelAt(county, lon, lat, proxy) {
  const src = SOURCES[county];
  if (!src) return null;
  const d = 0.0005;
  const url = src.parcelIdentify
    ? `${src.parcelIdentify}?geometry=${lon},${lat}&geometryType=esriGeometryPoint&sr=4326&layers=all:${src.parcelIdentifyLayer}&tolerance=0&mapExtent=${lon - d},${lat - d},${lon + d},${lat + d}&imageDisplay=400,400,96&returnGeometry=true&f=json`
    : src.parcel ? `${src.parcel}?geometry=${lon},${lat}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=true&outSR=4326&f=json` : null;
  if (!url) return null;
  try {
    const j = await get(url, proxy);
    const f = (j.results || j.features || [])[0];
    return f ? { attrs: f.attributes, rings: (f.geometry && f.geometry.rings) || null } : { attrs: null, rings: null };
  } catch { return null; }
}

export async function findAdmin(lon, lat, proxy) {
  try {
    const x = await get(`https://api.nlsc.gov.tw/other/TownVillagePointQuery/${lon}/${lat}/4326`, proxy, true);
    const t = tag => { const m = x.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)); return m ? m[1] : ""; };
    return { ok: true, county: t("ctyName"), town: t("townName"), section: t("sectName"), village: t("villageName") };
  } catch (e) { return { ok: false, why: e.message }; }
}
