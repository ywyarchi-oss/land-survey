// 範例案例（載入範例按鈕、自動測試共用）
// 驗收案例：台中市西屯區福順段 191、192（範本報告，2024/5/9）
export const XITUN = {
  id: "sample-xitun", caseNo: "86上", client: "倍利開發", date: "2024/5/9", author: "李盈臻",
  county: "臺中市", town: "西屯區", section: "福順段",
  lots: [
    { landno: "191", area: 166.27, urban: true, plan: "台中市都市計畫（整體開發地區單元二）細部計畫", zone: "第1-B種住宅區", bc: 50, far: 120 },
    { landno: "192", area: 652.35, urban: true, plan: "台中市都市計畫（整體開發地區單元一）細部計畫", zone: "第二之A種住宅區", bc: 50, far: 220 }
  ],
  areaNote: "待土地分割",
  roads: [{ name: "安和路", width: 25, role: "面前道路" }, { name: "福安東路", width: 10, role: "側面道路" }],
  uses: [{ label: "Starbucks", purpose: "店鋪", group: "G-3", floors: 1, bldg: 264.46, gfa: 264.46, totalFloor: 280.84 }],
  ap: 0,
  env: {
    limit: { pick: { road: "no", air: "near", hsr: "no", coast: "ask" }, airport: "台中機場" },
    geo: { pick: { geo: "water", liq: "low" } },
    fault: { faults: [{ name: "大甲活動斷層", cls: "第一類", km: 8 }, { name: "車籠埔斷層", cls: "第一類", km: 10 }] },
    slope: { pick: { v: "no" } }, flood: { pick: { v: "no" } }, heritage: { pick: { v: "near" } }, license: { pick: { v: "no" } }
  },
  overrides: {}
};
