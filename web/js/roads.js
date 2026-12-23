// 臨路自動判斷：依地號邊界找出每一邊外側是不是道路，量路寬、找路名
// 1. 基地外圍的每一邊（扣掉本案地號之間共用的邊），在邊的中點往外 3 m 取一個點
// 2. 都市土地：查該點的都市計畫分區；是「道路用地」就從邊往外量到道路範圍的另一側＝計畫路寬
//    非都市或沒有分區：查該點的地籍，地目是「道」就量地籍寬度＝現有道路寬度（參考）
// 3. 路名：開放街圖（OpenStreetMap）離邊最近的道路名稱
// 4. 同一條路的邊合併；最寬的設為面前道路，其他為側面道路
// 結果都標示「自動判斷，待確認」。正式路寬以建築線指示圖為準。

export const STD_WIDTHS = [2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 15, 18, 20, 22, 25, 30, 35, 40, 50, 60, 70, 80];

// ── 平面座標（以基地為中心，單位公尺）
function projector(lat0, lon0) {
  const ky = 110574, kx = 111320 * Math.cos(lat0 * Math.PI / 180);
  return { to: ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * ky], back: ([x, y]) => [lon0 + x / kx, lat0 + y / ky] };
}
function inRing(pt, ring) { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) ins = !ins; } return ins; }
const inPoly = (pt, rings) => rings && rings.length && inRing(pt, rings[0]) && !rings.slice(1).some(h => inRing(pt, h));
const inAny = (pt, polys) => polys.some(r => inPoly(pt, r));
function segDist(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1e-9; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); }
function distToRings(p, rings) { let d = Infinity; for (const r of rings) for (let i = 1; i < r.length; i++) d = Math.min(d, segDist(p, r[i - 1], r[i])); return d; }

// 射線從 p 沿 dir 前進，離開多邊形 rings 的距離
export function exitDistance(p, dir, rings, max = 120) {
  let best = max;
  for (const r of rings) for (let i = 1; i < r.length; i++) {
    const a = r[i - 1], b = r[i], ex = b[0] - a[0], ey = b[1] - a[1];
    const den = dir[0] * ey - dir[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / den;
    const u = ((a[0] - p[0]) * dir[1] - (a[1] - p[1]) * dir[0]) / den;
    if (t > 0.3 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return best;
}
// 量測值對到常見路寬（差 0.6 m 以內）；否則取到 0.1 m
export function snapWidth(w) {
  if (!isFinite(w) || w <= 0) return null;
  const s = STD_WIDTHS.reduce((a, b) => Math.abs(b - w) < Math.abs(a - w) ? b : a);
  return Math.abs(s - w) <= 0.6 ? s : Math.round(w * 10) / 10;
}

const isRoadZone = z => /道路|人行步道|園道|廣場兼道路|道路用地/.test(String(z || "")) && !/停車場/.test(String(z || ""));
const isRoadParcel = a => a && Object.entries(a).some(([k, v]) => /地目|AA08|LANDCLASS|USE/i.test(k) && /^道$|道路/.test(String(v || "").trim()));
const widthFromAttrs = a => { if (!a) return null; for (const [k, v] of Object.entries(a)) { const m = String(v || "").match(/(\d+(?:\.\d+)?)\s*(?:M|m|公尺|米)\b/); if ((/寬|WIDTH/i.test(k) && +v > 0)) return +v; if (m && /道路|名稱|NAME|ZONE/i.test(k)) return +m[1]; } return null; };

// 開放街圖：基地範圍外擴 40 m 內有名稱的道路
export async function osmWays(bbox, fetchFn = fetch) {
  const [w, s, e, n] = bbox;
  const b = `(${s},${w},${n},${e})`;
  const q = `[out:json][timeout:20];(way["highway"]${b};way["railway"]${b};way["waterway"]${b};);out tags geom;`;
  const r = await fetchFn("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  if (!r.ok) throw new Error("開放街圖 HTTP " + r.status);
  const j = await r.json();
  return (j.elements || []).filter(x => x.geometry).map(x => {
    const t = x.tags || {};
    const type = t.highway ? "road" : t.railway ? "rail" : t.waterway ? "water" : "other";
    return { type, name: t.name || "", width: parseFloat(t.width) || null, highway: t.highway, pts: x.geometry.map(g => [g.lon, g.lat]) };
  });
}

// 射線從 p 沿 dir 前進，第一次進入任何一個多邊形的距離（量分區之間的道路空隙）
export function entryDistance(p, dir, polys, max = 120) {
  let best = max;
  for (const rings of polys) { const d = exitDistance(p, dir, rings, max); if (d < best) best = d; }
  return best;
}

// 沿著邊多點量測（每 5 m 一處，避開兩端 15%），量測方向取道路走向的垂直方向（沒有道路資料時用邊的法向量）
// measure(pt, dir) → 距離；回傳平均（去掉明顯偏大的值，例如量到交叉路口）與範圍
function measureAlong(e, measure, roadSeg) {
  const n = Math.max(3, Math.min(15, Math.floor(e.len / 5)));
  const vals = [];
  for (let k = 0; k < n; k++) {
    const t = 0.15 + 0.7 * (n === 1 ? 0.5 : k / (n - 1));
    const p = [e.a[0] + (e.b[0] - e.a[0]) * t, e.a[1] + (e.b[1] - e.a[1]) * t];
    let dir = e.nrm;
    const sg = roadSeg && roadSeg([p[0] + e.nrm[0] * 3, p[1] + e.nrm[1] * 3]);
    if (sg) {
      const L = Math.hypot(sg[1][0] - sg[0][0], sg[1][1] - sg[0][1]) || 1;
      let v = [-(sg[1][1] - sg[0][1]) / L, (sg[1][0] - sg[0][0]) / L];
      if (v[0] * e.nrm[0] + v[1] * e.nrm[1] < 0) v = [-v[0], -v[1]];
      if (v[0] * e.nrm[0] + v[1] * e.nrm[1] > 0.5) dir = v;   // 道路與邊夾角太大（轉角）時仍用邊的法向量
    }
    const d = measure(p, dir);
    if (d < 119) vals.push(d);
  }
  if (!vals.length) return null;
  const sorted = [...vals].sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
  const keep = vals.filter(v => v <= med * 1.5 + 1);
  const avg = keep.reduce((s, v) => s + v, 0) / keep.length;
  return { avg, min: Math.min(...keep), max: Math.max(...keep), n: keep.length };
}

// lots：[{ landno, rings: [[[lon,lat],…]] }]
// deps：{ zones: [{zone, attrs, rings}]（基地附近全部分區，優先使用）, zoneAt(lon,lat), parcelAt(lon,lat), ways }
export async function detectRoads(lots, deps) {
  const all = lots.filter(l => l.rings && l.rings.length);
  if (!all.length) return { ok: false, why: "沒有地號範圍（請先按地號旁的「查詢」）" };
  const pts = all.flatMap(l => l.rings[0]);
  const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length, lon0 = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const P = projector(lat0, lon0);
  const polys = all.map(l => l.rings.map(r => r.map(P.to)));
  const ways = (deps.ways || []).map(w => ({ type: "road", ...w, xy: w.pts.map(P.to) }));
  const nearestWay = (pt, type) => { let best = null, bd = Infinity; for (const w of ways) if (w.type === type) { const d = distToRings(pt, [w.xy]); if (d < bd) { bd = d; best = w; } } return best ? { w: best, d: bd } : null; };
  const skipped = [];
  // 某點附近（15 m 內）道路的最近一段
  const roadSeg = pt => {
    let best = null, bd = 15;
    for (const w of ways) if (w.type === "road") for (let i = 1; i < w.xy.length; i++) { const d = segDist(pt, w.xy[i - 1], w.xy[i]); if (d < bd) { bd = d; best = [w.xy[i - 1], w.xy[i]]; } }
    return best;
  };
  const zonesXY = deps.zones && deps.zones.length ? deps.zones.map(q => ({ ...q, xy: q.rings.map(r => r.map(P.to)) })) : null;
  const edges = [];
  polys.forEach((rings, li) => {
    const r = rings[0];
    for (let i = 1; i < r.length; i++) {
      const a = r[i - 1], b = r[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 2) continue;
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let nrm = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];   // 邊的法向量
      if (inPoly([m[0] + nrm[0] * 0.5, m[1] + nrm[1] * 0.5], rings)) nrm = [-nrm[0], -nrm[1]];   // 朝外
      const probe = [m[0] + nrm[0] * 3, m[1] + nrm[1] * 3];
      if (inAny(probe, polys)) continue;   // 外側是本案其他地號 → 內部邊
      edges.push({ lot: all[li].landno, a, b, len, m, nrm, probe });
    }
  });
  const found = [];
  for (const e of edges) {
    const [plon, plat] = P.back(e.probe);
    let kind = null, width = null, src = "";
    let z = null;
    if (zonesXY) {   // 有附近分區：判斷外側點落在哪個分區，或落在分區之間的空隙（道路常不畫範圍）
      const hit = zonesXY.find(q => inPoly(e.probe, q.xy));
      if (!hit) {
        const gap = entryDistance(e.m, e.nrm, zonesXY.filter(q => !inPoly([e.m[0] - e.nrm[0] * 0.5, e.m[1] - e.nrm[1] * 0.5], q.xy)).map(q => q.xy));
        z = { zone: "" };
        if (gap < 119) {
          // 空隙不一定是道路（鐵路、水溝、未登錄的空地）：空隙中線附近要有開放街圖的道路才算
          const c = [e.m[0] + e.nrm[0] * gap / 2, e.m[1] + e.nrm[1] * gap / 2], tol = gap / 2 + 4;
          const rd = nearestWay(c, "road"), rl = nearestWay(c, "rail"), wt = nearestWay(c, "water");
          const others = zonesXY.filter(q => !inPoly([e.m[0] - e.nrm[0] * 0.5, e.m[1] - e.nrm[1] * 0.5], q.xy)).map(q => q.xy);
          const ms = () => measureAlong(e, (p, dir) => inAny([p[0] + dir[0] * 1, p[1] + dir[1] * 1], others) ? 999 : entryDistance(p, dir, others), roadSeg);
          if (rd && rd.d <= tol) { kind = "計畫道路"; src = "分區之間的道路空隙"; e.wayHint = rd.w; e.ms = ms(); width = e.ms ? e.ms.avg : gap; }
          else if (!deps.ways) { kind = "計畫道路"; src = "分區之間的空隙（無開放街圖可佐證）"; e.ms = ms(); width = e.ms ? e.ms.avg : gap; }
          else skipped.push({ lot: e.lot, len: e.len, width: gap, why: rl && rl.d <= tol ? "鐵路" : wt && wt.d <= tol ? "水路" : "沒有道路" });
        }
      } else if (isRoadZone(hit.zone) || !hit.zone) {
        kind = "計畫道路"; src = hit.zone ? "都市計畫道路用地" : "都市計畫圖未命名範圍";
        width = widthFromAttrs(hit.attrs);
        if (!width) { e.ms = measureAlong(e, (p, dir) => exitDistance(p, dir, hit.xy), roadSeg); width = e.ms ? e.ms.avg : exitDistance(e.m, e.nrm, hit.xy); }
        z = hit;
      } else z = hit;
    } else z = deps.zoneAt ? await deps.zoneAt(plon, plat) : null;
    if (kind) { /* 已由附近分區判斷 */ }
    else if (z && isRoadZone(z.zone)) {
      kind = "計畫道路"; src = "都市計畫道路用地";
      width = widthFromAttrs(z.attrs);
      if (!width && z.rings) width = exitDistance(e.m, e.nrm, z.rings.map(r => r.map(P.to)));
    } else {   // 不是道路用地（或查不到分區）：看地籍是不是「道」地目（現有巷道常在住宅區內）
      const pc = deps.parcelAt ? await deps.parcelAt(plon, plat) : null;
      if (pc && isRoadParcel(pc.attrs)) {
        kind = "現有道路"; src = "地籍道路（地目：道）";
        if (pc.rings) width = exitDistance(e.m, e.nrm, pc.rings.map(r => r.map(P.to)));
      }
    }
    // 路名：離外側點 20 m 內最近的開放街圖道路
    let way = null, wd = Infinity;
    for (const w of ways) if (w.type === "road") { const d = distToRings(e.probe, [w.xy]); if (d < wd) { wd = d; way = w; } }
    const near = e.wayHint || (way && wd <= 20 ? way : null);
    if (!kind && near && (!z || !z.zone) && wd <= 12) { kind = "道路"; src = "開放街圖"; width = near.width; }   // 查不到分區、地籍時，以開放街圖判斷
    if (!kind) continue;
    found.push({ ...e, kind, src, width: width && width < 119 ? width : null, name: near ? near.name : "", range: e.ms ? [e.ms.min, e.ms.max, e.ms.n] : null });
  }
  // 合併同一條路：名稱相同（無名者依路寬與相鄰）
  const roads = [];
  for (const f of found) {
    const key = f.name || `${f.kind}${f.width ? Math.round(f.width) : ""}`;
    let r = roads.find(x => x.key === key);
    if (!r) roads.push(r = { key, name: f.name, kind: f.kind, src: f.src, widths: [], len: 0, lots: new Set() });
    if (f.width) r.widths.push({ w: f.width, len: f.len });
    if (f.range) { r.rmin = Math.min(r.rmin ?? Infinity, f.range[0]); r.rmax = Math.max(r.rmax ?? 0, f.range[1]); r.n = (r.n || 0) + f.range[2]; }
    r.len += f.len; r.lots.add(f.lot);
  }
  const out = roads.map(r => {
    const ws = r.widths.sort((a, b) => a.w - b.w);
    let w = null;   // 以邊長加權的平均
    if (ws.length) { const tot = ws.reduce((s, x) => s + x.len, 0); w = ws.reduce((s, x) => s + x.w * x.len, 0) / tot; }
    return { range: r.n ? { min: r.rmin, max: r.rmax, n: r.n } : null, name: r.name || "（未命名道路）", width: snapWidth(w) ?? "", raw: w, kind: r.kind, src: r.src, frontage: Math.round(r.len * 10) / 10, lots: [...r.lots] };
  }).sort((a, b) => (+b.width || 0) - (+a.width || 0) || b.frontage - a.frontage);
  out.forEach((r, i) => r.role = i === 0 ? "面前道路" : "側面道路");
  // 沒列入的空隙（合併同原因、同地號）
  const sk = [];
  for (const x of skipped) { let k = sk.find(y => y.why === x.why && y.lot === x.lot); if (!k) sk.push(k = { why: x.why, lot: x.lot, len: 0, widths: [] }); k.len += x.len; k.widths.push(x.width); }
  return { ok: true, roads: out, edges: edges.length, roadEdges: found.length, zoneCount: zonesXY ? zonesXY.length : 0,
    skipped: sk.map(k => ({ why: k.why, lot: k.lot, len: Math.round(k.len * 10) / 10, width: Math.round(Math.max(...k.widths) * 10) / 10 })) };
}
