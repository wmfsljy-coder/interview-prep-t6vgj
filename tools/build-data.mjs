// data/univ/*.json -> data/univ-data.js (window.UNIV_DATA)
// 실행: node tools/build-data.mjs
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "..");
const dir = path.join(root, "data", "univ");
// 마산제일여고 2028 찾아보기 화면으로 바로 가는 키 (대학명_캠퍼스). 확인된 것만 따로 적고, 나머지는 '정식명_본교'
const P28_OVERRIDE = JSON.parse(fs.existsSync(path.join(root, "data", "p28keys.json")) ? fs.readFileSync(path.join(root, "data", "p28keys.json"), "utf8") : "{}");
const list = [];
const problems = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
  let u;
  try { u = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8").replace(/^\uFEFF/, "")); } catch (e) { problems.push(`${f}: JSON 오류 ${e.message}`); continue; }
  if (!u.id || !u.name) { problems.push(`${f}: id/name 없음`); continue; }
  u.interviews = Array.isArray(u.interviews) ? u.interviews : [];
  u.questions = (Array.isArray(u.questions) ? u.questions : []).filter((q) => q && q.q);
  u.tips = Array.isArray(u.tips) ? u.tips : [];
  u.sources = Array.isArray(u.sources) ? u.sources : [];
  if (typeof u.lat === "string") u.lat = parseFloat(u.lat);
  if (typeof u.lng === "string") u.lng = parseFloat(u.lng);
  u.p28 = P28_OVERRIDE[u.id] !== undefined ? P28_OVERRIDE[u.id] : `${u.name}_본교`;
  // 수만휘 면접 후기에서 뽑은 질문 (data/hoogi/<id>.json, 비공식)
  const hp = path.join(root, "data", "hoogi", u.id + ".json");
  if (fs.existsSync(hp)) {
    const h = JSON.parse(fs.readFileSync(hp, "utf8").replace(/^\uFEFF/, ""));
    const seen = new Set();
    u.reviews = (h.items || []).filter((r) => r && r.q && !seen.has(r.q) && seen.add(r.q)).sort((a, b) => (b.year || 0) - (a.year || 0)).slice(0, 150);
  }
  list.push(u);
}
const date = new Date().toISOString().slice(0, 10);
fs.writeFileSync(path.join(root, "data", "univ-data.js"), `window.UNIV_DATA_DATE=${JSON.stringify(date)};\nwindow.UNIV_DATA=${JSON.stringify(list)};\n`, "utf8");
const qn = list.reduce((n, u) => n + u.questions.length, 0);
console.log(`대학 ${list.length}곳, 기출 ${qn}개 -> data/univ-data.js (${(fs.statSync(path.join(root, "data", "univ-data.js")).size / 1024).toFixed(0)} KB)`);
if (problems.length) console.log("문제:\n" + problems.join("\n"));
