// 用 Chrome 把西屯驗收案例的報告輸出成 PDF 與截圖（開發時比對範本用）
import { compute } from "../web/js/engine.js";
import { renderReport } from "../web/js/report.js";
import { XITUN } from "../web/js/sample.js";
import { readFileSync, writeFileSync } from "node:fs";
const css = readFileSync(new URL("../web/css/report.css", import.meta.url), "utf8");
const F = compute(XITUN);
const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>${css} body{margin:0;background:#888}</style></head><body><div class="report">${renderReport(F, XITUN)}</div></body></html>`;
const out = process.argv[2] || "/tmp/out";
writeFileSync(out + ".html", html);
// 需要 playwright：PLAYWRIGHT=<playwright 路徑> CHROME=<chrome 路徑> node tests/render-sample.mjs /tmp/out
const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const p = await b.newPage({ viewport: { width: 820, height: 1160 } });
await p.setContent(html);
await p.pdf({ path: out + ".pdf", format: "A4", printBackground: true, preferCSSPageSize: true });
const pages = await p.$$(".page");
for (let i = 0; i < pages.length; i++) await pages[i].screenshot({ path: `${out}-p${i + 1}.png` });
// 檢查是否有頁面內容溢出
const over = await p.$$eval(".page", ps => ps.map(pg => { const t = pg.querySelector("table"); return Math.round(t.getBoundingClientRect().bottom - pg.getBoundingClientRect().top); }));
console.log("table bottom px per page (page height ≈ 1123):", over);
await b.close();
