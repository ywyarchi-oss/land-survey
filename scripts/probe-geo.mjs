// 環境查詢圖資探測：列出各開放資料集的下載網址、格式，並試著連線
// 結果寫到 docs/圖資探測結果.md（只檢查，不下載整份圖資）
import { writeFileSync } from "node:fs";

const DATASETS = [
  { id: 27744, name: "地質敏感區數值範圍檔（地質調查及礦業管理中心）" },
  { id: 172915, name: "114年度山坡地範圍圖（水保法、不含六都）" }
];
// 各查詢網站與可能的地圖服務（只測試能否連線）
const SITES = [
  ["地質敏感區查詢系統", "https://gsa.gsmma.gov.tw/gwh/gsb97-1/sys_2014b_pg/index.cfm"],
  ["活動斷層查詢", "https://faultgis.gsmma.gov.tw/gis/"],
  ["山坡地查詢", "https://serv.ardswc.gov.tw/B/"],
  ["高鐵禁限建查詢", "https://webgisap.rb.gov.tw/LimitBuilding"],
  ["文化資產進階查詢", "https://nchdb.boch.gov.tw/assets/advanceSearch"],
  ["地調中心開放資料", "https://opendata.gsmma.gov.tw/"],
  ["臺中市都市計畫查詢（地號）", "https://mcgbm.taichung.gov.tw/arcgis/rest/services?f=json"]
];

const out = ["# 環境圖資探測結果", "", `執行時間：${new Date().toISOString()}`, ""];
async function tryFetch(url, opt = {}) {
  try {
    const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20000), ...opt });
    return { ok: r.ok, status: r.status, type: r.headers.get("content-type") || "", len: r.headers.get("content-length") || "", r };
  } catch (e) { return { ok: false, status: "失敗", type: e.message }; }
}

out.push("## 開放資料集", "");
for (const d of DATASETS) {
  out.push(`### ${d.name}（data.gov.tw ${d.id}）`);
  const m = await tryFetch(`https://data.gov.tw/api/v2/rest/dataset/${d.id}`);
  if (!m.ok) { out.push(`- 讀取資料集說明失敗：${m.status} ${m.type}`, ""); continue; }
  let j; try { j = await m.r.json(); } catch (e) { out.push(`- 說明不是 JSON：${e.message}`, ""); continue; }
  const res = (j.result || j).distribution || [];
  out.push(`- 更新時間：${(j.result || j).modifiedDate || ""}　資源數：${res.length}`);
  for (const x of res.slice(0, 15)) {
    const url = x.resourceDownloadUrl || x.downloadURL || x.accessURL || "";
    const t = url ? await tryFetch(url, { method: "HEAD" }) : { status: "無網址" };
    out.push(`- ${x.resourceDescription || x.description || ""}｜格式 ${x.resourceFormat || x.format || ""}｜${url}｜${t.status} ${t.type} ${t.len}`);
  }
  out.push("");
}
out.push("## 查詢網站連線", "");
for (const [n, u] of SITES) { const t = await tryFetch(u); out.push(`- ${n}：${t.status} ${t.type}　${u}`); }
writeFileSync("docs/圖資探測結果.md", out.join("\n") + "\n");
console.log(out.join("\n"));
