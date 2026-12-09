// 下載環境查詢用的政府開放圖資，只保留彰化縣、臺中市、雲林縣範圍，輸出到 web/data/geo/
// 只在 GitHub Actions 執行（開發環境連不到政府網站）。執行紀錄寫到 docs/圖資更新紀錄.md
// 圖資沒變時，輸出檔案內容相同，git 不會產生新版本。
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync, statSync } from "node:fs";
import { join, extname, basename } from "node:path";
import AdmZip from "adm-zip";
import proj4 from "proj4";
import * as shapefile from "shapefile";
import { spawnSync } from "node:child_process";

const ROOT = new URL("../../", import.meta.url).pathname;
const OUT = join(ROOT, "web/data/geo");
const TMP = "/tmp/geo";
rmSync(OUT, { recursive: true, force: true });   // 每次重建，舊檔不留
mkdirSync(OUT, { recursive: true }); mkdirSync(TMP, { recursive: true });

// 三縣市範圍（經緯度，略為放寬）
const BBOX = [119.95, 23.40, 121.50, 24.50];
const MAX_OUT = 25 * 1024 * 1024;   // 單檔上限 25 MB，超過就不存、改用即時查詢

proj4.defs("EPSG:3826", "+proj=tmerc +lat_0=0 +lon_0=121 +k=0.9999 +x_0=250000 +y_0=0 +ellps=GRS80 +units=m +no_defs");
proj4.defs("EPSG:3825", "+proj=tmerc +lat_0=0 +lon_0=119 +k=0.9999 +x_0=250000 +y_0=0 +ellps=GRS80 +units=m +no_defs");
proj4.defs("EPSG:3828", "+proj=tmerc +lat_0=0 +lon_0=121 +k=0.9999 +x_0=250000 +y_0=0 +ellps=aust_SA +towgs84=-752,-358,-179,-0.0000011698,0.0000018398,0.0000009822,0.00002329 +units=m +no_defs");

// 要下載的資料集（data.gov.tw 編號）
const DATASETS = [
  // 山崩與地滑只留臺中（L0003）、彰化（L0014）、雲林（L0015），並切成 0.1 度的小格，網頁只讀基地所在那一格
  { key: "sensitive", id: 27744, name: "地質敏感區數值範圍檔", follow: true, onlyCodes: /^(G|F|L0003|L0014|L0015)/, split: f => (f.properties._code || "X")[0] === "L" ? "tile:sensitive_L" : "sensitive_" + (f.properties._code || "X")[0] },
  // 活動斷層：開放資料只有 WMS 圖片，改用上面「活動斷層地質敏感區」範圍計算距離
  // 土壤液化：地調中心 API（area 用「台中、彰化、雲林」才查得到）
  ...["台中", "彰化", "雲林"].flatMap(a => ["低潛勢", "中潛勢", "高潛勢"].map(c => ({ key: "liq", url: `https://www.geologycloud.tw/api/v1/zh-tw/liquefaction?area=${encodeURIComponent(a)}&classify=${encodeURIComponent(c)}&all=true`, name: `土壤液化潛勢 ${a} ${c}`, acc: true }))),
  { key: "slope", id: 172915, name: "山坡地範圍圖（不含六都）" },
  // 淹水潛勢：水利署資料集 API 無資源、臺中市資料中心從 GitHub 連不上 → 暫用人工查詢
  { key: "arch", id: 6967, name: "文資局考古遺址" },
  { key: "monument", id: 6246, name: "文資局古蹟" },
  { key: "histbldg", url: "https://data.boch.gov.tw/opendata/v2/assetsCase/1.2.json", name: "文資局歷史建築" }
];

const log = [`# 圖資更新紀錄`, ``, `執行時間：${new Date().toISOString()}`, ``];
const L = s => { log.push(s); console.log(s); };

async function get(url, { timeout = 120000, maxBytes = 400e6 } = {}) {
  const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(timeout), headers: { "user-agent": "Mozilla/5.0 land-survey-geo" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`檔案太大 ${(buf.length / 1e6).toFixed(1)} MB`);
  return { buf, type: r.headers.get("content-type") || "", url: r.url };
}

const decode = buf => { let s = buf.toString("utf8"); if (s.includes("�")) { try { s = new TextDecoder("big5").decode(buf); } catch { } } return s.replace(/^﻿/, ""); };

function parseCsv(text) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift() || [];
  return rows.filter(r => r.some(x => x)).map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] || "").trim()])));
}

// 座標系統判斷
function projOf(prj, sample) {
  const p = prj || "";
  if (/TWD_?1967|TWD67/i.test(p)) return "EPSG:3828";
  if (/Central_Meridian",\s*119/i.test(p)) return "EPSG:3825";
  if (/Transverse_Mercator|TWD_?97|TWD97/i.test(p) && /PROJCS/i.test(p)) return "EPSG:3826";
  if (/Mercator_Auxiliary|Web_Mercator|3857/i.test(p)) return "EPSG:3857";
  if (/GEOGCS/i.test(p) && !/PROJCS/i.test(p)) return null;
  if (sample && Math.abs(sample[0]) > 1000) return Math.abs(sample[0]) > 1e6 ? "EPSG:3857" : "EPSG:3826";
  return null;
}
const firstCoord = g => { let c = g && g.coordinates; while (Array.isArray(c) && Array.isArray(c[0])) c = c[0]; return c; };
function mapCoords(g, fn) {
  const m = c => typeof c[0] === "number" ? fn(c) : c.map(m);
  if (!g) return g;
  if (g.type === "GeometryCollection") return { ...g, geometries: g.geometries.map(x => mapCoords(x, fn)) };
  return { ...g, coordinates: m(g.coordinates) };
}
// 簡化：座標取到小數 6 位（約 0.1 m），移除重複點，線形道格拉斯簡化（約 1 m）
const R6 = x => Math.round(x * 1e6) / 1e6;
function dp(pts, eps) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [x1, y1] = pts[a], [x2, y2] = pts[b], dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy || 1e-30;
    for (let i = a + 1; i < b; i++) { const [x, y] = pts[i]; const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L2)); const d = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2; if (d > md) { md = d; mi = i; } }
    if (md > eps * eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function simplify(g) {
  const ring = r => { const s = dp(r.map(c => [R6(c[0]), R6(c[1])]), 0.00002); return s.length >= 4 || s.length === r.length ? s : r.map(c => [R6(c[0]), R6(c[1])]); };
  switch (g.type) {
    case "Point": return { type: "Point", coordinates: g.coordinates.slice(0, 2).map(R6) };
    case "MultiPoint": return { ...g, coordinates: g.coordinates.map(c => c.slice(0, 2).map(R6)) };
    case "LineString": return { ...g, coordinates: dp(g.coordinates.map(c => [R6(c[0]), R6(c[1])]), 0.00001) };
    case "MultiLineString": return { ...g, coordinates: g.coordinates.map(l => dp(l.map(c => [R6(c[0]), R6(c[1])]), 0.00001)) };
    case "Polygon": return { ...g, coordinates: g.coordinates.map(ring) };
    case "MultiPolygon": return { ...g, coordinates: g.coordinates.map(p => p.map(ring)) };
    default: return g;
  }
}
function bboxOf(g) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  mapCoords(g, c => { b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]; return c; });
  return b;
}
const inArea = b => !(b[2] < BBOX[0] || b[0] > BBOX[2] || b[3] < BBOX[1] || b[1] > BBOX[3]);

function normalize(features, prj) {
  const s = features.find(f => f.geometry) ;
  const from = projOf(prj, s && firstCoord(s.geometry));
  const out = [];
  for (const f of features) {
    if (!f.geometry) continue;
    let g = from ? mapCoords(f.geometry, c => proj4(from, "EPSG:4326", [c[0], c[1]])) : f.geometry;
    const b = bboxOf(g);
    if (!inArea(b)) continue;
    const props = {};
    for (const [k, v] of Object.entries(f.properties || {})) if (v != null && v !== "" && !/^(shape_|st_area|st_length|ogc_fid|objectid)/i.test(k)) props[k] = typeof v === "string" ? v.trim().slice(0, 200) : v;
    out.push({ type: "Feature", properties: props, geometry: simplify(g) });
  }
  return { features: out, from };
}

async function readShpDir(dir) {
  const feats = [];
  const shps = [];
  const walk = d => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.shp$/i.test(n)) shps.push(p); } };
  walk(dir);
  const res = [];
  for (const shp of shps) {
    const base = shp.replace(/\.shp$/i, "");
    const prjP = [base + ".prj", base + ".PRJ"].find(existsSync);
    const cpgP = [base + ".cpg", base + ".CPG"].find(existsSync);
    const prj = prjP ? readFileSync(prjP, "utf8") : "";
    const cpg = cpgP ? readFileSync(cpgP, "utf8").trim() : "";
    const enc = /utf-?8/i.test(cpg) ? "utf-8" : "big5";
    const dbfP = [base + ".dbf", base + ".DBF"].find(existsSync);
    const src = await shapefile.open(shp, dbfP, { encoding: enc });
    const fs = [];
    for (let r = await src.read(); !r.done; r = await src.read()) fs.push(r.value);
    const n = normalize(fs, prj);
    res.push({ file: basename(shp), total: fs.length, kept: n.features.length, proj: n.from || "WGS84", fields: Object.keys((fs[0] || {}).properties || {}) });
    for (const f of n.features) { f.properties._src = basename(shp, ".shp"); feats.push(f); }
  }
  return { feats, res };
}

// 下載一個資源，回傳 { feats, rows, note }
async function fetchResource(url, label) {
  const { buf, type } = await get(url);
  const ext = (extname(new URL(url).pathname) || "").toLowerCase();
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
  const isRar = buf.slice(0, 4).toString("latin1") === "Rar!";
  const is7z = buf[0] === 0x37 && buf[1] === 0x7a && buf[2] === 0xbc;
  if (isZip || isRar || is7z) {
    const dir = join(TMP, String(Math.random()).slice(2));
    mkdirSync(dir, { recursive: true });
    if (isZip) new AdmZip(buf).extractAllTo(dir, true);
    else {
      const f = join(TMP, `a${Math.random().toString(36).slice(2)}.${isRar ? "rar" : "7z"}`);
      writeFileSync(f, buf);
      const r = spawnSync("7z", ["x", "-y", `-o${dir}`, f], { encoding: "utf8" });
      rmSync(f, { force: true });
      if (r.status !== 0) throw new Error(`解壓縮失敗：${(r.stderr || r.stdout || "").slice(-200)}`);
    }
    const { feats, res } = await readShpDir(dir);
    // zip 內若是 geojson／json
    const extra = [];
    const walk = d => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(geo)?json$/i.test(n)) extra.push(p); } };
    walk(dir);
    for (const p of extra) { try { const j = JSON.parse(decode(readFileSync(p))); const n = normalize(j.features || [], j.crs ? JSON.stringify(j.crs) : ""); feats.push(...n.features); res.push({ file: basename(p), total: (j.features || []).length, kept: n.features.length, proj: n.from || "WGS84" }); } catch { } }
    rmSync(dir, { recursive: true, force: true });
    return { feats, note: `${isZip ? "ZIP" : isRar ? "RAR" : "7Z"} ${(buf.length / 1e6).toFixed(1)} MB；` + res.map(r => `${r.file}：${r.total} 筆→保留 ${r.kept}（${r.proj}）欄位 ${(r.fields || []).slice(0, 12).join("/")}`).join("；") };
  }
  const text = decode(buf);
  if (/json/i.test(type) || ext === ".json" || ext === ".geojson" || /^\s*[\[{]/.test(text)) {
    const j = JSON.parse(text);
    if (j.type === "FeatureCollection" || Array.isArray(j.features)) {
      const n = normalize(j.features, j.crs ? JSON.stringify(j.crs) : "");
      return { feats: n.features, note: `GeoJSON ${(buf.length / 1e6).toFixed(1)} MB；${j.features.length} 筆→保留 ${n.features.length}（${n.from || "WGS84"}）欄位 ${Object.keys((j.features[0] || {}).properties || {}).slice(0, 12).join("/")}` };
    }
    const arr = Array.isArray(j) ? j : (j.result && (j.result.records || j.result.results)) || j.data || j.records || [];
    if (Array.isArray(arr) && arr.length) {
      const k = Object.keys(arr[0]);
      const lat = k.find(x => /^(lat|latitude|緯度|y)$/i.test(x)), lon = k.find(x => /^(lon|lng|longitude|經度|x)$/i.test(x));
      if (lat && lon) {
        const fs = arr.map(o => ({ type: "Feature", properties: Object.fromEntries(Object.entries(o).filter(([kk, v]) => typeof v !== "object" && !/image|media|document|history|describe|cultral|reason|features/i.test(kk))), geometry: { type: "Point", coordinates: [parseFloat(o[lon]), parseFloat(o[lat])] } })).filter(f => isFinite(f.geometry.coordinates[0]) && isFinite(f.geometry.coordinates[1]));
        const n = normalize(fs, "");
        return { feats: n.features, note: `JSON 點位 ${arr.length} 筆→保留 ${n.features.length}；欄位 ${k.slice(0, 15).join("/")}` };
      }
      return { rows: arr, note: `JSON 陣列 ${arr.length} 筆；欄位 ${k.slice(0, 15).join("/")}` };
    }
    return { note: `JSON（未知結構）鍵：${Object.keys(j).slice(0, 10).join("/")}；${text.slice(0, 300).replace(/\s+/g, " ")}` };
  }
  if (/csv/i.test(type) || ext === ".csv" || /,/.test(text.split("\n")[0] || "")) {
    const rows = parseCsv(text);
    return { rows, note: `CSV ${rows.length} 列；欄位 ${Object.keys(rows[0] || {}).join("/")}` };
  }
  return { note: `其他格式（${type}，${(buf.length / 1e6).toFixed(2)} MB）開頭：${text.slice(0, 200).replace(/\s+/g, " ")}` };
}

const urlCol = row => Object.entries(row).find(([k, v]) => /^https?:\/\//.test(v) && /url|網址|連結|下載|link|資源/i.test(k)) || Object.entries(row).find(([, v]) => /^https?:\/\//.test(v));
const RELEVANT = /臺中|台中|彰化|雲林|中部|全臺|全台|全國|車籠埔|大甲|彰化斷層|三義|鐵砧山|屯子腳|大尖山|梅山|濁水溪|烏溪|大肚|八卦|地下水補注|活動斷層|山崩|Taichung|Changhua|Yunlin/i;

const ACC = {};
for (const d of DATASETS) {
  L(`## ${d.name}${d.id ? `（data.gov.tw ${d.id}）` : ""}`);
  const feats = [];
  try {
    if (d.url) { const res = await fetchResource(d.url, d.name); L(`  - ${d.url}\n    → ${res.note}`); if (res.feats) feats.push(...res.feats); throw { skip: true }; }
    const { buf } = await get(`https://data.gov.tw/api/v2/rest/dataset/${d.id}`, { timeout: 30000 });
    const j = JSON.parse(buf.toString("utf8"));
    const r = j.result || j;
    const dist = r.distribution || [];
    L(`- 資料集：${r.title || ""}；更新 ${r.modifiedDate || r.metadataModifiedDate || ""}；資源 ${dist.length} 個`);
    for (const x of dist.slice(0, 20)) {
      const url = x.resourceDownloadUrl || x.downloadURL || x.accessURL;
      const label = `${x.resourceDescription || x.description || ""}（${x.resourceFormat || x.format || ""}）`;
      if (!url) { L(`  - ${label}：無網址`); continue; }
      try {
        const res = await fetchResource(url, label);
        L(`  - ${label} ${url}\n    → ${res.note}`);
        if (res.feats) feats.push(...res.feats);
        if (res.rows && d.follow) {
          // 清單型資料集：逐筆跟進連結（只取相關的）
          const links = res.rows.map(rw => ({ rw, u: urlCol(rw) })).filter(x => x.u);
          L(`    清單 ${links.length} 筆連結；前幾筆：` + links.slice(0, 8).map(x => `[${Object.values(x.rw).slice(0, 3).join(" | ")}] ${x.u[1]}`).join("　"));
          const pick = links.filter(x => (RELEVANT.test(Object.values(x.rw).join(" ")) || links.length <= 12) && (!d.onlyCodes || d.onlyCodes.test(x.rw["地質敏感區編號"] || ""))).slice(0, 60);
          for (const { rw, u } of pick) {
            const name = (rw["地質敏感區編號"] ? [rw["地質敏感區類型"], rw["地質敏感區編號"], rw["地質敏感區名稱"]] : [rw["資料名稱"] || Object.values(rw).slice(0, 3).join(" ")]).filter(Boolean).join(" ");
            if (/wms|mapagent|service=wms/i.test(u[1])) { L(`    - ${name}：WMS 服務（圖片，無法直接判斷）${u[1]}`); continue; }
            try { const sub = await fetchResource(u[1], name); L(`    - ${name}：${sub.note}`); if (sub.feats) { for (const f of sub.feats) { f.properties._name = name.slice(0, 60); if (rw["地質敏感區類型"]) { f.properties._type = rw["地質敏感區類型"]; f.properties._code = rw["地質敏感區編號"]; f.properties._title = rw["地質敏感區名稱"]; } } feats.push(...sub.feats); } }
            catch (e) { L(`    - ${name}：失敗 ${e.message}${e.cause ? `（${e.cause.code || e.cause.message}）` : ""} ${u[1]}`); }
          }
        } else if (res.rows) {
          L(`    前 3 列：${res.rows.slice(0, 3).map(r => JSON.stringify(r).slice(0, 300)).join("　")}`);
        }
      } catch (e) { L(`  - ${label} ${url}\n    → 失敗：${e.message}${e.cause ? `（${e.cause.code || e.cause.message}）` : ""}`); }
    }
  } catch (e) { if (!e.skip) L(`- 讀取資料集說明失敗：${e.message}`); }
  if (d.acc) { (ACC[d.key] = ACC[d.key] || []).push(...feats); if (feats.length) L(`- 取得 ${feats.length} 筆（合併到 ${d.key}）`); L(""); continue; }
  const groups = d.split ? Object.entries(feats.reduce((a, f) => { const k = d.split(f); (a[k] = a[k] || []).push(f); return a; }, {})) : [[d.key, feats]];
  for (const [key, fs] of groups) key.startsWith("tile:") ? saveTiles(d, key.slice(5), fs) : saveFc(d, key, fs);
  if (!feats.length) L(`- 沒有可用的圖形資料`);
  L("");
}

// 切成 0.1 度小格：每格存與該格相交的圖形
function saveTiles(d, key, feats) {
  const dir = join(OUT, key); mkdirSync(dir, { recursive: true });
  const tiles = {};
  for (const f of feats) {
    const b = bboxOf(f.geometry);
    for (let x = Math.floor(b[0] * 10); x <= Math.floor(b[2] * 10); x++) for (let y = Math.floor(b[1] * 10); y <= Math.floor(b[3] * 10); y++) (tiles[`${x}_${y}`] = tiles[`${x}_${y}`] || []).push(f);
  }
  let total = 0;
  for (const [t, fs] of Object.entries(tiles)) { const s = JSON.stringify({ type: "FeatureCollection", features: fs }); total += s.length; writeFileSync(join(dir, `${t}.json`), s); }
  writeFileSync(join(dir, "index.json"), JSON.stringify(Object.keys(tiles).sort()));
  L(`- ✅ 已存 web/data/geo/${key}/：${feats.length} 筆，${Object.keys(tiles).length} 格，共 ${(total / 1e6).toFixed(1)} MB，最大一格 ${(Math.max(...Object.values(tiles).map(fs => JSON.stringify(fs).length)) / 1e6).toFixed(2)} MB`);
}

function saveFc(d, key, feats) {
  if (feats.length) {
    const fc = JSON.stringify({ type: "FeatureCollection", name: d.name, source: `https://data.gov.tw/dataset/${d.id}`, features: feats });
    if (fc.length > MAX_OUT) L(`- ⚠ 三縣市範圍內 ${feats.length} 筆，檔案 ${(fc.length / 1e6).toFixed(1)} MB 超過上限，未存檔（改用即時查詢）`);
    else { writeFileSync(join(OUT, `${key}.json`), fc); L(`- ✅ 已存 web/data/geo/${key}.json：${feats.length} 筆，${(fc.length / 1e6).toFixed(2)} MB`); }
  }
}

for (const [k, fs] of Object.entries(ACC)) { L(`## 合併 ${k}`); saveFc({ name: k, id: "" }, k, fs); L(""); }

// 土壤液化：清單裡的網址 404，試其他寫法（保留作檢查）
L("## 土壤液化 API 試查");
for (const area of ["臺中", "台中", "臺中市", "彰化", "彰化縣", "雲林", "雲林縣", "臺北"]) {
  const u = `https://www.geologycloud.tw/api/v1/zh-tw/liquefaction?area=${encodeURIComponent(area)}&classify=${encodeURIComponent("高潛勢")}&all=true`;
  try { const r = await get(u, { timeout: 60000 }); L(`- ${area}：OK ${(r.buf.length / 1e6).toFixed(2)} MB 開頭 ${decode(r.buf).slice(0, 150)}`); }
  catch (e) { L(`- ${area}：${e.message}`); }
}
for (const u of ["https://www.geologycloud.tw/api/v1/zh-tw/liquefaction", "https://www.geologycloud.tw/api/v1/liquefaction?all=true", "https://www.liquid.net.tw/cgs/public/index.html"]) {
  try { const r = await get(u, { timeout: 60000 }); L(`- ${u}：OK ${(r.buf.length / 1024).toFixed(0)} KB 開頭 ${decode(r.buf).slice(0, 300).replace(/\s+/g, " ")}`); }
  catch (e) { L(`- ${u}：${e.message}${e.cause ? `（${e.cause.code || e.cause.message}）` : ""}`); }
}
L("");

// 各查詢網站與縣市服務連線測試
L("## 查詢網站連線");
for (const [n, u] of [
  ["高鐵禁限建查詢", "https://webgisap.rb.gov.tw/LimitBuilding"],
  ["地質敏感區查詢系統", "https://gsa.gsmma.gov.tw/gwh/gsb97-1/sys_2014b_pg/index.cfm"],
  ["活動斷層查詢", "https://faultgis.gsmma.gov.tw/gis/"],
  ["地調中心 WMS", "https://geomap.gsmma.gov.tw/mapguide/mapagent/mapagent.fcgi?SERVICE=WMS&REQUEST=GetCapabilities&VERSION=1.3.0"],
  ["臺中市資料中心 API 說明", "https://datacenter.taichung.gov.tw/swagger/yaml/387360000G"],
  ["臺中市資料中心（淹水）API 說明", "https://datacenter.taichung.gov.tw/swagger/yaml/387250000G"],
  ["文資局 API 說明", "https://data.boch.gov.tw/swagger-ui/4.18.2/index.html?urls.primaryName=OpendataApi_v2"]
]) {
  try { const r = await get(u, { timeout: 30000, maxBytes: 20e6 }); const t = decode(r.buf); L(`- ${n}：OK（${r.type}，${(r.buf.length / 1024).toFixed(0)} KB）${u}\n  開頭：${t.slice(0, 400).replace(/\s+/g, " ")}`); }
  catch (e) { L(`- ${n}：失敗 ${e.message} ${u}`); }
}

writeFileSync(join(ROOT, "docs/圖資更新紀錄.md"), log.join("\n") + "\n");
