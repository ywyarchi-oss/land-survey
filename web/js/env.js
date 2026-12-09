// 環境、災害、禁限建查詢（報告第 3 頁）
// 每項有快速選項（產生範本格式的文字與結論），也可自由輸入。
// 自動判斷：目前做到「航空」（依基地與機場距離）；其他項目先提供查詢網站連結＋快速選項，
// 開放圖資自動判斷在部署後接上（見 docs/維護說明.md「環境查詢」）。
// case.env[id] = { pick: 選項代號 | {子項: 選項代號}, text: 自由輸入（優先）, extra: {欄位} , auto: 系統判斷說明 }

export const AIRPORTS = [
  { name: "台中機場", lat: 24.2647, lon: 120.6208, km: 15 }
];

export const ENV_ITEMS = [
  {
    id: "limit", label: "禁限建", refs: ["hsr"],
    subs: [
      { id: "road", label: "公路與省道", opts: { no: "本案非位於禁限建範圍。", ask: "需發文確認。", yes: "本案位於禁限建範圍。" } },
      { id: "air", label: "航空", opts: { no: "本案非位於禁限建範圍。", near: "附近有{airport}，需發文確認。", yes: "本案位於航空禁限建範圍。" } },
      { id: "hsr", label: "高鐵", opts: { no: "本案非位於禁限建範圍。", yes: "本案位於高鐵禁限建範圍，需依鐵路兩側限建辦法辦理。" } },
      { id: "coast", label: "海岸、山區、軍事", opts: { ask: "需發文確認。", no: "本案非位於禁限建範圍。" } }
    ],
    lines: [["road", "air"], ["hsr", "coast"]]
  },
  {
    id: "geo", label: "地質敏感區/潛勢區", refs: ["geo", "liq"],
    subs: [
      { id: "geo", label: "地質敏感區", opts: {
        no: "非位於地質敏感區。",
        water: "位於地下水補注地質敏感區，須辦理建築基地地質調查及地質安全評估審查。",
        fault: "位於活動斷層地質敏感區，須辦理建築基地地質調查及地質安全評估審查。",
        slide: "位於山崩與地滑地質敏感區，須辦理建築基地地質調查及地質安全評估審查。"
      }, red: ["water", "fault", "slide"] },
      { id: "liq", label: "土壤液化潛勢", opts: { none: "非位於土壤液化潛勢區。", low: "位於低度土壤液化潛勢區。", mid: "位於中度土壤液化潛勢區。", high: "位於高度土壤液化潛勢區。" }, red: ["high"] }
    ]
  },
  { id: "fault", label: "活動斷層查詢", refs: ["fault"], faults: true },
  {
    id: "slope", label: "山坡地", refs: ["slope"],
    subs: [{ id: "v", opts: { no: "非山坡地範圍/非水土保持範圍。", yes: "位於山坡地範圍，需依水土保持法辦理。" }, red: ["yes"] }]
  },
  {
    id: "flood", label: "淹水潛勢", refs: ["flood"],
    subs: [{ id: "v", opts: { no: "本案無淹水風險。", yes: "本案位於淹水潛勢範圍。" }, red: ["yes"] }]
  },
  {
    id: "heritage", label: "古蹟/歷史建物/遺址等", refs: ["heritage"],
    subs: [{ id: "v", opts: { no: "本案周邊無古蹟、歷史建築及考古遺址。", near: "鄰近{kind}{detail}，需發文確認是否需對應。", in: "位於文化資產範圍內，需依文化資產保存法辦理。" }, red: ["near", "in"] }]
  },
  { id: "license", label: "執照存根查詢", refs: ["license"], subs: [{ id: "v", opts: { no: "無", yes: "有既有執照存根（請填寫）" } }] }
];

// 各選項對應的結論（評估結果條列）與是否判 NG
const CONCL = {
  "geo.geo.water": "本案位於地下水補注區，需地質調查審查。",
  "geo.geo.fault": "本案位於活動斷層地質敏感區，需地質調查審查。",
  "geo.geo.slide": "本案位於山崩與地滑地質敏感區，需地質調查審查。",
  "slope.v.yes": "本案位於山坡地範圍，需辦理水土保持。",
  "flood.v.yes": "本案位於淹水潛勢範圍，建議提高地面層高程。",
  "heritage.v.near": "鄰近{kind}，需發文確認是否需對應。",
  "heritage.v.in": "本案位於文化資產範圍內，需依文化資產保存法辦理。"
};
const NG = {
  "limit.road.yes": "位於公路禁限建範圍",
  "limit.air.yes": "位於航空禁限建範圍",
  "limit.hsr.yes": "位於高鐵禁限建範圍"
};

export const UNKNOWN = "（待查詢）";

// 選項文字（代入機場名稱、文化資產種類與明細）
export const optText = (t, v = {}) => String(t)
  .replace("{airport}", v.airport || "機場")
  .replace("{kind}", v.nearKind || "考古遺址")
  .replace("{detail}", v.detail ? `（${v.detail}）` : "");

// 依使用者選擇產生報告文字
export function envText(item, v = {}) {
  const out = { text: "", concl: "", ng: "", red: false, unknown: false };
  out.byGeo = !!v.byGeo;
  if (v.text) { out.text = v.text; out.red = !!v.red; out.concl = v.concl || ""; return out; }
  const pick = v.pick || {};
  if (item.faults) {
    const fs = (v.faults || []).filter(f => f.name);
    if (!fs.length) { out.text = UNKNOWN; out.unknown = true; return out; }
    out.text = "本案" + fs.map(f => `距離${f.name}${f.cls ? `(${f.cls})` : ""}約${f.km}km`).join("，") + "。";
    return out;
  }
  if (item.id === "limit") {
    const seg = s => {
      const k = pick[s.id];
      if (!k) { out.unknown = true; return `${s.label}：${UNKNOWN}`; }
      if (NG[`limit.${s.id}.${k}`]) out.ng = out.ng ? out.ng + "、" + NG[`limit.${s.id}.${k}`] : NG[`limit.${s.id}.${k}`];
      return `${s.label}：${optText(s.opts[k], v)}`;
    };
    out.text = item.lines.map(l => l.map(id => seg(item.subs.find(s => s.id === id))).join("　/　")).join("\n");
    const ask = item.subs.filter(s => pick[s.id] === "ask" || pick[s.id] === "near").map(s => s.label === "海岸、山區、軍事" ? "海岸、山區、軍事" : s.label);
    if (ask.length) out.concl = `${ask.join("、")}禁限建範圍需發文確認。`;
    return out;
  }
  const lines = [], concl = [];
  for (const s of item.subs) {
    const k = pick[s.id];
    if (!k) { out.unknown = true; lines.push(UNKNOWN); continue; }
    lines.push(optText(s.opts[k], v));
    if ((s.red || []).includes(k)) out.red = true;
    const c = CONCL[`${item.id}.${s.id}.${k}`]; if (c) concl.push(c.replace("{kind}", v.nearKind || "考古遺址"));
  }
  out.text = lines.join("\n");
  out.concl = concl.join("");
  if (item.id === "license" && pick.v === "yes" && v.note) out.text = v.note;
  return out;
}

// 自動判斷：航空（依基地中心點與機場距離）
export function distKm(a, b) {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export function autoEnv(center, env = {}) {
  if (!center) return env;
  const e = JSON.parse(JSON.stringify(env));
  e.limit = e.limit || {}; e.limit.pick = e.limit.pick || {};
  if (!e.limit.pick.air) {
    const near = AIRPORTS.map(a => ({ a, d: distKm(center, a) })).sort((x, y) => x.d - y.d)[0];
    if (near && near.d <= near.a.km) { e.limit.pick.air = "near"; e.limit.airport = near.a.name; }
    else e.limit.pick.air = "no";
    e.limit.auto = `航空：依基地與${near.a.name}距離約 ${near.d.toFixed(1)} km 自動判斷`;
  }
  return e;
}
