// 土地登記謄本（電子謄本 PDF）讀取：抽出文字後依固定欄位名稱解析
// 支援第一類、第二類謄本；一份 PDF 可含多筆地號、一筆地號可跨多頁
// 謄本只在瀏覽器裡讀取，不會上傳

// 從 PDF 取出每頁文字（依位置重組成一行一行）
export async function pdfLines(pdfjs, bytes, opt = {}) {
  const doc = await pdfjs.getDocument({ data: bytes, verbosity: 0, cMapUrl: opt.cMapUrl, cMapPacked: true, standardFontDataUrl: opt.standardFontDataUrl }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    const rows = [];
    for (const it of tc.items) {
      if (!it.str) continue;
      const x = it.transform[4], y = it.transform[5];
      let r = rows.find(r => Math.abs(r.y - y) < 3);
      if (!r) rows.push(r = { y, parts: [] });
      r.parts.push({ x, s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    pages.push(rows.map(r => r.parts.sort((a, b) => a.x - b.x).map(p => p.s).join("")).join("\n"));
  }
  return pages;
}

// 全形數字、標點轉半形
const half = s => String(s || "").replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/－/g, "-").replace(/，/g, ",");
const blank = s => { const t = String(s || "").trim(); return /^（?空白）?$|^\(空白\)$/.test(t) ? "" : t; };
const num = s => { const t = half(s).replace(/[*,\s]/g, ""); return t === "" || isNaN(+t) ? null : +t; };
// 0100-0002 → 100-2；0100-0000 → 100
export const landnoOf = (m, c) => `${+m}${+c ? "-" + +c : ""}`;

// 解析謄本文字（多頁）→ 每筆地號一筆資料
export function parseTranscript(pages) {
  const lots = new Map();
  for (const raw of pages) {
    const t = half(raw);
    const h = t.match(/土地登記(第[一二]類)謄本[（(](.*?)[）)]\s*\n?\s*(\S+?)\s*(\d{4})-(\d{4})\s*地號/);
    if (!h) continue;
    const key = `${h[3]}|${h[4]}-${h[5]}`;
    const cur = lots.get(key) || { kind: h[1], scope: h[2], text: "" };
    cur.text += "\n" + t;
    cur.townSec = h[3]; cur.m = h[4]; cur.c = h[5];
    lots.set(key, cur);
  }
  return [...lots.values()].map(parseLot);
}

function section(t, name, next) {
  const i = t.indexOf(name);
  if (i < 0) return "";
  const rest = t.slice(i + name.length);
  const ends = next.map(n => rest.indexOf(n)).filter(x => x >= 0);
  return ends.length ? rest.slice(0, Math.min(...ends)) : rest;
}

function parseLot(L) {
  const t = L.text.replace(/\r/g, "");
  // 鄉鎮市區＋地段（例：西屯區福順段、彰化市中山段、埤頭鄉稻香段）
  const ts = L.townSec.match(/^(.+?[區鄉鎮市])(.+)$/) || [null, "", L.townSec];
  const county = (t.match(/資料管轄機關[：:]\s*(\S{2}[縣市])/) || [])[1] || "";
  const mark = section(t, "土地標示部", ["土地所有權部", "土地他項權利部", "本謄本列印完畢"]);
  const own = section(t, "土地所有權部", ["土地他項權利部", "本謄本列印完畢"]);
  const oth = section(t, "土地他項權利部", ["本謄本列印完畢"]);
  const g = (re, s = mark) => { const m = s.match(re); return m ? m[1].trim() : ""; };
  const valueDate = mark.match(/民國\s*(\d+)\s*年\s*(\d+)\s*月\s*公告土地現值/);
  const lot = {
    kind: L.kind, county, town: ts[1], section: ts[2],
    landno: landnoOf(L.m, L.c),
    area: num(g(/面\s*積[：:]\s*\**\s*([\d,.]+)\s*平方公尺/)),
    regDate: g(/登記日期[：:]\s*(民國\s*\d+年\d+月\d+日)/),
    regReason: g(/登記原因[：:]\s*(\S+)/),
    district: blank(g(/使用分區[：:]\s*(.*?)\s+使用地類別/)),
    landUse: blank(g(/使用地類別[：:]\s*(.*)/)),
    value: num(g(/公告土地現值[：:]\s*\**\s*([\d,]+)\s*元/)),
    valueDate: valueDate ? `${+valueDate[1]}年${+valueDate[2]}月` : "",
    building: blank(g(/地上建物建號[：:]\s*(.*)/)),
    note: blank(g(/其他登記事項[：:]\s*([\s\S]*?)$/).replace(/\s*\n\s*/g, "").replace(/\*+$/, "")),
    owners: [], rights: []
  };
  // 重測前地號
  const pre = lot.note.match(/重測前[：:]\s*(\S+?地號)/); if (pre) lot.before = pre[1];
  // 所有權人（每筆以「（0001）登記次序」開頭）
  for (const b of own.split(/[（(]\d{4}[）)]\s*登記次序/).slice(1)) {
    const gb = re => { const m = b.match(re); return m ? m[1].trim() : ""; };
    lot.owners.push({
      name: gb(/所有權人[：:]\s*(\S+)/),
      share: gb(/權利範圍[：:]\s*[^*\n]*?\**\s*([\d]+分之[\d]+)/) || gb(/權利範圍[：:]\s*(\S+)/),
      date: gb(/登記日期[：:]\s*(民國\s*\d+年\d+月\d+日)/),
      reason: gb(/登記原因[：:]\s*(\S+)/),
      declared: num(gb(/當期申報地價[：:]\s*\d+年\d+月\s*\**\s*([\d,.]+)\s*元/))
    });
  }
  // 他項權利（抵押權、地上權…）
  for (const b of oth.split(/[（(]\d{4}[）)]\s*登記次序/).slice(1)) {
    const gb = re => { const m = b.match(re); return m ? m[1].trim() : ""; };
    lot.rights.push({
      type: gb(/權利種類[：:]\s*(\S+)/),
      holder: gb(/權利人[：:]\s*(\S+)/),
      amount: gb(/擔保債權總金額[：:]\s*([^\n]+)/).replace(/\*/g, ""),
      date: gb(/登記日期[：:]\s*(民國\s*\d+年\d+月\d+日)/)
    });
  }
  return lot;
}

// 給畫面用的一行摘要
export function transcriptSummary(x) {
  const parts = [];
  if (x.area != null) parts.push(`面積 ${x.area.toLocaleString("en-US", { minimumFractionDigits: 2 })} m²`);
  if (x.district || x.landUse) parts.push(`${x.district}${x.landUse ? "・" + x.landUse : ""}`);
  if (x.value) parts.push(`${x.valueDate}公告現值 ${x.value.toLocaleString("en-US")} 元/m²`);
  if (x.owners.length) parts.push(`所有權人 ${x.owners.map(o => `${o.name}（${o.share}）`).join("、")}`);
  parts.push(x.rights.length ? `他項權利 ${x.rights.length} 筆：${x.rights.map(r => r.type).join("、")}` : "無他項權利");
  if (x.before) parts.push(`重測前 ${x.before}`);
  return parts.join("；");
}
