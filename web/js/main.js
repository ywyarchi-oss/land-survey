// 土地法規調查系統：畫面
import { store, newCase } from "./store.js";
import { compute, fmt } from "./engine.js";
import { renderReport } from "./report.js";
import { plansOf, findPlan, planZone } from "./data/plans.js";
import { USE_GROUPS } from "./data/uses.js";
import { ENV_ITEMS, autoEnv, optText } from "./env.js";
import { ENV_REFS } from "./data/regional.js";
import { findParcel, findZone, zonesOfParcel, MANUAL_LINKS } from "./lookup.js";
import { XITUN } from "./sample.js";
import { judge, applyAuto } from "./geo.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const COUNTIES = ["臺中市", "彰化縣", "雲林縣"];
const NONURBAN_USES = { "甲種建築用地": [60, 240], "乙種建築用地": [60, 240], "丙種建築用地": [40, 120], "丁種建築用地": [70, 300] };

let C = null;          // 目前案件
let F = null;          // 目前報告

// ── 路徑存取（data-p="lots.0.area"）
const getP = (o, p) => p.split(".").reduce((a, k) => a == null ? a : a[k], o);
function setP(o, p, v) { const ks = p.split("."); let a = o; for (let i = 0; i < ks.length - 1; i++) { if (a[ks[i]] == null) a[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {}; a = a[ks[i]]; } a[ks.at(-1)] = v; }

// ── 開啟／儲存
function open(id) {
  C = id ? store.get(id) : null;
  if (!C) { const l = store.list(); C = l.length ? store.get(l[0].id) : null; }
  if (!C) { C = JSON.parse(JSON.stringify(XITUN)); store.save(C); }   // 第一次開啟：先放範例案例
  location.hash = C.id;
  renderAll();
}
let saveT;
function touch(full = false) {
  clearTimeout(saveT);
  saveT = setTimeout(() => store.save(C), 300);
  if (full) renderForm();
  renderPreview();
  renderTop();
}

// ── 上方列
function renderTop() {
  const list = store.list();
  $("#top").innerHTML = `
    <div class="brand">土地法規調查</div>
    <select id="caseSel" title="切換案件">${list.map(x => `<option value="${x.id}" ${x.id === C.id ? "selected" : ""}>${esc([x.caseNo, x.name].filter(Boolean).join("　") || "（未命名）")}</option>`).join("")}</select>
    <button id="btnNew">新增案件</button>
    <button id="btnSample" title="載入範本案例：台中市西屯區福順段 191、192">載入範例</button>
    <span class="sp"></span>
    <button id="btnExport">匯出備份</button>
    <label class="btn">匯入<input type="file" id="fileImp" accept=".json" hidden></label>
    <button id="btnDel" class="danger">刪除</button>
    <button id="btnPrint" class="primary">產出 PDF</button>`;
}

// ── 表單
const inp = (p, attrs = "") => `<input data-p="${p}" value="${esc(getP(C, p))}" ${attrs}>`;
const num = (p, attrs = "") => inp(p, `inputmode="decimal" ${attrs}`);
const sel = (p, opts, attrs = "") => `<select data-p="${p}" ${attrs}>${opts.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(getP(C, p) ?? "") === String(v) ? "selected" : ""}>${esc(t)}</option>`; }).join("")}</select>`;

function lotHtml(l, i) {
  const plans = plansOf(C.county);
  const plan = findPlan(C.county, l.plan);
  const zones = plan ? Object.keys(plan.zones || {}) : [];
  const urban = l.urban !== false;
  return `<div class="lot card2">
    <div class="row">
      <label>地號 ${inp(`lots.${i}.landno`, 'placeholder="例：191 或 555-8" class="w8"')}</label>
      <label>登記面積 ${num(`lots.${i}.area`, 'class="w8"')} m²</label>
      <button data-act="lookup" data-i="${i}" title="依縣市、地段、地號查詢面積與使用分區">查詢</button>
      ${C.lots.length > 1 ? `<button data-act="delLot" data-i="${i}" class="danger small">刪除</button>` : ""}
    </div>
    <div class="row">
      <label>${sel(`lots.${i}.urban`, [["true", "都市土地"], ["false", "非都市土地"]], 'data-bool="1"')}</label>
      ${urban ? `
        <label class="grow">計畫區 <select data-p="lots.${i}.plan" data-rerender="1"><option value="">（選擇都市計畫區）</option>${plans.map(p => `<option ${p.name === (plan || {}).name ? "selected" : ""} value="${esc(p.name)}">${esc(p.name)}${p.auto ? "（自動擷取）" : ""}</option>`).join("")}</select></label>
        <label>分區 ${zones.length ? `<select data-p="lots.${i}.zone" data-zone="${i}"><option value="">（選擇）</option>${zones.map(z => `<option ${z === l.zone ? "selected" : ""}>${esc(z)}</option>`).join("")}${l.zone && !zones.includes(l.zone) ? `<option selected>${esc(l.zone)}</option>` : ""}</select>` : inp(`lots.${i}.zone`, 'placeholder="例：第二種住宅區"')}</label>`
      : `
        <label>使用分區 ${inp(`lots.${i}.district`, 'placeholder="例：特定農業區" class="w8"')}</label>
        <label>使用地類別 <select data-p="lots.${i}.landUse" data-landuse="${i}"><option value="">（選擇）</option>${[...Object.keys(NONURBAN_USES), "農牧用地", "交通用地", "水利用地", "其他"].map(z => `<option ${z === l.landUse ? "selected" : ""}>${z}</option>`).join("")}</select></label>`}
      <label>建蔽率 ${num(`lots.${i}.bc`, 'class="w4"')}%</label>
      <label>容積率 ${num(`lots.${i}.far`, 'class="w4"')}%</label>
    </div>
    ${l.lookupMsg ? `<div class="msg ${l.lookupOk ? "ok" : "warn"}">${esc(l.lookupMsg)}</div>` : ""}
    ${plan && plan.auto ? `<div class="msg warn">此計畫區範本為自動擷取，建蔽率、容積率、退縮請核對土管原文（${esc(plan.src || "")}）。</div>` : ""}
  </div>`;
}

function useHtml(u, i) {
  return `<div class="card2">
    <div class="row">
      <label>用途${"①②③④⑤⑥⑦⑧⑨"[i] || i + 1} 名稱 ${inp(`uses.${i}.label`, 'placeholder="例：Starbucks" class="w8"')}</label>
      <label>報告用途名 ${inp(`uses.${i}.purpose`, 'placeholder="例：店鋪" class="w6"')}</label>
      <label class="grow">使用類組 ${sel(`uses.${i}.group`, [["", "（選擇）"], ...USE_GROUPS.map(g => [g[0], g[0] + " " + g[1]])])}</label>
      ${C.uses.length > 1 ? `<button data-act="delUse" data-i="${i}" class="danger small">刪除</button>` : ""}
    </div>
    <div class="row">
      <label>樓層 地上 ${num(`uses.${i}.floors`, 'class="w3"')} 層</label>
      <label>建築面積 ${num(`uses.${i}.bldg`, 'class="w7"')} m²</label>
      <label>容積面積 ${num(`uses.${i}.gfa`, 'class="w7"')} m²</label>
      <label>總樓地板面積 ${num(`uses.${i}.totalFloor`, 'class="w7"')} m²</label>
    </div>
  </div>`;
}

function envHtml() {
  const refUrl = id => (ENV_REFS.find(r => r.id === id) || {}).url;
  return ENV_ITEMS.map(it => {
    const v = (C.env || {})[it.id] || {};
    const links = it.refs.map(id => refUrl(id) ? `<a href="${refUrl(id)}" target="_blank" rel="noopener">${esc((ENV_REFS.find(r => r.id === id) || {}).name)} ↗</a>` : "").filter(Boolean).join("　");
    let body = "";
    if (it.faults) {
      const fs = v.faults && v.faults.length ? v.faults : [{}, {}];
      body = fs.map((f, j) => `<div class="row"><label>斷層 ${inp(`env.fault.faults.${j}.name`, 'placeholder="例：大甲活動斷層" class="w9"')}</label><label>類別 ${sel(`env.fault.faults.${j}.cls`, ["", "第一類", "第二類", "存疑性"])}</label><label>距離約 ${num(`env.fault.faults.${j}.km`, 'class="w3"')} km</label></div>`).join("") + `<button data-act="addFault" class="small">＋斷層</button>`;
    } else {
      body = `<div class="row">${it.subs.map(s => `<label class="envsel">${s.label ? `<span>${esc(s.label)}</span>` : ""}${sel(`env.${it.id}.pick.${s.id}`, [["", "（待查詢）"], ...Object.entries(s.opts).map(([k, t]) => [k, optText(t, v)])])}</label>`).join("")}</div>`;
      if (it.id === "license") body += `<div class="row"><label class="grow">說明 ${inp("env.license.note", 'placeholder="有既有執照時填寫"')}</label></div>`;
    }
    return `<div class="card2 env">
      <div class="envh"><b>${esc(it.label)}</b> <span class="links">${links}</span></div>
      ${v.auto ? `<div class="msg ok">${esc(v.auto)}</div>` : ""}
      ${body}
      <details ${v.text ? "open" : ""}><summary>自行輸入文字（取代選項）</summary><textarea data-p="env.${it.id}.text" rows="2">${esc(v.text || "")}</textarea>
      <label class="chk"><input type="checkbox" data-p="env.${it.id}.red" ${v.red ? "checked" : ""}> 紅字</label> <label class="grow">結論 ${inp(`env.${it.id}.concl`, 'placeholder="要列入評估結果的句子（選填）"')}</label></details>
    </div>`;
  }).join("");
}

function renderForm() {
  $("#form").innerHTML = `
    <section class="card"><h2>基本資料</h2>
      <div class="row"><label>案號 ${inp("caseNo", 'class="w6"')}</label><label>日期 ${inp("date", 'class="w8"')}</label><label>調查製作 ${inp("author", 'class="w6"')}</label></div>
      <div class="row"><label>依賴主 ${inp("client", 'class="w10"')}</label></div>
      <div class="row"><label class="grow">案名 ${inp("title", 'placeholder="空白時自動產生：縣市區 地段 用途 設立法令調查"')}</label></div>
    </section>
    <section class="card"><h2>土地</h2>
      <div class="row">
        <label>縣市 ${sel("county", COUNTIES, 'data-rerender="1"')}</label>
        <label>鄉鎮市區 ${inp("town", 'placeholder="例：西屯區" class="w6"')}</label>
        <label>地段 ${inp("section", 'placeholder="例：福順段" class="w6"')}</label>
      </div>
      ${C.lots.map(lotHtml).join("")}
      <div class="row"><button data-act="addLot">＋地號</button><label class="grow">基地面積備註 ${inp("areaNote", 'placeholder="例：待土地分割"')}</label></div>
      <div class="row"><label class="chk"><input type="checkbox" data-p="dev" ${C.dev ? "checked" : ""}> 區段徵收、市地重劃或整體開發地區（影響退縮、停車規則）</label></div>
      <p class="hint">分區不同的地號分開計算，再加總；分區相同的地號合併計算。查不到時請手動填寫，查詢網站：${MANUAL_LINKS.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)}</a>`).join("、")}</p>
    </section>
    <section class="card"><h2>道路</h2>
      <div class="row"><label>面前道路 ${inp("front.name", 'class="w8"')}</label><label>路寬 ${num("front.width", 'class="w3"')} m</label></div>
      <div class="row"><label>側面道路 ${inp("side.name", 'class="w8"')}</label><label>路寬 ${num("side.width", 'class="w3"')} m</label></div>
    </section>
    <section class="card"><h2>設計建築概要（想要的機能）</h2>
      ${C.uses.map(useHtml).join("")}
      <button data-act="addUse">＋用途</button>
      <div class="row"><label>綠化困難面積 Ap ${num("ap", 'class="w6"')} m²（選填）</label></div>
    </section>
    <section class="card"><h2>環境、災害、禁限建查詢</h2>
      <div class="row">
        <label class="grow">基地座標（緯度, 經度）<input id="coordIn" value="${esc(C.coord ? `${C.coord.lat}, ${C.coord.lon}` : "")}" placeholder="例：24.1800, 120.6270"></label>
        <button data-act="autoEnv" class="primary">自動判斷</button>
      </div>
      <p class="hint">地號查詢成功會自動帶入座標；查不到時可在 <a href="https://www.google.com/maps" target="_blank" rel="noopener">Google 地圖</a> 對基地按右鍵，點第一行的座標複製後貼上。自動判斷：地質敏感區、土壤液化、活動斷層距離、山坡地（彰化、雲林）、文化資產、航空；淹水、高鐵、公路、執照存根請依網站查詢選擇。手動改過的項目不會被覆蓋。</p>
      ${C.geoMsg ? `<div class="msg ${C.geoOk ? "ok" : "warn"}">${esc(C.geoMsg)}</div>` : ""}
      ${envHtml()}
    </section>`;
}

function renderPreview() {
  F = compute(C);
  const v = Object.entries(F).filter(([, x]) => x && x.verify).length;
  const unk = Object.entries(F).filter(([k, x]) => /^env_/.test(k) && x && /待查詢/.test(x.text)).length;
  $("#status").innerHTML = `
    <span class="res ${F.result === "OK" ? "ok" : "ng"}">${F.result}</span>
    <span>基地 ${fmt(F.area)} m²　最大建築面積 ${fmt(F.maxBldg)} m²　最大容積 ${fmt(F.maxFar)} m²</span>
    ${F.ngReasons.length ? `<span class="ngr">NG 原因：${F.ngReasons.map(esc).join("；")}</span>` : ""}
    ${v ? `<span class="vchip">待核對 ${v} 項（黃框）</span>` : ""}${unk ? `<span class="vchip">待查詢 ${unk} 項</span>` : ""}
    <span class="hint">點報告上的文字可以修改（藍底＝人工修正）</span>`;
  $("#report").innerHTML = renderReport(F, C);
  fitPreview();
}
function fitPreview() {
  const box = $("#preview"), rep = $("#report");
  if (!box || !rep) return;
  const w = box.clientWidth - 16, pw = 794;
  const k = Math.min(1, w / pw);
  rep.style.transform = `scale(${k})`;
  rep.style.transformOrigin = "top left";
  rep.style.width = pw + "px";
  box.querySelector(".scaler").style.height = rep.scrollHeight * k + "px";
}

function renderAll() { renderTop(); renderForm(); renderPreview(); }

// ── 事件
document.addEventListener("input", e => {
  const t = e.target, p = t.dataset.p;
  if (!p || t.type === "file") return;
  let v = t.type === "checkbox" ? t.checked : t.value;
  if (t.dataset.bool) v = v === "true";
  setP(C, p, v);
  const em = p.match(/^env\.([a-z]+)\./); if (em && C.env[em[1]]) C.env[em[1]].manual = true;
  if (t.dataset.zone != null) {   // 選分區 → 帶入建蔽、容積
    const l = C.lots[+t.dataset.zone], plan = findPlan(C.county, l.plan), z = plan && plan.zones[v];
    if (z) { l.bc = z[0]; l.far = z[1]; touch(true); return; }
  }
  if (t.dataset.landuse != null) {
    const l = C.lots[+t.dataset.landuse], z = NONURBAN_USES[v];
    if (z) { l.bc = z[0]; l.far = z[1]; } touch(true); return;
  }
  if (/^lots\.\d+\.plan$/.test(p)) { const l = getP(C, p.replace(/\.plan$/, "")); l.zone = ""; l.bc = ""; l.far = ""; }
  touch(!!t.dataset.rerender || t.tagName === "SELECT" && /urban|env\./.test(p));
});

document.addEventListener("click", async e => {
  const b = e.target.closest("button, [data-k]");
  if (!b) return;
  const act = b.dataset.act, i = +b.dataset.i;
  if (b.id === "btnNew") { C = newCase(); store.save(C); location.hash = C.id; renderAll(); return; }
  if (b.id === "btnSample") { const s = JSON.parse(JSON.stringify(XITUN)); s.id = "sample-" + Date.now().toString(36); store.save(s); open(s.id); return; }
  if (b.id === "btnPrint") {
    let framed = false; try { framed = window.self !== window.top; } catch { framed = true; }
    if (framed) { $("#status").insertAdjacentHTML("afterbegin", `<span class="ngr">預覽視窗不能列印；部署成正式網站後，按這裡即可另存 PDF。</span>`); }
    try { window.print(); } catch { }
    return;
  }
  if (b.id === "btnDel") { if (confirm("刪除這個案件？（無法復原）")) { store.remove(C.id); open(null); } return; }
  if (b.id === "btnExport") {
    const blob = new Blob([JSON.stringify(store.exportAll(), null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `土地法規調查備份_${new Date().toISOString().slice(0, 10)}.json`; a.click(); return;
  }
  if (act === "addLot") { C.lots.push({ landno: "", area: "", urban: true, plan: (C.lots.at(-1) || {}).plan || "", zone: "", bc: "", far: "" }); touch(true); return; }
  if (act === "delLot") { C.lots.splice(i, 1); touch(true); return; }
  if (act === "addUse") { C.uses.push({ label: "", purpose: "", group: "", floors: "", bldg: "", gfa: "", totalFloor: "" }); touch(true); return; }
  if (act === "delUse") { C.uses.splice(i, 1); touch(true); return; }
  if (act === "addFault") { C.env.fault = C.env.fault || {}; C.env.fault.faults = [...(C.env.fault.faults || [{}, {}]), {}]; touch(true); return; }
  if (act === "lookup") { await lookup(i); return; }
  if (act === "autoEnv") {
    const m = ($("#coordIn").value || "").match(/(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)/);
    if (!m) { C.geoMsg = "請輸入座標，例如 24.1800, 120.6270"; C.geoOk = false; touch(true); return; }
    let a = +m[1], b = +m[2]; if (a > 90) [a, b] = [b, a];
    C.coord = { lat: a, lon: b };
    for (const id of Object.keys(C.env || {})) if (C.env[id]) delete C.env[id].manual;   // 按「自動判斷」＝全部重新判斷
    await runGeo(); return;
  }
  if (b.dataset.k && b.closest("#report")) editField(b.dataset.k);
});

document.addEventListener("change", e => {
  if (e.target.id === "caseSel") open(e.target.value);
  if (e.target.id === "fileImp") {
    const f = e.target.files[0]; if (!f) return;
    f.text().then(t => { try { const n = store.importAll(JSON.parse(t)); alert(`已匯入 ${n} 個案件`); open(null); } catch (err) { alert("檔案格式不正確：" + err.message); } });
  }
});
window.addEventListener("resize", fitPreview);
window.addEventListener("pagehide", () => { if (C) store.save(C); });

// 修改報告欄位
function editField(k) {
  const dlg = $("#dlg"), ta = $("#dlgText");
  if (k === "result") {
    const cur = F.result;
    if (confirm(`評估結果由系統判斷為 ${cur}。要改成 ${cur === "OK" ? "NG" : "OK"} 嗎？（之後可再點一次改回系統判斷）`)) {
      if (C.overrides.result) delete C.overrides.result; else C.overrides.result = cur === "OK" ? "NG" : "OK";
      touch();
    }
    return;
  }
  ta.value = (F[k] || {}).text || "";
  $("#dlgKey").textContent = k;
  $("#dlgReset").hidden = !(C.overrides || {})[k];
  dlg.showModal();
  dlg.onclose = () => {
    if (dlg.returnValue === "save") { C.overrides[k] = ta.value; store.save(C); touch(); }
    if (dlg.returnValue === "reset") { delete C.overrides[k]; store.save(C); touch(); }
  };
}

// 依市府回傳的計畫名稱＋分區名稱找範本：分區名稱要在該計畫區範本內，避免把通用名稱（例：臺中市都市計畫）對到不相干的細部計畫
function matchPlan(county, planName, zone) {
  const list = plansOf(county);
  const exact = list.find(p => p.name === planName);
  if (exact) return exact;
  const withZone = zone ? list.filter(p => planZone(p, zone)) : [];
  if (withZone.length === 1) return withZone[0];
  const n = String(planName || "").replace(/\s/g, "");
  if (n) {
    const named = (withZone.length ? withZone : list).filter(p => p.name.includes(n) || n.includes(p.name));
    if (named.length === 1) return named[0];
  }
  return null;
}

// 依座標自動判斷環境項目
async function runGeo() {
  if (!C.coord) return;
  C.geoMsg = "判斷中…"; C.geoOk = true; renderForm();
  try {
    const res = await judge([C.coord.lon, C.coord.lat], C.county);
    if (C.env.limit && !C.env.limit.manual && C.env.limit.pick) delete C.env.limit.pick.air;
    C.env = applyAuto(autoEnv(C.coord, C.env), res);
    const n = Object.keys(res).length;
    C.geoMsg = n ? `已依開放圖資自動判斷 ${n} 項（座標 ${C.coord.lat}, ${C.coord.lon}），請核對。` : "讀不到圖資，請稍後再試或手動選擇。";
    C.geoOk = !!n;
  } catch (e) { C.geoMsg = "自動判斷失敗：" + e.message; C.geoOk = false; }
  store.save(C); touch(true);
}

// 地號查詢
async function lookup(i) {
  const l = C.lots[i];
  if (!C.section || !l.landno) { l.lookupMsg = "請先填寫地段與地號"; l.lookupOk = false; touch(true); return; }
  l.lookupMsg = "查詢中…"; renderForm();
  const proxy = (store.settings() || {}).proxy || "";
  const r = await findParcel({ county: C.county, town: C.town, section: C.section, landno: l.landno }, proxy);
  if (!r.ok) { l.lookupMsg = `${r.why}。請手動填寫面積與分區。`; l.lookupOk = false; touch(true); return; }
  const msg = [];
  if (r.regArea) { l.area = r.regArea; msg.push(`面積 ${r.regArea} m²`); }
  if (r.center) {
    l.center = { lon: r.center[0], lat: r.center[1] };
    if (i === 0 || !C.coord) C.coord = { lat: +r.center[1].toFixed(6), lon: +r.center[0].toFixed(6) };
    const z = await findZone(C.county, r.center[0], r.center[1], proxy);
    if (z.ok && z.urban) {
      l.urban = true;
      const plan = matchPlan(C.county, z.plan || "", z.zone || "");
      l.plan = plan ? plan.name : "";
      const tz = planZone(plan, z.zone);
      l.zone = tz || z.zone || "";
      const zz = tz && plan.zones[tz];
      if (zz) { l.bc = zz[0]; l.far = zz[1]; } else { l.bc = ""; l.far = ""; }
      if (z.bc) l.bc = parseFloat(z.bc); if (z.far) l.far = parseFloat(z.far);
      const cands = plansOf(C.county).filter(p => planZone(p, z.zone));
      msg.push(`分區 ${z.zone || "?"}${plan ? `（${plan.name}）` : `（市府資料的計畫名稱：${z.plan || "無"}；系統範本中有「${z.zone}」的計畫區共 ${cands.length} 個，請自行選擇）`}`);
      const zs = await zonesOfParcel(C.county, r.rings, proxy);
      if (zs && zs.length > 1) msg.push(`⚠ 此地號跨越 ${zs.length} 個分區：${zs.join("、")}，請確認`);
    } else if (z.ok && !z.urban) {
      l.urban = false;
      if (r.nonurban) { l.district = r.nonurban.district; l.landUse = r.nonurban.landUse; const d = NONURBAN_USES[l.landUse]; if (d) { l.bc = d[0]; l.far = d[1]; } msg.push(`非都市土地 ${l.district}・${l.landUse}`); }
      else msg.push("不在都市計畫分區圖內，可能是非都市土地");
    } else msg.push(`分區查詢失敗：${z.why}`);
  }
  l.lookupMsg = `自動查得，待確認：${msg.join("；")}`; l.lookupOk = true;
  touch(true);
  if (C.coord) await runGeo();
}

// 啟動
document.body.insertAdjacentHTML("beforeend", `
  <dialog id="dlg"><form method="dialog">
    <div class="dlgh">修改報告文字 <code id="dlgKey"></code></div>
    <textarea id="dlgText" rows="8"></textarea>
    <div class="row"><button value="save" class="primary">儲存</button><button value="reset" id="dlgReset" class="danger">恢復系統值</button><button value="cancel">取消</button></div>
  </form></dialog>`);
open(location.hash.slice(1) || null);
