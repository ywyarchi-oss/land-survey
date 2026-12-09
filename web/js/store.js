// 案件存在瀏覽器（沒有帳號；換裝置看不到，請用「匯出」備份）
const K_INDEX = "lsv.cases", K_CASE = id => "lsv.case." + id, K_SET = "lsv.settings";
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { } }
};

export const newCase = () => ({
  id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
  caseNo: "", title: "", client: "", date: new Date().toLocaleDateString("zh-TW", { year: "numeric", month: "numeric", day: "numeric" }).replace(/-/g, "/"),
  author: ls.get(K_SET, {}).author || "",
  county: "臺中市", town: "", section: "",
  lots: [{ landno: "", area: "", urban: true, plan: "", zone: "", bc: "", far: "", landUse: "", district: "" }],
  areaNote: "", dev: false,
  front: { name: "", width: "" }, side: { name: "", width: "" },
  uses: [{ label: "", purpose: "", group: "", floors: "", bldg: "", gfa: "", totalFloor: "" }],
  ap: 0, env: {}, overrides: {}
});

export const store = {
  settings() { return ls.get(K_SET, {}); },
  saveSettings(s) { return ls.set(K_SET, s); },
  list() { return ls.get(K_INDEX, []).sort((a, b) => (b.updated || "").localeCompare(a.updated || "")); },
  get(id) { return ls.get(K_CASE(id), null); },
  save(c) {
    c.updated = new Date().toISOString();
    const ok = ls.set(K_CASE(c.id), c);
    const idx = ls.get(K_INDEX, []).filter(x => x.id !== c.id);
    idx.push({ id: c.id, caseNo: c.caseNo, name: c.title || [c.town, c.section, (c.lots || []).map(l => l.landno).filter(Boolean).join("、")].filter(Boolean).join(" "), updated: c.updated });
    ls.set(K_INDEX, idx);
    if (c.author) { const s = ls.get(K_SET, {}); s.author = c.author; ls.set(K_SET, s); }
    return ok;
  },
  remove(id) { ls.del(K_CASE(id)); ls.set(K_INDEX, ls.get(K_INDEX, []).filter(x => x.id !== id)); },
  exportAll() { return { app: "land-survey", exported: new Date().toISOString(), cases: this.list().map(x => this.get(x.id)).filter(Boolean) }; },
  importAll(data) {
    let n = 0;
    for (const c of data.cases || (data.id ? [data] : [])) if (c && c.id) { this.save(c); n++; }
    return n;
  }
};
