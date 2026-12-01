// 수만휘 면접 후기에서 뽑은 질문(작업 폴더의 out/*.json) -> data/hoogi/<univ_id>.json
// 실행: node tools/merge-hoogi.mjs <out 폴더 경로>
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "..");
const outDir = process.argv[2];
if (!outDir || !fs.existsSync(outDir)) { console.error("out 폴더를 주세요"); process.exit(1); }
const known = new Set(fs.readdirSync(path.join(root, "data", "univ")).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")));
const by = {};
let n = 0, skipped = 0;
const clean = (s, max) => String(s || "").replace(/\s+/g, " ").trim().slice(0, max);
const PII = /(\d{2,3}-\d{3,4}-\d{4}|[\w.+-]+@[\w-]+\.[\w.]+)/;
for (const f of fs.readdirSync(outDir).filter((x) => x.endsWith(".json")).sort()) {
  let arr;
  try { arr = JSON.parse(fs.readFileSync(path.join(outDir, f), "utf8").replace(/^\uFEFF/, "")); } catch (e) { console.log("JSON 오류:", f); continue; }
  for (const e of Array.isArray(arr) ? arr : []) {
    if (!e || !known.has(e.univ_id)) { skipped++; continue; }
    let year = +e.year; if (!(year >= 2020 && year <= 2028)) year = null;
    const url = /^\d+$/.test(String(e.article_id)) ? `https://cafe.naver.com/suhui/${e.article_id}` : "";
    for (const q0 of Array.isArray(e.questions) ? e.questions : []) {
      const q = clean(q0, 160);
      if (q.length < 6 || PII.test(q)) continue;
      (by[e.univ_id] = by[e.univ_id] || []).push({ year, unit: clean(e.unit, 60), track: clean(e.track, 60), format: clean(e.format, 20), q, url });
      n++;
    }
  }
}
const dir = path.join(root, "data", "hoogi");
fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
for (const id in by) {
  const seen = new Set();
  const items = by[id].filter((r) => { const k = r.q.replace(/\s/g, ""); if (seen.has(k)) return false; seen.add(k); return true; });
  fs.writeFileSync(path.join(dir, id + ".json"), JSON.stringify({ id, source: "수만휘 카페 '면접+논술 후기' 게시판(수험생 후기, 비공식)", items }, null, 0));
}
console.log(`대학 ${Object.keys(by).length}곳, 질문 ${n}개 (목록에 없는 대학 ${skipped}건 건너뜀)`);
