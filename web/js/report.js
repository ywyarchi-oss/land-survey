// 法規調查表（A4 直式 3 頁），版面照範本報告
// renderReport(F, c) 回傳 HTML 字串；列印或「另存 PDF」即為 PDF
import { fmt, PING } from "./engine.js";
import { zoneShort } from "./data/plans.js";
import { groupName } from "./data/uses.js";

const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const br = s => esc(s).replace(/\n/g, "<br>");
const T = (F, k) => (F[k] || {}).text || "";
const S = (F, k) => (F[k] || {}).src || "";
// 欄位：data-k 讓畫面可以點選修改；verify 顯示待核對框（列印時隱藏）
const cell = (F, k, cls = "") => {
  let body = /hang/.test(cls) ? T(F, k).split("\n").map(l => `<div class="hl">${esc(l)}</div>`).join("") : br(T(F, k));
  if (/ud/.test(cls)) body = T(F, k).split("\n").map(l => /^→/.test(l) ? `<span class="red">${esc(l)}</span>` : esc(l)).join("<br>");
  return `<div class="v ${cls} ${(F[k] || {}).verify ? "verify" : ""} ${(F[k] || {}).overridden ? "edited" : ""} ${(F[k] || {}).red ? "red" : ""}" data-k="${k}">${body}</div>`;
};
const src = (F, k) => `<td class="src">${br(S(F, k))}</td>`;
const ping = m2 => fmt(m2 * PING);

function page1(F, c) {
  const lots = c.lots || [];
  const g = F.groups || [];
  const multi = g.length > 1;
  const uses = (c.uses || []).filter(u => u.group || u.label);
  const n = lots.length;
  const lotRows = lots.map((l, i) => `
    <tr>${i === 0 ? `<td class="lab" colspan="2" rowspan="${n}">基地面積</td>` : ""}
      <td class="c">${esc(l.landno)}${multi ? `(${esc(zoneShort(l.urban === false ? l.landUse : l.zone))})` : ""}</td>
      <td class="num">${fmt(l.area)}</td><td class="u">m²</td><td class="num">${ping(l.area)}</td><td class="u">坪</td>
      ${i === 0 ? `<td colspan="3" rowspan="${n}" class="c">合計</td><td class="num" rowspan="${n}">${fmt(F.area)}</td><td class="u" rowspan="${n}">m²</td><td class="num" rowspan="${n}">${ping(F.area)} 坪</td><td class="c" rowspan="${n}">${cell(F, "areaNote")}</td>` : ""}
    </tr>`).join("");
  const useRows = uses.map((u, i) => `
    <tr>${i === 0 ? `<td class="lab" rowspan="${uses.length * 3}">設計建<br>築概要</td>` : ""}
      <td class="lab2" rowspan="3">用途${"①②③④⑤⑥⑦⑧⑨"[i] || i + 1}${u.label ? `<small>(${esc(u.label)})</small>` : ""}</td>
      <td class="lab3">使用用途</td><td colspan="10">${esc(groupName(u.group))}　/　地上${esc(u.floors || "")}層</td><td></td></tr>
    <tr><td class="lab3">建築面積</td><td class="num">${fmt(u.bldg)}</td><td class="u">m²</td><td class="num">${ping(u.bldg)}</td><td class="u">坪</td><td colspan="7"></td></tr>
    <tr><td class="lab3">容積面積</td><td class="num">${fmt(u.gfa)}</td><td class="u">m²</td><td class="num">${ping(u.gfa)}</td><td class="u">坪</td><td colspan="7"></td></tr>`).join("");
  const sameBc = g.every(x => x.bc === (g[0] || {}).bc);
  const m = g.length;
  let intRows;
  if (sameBc && m) {
    intRows = `
    <tr><td class="lab" rowspan="${m + 1}">法定使<br>用強度</td><td class="lab2"></td><td class="lab3">建蔽率</td><td class="num">${g[0].bc}</td><td class="u">%</td>
      <td class="lab3" colspan="2" rowspan="${m + 1}">最大基<br>準強度</td><td class="lab3">建築面積</td><td colspan="2"></td><td class="num">${fmt(F.maxBldg)}</td><td class="u">m²</td><td class="num">${ping(F.maxBldg)} 坪</td>
      <td class="src" rowspan="${m + 1}">${br(S(F, "intensitySrc"))}</td></tr>` +
    g.map((x, i) => `<tr><td class="lab2">${multi ? esc(x.label) : ""}</td>${i === 0 ? `<td class="lab3" rowspan="${m}">容積率</td>` : ""}<td class="num">${x.far}</td><td class="u">%</td>
      ${i === 0 ? `<td class="lab3" rowspan="${m}">容積面積</td>` : ""}<td class="num">${multi ? fmt(x.farArea) : ""}</td><td class="u">${multi ? "m²" : ""}</td>
      ${i === 0 ? `<td class="num" rowspan="${m}">${multi ? '<span class="gl">合計</span>' : ""}${fmt(F.maxFar)}</td><td class="u" rowspan="${m}">m²</td><td class="num" rowspan="${m}">${ping(F.maxFar)} 坪</td>` : ""}</tr>`).join("");
  } else {
    intRows = g.map((x, i) => `<tr>${i === 0 ? `<td class="lab" rowspan="${m + 1}">法定使<br>用強度</td>` : ""}<td class="lab2">${esc(x.label)}</td><td class="lab3">建蔽／容積</td><td class="num" colspan="2">${x.bc}% / ${x.far}%</td>
      <td class="lab3" colspan="2">最大基準強度</td><td class="lab3">建築／容積</td><td colspan="2" class="num">${fmt(x.bldgArea)}</td><td class="num" colspan="2">${fmt(x.farArea)}</td><td class="u">m²</td>${i === 0 ? `<td class="src" rowspan="${m + 1}">${br(S(F, "intensitySrc"))}</td>` : ""}</tr>`).join("") +
      `<tr><td class="lab2">合計</td><td colspan="5"></td><td class="lab3">建築／容積</td><td colspan="2" class="num">${fmt(F.maxBldg)}</td><td class="num" colspan="2">${fmt(F.maxFar)}</td><td class="u">m²</td></tr>`;
  }

  return `
  <section class="page">
    <table class="rep">
      <colgroup><col style="width:9.5%"><col style="width:7.5%"><col style="width:8.5%"><col style="width:8%"><col style="width:3.5%"><col style="width:7%"><col style="width:3.5%"><col style="width:8.5%"><col style="width:8.5%"><col style="width:3.5%"><col style="width:11%"><col style="width:3.5%"><col style="width:9.5%"><col style="width:8%"></colgroup>
      <tr><td colspan="14" class="title">法規調查表</td></tr>
      <tr>
        <td class="caseno-lab">案號</td><td class="lab" rowspan="2">案名</td>
        <td colspan="7" rowspan="2" class="tl">${cell(F, "title")}</td>
        <td class="lab client-lab" colspan="2" rowspan="2">依賴主</td><td colspan="2" rowspan="2" class="c">${cell(F, "client")}</td><td class="date-lab">日期</td>
      </tr>
      <tr><td class="c">${cell(F, "caseNo")}</td><td class="c nw">${cell(F, "date")}</td></tr>
      <tr><td class="lab" colspan="2">基地位置</td><td colspan="12">${cell(F, "location")}</td></tr>
      <tr><td class="lab" colspan="2">地段地號</td><td colspan="11">${cell(F, "landno")}</td><td class="c">${cell(F, "landCount")}</td></tr>
      ${lotRows}
      ${useRows}
      <tr><td colspan="14" class="bar blue">主要開發限制</td></tr>
      <tr><td class="lab" colspan="2">土地類別</td><td colspan="3" class="c">${esc(String(c.county || "").replace("臺中市", "台中市"))}</td><td colspan="3" class="c">${cell(F, "urbanText")}</td><td colspan="6">${cell(F, "landType")}</td></tr>
      ${intRows}
      <tr><td class="lab" colspan="2" rowspan="${T(F, "useDefs") ? 2 : 1}">土地及建築物容許<br>使用</td><td colspan="11">${cell(F, "useText")}</td>${src(F, "useText")}</tr>
      ${T(F, "useDefs") ? `<tr><td colspan="11">${cell(F, "useDefs")}</td>${src(F, "useDefs")}</tr>` : ""}
      <tr><td class="lab" colspan="2">最小開發規模</td><td colspan="11">${cell(F, "minScale")}</td>${src(F, "minScale")}</tr>
      <tr><td class="lab" colspan="2" rowspan="2">退縮</td><td class="lab3">前院</td><td colspan="6">${cell(F, "front")}</td><td class="lab3" colspan="2">後院</td><td colspan="2">${cell(F, "rear")}</td><td class="src" rowspan="2">${br(S(F, "front"))}</td></tr>
      <tr><td class="lab3">側院</td><td colspan="10">${cell(F, "side")}</td></tr>
      <tr><td class="lab" colspan="2">開放空間</td><td colspan="11">${cell(F, "openSpace")}</td>${src(F, "openSpace")}</tr>
      <tr><td class="lab" colspan="2">高度</td><td colspan="11">${cell(F, "height")}</td>${src(F, "height")}</tr>
      <tr><td class="lab" colspan="2">屋頂</td><td colspan="11">${cell(F, "roof")}</td>${src(F, "roof")}</tr>
      <tr><td class="lab" colspan="2">汽車出入口</td><td colspan="11">${cell(F, "carEntry")}</td>${src(F, "carEntry")}</tr>
      <tr><td class="lab" colspan="2" rowspan="4">停車空間</td><td class="lab3">汽車</td><td colspan="7">${cell(F, "car")}</td><td class="c">取</td><td class="num">${F.carN}</td><td class="u">部</td><td class="src" rowspan="4">${br(S(F, "parkingSrc"))}</td></tr>
      <tr><td class="lab3">機車</td><td colspan="7">${cell(F, "motor")}</td><td class="c">取</td><td class="num">${F.motorN}</td><td class="u">部</td></tr>
      <tr><td class="lab3">自行車</td><td colspan="7">${cell(F, "bike")}</td><td class="c">取</td><td class="num">${F.bikeN}</td><td class="u">部</td></tr>
      <tr><td class="lab3">離街裝卸場</td><td colspan="7">${cell(F, "loading")}</td><td class="c">取</td><td class="num">${F.loadingN}</td><td class="u">部</td></tr>
    </table>
    <div class="foot">Confidential</div>
  </section>`;
}

function signRows(F) {
  const sg = F.sign;
  if (!sg) return `<tr><td class="lab" colspan="2">招牌看板</td><td colspan="11"><div class="v verify">（當地招牌廣告設置規定待建檔）</div></td><td class="src">${br(S(F, "signSrc"))}</td></tr>`;
  const ol = items => `<ol>${items.map(t => `<li>${esc(t)}</li>`).join("")}</ol>`;
  const rows = [];
  let n = 0;
  sg.forEach(b => n += b.sub ? b.sub.length : 1);
  let first = true;
  for (const b of sg) {
    if (b.sub) b.sub.forEach((s, i) => {
      rows.push(`<tr>${first ? `<td class="lab" rowspan="${n}">招牌<br>看板</td>` : ""}${i === 0 ? `<td class="lab2" rowspan="${b.sub.length}">${br(b.type)}</td>` : ""}<td class="lab3">${br(s.name)}</td><td colspan="10" class="sign">${ol(s.items)}</td>${first ? `<td class="src" rowspan="${n}">${br(S(F, "signSrc"))}</td>` : ""}</tr>`);
      first = false;
    });
    else { rows.push(`<tr>${first ? `<td class="lab" rowspan="${n}">招牌<br>看板</td>` : ""}<td class="lab2" colspan="2">${br(b.type)}</td><td colspan="10" class="sign">${ol(b.items)}</td>${first ? `<td class="src" rowspan="${n}">${br(S(F, "signSrc"))}</td>` : ""}</tr>`); first = false; }
  }
  return rows.join("");
}

function page2(F) {
  return `
  <section class="page">
    <table class="rep">
      <colgroup><col style="width:6%"><col style="width:8%"><col style="width:10%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:6%"><col style="width:5%"><col style="width:10%"></colgroup>
      <tr><td colspan="14" class="bar blue">其他限制</td></tr>
      <tr><td class="lab" colspan="2">建築線指定</td><td colspan="11">${cell(F, "buildLine")}</td>${src(F, "buildLine")}</tr>
      <tr><td class="lab" colspan="2">綠化 / 透水</td><td colspan="11">${cell(F, "green", "hang")}</td>${src(F, "green")}</tr>
      <tr><td class="lab" colspan="2">雨水儲留槽</td><td colspan="11">${cell(F, "rain")}</td>${src(F, "rain")}</tr>
      <tr><td class="lab" colspan="2">圍牆</td><td colspan="11">${cell(F, "wall")}</td>${src(F, "wall")}</tr>
      ${signRows(F)}
    </table>
    <div class="foot">Confidential</div>
  </section>`;
}

function page3(F, c) {
  const env = [["env_limit", "禁限建"], ["env_geo", "地質敏感區/潛勢區"], ["env_fault", "活動斷層查詢"], ["env_slope", "山坡地"], ["env_flood", "淹水潛勢"], ["env_heritage", "古蹟/歷史建物/遺址等"], ["env_license", "執照存根查詢"]];
  const ok = F.result === "OK";
  const refs = F.refs || [];
  return `
  <section class="page">
    <table class="rep">
      <colgroup><col style="width:14%"><col style="width:10%"><col style="width:8%"><col style="width:58%"><col style="width:10%"></colgroup>
      <tr><td class="lab">開挖率</td><td colspan="3">${cell(F, "excavation")}</td>${src(F, "excavation")}</tr>
      ${env.map(([k, l]) => `<tr><td class="lab">${l}</td><td colspan="3">${cell(F, k)}</td>${src(F, k)}</tr>`).join("")}
      <tr><td colspan="5" class="bar orange">主要時程限制</td></tr>
      <tr><td class="lab" colspan="2">都市設計審議</td><td colspan="2">${cell(F, "urbanDesign", "ud")}</td>${src(F, "urbanDesign")}</tr>
      <tr><td colspan="5" class="bar orange">評估結果</td></tr>
      <tr><td colspan="2" class="result ${ok ? "ok" : "ng"}" data-k="result">${ok ? "OK" : "NG"}</td><td colspan="2">${cell(F, "conclusion", "hang")}</td><td></td></tr>
      <tr><td colspan="5" class="bar gray">相關參考</td></tr>
      ${refs.map((r, i) => `<tr>${i === 0 ? `<td class="lab" colspan="2" rowspan="${refs.length}">相關法令/添附資料</td>` : ""}<td class="c">${esc(r.date)}</td><td>${esc(r.name)}</td><td class="src">(${r.key})</td></tr>`).join("")}
      <tr><td class="lab" colspan="2">役所窗口</td><td colspan="2">${cell(F, "office")}</td><td></td></tr>
    </table>
    <div class="author">調查製作：${esc(c.author || "")}</div>
    <div class="foot">Confidential</div>
  </section>`;
}

export function renderReport(F, c) {
  if (!F.office) F.office = { text: (c.overrides || {}).office || "-" };
  return page1(F, c) + page2(F) + page3(F, c);
}
