// data/univ/*.json -> data/univ-data.js (window.UNIV_DATA)
// 실행: node tools/build-data.mjs
// - 수험생 후기(수만휘)는 질문을 싣지 않고 data/revlinks.json 의 원글 주소만 붙인다(2026-12-05).
// - 마산제일여고 2028 찾아보기 자료는 첫 화면 링크만 쓴다(복제·2차 가공 금지).
// - data/edu/<id>.json: 재사용이 허락된(공공누리 1·2유형 등) 교육청 후기 자료가 생기면 여기에 둔다.
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "..");
const dir = path.join(root, "data", "univ");
const readJ = (p) => JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
const REV = fs.existsSync(path.join(root, "data", "revlinks.json")) ? readJ(path.join(root, "data", "revlinks.json")) : {};
const S = (v, max = 4000) => (typeof v === "string" ? v : v == null ? "" : String(v)).slice(0, max);
const N = (v) => (Number.isFinite(+v) && v !== "" && v !== null ? +v : null);
const URLOK = (u) => (/^https?:\/\//i.test(S(u)) ? S(u, 1000) : "");
const list = [];
const problems = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
  let u;
  try { u = readJ(path.join(dir, f)); } catch (e) { problems.push(`${f}: JSON 오류 ${e.message}`); continue; }
  if (!u.id || !u.name) { problems.push(`${f}: id/name 없음`); continue; }
  if (!/^[a-z0-9-]+$/.test(u.id)) { problems.push(`${f}: id 형식 오류`); continue; }
  u.interviews = (Array.isArray(u.interviews) ? u.interviews : []).map((iv) => Object.assign({}, iv, { time_min: N(iv.time_min), prep_min: N(iv.prep_min), interviewers: N(iv.interviewers), basis_year: N(iv.basis_year), source: URLOK(iv.source) }));
  // 문항 엄격 검사: 형식이 틀리면 묶지 않고 실패
  (Array.isArray(u.questions) ? u.questions : []).forEach((q, i) => {
    const at = `${f} questions[${i}]`;
    if (!q || typeof q.q !== "string" || !q.q.trim() || q.q.length > 1500) problems.push(`${at}: q 없음/형식 오류`);
    if (q && q.year != null && q.year !== "" && !(Number.isInteger(+q.year) && +q.year >= 2000 && +q.year <= 2030)) problems.push(`${at}: year 범위 오류 ${q.year}`);
    if (q && q.kind != null && q.kind !== "기출" && q.kind !== "예시") problems.push(`${at}: kind 오류 ${q.kind}`);
    if (q && q.follow != null && !(Array.isArray(q.follow) && q.follow.every((x) => typeof x === "string"))) problems.push(`${at}: follow 형식 오류`);
    if (q && q.source && !URLOK(q.source)) problems.push(`${at}: source 주소 오류`);
  });
  u.questions = (Array.isArray(u.questions) ? u.questions : []).filter((q) => q && typeof q.q === "string" && q.q.trim()).map((q) => Object.assign({}, q, { year: N(q.year), source: URLOK(q.source), follow: Array.isArray(q.follow) ? q.follow.filter((x) => typeof x === "string") : [] }));
  u.sources = (Array.isArray(u.sources) ? u.sources : []).map((x) => ({ title: S(x && x.title, 300), url: URLOK(x && x.url), year: N(x && x.year) }));
  u.tips = Array.isArray(u.tips) ? u.tips : [];
  u.gaps = Array.isArray(u.gaps) ? u.gaps.join(" / ") : S(u.gaps);
  if (typeof u.lat === "string") u.lat = parseFloat(u.lat);
  if (typeof u.lng === "string") u.lng = parseFloat(u.lng);
  delete u.p28; delete u.reviews;
  u.revLinks = (REV[u.id] || []).filter((r) => { try { const x = new URL(r.url); return x.protocol === "https:" && x.hostname === "cafe.naver.com"; } catch (e) { return false; } }).map((r) => ({ year: N(r.year), unit: S(r.unit, 30), track: S(r.track, 30), url: r.url }));
  const ep = path.join(root, "data", "edu", u.id + ".json");
  if (fs.existsSync(ep)) { const e = readJ(ep); u.edu = (e.items || []).filter((r) => r && r.q).map((r) => ({ year: N(r.year), unit: S(r.unit, 40), track: S(r.track, 60), q: S(r.q, 600), edu_src: S(e.source, 120) + (e.license ? " · " + S(e.license, 40) : ""), source: URLOK(e.url) })); }
  list.push(u);
}
if (problems.length) { console.log("문제(묶지 않음):\n" + problems.join("\n")); process.exit(1); }
const date = new Date().toISOString().slice(0, 10);
fs.writeFileSync(path.join(root, "data", "univ-data.js"), `window.UNIV_DATA_DATE=${JSON.stringify(date)};\nwindow.UNIV_DATA=${JSON.stringify(list)};\n`, "utf8");
const qn = list.reduce((n, u) => n + u.questions.length, 0);
const ln = list.reduce((n, u) => n + u.revLinks.length, 0);
console.log(`대학 ${list.length}곳, 공개 문항 ${qn}개, 후기 원글 주소 ${ln}건 -> data/univ-data.js (${(fs.statSync(path.join(root, "data", "univ-data.js")).size / 1024).toFixed(0)} KB)`);
if (problems.length) { console.log("문제:\n" + problems.join("\n")); process.exit(1); }
