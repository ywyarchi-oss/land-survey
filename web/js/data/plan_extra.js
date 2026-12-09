// 土管範本以外、報告需要的欄位（容許使用、最小開發規模、側院、高度、屋頂、開放空間、汽車出入口、開挖率、圍牆、綠化）
// match：計畫區名稱包含其中任一字串即適用；all：全部分區；byKind：依分區種類（住宅／商業…）；byZone：依分區名稱
// verify：true 表示數值依範本報告推得，尚未逐案核對土管原文 → 畫面標示「待核對」
//
// 欄位：
//   useText：容許使用說明（報告原文）
//   useLimit：限制的用途代號（見 uses.js 的 LIMIT_TAGS），例如 ["工業","大型商店","飲食店"]
//   minScale：{ area: m², width: m, text }
//   sideYard：側院 m（0 = 無規定）
//   openSpace / height / roof / carEntry / excavation / wall / green：報告文字
export const PLAN_EXTRA = [
  {
    county: "臺中市",
    match: ["整體開發地區單元", "整體開發單元"],
    src: "依範本報告（福順段 191、192，2024/5/9）整理；各單元細節待核對土管原文",
    verify: true,
    byKind: {
      "住宅": {
        useText: "除限制工業使用、大型商店、飲食店外，其餘依都市計畫法臺中市施行自治條例住宅區相關規定管制。",
        useLimit: ["工業", "大型商店", "飲食店"],
        minScale: { area: 140, width: 7, text: "基地面積≥140㎡，面寬≥7M。" },
        height: "最高高度比：1.5。\n(建築物各部分高度與自各該部分起量至臨接道路對側道路境界線之最小水平距離之比)",
        roof: "建築物高度在15 M或4層樓以下者，原則上應設置斜屋頂，其斜屋頂面積不得小於建築水平投影面積的1/2。",
        sideYard: 0
      }
    },
    byZone: {
      "第1-B種住宅區": { sideYard: 1.5 }
    }
  }
];
