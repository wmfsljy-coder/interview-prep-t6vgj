/* 면접 준비 도우미 - 서버 없는 정적 웹앱.
   학생 자료는 localStorage(이 브라우저)에만 저장. AI 호출은 브라우저에서 사용자가 넣은 키로 직접. */
"use strict";

// ---------- 기본 도구 ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function toast(msg, ms = 2600) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms); }
function openModal(html) { $("#modal-body").innerHTML = html; $("#modal").hidden = false; $("#modal").scrollTop = 0; }
function closeModal() { $("#modal").hidden = true; $("#modal-body").innerHTML = ""; }
// prompt() 대신 쓰는 입력 창
function askText(title, hint, def = "", type = "text") {
  return new Promise((res) => {
    openModal(`<h3>${esc(title)}</h3>${hint ? `<p class="hint">${esc(hint)}</p>` : ""}<input type="${type}" id="askIn" value="${esc(def)}" autocomplete="off"><div class="row" style="margin-top:12px"><button class="btn pri" id="askOk">확인</button><button class="btn" id="askNo">취소</button></div>`);
    const inp = $("#askIn"); inp.focus(); inp.select();
    const done = (v) => { closeModal(); res(v); };
    $("#askOk").onclick = () => done(inp.value);
    $("#askNo").onclick = () => done(null);
    inp.onkeydown = (e) => { if (e.key === "Enter") done(inp.value); };
  });
}
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal" || e.target.classList.contains("modal-x")) closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#modal").hidden) closeModal(); });

// ---------- 대학 자료 ----------
const ALL_REGIONS = ["서울", "경기", "인천", "부산", "울산", "경남", "대구", "경북", "광주", "전남", "전북", "대전", "세종", "충남", "충북", "강원", "제주"];
const NATIONAL = (u) => /국립|공립|법인|과학기술원|특수/.test(u.type || "");
const UNIVS = (window.UNIV_DATA || []).slice().sort((a, b) => REGION_ORDER(a.region) - REGION_ORDER(b.region) || a.name.localeCompare(b.name, "ko"));
function REGION_ORDER(r) { return ALL_REGIONS.indexOf(r) + 1 || 99; }
const UMAP = Object.fromEntries(UNIVS.map((u) => [u.id, u]));
const REGIONS = ALL_REGIONS.filter((r) => UNIVS.some((u) => u.region === r));
const P28 = "https://jhlmathchan.github.io/plan2028/";
const SPECIAL = /만학도|재외국민|외국인|특성화고|재직자|특기자|특수교육|북한이탈|탈북|농어촌|기회균형|고른기회|성인학습자|군사학|사회배려|기초생활|차상위|서해5도|장애인|국가보훈|평생학습|조기취업|계약학과/;
const isSpecial = (iv) => SPECIAL.test((iv.track || "") + " " + (iv.units || ""));
function p28link(u) { return u && u.p28 ? P28 + "#find/" + encodeURIComponent(u.p28) + "/sum" : P28; }
function kakaoMap(u) { return "https://map.kakao.com/?q=" + encodeURIComponent(u.name); }
const OLD_TYPES = /자기소개서|자소서|수상|독서활동|독서 활동|읽은 책|자율동아리|개인봉사/;
function isOldBasis(q) { return (q.year && q.year <= 2023 && OLD_TYPES.test((q.q || "") + (q.context || ""))); }

// ---------- 저장 (이 브라우저에만) ----------
const LS = "ip.v1", LS_AI = "ip.ai.v1";
// 학생 자료와 AI 키는 잠금 암호로 암호화(AES-GCM)해서만 저장. 같은 주소의 다른 페이지가 읽어도 알아볼 수 없음.
const LS_ENC = "ip.enc.v1";
try { localStorage.removeItem(LS); sessionStorage.removeItem(LS_AI); } catch (e) {} // 옛 평문 저장분 정리
let S = { students: [], custom: {}, active: null, tab: "univ" };
let CK = null; // { key: CryptoKey, salt } 잠금 해제 동안만 메모리에
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hasVault = () => !!localStorage.getItem(LS_ENC);
let persistQ = Promise.resolve();
function save() { if (!CK) return; persistQ = persistQ.then(persist).catch(() => toast("저장하지 못했습니다. 저장 공간이 부족할 수 있습니다.", 5000)); }
async function persist() {
  if (!CK) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new TextEncoder().encode(JSON.stringify({ v: 1, S, keys: AI.remember ? AI.keys : {} }));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, CK.key, body));
  localStorage.setItem(LS_ENC, JSON.stringify({ v: 1, it: KDF_IT, salt: b64(CK.salt), iv: b64(iv), ct: b64(ct) }));
}
async function unlockVault(pw) {
  const rec = JSON.parse(localStorage.getItem(LS_ENC));
  const salt = b64d(rec.salt); const key = await deriveKey(pw, salt, rec.it || KDF_IT);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(rec.iv) }, key, b64d(rec.ct)); // 암호가 틀리면 여기서 실패
  const d = JSON.parse(new TextDecoder().decode(pt));
  CK = { key, salt };
  S = Object.assign({ students: [], custom: {}, active: null, tab: "students" }, d.S || {});
  S.students.forEach((s) => delete s.raw);
  AI.keys = Object.assign({}, d.keys || {}, AI.keys);
}
async function createVault(pw) { const salt = crypto.getRandomValues(new Uint8Array(16)); CK = { key: await deriveKey(pw, salt, KDF_IT), salt }; S = { students: [], custom: {}, active: null, tab: "students" }; await persist(); }
function lockNow() { stopMock(); CK = null; S = { students: [], custom: {}, active: null, tab: "univ" }; AI.keys = {}; closeModal(); go("students"); }
let AI = loadAI();
function loadAI() {
  let a = null;
  try { a = JSON.parse(localStorage.getItem(LS_AI) || "null"); } catch (e) {}
  const o = Object.assign({ provider: "gemini", models: {}, remember: true, count: 10 }, a || {});
  o.keys = {}; // 키는 평문으로 두지 않음
  return o;
}
function saveAI() {
  const { provider, models, remember, count } = AI;
  localStorage.setItem(LS_AI, JSON.stringify({ provider, models, remember, count }));
  save();
}
const cur = () => S.students.find((s) => s.id === S.active) || null;
const SEC_KEYS = ["자율", "동아리", "진로", "봉사", "세특", "행특", "독서", "기타"];
const SEC_LABEL = { 자율: "자율(·자치)활동", 동아리: "동아리활동", 진로: "진로활동", 봉사: "봉사활동", 세특: "교과 세부능력 및 특기사항", 행특: "행동특성 및 종합의견", 독서: "독서활동(대입 미반영, 참고용)", 기타: "기타(분류 안 된 글)" };
function newStudent(alias) {
  return { id: uid(), alias, maskName: "", hope: "", memo: "", sections: Object.fromEntries(SEC_KEYS.map((k) => [k, ""])), apps: [], gen: {}, mock: [], created: Date.now() };
}

// ---------- 탭 ----------
const TABS = { students: viewStudents, questions: viewQuestions, mock: viewMock, univ: viewUniv, guide: viewGuide, settings: viewSettings };
const NEED_UNLOCK = new Set(["students", "questions", "mock", "settings"]);
function go(tab) {
  stopMock();
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  $("#lockBtn").hidden = !CK;
  if (NEED_UNLOCK.has(tab) && !CK) { viewLock(tab); window.scrollTo(0, 0); return; }
  if (CK) { S.tab = tab; save(); }
  TABS[tab](); window.scrollTo(0, 0);
}
function viewLock(nextTab) {
  const first = !hasVault();
  $("#view").innerHTML = `<div class="card" style="max-width:560px;margin:30px auto">
    <h2>${first ? "처음 사용: 잠금 암호 정하기" : "잠금 해제"}</h2>
    <p class="hint">${first ? "학생 자료(생기부, 메모, 문항)와 AI 키는 이 PC 브라우저에 <b>이 암호로 암호화</b>해서만 저장됩니다. 암호를 잊으면 자료를 되살릴 수 없습니다. 10자 이상의 문장형 암호를 권합니다." : "이 PC에 잠가 둔 학생 자료를 열려면 암호를 입력하세요."}</p>
    <label class="f">암호</label><input type="password" id="pw1" autocomplete="off">
    ${first ? `<label class="f">암호 다시 입력</label><input type="password" id="pw2" autocomplete="off">` : ""}
    <div class="row" style="margin-top:12px"><button class="btn pri" id="pwGo">${first ? "시작" : "열기"}</button><span id="pwMsg" class="hint"></span></div>
    ${first ? "" : `<p class="hint" style="margin-top:16px">암호를 잊었으면 <button class="btn sm danger" id="pwReset">모든 자료 지우고 새로 시작</button></p>`}
    <p class="hint" style="margin-top:16px">④ 대학 정보와 ⑤ 도움 자료는 잠금 해제 없이 볼 수 있습니다.</p></div>`;
  const pw1 = $("#pw1"); pw1.focus();
  const run = async () => {
    const a = pw1.value; $("#pwMsg").textContent = "";
    try {
      if (first) { if (a.length < 10) return ($("#pwMsg").textContent = "10자 이상으로 정하세요."); if (a !== $("#pw2").value) return ($("#pwMsg").textContent = "두 암호가 다릅니다."); $("#pwMsg").innerHTML = '<span class="spin"></span>'; await createVault(a); }
      else { $("#pwMsg").innerHTML = '<span class="spin"></span>'; await unlockVault(a); }
      go(nextTab || "students");
    } catch (e) { $("#pwMsg").textContent = first ? "만들지 못했습니다." : "암호가 맞지 않습니다."; }
  };
  $("#pwGo").onclick = run; pw1.onkeydown = (e) => { if (e.key === "Enter" && first) $("#pw2").focus(); else if (e.key === "Enter") run(); };
  if (first) $("#pw2").onkeydown = (e) => { if (e.key === "Enter") run(); };
  const rs = $("#pwReset"); if (rs) rs.onclick = () => { if (confirm("이 PC에 잠가 둔 모든 학생 자료와 AI 키를 지울까요? 되돌릴 수 없습니다.")) { localStorage.removeItem(LS_ENC); viewLock(nextTab); } };
}
$$("#tabs button").forEach((b) => b.addEventListener("click", () => go(b.dataset.tab)));

// =====================================================================
// ① 학생·생기부
// =====================================================================
function studentListHTML() {
  if (!S.students.length) return `<div class="empty">아직 학생이 없습니다.<br>오른쪽 위 '학생 추가'를 누르세요.</div>`;
  return `<div class="list">${S.students.map((s) => `
    <div class="item ${s.id === S.active ? "on" : ""}" data-sid="${s.id}">
      <b>${esc(s.alias)}</b> ${s.hope ? `<small>· ${esc(s.hope)}</small>` : ""}<br>
      <small>지원 ${s.apps.length}곳 · 생기부 ${filledCount(s)}개 영역 · 문항 ${Object.values(s.gen).reduce((n, g) => n + (g.questions || []).length, 0)}개</small>
    </div>`).join("")}</div>`;
}
function filledCount(s) { return SEC_KEYS.filter((k) => (s.sections[k] || "").trim()).length; }
function bindStudentList(rerender) {
  $$("[data-sid]").forEach((el) => el.addEventListener("click", () => { S.active = el.dataset.sid; save(); rerender(); }));
}
function viewStudents() {
  const s = cur();
  $("#view").innerHTML = `
  <div class="cols">
    <div>
      <div class="card">
        <div class="row"><h3 class="grow" style="margin:0">학생</h3><button class="btn pri sm" id="addStu">+ 학생 추가</button></div>
        <p class="hint">실명 대신 별칭(예: 3-2 A)을 권합니다.</p>
        ${studentListHTML()}
      </div>
    </div>
    <div>${s ? studentDetailHTML(s) : `<div class="card empty">왼쪽에서 학생을 고르거나 새로 추가하세요.<br><br><b>처음이면</b> ⑤ 도움 자료 탭의 '지도 순서'를 먼저 보세요.</div>`}</div>
  </div>`;
  $("#addStu").onclick = async () => {
    const alias = await askText("학생 추가", "별칭을 입력하세요 (예: 3-2 A). 실명은 넣지 않는 것을 권합니다.");
    if (!alias || !alias.trim()) return;
    const st = newStudent(alias.trim()); S.students.unshift(st); S.active = st.id; save(); viewStudents();
  };
  bindStudentList(viewStudents);
  if (s) bindStudentDetail(s);
}
function studentDetailHTML(s) {
  return `
  <div class="card">
    <div class="row"><h2 class="grow" style="margin:0">${esc(s.alias)}</h2>
      <button class="btn sm" id="renStu">이름 바꾸기</button>
      <button class="btn sm danger" id="delStu">이 학생 지우기</button></div>
    <div class="secgrid" style="margin-top:8px">
      <div><label class="f">희망 진로·학과</label><input type="text" id="hope" value="${esc(s.hope)}" placeholder="예: 기계공학과, 간호학과"></div>
      <div><label class="f">가릴 실명 (선택, AI로 보내기 전 ○○○로 바꿈)</label><input type="text" id="maskName" value="${esc(s.maskName)}" placeholder="생기부에 이름이 있으면 입력"></div>
    </div>
  </div>
  <div class="card">
    <div class="row"><h3 class="grow" style="margin:0">지원 대학 (최대 6곳)</h3><button class="btn pri sm" id="addApp" ${s.apps.length >= 6 ? "disabled" : ""}>+ 대학 추가</button></div>
    ${s.apps.length ? `<table class="t" style="margin-top:8px"><tr><th>대학</th><th>전형</th><th>학과</th><th>면접 방식</th><th></th></tr>
      ${s.apps.map((a) => { const u = UMAP[a.univ]; const iv = appInterview(a); return `<tr><td><b>${esc(u ? u.name : a.univ)}</b></td><td>${esc(a.track || "-")}</td><td>${esc(a.unit || "-")}</td><td>${iv ? `<span class="pill">${esc(iv.format || "-")}</span>` : "-"}</td><td><button class="btn sm danger" data-delapp="${a.id}">빼기</button></td></tr>`; }).join("")}</table>`
      : `<p class="hint">아직 없습니다. 대학을 추가해야 ② 면접 문항을 만들 수 있습니다.</p>`}
  </div>
  <div class="card">
    <div class="row"><h3 class="grow" style="margin:0">생기부</h3>
      <label class="btn acc sm" style="cursor:pointer">PDF 불러오기<input type="file" id="pdfIn" accept="application/pdf" hidden></label>
      <button class="btn sm" id="pasteBtn">글 붙여넣기</button>
    </div>
    <p class="hint">나이스에서 출력한 학교생활기록부 PDF(글자가 선택되는 PDF)를 넣으면 영역별로 나눠 줍니다. 결과를 확인하고 틀린 곳은 직접 고치세요. PDF 내용은 이 브라우저 안에서만 읽습니다.</p>
    <div id="pdfStatus"></div>
    <div class="secgrid">
      ${SEC_KEYS.map((k) => `<div><label class="f">${SEC_LABEL[k]} <span class="hint" data-cnt="${k}">${(s.sections[k] || "").length}자</span></label><textarea data-sec="${k}" placeholder="${k === "세특" ? "과목명: 내용 형식으로 한 줄씩 (예: 물리학: ...)" : ""}">${esc(s.sections[k] || "")}</textarea></div>`).join("")}
    </div>
  </div>
  <div class="card">
    <h3>학생 메모 <span class="pill acc">중요</span></h3>
    <p class="hint">생기부에는 결과만 남습니다. 활동을 고른 계기, 어려웠던 점, 배운 점, 읽은 자료, 숫자 같은 구체적 내용을 학생이 직접 적게 하세요. 답변이 학생 자신의 말이 됩니다.</p>
    <textarea id="memo" style="min-height:130px" placeholder="예) 물리 탐구: 유튜브에서 본 자기부상열차가 궁금해서 시작. 처음엔 자석 배치를 잘못해서 실패, 선생님 조언으로 N-S 배열 바꿈...">${esc(s.memo)}</textarea>
  </div>`;
}
function bindStudentDetail(s) {
  $("#renStu").onclick = async () => { const v = await askText("이름 바꾸기", "", s.alias); if (v && v.trim()) { s.alias = v.trim(); save(); viewStudents(); } };
  $("#delStu").onclick = () => { if (confirm(`'${s.alias}' 학생 자료를 모두 지울까요? 되돌릴 수 없습니다.`)) { S.students = S.students.filter((x) => x.id !== s.id); S.active = S.students[0]?.id || null; save(); viewStudents(); } };
  $("#hope").onchange = (e) => { s.hope = e.target.value.trim(); save(); };
  $("#maskName").onchange = (e) => { s.maskName = e.target.value.trim(); save(); };
  const saveSoon = debounce(save, 500);
  $("#memo").oninput = (e) => { s.memo = e.target.value; saveSoon(); };
  $$("[data-sec]").forEach((ta) => { const k = ta.dataset.sec; const cnt = $(`[data-cnt="${k}"]`); ta.oninput = () => { s.sections[k] = ta.value; if (cnt) cnt.textContent = ta.value.length + "자"; saveSoon(); }; });
  $$("[data-delapp]").forEach((b) => (b.onclick = () => { s.apps = s.apps.filter((a) => a.id !== b.dataset.delapp); delete s.gen[b.dataset.delapp]; save(); viewStudents(); }));
  $("#addApp").onclick = () => openAppPicker(s);
  $("#pdfIn").onchange = (e) => { const f = e.target.files[0]; if (f) importPdf(s, f); };
  $("#pasteBtn").onclick = () => {
    openModal(`<h3>생기부 글 붙여넣기</h3><p class="hint">나이스 화면이나 PDF에서 복사한 글을 그대로 붙여 넣으면 영역별로 나눕니다. 기존 내용은 바뀝니다.</p>
      <textarea id="pasteTa" style="min-height:300px"></textarea><div class="row" style="margin-top:10px"><button class="btn pri" id="pasteGo">나누기</button></div>`);
    $("#pasteGo").onclick = () => { const t = $("#pasteTa").value; if (!t.trim()) return; applyParsed(s, t); closeModal(); };
  };
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// 지원 대학 고르기
function appInterview(a) { const u = UMAP[a.univ]; if (!u) return null; return (u.interviews || [])[a.trackIdx] || null; }
function openAppPicker(s) {
  const opts = REGIONS.map((r) => { const us = UNIVS.filter((u) => u.region === r); return us.length ? `<optgroup label="${r}">${us.map((u) => `<option value="${u.id}">${esc(u.name)}${(u.interviews || []).length ? "" : " (면접 전형 자료 없음)"}</option>`).join("")}</optgroup>` : ""; }).join("");
  openModal(`<h3>지원 대학 추가</h3>
    <label class="f">대학</label><select id="pkU"><option value="">대학을 고르세요</option>${opts}</select>
    <label class="f">면접 전형</label><select id="pkT"><option value="">먼저 대학을 고르세요</option></select>
    <div id="pkInfo" class="hint" style="margin-top:6px"></div>
    <label class="f">모집단위(학과)</label><input type="text" id="pkUnit" value="${esc(s.hope)}" placeholder="예: 기계공학부">
    <div class="row" style="margin-top:14px"><button class="btn pri" id="pkGo">추가</button></div>`);
  const fillT = () => {
    const u = UMAP[$("#pkU").value];
    const ivs = u ? u.interviews || [] : [];
    $("#pkT").innerHTML = u ? (ivs.length ? ivs.map((iv, i) => `<option value="${i}">${esc(iv.track)} · ${esc(iv.format || "")}${isSpecial(iv) ? " (지원 자격 제한)" : ""}</option>`).join("") : "") + `<option value="-1">기타/모름</option>` : `<option value="">먼저 대학을 고르세요</option>`;
    showInfo();
  };
  const showInfo = () => {
    const u = UMAP[$("#pkU").value]; const iv = u && u.interviews ? u.interviews[+$("#pkT").value] : null;
    $("#pkInfo").innerHTML = iv ? `${esc(iv.stage || "")}${iv.time_min ? ` · 면접 ${iv.time_min}분` : ""} ${iv.units ? `· 대상: ${esc(iv.units)}` : ""} <a href="${p28link(u)}" target="_blank" rel="noopener">2028 전형 보기 ↗</a>` : u ? `<a href="${p28link(u)}" target="_blank" rel="noopener">2028 전형 보기 ↗</a>` : "";
  };
  $("#pkU").onchange = fillT; $("#pkT").onchange = showInfo;
  $("#pkGo").onclick = () => {
    const u = UMAP[$("#pkU").value]; if (!u) return toast("대학을 고르세요");
    const ti = +$("#pkT").value; const iv = ti >= 0 ? (u.interviews || [])[ti] : null;
    s.apps.push({ id: uid(), univ: u.id, trackIdx: ti, track: iv ? iv.track : "기타", unit: $("#pkUnit").value.trim() });
    save(); closeModal(); viewStudents();
  };
}

// ---------- PDF 읽기 (pdf.js, 브라우저 안에서만) ----------
let pdfjsP = null;
function loadPdfJs() {
  if (!pdfjsP) pdfjsP = import("./vendor/pdf.min.mjs").then((m) => { m.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.mjs"; return m; });
  return pdfjsP;
}
async function pdfToText(file) {
  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: "vendor/cmaps/", cMapPacked: true, isEvalSupported: false }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    // y 좌표로 줄 묶기
    const lines = [];
    for (const it of tc.items) {
      if (!it.str) continue;
      const y = Math.round(it.transform[5]); const x = it.transform[4];
      let ln = lines.find((l) => Math.abs(l.y - y) <= 2);
      if (!ln) { ln = { y, parts: [] }; lines.push(ln); }
      ln.parts.push({ x, s: it.str });
    }
    lines.sort((a, b) => b.y - a.y);
    pages.push(lines.map((l) => l.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(" ").replace(/\s+/g, " ").trim()).filter(Boolean).join("\n"));
  }
  return { text: pages.join("\n"), pages: doc.numPages };
}
async function importPdf(s, file) {
  const st = $("#pdfStatus");
  st.innerHTML = `<div class="note blue"><span class="spin"></span> PDF를 읽는 중입니다 (이 브라우저 안에서만 처리)...</div>`;
  try {
    const { text, pages } = await pdfToText(file);
    if (text.replace(/\s/g, "").length < 200) { st.innerHTML = `<div class="note red">글자를 거의 읽지 못했습니다. 스캔한 이미지 PDF일 수 있습니다. 나이스에서 다시 PDF로 저장하거나 '글 붙여넣기'를 쓰세요.</div>`; return; }
    const n = applyParsed(s, text);
    $("#pdfStatus").innerHTML = `<div class="note">${pages}쪽을 읽어 ${n}개 영역으로 나눴습니다. 인적사항·출결·수상은 면접 문항에 쓰지 않아 뺐습니다. 아래에서 확인하고 틀린 곳을 고치세요.</div>`;
  } catch (e) {
    st.innerHTML = `<div class="note red">PDF를 읽지 못했습니다. 암호가 걸렸거나 손상된 파일일 수 있습니다. '글 붙여넣기'를 써 보세요.</div>`;
  }
}
function applyParsed(s, text) {
  const parsed = parseSaenggibu(text);
  s.sections = parsed.sections;
  if (!s.maskName && parsed.name) s.maskName = parsed.name;
  save();
  viewStudents();
  return filledCount(s);
}

// 생기부 글을 영역별로 나누기 (나이스 출력 양식 기준, 학년별로 반복되는 머리글도 처리)
const HEADS = [
  ["인적", /인\s*적\s*[·ㆍ・.]?\s*학\s*적\s*사\s*항/],
  ["출결", /출\s*결\s*상\s*황/],
  ["수상", /수\s*상\s*경\s*력/],
  ["자격", /자격증\s*및\s*인증\s*취득\s*상황/],
  ["창체", /창\s*의\s*적\s*체\s*험\s*활\s*동\s*상\s*황/],
  ["교과", /교\s*과\s*학\s*습\s*발\s*달\s*상\s*황/],
  ["독서", /독\s*서\s*활\s*동\s*상\s*황/],
  ["행특", /행\s*동\s*특\s*성\s*및\s*종\s*합\s*의\s*견/],
];
function parseSaenggibu(raw) {
  let text = raw.replace(/\r/g, "").replace(/[ \t]+/g, " ");
  // 쪽 머리·꼬리 줄 제거
  text = text.split("\n").filter((l) => !/^\s*\d+\s*\/\s*\d+\s*$/.test(l) && !/^(반|번호|담임성명)\s/.test(l) && !/본\s*증명서는|출력일|발급번호|위조.*확인|정부24|문서확인번호/.test(l)).join("\n");
  let name = "";
  const nm = text.match(/성\s*명\s*[:：]?\s*([가-힣]{2,4})(?=\s|$)/); if (nm) name = nm[1];
  // 머리글 위치 모으기
  const marks = [];
  for (const [k, re] of HEADS) { const g = new RegExp(re.source, "g"); let m; while ((m = g.exec(text))) marks.push({ k, i: m.index, end: m.index + m[0].length }); }
  marks.sort((a, b) => a.i - b.i);
  const buckets = {};
  if (!marks.length) return { sections: Object.assign(Object.fromEntries(SEC_KEYS.map((k) => [k, ""])), { 기타: tidy(text) }), name };
  for (let j = 0; j < marks.length; j++) { const seg = text.slice(marks[j].end, j + 1 < marks.length ? marks[j + 1].i : text.length); (buckets[marks[j].k] = buckets[marks[j].k] || []).push(seg); }
  const out = Object.fromEntries(SEC_KEYS.map((k) => [k, ""]));
  // 창체: 영역 나누기
  const ch = (buckets["창체"] || []).join("\n");
  if (ch) {
    // 표의 '영역' 칸이 줄바꿈으로 잘려 나오는 경우(자율·자치 / 활동, 동아리활 / 동)까지 처리
    const AREA = /^(자율\s*[·ㆍ・.]?\s*자치(\s*활\s*동)?|자율\s*활\s*동|동\s*아\s*리\s*활(\s*동)?|봉\s*사\s*활(\s*동)?|진\s*로\s*활(\s*동)?)(?=\s|$|\()/;
    let area = "", found = false; const A = { 자율: [], 동아리: [], 봉사: [], 진로: [], 기타: [] };
    for (let line of ch.split("\n")) {
      line = line.trim();
      if (!line || /^[\d\s]+$/.test(line)) continue;
      if (line.length <= 12 && /^(학|년|영역|시|간|특기사항|학\s*년|시\s*간)(\s|$)/.test(line)) continue;
      line = line.replace(/^(\d+\s+)+/, "");
      const m = line.match(AREA);
      if (m) {
        const prev = area; area = /자율/.test(m[0]) ? "자율" : /동\s*아/.test(m[0]) ? "동아리" : /봉/.test(m[0]) ? "봉사" : "진로"; found = true; line = line.slice(m[0].length).replace(/\s+\d+$/, "").trim();
        // 영역 이름이 칸 가운데 줄에 따로 찍힌 경우: 바로 앞에 붙은 '문장이 끝나지 않은 줄'은 이 영역의 첫 줄
        if (!line && prev && prev !== area) { const mv = []; const P = A[prev]; while (P.length && !/[.!?]$/.test(P[P.length - 1])) mv.unshift(P.pop()); A[area].push(...mv); }
      }
      else line = line.replace(/^(활\s*동|활|동)\s+/, "");
      if (!line) continue;
      A[area || "기타"].push(line);
    }
    for (const k in A) out[k] += "\n" + A[k].join("\n");
  }
  // 교과: 숫자 표 줄 빼고 세특 글만
  const gy = (buckets["교과"] || []).join("\n");
  if (gy) out["세특"] = gy.split("\n").filter((l) => hangulCount(l) >= 8 && !/^(학\s*기|교\s*과|과\s*목|단위수|학점|원점수|성취도|석차등급|수강자수|이수학점)/.test(l.trim()) && !/세\s*부\s*능\s*력\s*및\s*특\s*기\s*사\s*항\s*$/.test(l.trim())).join("\n");
  out["행특"] = (buckets["행특"] || []).join("\n");
  out["독서"] = (buckets["독서"] || []).join("\n");
  for (const k of SEC_KEYS) out[k] = tidy(out[k]);
  return { sections: out, name };
}
function hangulCount(s) { return (s.match(/[가-힣]/g) || []).length; }
function tidy(t) {
  return String(t || "").split("\n").map((l) => l.trim()).filter((l) => l && !/^(학년|영역|시간|특기사항|\d+|\d{1,2}\.)$/.test(l) && !/^\d+\s*(학년)?$/.test(l))
    // PDF 줄바꿈으로 끊긴 문장 잇기: 앞줄이 문장부호로 끝나지 않으면 붙임
    .reduce((acc, l) => { if (acc.length && !/[.!?。)\]」』:]$/.test(acc[acc.length - 1]) && !/^[가-힣A-Za-z0-9ⅠⅡⅢ·\s]{1,20}\s*[:：]/.test(l)) acc[acc.length - 1] += " " + l; else acc.push(l); return acc; }, [])
    .join("\n").trim();
}

// =====================================================================
// 가림(마스킹) + AI 보내기용 글
// =====================================================================
function maskText(t, s) {
  let x = String(t || "");
  const names = [s.maskName].filter((n) => n && n.length >= 2);
  for (const n of names) {
    const spaced = new RegExp(n.replace(/[^가-힣A-Za-z]/g, "").split("").join("\\s*"), "g");
    x = x.replace(spaced, "○○○");
    if (n.length === 3) x = x.replace(new RegExp(n.slice(1) + "(?=[이가은는을를의와과도에야아]|\\s|$)", "g"), "○○");
  }
  x = x.replace(/\d{6}\s*-?\s*[1-8]\d{6}/g, "[주민번호]")
    .replace(/0\d{1,2}[-\s.)]*\d{3,4}[-\s.]*\d{4}/g, "[전화]")
    .replace(/[가-힣]{1,12}\s*(여자\s*)?고등\s*학교/g, "○○고등학교")
    .replace(/[가-힣]{1,12}\s*(여자\s*)?중\s*학교/g, "○○중학교")
    .replace(/[가-힣]{1,12}(여고|여중|고교)(?=[\s,.)]|$)/g, "○○$1")
    .replace(/[가-힣]+(시|군|구)\s+[가-힣0-9]+(로|길)\s*\d+(-\d+)?(\s*\d+동)?(\s*\d+호)?/g, "[주소]")
    .replace(/[가-힣]+(동|읍|면|리)\s*\d+(-\d+\s*(번지)?|\s*번지)/g, "[주소]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[이메일]")
    .replace(/(성\s*명|주\s*소|보호자|생년월일)\s*[:：]\s*\S+/g, "$1: [가림]");
  return x;
}
function studentTextForAI(s) {
  const parts = [];
  for (const k of ["세특", "자율", "동아리", "진로", "봉사", "행특", "기타"]) { const v = (s.sections[k] || "").trim(); if (v) parts.push(`[${SEC_LABEL[k]}]\n${v}`); }
  if ((s.memo || "").trim()) parts.push(`[학생 메모 (학생이 직접 쓴 보충 설명, 생기부 아님)]\n${s.memo.trim()}`);
  return maskText(parts.join("\n\n"), s);
}

// =====================================================================
// 근거 확인: AI가 인용한 문장이 실제 기록에 있는지
// =====================================================================
const norm = (t) => String(t || "").replace(/[\s.,·ㆍ'"‘’“”()\[\]「」『』:;!?~\-–—…○]/g, "").toLowerCase();
function checkBasis(basis, s) {
  if (!basis || !basis.trim()) return "none";
  const hay = norm(SEC_KEYS.map((k) => s.sections[k] || "").join(" ") + " " + (s.memo || ""));
  const hayMasked = norm(maskText(SEC_KEYS.map((k) => s.sections[k] || "").join(" ") + " " + (s.memo || ""), s));
  const b = norm(basis.replace(/\.\.\.|…/g, " "));
  if (b.length < 6) return "weak";
  if (hay.includes(b) || hayMasked.includes(b)) return "ok";
  // 인용이 잘려 있을 수 있으니 조각 단위로
  const pieces = basis.split(/\.\.\.|…|\s*\/\s*/).map(norm).filter((p) => p.length >= 6);
  if (pieces.length && pieces.every((p) => hay.includes(p) || hayMasked.includes(p))) return "ok";
  // 3글자 묶음 겹침 비율
  const grams = new Set(); for (let i = 0; i < b.length - 2; i++) grams.add(b.slice(i, i + 3));
  let hit = 0; grams.forEach((g) => { if (hay.includes(g) || hayMasked.includes(g)) hit++; });
  const r = grams.size ? hit / grams.size : 0;
  return r >= 0.8 ? "near" : r >= 0.5 ? "weak" : "bad";
}
const BASIS_PILL = { ok: `<span class="pill ok">근거 확인됨</span>`, near: `<span class="pill ok">근거 거의 일치</span>`, weak: `<span class="pill warn">근거 일부만 일치, 확인 필요</span>`, bad: `<span class="pill bad">기록에서 근거를 못 찾음: 지어낸 내용일 수 있음</span>`, none: `<span class="pill warn">근거 없음</span>`, rule: `<span class="pill ok">생기부 문장에서 뽑음</span>`, past: `<span class="pill">대학 기출</span>` };

// =====================================================================
// ② 면접 문항
// =====================================================================
function viewQuestions() {
  const s = cur();
  $("#view").innerHTML = `
  <div class="cols">
    <div class="noprint"><div class="card"><h3>학생</h3>${studentListHTML()}</div></div>
    <div id="qmain">${s ? questionsMainHTML(s) : `<div class="card empty">① 학생·생기부 탭에서 학생을 먼저 추가하세요.</div>`}</div>
  </div>`;
  bindStudentList(viewQuestions);
  if (s) bindQuestions(s);
}
function questionsMainHTML(s) {
  if (!s.apps.length) return `<div class="card empty"><b>${esc(s.alias)}</b> 학생의 지원 대학이 없습니다.<br>① 학생·생기부 탭에서 대학을 추가하세요.</div>`;
  if (!filledCount(s)) return `<div class="card empty"><b>${esc(s.alias)}</b> 학생의 생기부가 비어 있습니다.<br>① 학생·생기부 탭에서 PDF를 불러오거나 글을 붙여 넣으세요.</div>`;
  const aiReady = !!(AI.keys[AI.provider] || "").trim();
  return `
  <div class="card noprint">
    <div class="row"><h2 class="grow" style="margin:0">${esc(s.alias)} · 면접 문항</h2>
      <button class="btn sm" id="printQ">인쇄 / PDF</button></div>
    <p class="hint">대학마다 'AI로 만들기' 또는 'AI 없이 만들기'를 누르세요. AI는 ${aiReady ? `<b>${esc(PROV[AI.provider].label)} · ${esc(curModel())}</b>로 연결되어 있습니다.` : `<b>연결 안 됨</b> (⚙ 설정에서 키를 넣으세요). 'AI 없이 만들기'는 키 없이 됩니다.`}</p>
    <div class="row"><label class="hint">문항 수</label><select id="qCount" style="width:auto">${[6, 8, 10, 12, 15].map((n) => `<option ${n === AI.count ? "selected" : ""}>${n}</option>`).join("")}</select></div>
  </div>
  ${s.apps.map((a) => appBlockHTML(s, a)).join("")}`;
}
function appBlockHTML(s, a) {
  const u = UMAP[a.univ]; const iv = appInterview(a); const g = s.gen[a.id];
  return `<div class="card" id="app-${a.id}">
    <div class="row">
      <div class="grow"><h3 style="margin:0">${esc(u ? u.name : a.univ)} <small class="hint">${esc(a.track)} · ${esc(a.unit || "학과 미입력")}</small></h3>
      ${iv ? `<div class="hint">${esc(iv.format || "")} 면접 ${iv.time_min ? `· ${iv.time_min}분` : ""} ${iv.eval && iv.eval.length ? "· 평가: " + iv.eval.map((e) => esc(e.name) + (e.weight ? ` ${esc(e.weight)}` : "")).join(", ") : ""}</div>` : ""}
      ${u && u.talent && u.talent.keywords ? `<div>${u.talent.keywords.slice(0, 6).map((k) => `<span class="pill acc">${esc(k)}</span>`).join("")}</div>` : ""}</div>
      <div class="row noprint">
        <button class="btn pri sm" data-gen-ai="${a.id}">AI로 만들기</button>
        <button class="btn sm" data-gen-rule="${a.id}">AI 없이 만들기</button>
        ${u ? `<button class="btn sm" data-uinfo="${u.id}">대학 정보</button>` : ""}
      </div>
    </div>
    <div data-genout="${a.id}">${g ? genHTML(s, a, g) : `<p class="hint">아직 만든 문항이 없습니다.</p>`}</div>
  </div>`;
}
function genHTML(s, a, g) {
  const sum = g.summary;
  return `<p class="hint">${new Date(g.at).toLocaleString("ko-KR")} · ${g.mode === "ai" ? "AI(" + esc(g.model) + ")" : "AI 없이(규칙)"} · ${g.questions.length}문항</p>
  ${sum ? `<div class="note blue"><b>강점</b>: ${(sum.strengths || []).map(esc).join(" / ")}<br><b>파고들 만한 약점</b>: ${(sum.risks || []).map(esc).join(" / ")}</div>` : ""}
  ${g.questions.map((q, i) => qcardHTML(q, i, s)).join("")}`;
}
function qcardHTML(q, i, s) {
  const st = q.src === "past" ? "past" : q.src === "rule" ? "rule" : checkBasis(q.basis, s);
  const ans = esc(q.answer || "").replace(/\[([^\]]{0,80})\]/g, '<span class="blank">[$1]</span>');
  return `<div class="qcard">
    <div class="qhead"><span class="qnum">${i + 1}</span><div class="qtext">${esc(q.q)}</div></div>
    <div style="margin:4px 0 0 38px">
      <span class="pill">${esc(q.cat || "")}</span>${BASIS_PILL[st] || ""}${q.eval ? `<span class="pill acc">${esc(q.eval)}</span>` : ""}
      ${q.basis ? `<div class="basis"><b>${q.src === "past" ? "출처" : "근거"}${q.area ? " · " + esc(q.area) : ""}</b>: ${esc(q.basis)}</div>` : ""}
      ${q.frame && q.frame.length ? `<details open><summary>답변 뼈대</summary><ol>${q.frame.map((f) => `<li>${esc(f)}</li>`).join("")}</ol></details>` : ""}
      ${q.answer ? `<details><summary>모범 답변 예시 (외우지 말고 빈칸을 자기 말로)</summary><div class="answer">${ans}</div></details>` : ""}
      ${q.follow && q.follow.length ? `<details open><summary>꼬리질문</summary><ul class="follow">${q.follow.map((f) => `<li>${esc(f)}</li>`).join("")}</ul></details>` : ""}
      ${q.tip ? `<div class="hint" style="margin-top:4px">💡 ${esc(q.tip)}</div>` : ""}
    </div></div>`;
}
function bindQuestions(s) {
  $("#qCount") && ($("#qCount").onchange = (e) => { AI.count = +e.target.value; saveAI(); });
  $("#printQ") && ($("#printQ").onclick = () => printNow());
  $$("[data-uinfo]").forEach((b) => (b.onclick = () => showUniv(b.dataset.uinfo)));
  $$("[data-gen-rule]").forEach((b) => (b.onclick = () => { const a = s.apps.find((x) => x.id === b.dataset.genRule); s.gen[a.id] = genRule(s, a); save(); viewQuestions(); setTimeout(() => $("#app-" + a.id)?.scrollIntoView({ behavior: "smooth" }), 50); }));
  $$("[data-gen-ai]").forEach((b) => (b.onclick = () => startAI(s, s.apps.find((x) => x.id === b.dataset.genAi))));
}
function printNow() { $$("details").forEach((d) => (d.open = true)); setTimeout(() => window.print(), 50); }

// ---------- AI 없이: 규칙으로 만들기 ----------
const ACT = /(탐구|실험|조사|발표|보고서|프로젝트|토론|토의|제작|설계|분석|캠페인|멘토|기획|주도|리더|회장|부장|대표|읽고|독서|논문|소논문|모델링|코딩|프로그램|시뮬레이션|측정|관찰|인터뷰|설문|봉사|협력|협업|갈등|해결|개선|제안|질문)/;
function sentencesOf(t) { return String(t || "").split(/(?<=[.!?。])\s+|\n/).map((x) => x.trim()).filter((x) => hangulCount(x) >= 12); }
function genRule(s, a) {
  const u = UMAP[a.univ]; const unit = a.unit || s.hope || "지원 학과";
  const hopeWords = (unit + " " + (s.hope || "")).replace(/(학과|학부|전공|계열|과)$/g, "").split(/[\s,·/]+/).filter((w) => w.length >= 2);
  const pool = [];
  const add = (area, txt) => sentencesOf(txt).forEach((x) => { if (ACT.test(x)) pool.push({ area, x, score: (hopeWords.some((w) => x.includes(w)) ? 3 : 0) + (area.startsWith("세특") ? 2 : 0) + (area === "진로" ? 1 : 0) + Math.min(2, (x.match(ACT) || []).length) }); });
  // 세특은 과목별로
  String(s.sections["세특"] || "").split("\n").forEach((line) => { const m = line.match(/^([가-힣A-Za-z0-9ⅠⅡⅢ·\s]{1,20})\s*[:：]\s*(.+)$/); if (m) add("세특-" + m[1].trim(), m[2]); else add("세특", line); });
  for (const k of ["진로", "자율", "동아리", "봉사", "행특"]) add(k, s.sections[k]);
  pool.sort((p, q) => q.score - p.score);
  // 같은 활동에서 비슷한 질문이 몰리지 않게: 영역(과목)별로 돌아가며 고르고, 공동체 경험은 1개 이상
  const COM = /(협력|협업|갈등|회장|부장|대표|리더|봉사|멘토|배려|조율|중재|모둠)/;
  const byArea = new Map(); pool.forEach((p) => { if (!byArea.has(p.area)) byArea.set(p.area, []); byArea.get(p.area).push(p); });
  const want = Math.max(3, AI.count - 3); const picks = []; const seen = new Set();
  const take = (p) => { const key = p.x.slice(0, 18); if (seen.has(key)) return false; seen.add(key); picks.push(p); return true; };
  const com = pool.find((p) => COM.test(p.x) && !p.area.startsWith("세특"));
  for (let round = 0; picks.length < want && round < 6; round++) {
    for (const [, arr] of byArea) { if (picks.length >= want) break; if (arr[round]) take(arr[round]); }
    if (round === 0 && com && !picks.includes(com)) { if (picks.length >= want) picks.pop(); take(com); }
  }
  const qs = [];
  const T = [
    (p) => `${p.area.replace("세특-", "")} 활동에서 "${short(p.x)}"라는 기록이 있는데, 이 활동을 하게 된 계기와 구체적인 과정을 설명해 주세요.`,
    (p) => `"${short(p.x)}" 활동에서 가장 어려웠던 점은 무엇이었고, 어떻게 해결했나요?`,
    (p) => `"${short(p.x)}" 경험을 통해 새롭게 알게 된 개념이나 생각의 변화를 ${unit} 공부와 연결해 말해 주세요.`,
  ];
  picks.forEach((p, i) => {
    const isCom = /(협력|협업|갈등|회장|부장|대표|리더|봉사|멘토)/.test(p.x);
    qs.push({ src: "rule", cat: isCom ? "인성·공동체" : p.area === "진로" ? "지원동기·진로" : "생기부기반", area: p.area, basis: p.x, q: p.area === "행특" ? `담임 선생님 의견에 "${short(p.x)}"라는 평가가 있는데, 이를 보여 주는 구체적인 사례를 하나 말해 주세요.` : T[i % 3](p),
      frame: ["결론 한 문장: 무엇을, 왜 했는지", "내가 직접 한 일과 방법(자료, 수치, 순서)", "막힌 점과 해결 방법", "배운 개념·생각의 변화", `${unit}·${u ? u.short || u.name : "대학"}에서 이어 갈 공부`],
      follow: followFor(p.x, unit), tip: "기록 문장을 그대로 읽지 말고, 기록에 없는 '왜'와 '어떻게'를 자기 말로 채우세요." });
  });
  // 대학 인재상·지원동기
  if (u) {
    const kw = (u.talent && u.talent.keywords && u.talent.keywords[0]) || "";
    qs.push({ src: "rule", cat: "지원동기·진로", area: "인재상", basis: u.talent ? u.talent.summary : "", q: `${u.name}${kw ? `의 인재상인 '${kw}'` : ""}과 관련해 본인에게 어떤 경험이 있는지, 그리고 왜 ${u.short || u.name} ${unit}에 지원했는지 말해 주세요.`,
      frame: ["지원 이유 한 문장", "인재상과 맞닿은 내 경험 1개(생기부 근거)", "입학 후 듣고 싶은 과목·하고 싶은 공부", "졸업 후 진로"], follow: [`${u.short || u.name}의 ${unit} 교육과정에서 관심 있는 과목은?`, "다른 대학이 아닌 이 대학이어야 하는 이유는?"], tip: "대학 홈페이지의 학과 교육과정을 미리 보고 과목명 1~2개를 말할 수 있게 준비하세요." });
    // 기출 2~3개
    pastFor(u, a).slice(0, 3).forEach((p) => qs.push({ src: "past", cat: "대학 기출 (" + (p.year || "") + ")", basis: (p.src_title || "") + (p.context ? " · " + p.context : ""), q: p.q, follow: p.follow || [], frame: [], tip: p.intent || "" }));
  }
  return { at: Date.now(), mode: "rule", model: "", questions: qs };
}
function followFor(x, unit) {
  const f = [];
  if (/(실험|측정|관찰)/.test(x)) f.push("실험에서 통제한 변인과 바꾼 변인은 무엇이었나요?", "오차가 생긴 원인을 어떻게 판단했나요?");
  if (/(모델링|함수|통계|수학|그래프)/.test(x)) f.push("모델을 만들 때 어떤 가정을 했고, 그 가정의 한계는 무엇인가요?");
  if (/(파이썬|코딩|프로그램|시뮬레이션|알고리즘)/.test(x)) f.push("프로그램의 핵심 원리(알고리즘)를 말로 설명해 보세요.");
  if (/(토의|토론|발표)/.test(x)) f.push("다른 친구들의 의견 중 기억에 남는 것과, 그에 대한 본인의 생각은?");
  if (/(조사|보고서|탐구)/.test(x)) f.push("참고한 자료는 무엇이었고, 그 자료를 믿을 만하다고 본 이유는?");
  if (/(협력|협업|갈등|조율|중재|모둠|부장|회장|대표|리더)/.test(x)) f.push("의견이 맞지 않는 친구가 있었다면 어떻게 했나요?", "그 역할을 하며 본인이 달라진 점은?");
  if (/(봉사|배려|멘토)/.test(x)) f.push("그 경험이 다른 사람에게 어떤 도움이 되었다고 생각하나요?");
  f.push("그 활동에 쓰인 교과 개념을 설명해 보세요.", "다시 한다면 무엇을 바꾸고 싶나요?", `이 경험이 ${unit} 공부에 어떻게 이어질까요?`);
  return [...new Set(f)].slice(0, 3);
}
function short(x) { x = x.replace(/\s+/g, " "); return x.length > 48 ? x.slice(0, 46) + "…" : x; }
function pastFor(u, a) {
  const unit = (a && a.unit) || "";
  const mine = ((S.custom || {})[u.id] || []).map((c) => ({ year: c.year, unit: c.unit || "공통", type: "선배 후기", q: c.q, src_title: "우리 학교 선배 후기", follow: [] }));
  const rv = (u.reviews || []).map((r) => ({ year: r.year, unit: r.unit || "공통", type: "수험생 후기", q: r.q, src_title: "수만휘 면접 후기(수험생 기억, 비공식)", source: r.url, follow: [] }));
  const qs = mine.concat((u.questions || []).filter((q) => !isOldBasis(q)), rv);
  const score = (q) => (unit && q.unit && (unit.includes(q.unit) || q.unit.includes(unit.replace(/(학과|학부|전공)$/, ""))) ? 5 : 0) + (q.unit === "공통" ? 2 : 0) + (q.year || 0) / 10000 + (q.type === "생기부기반" ? 1 : 0) + (q.type === "선배 후기" ? 3 : 0);
  return qs.slice().sort((x, y) => score(y) - score(x));
}

// ---------- AI로 만들기 ----------
const PROV = {
  claude: { label: "Claude", model: "claude-sonnet-5-5", models: ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"], link: "https://platform.claude.com/settings/keys" },
  openai: { label: "OpenAI", model: "gpt-5-mini", models: ["gpt-5-mini", "gpt-5", "gpt-5-nano"], link: "https://platform.openai.com/api-keys" },
  gemini: { label: "Gemini (무료 키 가능)", model: "gemini-3.5-flash-lite", models: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"], link: "https://aistudio.google.com/apikey" },
};
// 무료 Gemini 키는 분당 요청 수 한도가 있어 요청 사이를 띄움
let nextSlot = 0;
async function pace(prov) { if (prov !== "gemini") return; const now = Date.now(), slot = Math.max(now, nextSlot); nextSlot = slot + 4000; if (slot > now) await sleep(slot - now); }
function curModel() { return (AI.models[AI.provider] || PROV[AI.provider].model).trim(); }
function buildRequest(prov, key, model, system, user) {
  if (prov === "claude") return { url: "https://api.anthropic.com/v1/messages", headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }, body: JSON.stringify({ model, max_tokens: 12000, system, messages: [{ role: "user", content: user }] }) };
  if (prov === "openai") return { url: "https://api.openai.com/v1/chat/completions", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key }, body: JSON.stringify({ model, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }) };
  return { url: "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: user }] }], generationConfig: { responseMimeType: "application/json" } }) };
}
function readResult(prov, j) {
  if (prov === "claude") return { text: (j?.content || []).filter((c) => c.type === "text").map((c) => c.text).join(""), cut: j?.stop_reason === "max_tokens" };
  if (prov === "openai") { const c = j?.choices?.[0]; return { text: c?.message?.content || "", cut: c?.finish_reason === "length" }; }
  const c = j?.candidates?.[0]; return { text: (c?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join(""), cut: c?.finishReason === "MAX_TOKENS" };
}
async function callAI(system, user, cfg) {
  cfg = cfg || { provider: AI.provider, key: (AI.keys[AI.provider] || "").trim(), model: curModel() };
  if (!cfg.key) throw new Error("AI 키가 없습니다. ⚙ 설정에서 넣어 주세요.");
  const req = buildRequest(cfg.provider, cfg.key, cfg.model, system, user);
  for (let attempt = 0; attempt < 4; attempt++) {
    await pace(cfg.provider);
    const r = await fetch(req.url, { method: "POST", headers: req.headers, body: req.body, signal: AbortSignal.timeout(180000) });
    if (r.status === 429 || r.status === 529 || r.status === 503 || r.status === 500) { await sleep(5000 * (attempt + 1)); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && (j.error.message || j.error.type)) || "HTTP " + r.status);
    const { text, cut } = readResult(cfg.provider, j);
    if (cut) throw new Error("답이 길어 중간에 끊겼습니다. 문항 수를 줄여 다시 해 보세요.");
    return text;
  }
  throw new Error(cfg.provider === "gemini" ? "Gemini 한도에 걸렸거나 서버가 바쁩니다. 무료 키는 분당·하루 요청 수 한도가 있습니다. 1분쯤 뒤 다시 하거나 다른 모델(flash-lite)을 골라 보세요." : "AI 서버가 바쁩니다. 잠시 뒤 다시 해 보세요.");
}
function parseJSON(t) { const a = t.indexOf("{"), b = t.lastIndexOf("}"); if (a < 0 || b < a) throw new Error("AI 답을 읽지 못했습니다."); return JSON.parse(t.slice(a, b + 1)); }

function univBrief(u, a) {
  if (!u) return "(대학 자료 없음)";
  const iv = appInterview(a);
  const lines = [`대학: ${u.name}`, `모집단위: ${a.unit || "(미입력)"}`, `전형: ${a.track}`];
  if (u.talent) lines.push(`인재상: ${u.talent.summary}` + (u.talent.keywords ? ` (키워드: ${u.talent.keywords.join(", ")})` : ""));
  if (u.doc_eval && u.doc_eval.elements) lines.push("서류평가 요소: " + u.doc_eval.elements.map((e) => `${e.name}${e.weight ? " " + e.weight : ""}${e.items ? "(" + e.items.join(", ") + ")" : ""}`).join(" / "));
  if (iv) {
    lines.push(`면접 방식: ${iv.format || ""} · ${iv.stage || ""} · ${iv.time_min ? iv.time_min + "분" : ""}`);
    if (iv.eval && iv.eval.length) lines.push("면접 평가요소: " + iv.eval.map((e) => `${e.name}${e.weight ? " " + e.weight : ""}${e.desc ? ": " + e.desc : ""}`).join(" / "));
    if (iv.notes) lines.push("면접 특징: " + iv.notes);
  }
  const past = pastFor(u, a).slice(0, 12);
  if (past.length) lines.push("이 대학 기출 문항 예시(스타일 참고용, 그대로 베끼지 말 것):\n" + past.map((p) => `- (${p.year || ""}, ${p.unit || ""}, ${p.type || ""}) ${p.q}`).join("\n"));
  if (u.tips && u.tips.length) lines.push("대학이 안내한 면접 유의사항:\n" + u.tips.slice(0, 6).map((t) => "- " + t.text).join("\n"));
  return lines.join("\n");
}
const SYS = `당신은 한국 대학 입학사정관 경험이 있는 고교 면접 지도 전문가입니다. 고등학교 교사가 학생의 학교생활기록부(생기부)를 바탕으로 대학 면접을 준비시키는 일을 돕습니다.
반드시 지킬 것:
1. 질문은 [학생 기록]에 실제로 적힌 내용에서만 만드세요. 각 질문의 basis에는 그 근거가 된 기록 문장을 '글자 그대로' 복사해 넣으세요(20~120자). 기록에 없는 활동, 책, 수치, 대회를 지어내지 마세요.
2. [학생 메모]는 학생이 직접 쓴 보충 설명입니다. 답변 예시에 쓸 수 있지만 basis 인용은 되도록 생기부 영역에서 하세요.
3. 대학의 면접 방식, 평가요소, 인재상을 반영하고, 기출 문항의 말투와 깊이를 참고하되 그대로 베끼지 마세요. 질문 수준은 고교 교육과정 범위 안이어야 합니다.
4. answer(모범 답변 예시)는 1분 분량(250~400자), 결론부터 말하는 구조. 기록에서 확인되는 사실만 쓰고, 기록에 없어 학생만 아는 내용(계기, 느낀 점, 구체적 수치, 읽은 자료 제목 등)은 반드시 [대괄호 빈칸 설명]으로 남기세요. 예: "[처음 이 주제가 궁금해진 계기]".
5. 수상경력, 독서활동상황, 자기소개서, 자율동아리, 개인봉사 실적은 2024학년도 이후 대입에 반영되지 않으므로 이를 근거로 질문하지 마세요.
6. 질문 유형을 고르게: 생기부기반(교과 세특 탐구) 절반 이상, 전공적합/진로, 인성·공동체, 지원동기 각 1개 이상. 면접 방식이 제시문·MMI·교직적성이면 그 유형 연습 문항을 1~2개 포함(cat에 표시, basis는 빈 문자열 허용).
7. 출력은 JSON 하나만. 다른 말 금지.
형식:
{"summary":{"strengths":["면접에서 내세울 강점 3개"],"risks":["면접관이 파고들 만한 약점·확인 지점 2~3개"]},
 "questions":[{"cat":"생기부기반|전공적합·진로|인성·공동체|지원동기|제시문·상황","q":"질문","basis":"근거 기록 원문","area":"근거 영역(예: 세특-물리학Ⅰ, 진로활동)","eval":"연결되는 대학 평가요소","frame":["답변 뼈대 3~5단계, 각 1줄"],"answer":"모범 답변 예시","follow":["꼬리질문 3개"],"tip":"답변 요령 한 줄"}]}`;
function buildUserPrompt(s, a, n) {
  return maskText(`[대학·전형 정보]\n${univBrief(UMAP[a.univ], a)}\n\n[희망 진로] ${s.hope || "(미입력)"}\n\n[학생 기록]\n${studentTextForAI(s)}\n\n위 학생이 이 대학 면접에서 받을 만한 예상 질문 ${n}개를 만드세요.`, s);
}
function residualPII(t, s) {
  const hits = [];
  if (s.maskName && s.maskName.length >= 2 && t.includes(s.maskName)) hits.push("학생 실명");
  if (/\d{6}\s*-?\s*[1-8]\d{6}/.test(t)) hits.push("주민등록번호 모양의 숫자");
  if (/01[016789][-\s.]*\d{3,4}[-\s.]*\d{4}/.test(t)) hits.push("휴대전화 번호");
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) hits.push("이메일");
  if (/(성\s*명|주\s*소|주민등록|생년월일|보호자|학\s*번)\s*[:：]/.test(t)) hits.push("인적사항 항목");
  return hits;
}
function startAI(s, a) {
  const cfg = { provider: AI.provider, key: (AI.keys[AI.provider] || "").trim(), model: curModel() };
  if (!cfg.key) { toast("⚙ 설정에서 AI 키를 먼저 넣어 주세요. 키 없이는 'AI 없이 만들기'를 쓰세요.", 4000); return; }
  const user = buildUserPrompt(s, a, AI.count);
  const onlyEtc = !SEC_KEYS.some((k) => k !== "기타" && (s.sections[k] || "").trim()) && (s.sections["기타"] || "").trim();
  openModal(`<h3>AI로 보낼 내용 확인 (필수)</h3>
    <p class="hint">아래 글이 <b>그대로</b> ${esc(PROV[cfg.provider].label)}로 전송됩니다. 이름·학교명·주민번호·연락처·주소·이메일은 자동으로 가렸고, 인적사항·출결·수상·독서는 보내지 않습니다. <b>남은 개인정보가 있으면 이 칸에서 직접 지우고</b> 보내세요.</p>
    ${onlyEtc ? `<div class="note red">생기부가 영역별로 나뉘지 않고 '기타'에만 들어 있습니다. 인적사항이 섞여 있을 수 있으니 특히 꼼꼼히 확인하세요.</div>` : ""}
    ${cfg.provider === "gemini" ? `<div class="note">Gemini <b>무료 키</b>는 보낸 내용이 구글 제품 개선에 쓰이고 사람이 검토할 수 있습니다. 교사 본인 키로 교사가 직접 쓰세요(Gemini 약관상 18세 미만 대상 서비스에는 쓸 수 없음).</div>` : ""}
    <textarea id="payload" style="min-height:340px;font-size:13px">${esc(user)}</textarea>
    <div id="piiMsg"></div>
    <div class="row" style="margin-top:12px"><button class="btn pri" id="sendGo">확인했고 보냅니다</button><button class="btn" id="sendNo">취소</button></div>`);
  $("#sendNo").onclick = closeModal;
  $("#sendGo").onclick = () => {
    const t = $("#payload").value; const hits = residualPII(t, s);
    if (hits.length) { $("#piiMsg").innerHTML = `<div class="note red">아직 남아 있는 것 같습니다: <b>${esc(hits.join(", "))}</b>. 지운 뒤 다시 누르세요.</div>`; return; }
    closeModal(); runAI(s, a, t, cfg);
  };
}
async function runAI(s, a, user, cfg) {
  const out = $(`[data-genout="${a.id}"]`);
  if (out) out.innerHTML = `<div class="note blue"><span class="spin"></span> ${esc(PROV[cfg.provider].label)}가 문항을 만드는 중입니다 (보통 30초~1분)...</div>`;
  try {
    const text = await callAI(SYS, user, cfg);
    const j = parseJSON(text);
    if (!j || typeof j !== "object") throw new Error("AI 답 형식이 맞지 않습니다.");
    const n = AI.count;
    const qs = (Array.isArray(j.questions) ? j.questions : []).filter((q) => q && typeof q.q === "string" && q.q.trim()).slice(0, n).map((q) => cleanQ(Object.assign({}, q, { src: "ai" })));
    if (!qs.length) throw new Error("문항이 비어 있습니다. 다시 시도해 보세요.");
    const u = UMAP[a.univ];
    if (u) pastFor(u, a).slice(0, 2).forEach((p) => qs.push(cleanQ({ src: "past", cat: "대학 기출·후기 (" + (p.year || "") + ")", basis: (p.src_title || "") + (p.context ? " · " + p.context : ""), q: p.q, follow: p.follow || [], tip: p.intent || "" })));
    const sum = j.summary && typeof j.summary === "object" ? { strengths: strArr(j.summary.strengths, 5, 200), risks: strArr(j.summary.risks, 5, 200) } : null;
    s.gen[a.id] = { at: Date.now(), mode: "ai", model: cfg.model, summary: sum, questions: qs };
    save();
    const bad = qs.filter((q) => q.src === "ai" && checkBasis(q.basis, s) === "bad").length;
    if (S.tab === "questions" && cur() === s) { viewQuestions(); setTimeout(() => $("#app-" + a.id)?.scrollIntoView({ behavior: "smooth" }), 50); }
    toast(bad ? `만들었습니다. ${bad}개 문항은 근거를 기록에서 못 찾았습니다(빨간 표시). 확인하세요.` : "만들었습니다.", 4500);
  } catch (e) {
    const o2 = $(`[data-genout="${a.id}"]`); if (o2) o2.innerHTML = `<div class="note red">만들지 못했습니다: ${esc(String(e.message || e).slice(0, 300))}</div>`;
  }
}

// =====================================================================
// ③ 모의면접
// =====================================================================
let MK = null; // {sid, appId, list, i, t0, timer, limit, rec, chunks, audioURL}
function stopMock() {
  if (!MK) return;
  clearInterval(MK.timer);
  try { if (MK.rec && MK.rec.state !== "inactive") MK.rec.stop(); } catch (e) {}
  if (MK.stream) MK.stream.getTracks().forEach((t) => t.stop());
  (MK.clips || []).forEach((u) => u && URL.revokeObjectURL(u));
  MK = null;
}
function viewMock() {
  const s = cur();
  const apps = s ? s.apps.filter((a) => s.gen[a.id]) : [];
  $("#view").innerHTML = `
  <div class="cols">
    <div><div class="card"><h3>학생</h3>${studentListHTML()}</div></div>
    <div>${!s ? `<div class="card empty">학생을 먼저 고르세요.</div>` : !apps.length ? `<div class="card empty">② 면접 문항 탭에서 문항을 먼저 만드세요.</div>` : `
      <div class="card">
        <h2>${esc(s.alias)} · 모의면접</h2>
        <div class="secgrid">
          <div><label class="f">대학</label><select id="mkApp">${apps.map((a) => `<option value="${a.id}">${esc(UMAP[a.univ]?.name || a.univ)} · ${esc(a.unit || "")}</option>`).join("")}</select></div>
          <div><label class="f">답변 시간(초)</label><select id="mkLimit">${[60, 90, 120].map((n) => `<option ${n === 90 ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        </div>
        <div class="row" style="margin-top:10px">
          <label class="hint"><input type="checkbox" id="mkShuffle" checked> 순서 섞기</label>
          <label class="hint"><input type="checkbox" id="mkRec"> 답변 녹음(이 PC 메모리에만, 새로고침하면 사라짐)</label>
          <button class="btn acc" id="mkStart">시작</button>
        </div>
      </div>
      <div id="mkStage"></div>
      ${(s.mock || []).length ? `<div class="card"><h3>지난 연습 기록</h3>${s.mock.slice(-8).reverse().map((m) => `<div class="hint">· ${new Date(m.at).toLocaleString("ko-KR")} · ${esc(UMAP[(s.apps.find((a) => a.id === m.appId) || {}).univ]?.name || "")} · ${m.n}문항 · 체크 ${m.score}/${m.max}${m.note ? " · " + esc(m.note) : ""}</div>`).join("")}</div>` : ""}`}
    </div>
  </div>`;
  bindStudentList(viewMock);
  if (s && apps.length) $("#mkStart").onclick = () => startMock(s);
}
const CHECKS = ["결론부터 말했다", "생기부 기록과 맞게, 구체적으로 말했다", "내가 직접 한 일을 분명히 했다", "배운 점·변화를 말했다", "지원 학과와 연결했다", "시간 안에 마쳤다", "목소리·시선·자세가 안정적이었다"];
async function startMock(s) {
  stopMock(); const a = s.apps.find((x) => x.id === $("#mkApp").value); const g = s.gen[a.id];
  let list = g.questions.slice(); if ($("#mkShuffle").checked) list.sort(() => Math.random() - 0.5);
  MK = { s, a, list, i: 0, limit: +$("#mkLimit").value, checks: list.map(() => new Set()), rec: null, clips: [] };
  if ($("#mkRec").checked) {
    try { const token = MK; const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); if (MK !== token) { stream.getTracks().forEach((t) => t.stop()); return; } MK.stream = stream; } catch (e) { toast("마이크를 쓸 수 없어 녹음 없이 진행합니다."); }
  }
  showMockQ();
}
function showMockQ() {
  const q = MK.list[MK.i];
  clearInterval(MK.timer);
  $("#mkStage").innerHTML = `<div class="card">
    <div class="row"><span class="pill">${MK.i + 1} / ${MK.list.length}</span><span class="pill">${esc(q.cat || "")}</span><span class="grow"></span>
      <button class="btn sm" id="mkStop">끝내기</button></div>
    <div class="mockq">${esc(q.q)}</div>
    <div class="timer" id="mkT">${MK.limit}</div>
    <div class="row" style="justify-content:center;margin:8px 0"><button class="btn" id="mkFollow">꼬리질문 보기</button><button class="btn" id="mkHint">근거·뼈대 보기</button><button class="btn pri" id="mkNext">${MK.i + 1 < MK.list.length ? "다음 질문 →" : "결과 보기"}</button></div>
    <div id="mkExtra"></div>
    <div class="card" style="background:#f8fafc"><b>체크리스트 (교사·친구가 체크)</b><div>${CHECKS.map((c, k) => `<label style="display:block"><input type="checkbox" data-ck="${k}" ${MK.checks[MK.i].has(k) ? "checked" : ""}> ${c}</label>`).join("")}</div></div>
    <div id="mkAudio"></div>
  </div>`;
  let left = MK.limit; const T = $("#mkT");
  MK.timer = setInterval(() => { left--; T.textContent = left >= 0 ? left : "+" + -left; T.classList.toggle("over", left < 0); }, 1000);
  if (MK.stream) { try { MK.chunks = []; MK.rec = new MediaRecorder(MK.stream); MK.rec.ondataavailable = (e) => MK.chunks.push(e.data); MK.rec.start(); } catch (e) {} }
  $("#mkFollow").onclick = () => ($("#mkExtra").innerHTML = q.follow && q.follow.length ? `<div class="note"><b>꼬리질문</b><ul>${q.follow.map((f) => `<li>${esc(f)}</li>`).join("")}</ul></div>` : `<div class="hint">꼬리질문이 없습니다.</div>`);
  $("#mkHint").onclick = () => ($("#mkExtra").innerHTML = `<div class="note blue">${q.basis ? `<b>근거</b>: ${esc(q.basis)}<br>` : ""}${q.frame && q.frame.length ? `<b>뼈대</b>: ${q.frame.map(esc).join(" → ")}` : ""}</div>`);
  $$("[data-ck]").forEach((c) => (c.onchange = () => { c.checked ? MK.checks[MK.i].add(+c.dataset.ck) : MK.checks[MK.i].delete(+c.dataset.ck); }));
  $("#mkNext").onclick = () => nextMock();
  $("#mkStop").onclick = () => finishMock();
}
function stopRec() {
  return new Promise((res) => {
    if (!MK.rec || MK.rec.state === "inactive") return res();
    MK.rec.onstop = () => { MK.clips[MK.i] = URL.createObjectURL(new Blob(MK.chunks, { type: MK.rec.mimeType || "audio/webm" })); res(); };
    MK.rec.stop();
  });
}
async function nextMock() { clearInterval(MK.timer); await stopRec(); if (MK.i + 1 < MK.list.length) { MK.i++; showMockQ(); } else finishMock(); }
async function finishMock() {
  clearInterval(MK.timer); await stopRec();
  if (MK.stream) { MK.stream.getTracks().forEach((t) => t.stop()); MK.stream = null; }
  const n = MK.i + 1; const score = MK.checks.slice(0, n).reduce((x, c) => x + c.size, 0); const max = n * CHECKS.length;
  const weak = CHECKS.map((c, k) => ({ c, miss: MK.checks.slice(0, n).filter((set) => !set.has(k)).length })).filter((x) => x.miss).sort((a, b) => b.miss - a.miss).slice(0, 3);
  $("#mkStage").innerHTML = `<div class="card"><h3>연습 결과</h3>
    <p class="big">${n}문항 · 체크 <b>${score}</b> / ${max}</p>
    ${weak.length ? `<div class="note"><b>더 연습할 점</b><ul>${weak.map((w) => `<li>${esc(w.c)} (${w.miss}문항에서 놓침)</li>`).join("")}</ul></div>` : ""}
    ${MK.clips.some(Boolean) ? `<h4>녹음 다시 듣기</h4>${MK.list.slice(0, n).map((q, k) => MK.clips[k] ? `<div style="margin:6px 0"><div class="hint">${k + 1}. ${esc(q.q)}</div><audio controls src="${MK.clips[k]}"></audio></div>` : "").join("")}<p class="hint">녹음은 저장되지 않습니다. 필요하면 재생기의 ⋮ 메뉴에서 내려받으세요.</p>` : ""}
    <label class="f">교사 메모 (저장됨)</label><input type="text" id="mkNote" placeholder="예: 탐구 동기 설명이 약함, 결론 먼저 말하기 연습">
    <div class="row" style="margin-top:10px"><button class="btn pri" id="mkSave">기록 저장</button></div></div>`;
  $("#mkSave").onclick = () => { MK.s.mock = MK.s.mock || []; MK.s.mock.push({ at: Date.now(), appId: MK.a.id, n, score, max, note: $("#mkNote").value.trim() }); save(); toast("저장했습니다."); stopMock(); viewMock(); };
}

// =====================================================================
// ④ 대학 정보
// =====================================================================
let UF = { region: "전체", fmt: "전체", q: "", nat: false };
let MAP_ON = false;
function viewUniv() {
  $("#view").innerHTML = `
  <div class="card">
    <div class="row"><h2 class="grow" style="margin:0">대학 정보 <small class="hint">${UNIVS.length}곳 · 전국 4년제 대학(분교·교대·과기원 포함)</small></h2>
      <a class="btn sm" href="${P28}" target="_blank" rel="noopener">2028 대입전형시행계획 찾아보기 ↗</a></div>
    <p class="hint">인재상, 2028학년도 면접 전형, 평가요소, 기출 문항은 각 대학 공식 자료(입학처, 선행학습 영향평가 보고서, 학종 가이드북, 전형시행계획)에서 모았고, 수험생 면접 후기(수만휘 카페, 비공식)는 따로 표시했습니다. 대학마다 '2028 전형 보기'를 누르면 마산제일여고 진학지도부 자료의 해당 대학 화면이 열립니다.</p>
    <div class="chips" id="rgChips">${["전체", ...REGIONS].map((r) => `<button class="chip ${UF.region === r ? "on" : ""}" data-rg="${r}">${r}</button>`).join("")}</div>
    <div class="chips" id="fmChips">${["전체", "서류확인", "제시문", "MMI", "교직적성"].map((r) => `<button class="chip ${UF.fmt === r ? "on" : ""}" data-fm="${r}">${r === "전체" ? "면접 방식 전체" : r}</button>`).join("")}</div>
    <div class="row"><input type="search" id="uq" placeholder="대학 이름 검색" value="${esc(UF.q)}" style="max-width:320px"><button class="chip ${UF.nat ? "on" : ""}" id="natChip">국공립만 보기</button></div>
  </div>
  <div class="card">${MAP_ON ? `<div id="map"></div><p class="src">지도: © OpenStreetMap 기여자. 점을 누르면 대학 정보가 열립니다. 지도 그림은 OpenStreetMap 서버에서 받아 옵니다(학생 자료는 보내지 않음).</p>` : `<div class="row"><button class="btn" id="mapBtn">지도로 보기</button><span class="hint">지도 그림은 OpenStreetMap 서버에서 받아 옵니다. 학생 자료는 보내지 않습니다.</span></div>`}</div>
  <div class="ugrid" id="ugrid"></div>`;
  $$("[data-rg]").forEach((b) => (b.onclick = () => { UF.region = b.dataset.rg; viewUniv(); }));
  $$("[data-fm]").forEach((b) => (b.onclick = () => { UF.fmt = b.dataset.fm; viewUniv(); }));
  $("#uq").oninput = debounce((e) => { UF.q = e.target.value.trim(); drawUGrid(); drawMap(); }, 200);
  $("#natChip").onclick = () => { UF.nat = !UF.nat; viewUniv(); };
  drawUGrid(); drawMap(); const mb = $("#mapBtn"); if (mb) mb.onclick = () => { MAP_ON = true; viewUniv(); };
}
function filteredUnivs() {
  return UNIVS.filter((u) => (UF.region === "전체" || u.region === UF.region) && (UF.fmt === "전체" || (u.interviews || []).some((iv) => (iv.format || "").includes(UF.fmt))) && (!UF.q || (u.name + (u.short || "")).includes(UF.q)) && (!UF.nat || NATIONAL(u)));
}
function drawUGrid() {
  const list = filteredUnivs();
  $("#ugrid").innerHTML = list.length ? list.map((u) => `<div class="ucard" data-u="${u.id}">
    <b>${esc(u.name)}</b> <span class="pill">${esc(u.region)}</span><span class="pill">${esc(u.type || "")}</span><br>
    <span class="hint">${esc(u.city || "")}</span>
    <div style="margin-top:4px">${(u.interviews || []).filter((i) => !isSpecial(i)).length ? [...new Set(u.interviews.filter((i) => !isSpecial(i)).map((i) => i.format))].map((f) => `<span class="pill acc">${esc(f)}</span>`).join("") : (u.interviews || []).length ? `<span class="pill warn">일반 학생 면접 없음</span>` : `<span class="pill warn">면접 전형 없음</span>`}
    <span class="pill">기출 ${(u.questions || []).length}</span>${(u.reviews || []).length ? `<span class="pill">후기 ${u.reviews.length}</span>` : ""}</div></div>`).join("") : `<div class="empty">조건에 맞는 대학이 없습니다.</div>`;
  $$("[data-u]").forEach((el) => (el.onclick = () => showUniv(el.dataset.u)));
}
let LMAP = null, LLAYER = null, leafletP = null;
function loadLeaflet() {
  if (!leafletP) leafletP = new Promise((res, rej) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "vendor/leaflet.css"; document.head.appendChild(css);
    const js = document.createElement("script"); js.src = "vendor/leaflet.js"; js.onload = () => res(window.L); js.onerror = rej; document.head.appendChild(js);
  });
  return leafletP;
}
async function drawMap() {
  const el = $("#map"); if (!el || !MAP_ON) return;
  let L; try { L = await loadLeaflet(); } catch (e) { el.innerHTML = `<div class="empty">지도를 불러오지 못했습니다.</div>`; return; }
  if (!$("#map")) return;
  if (!LMAP || LMAP.getContainer() !== $("#map")) {
    if (LMAP) LMAP.remove();
    LMAP = L.map("map", { scrollWheelZoom: false }).setView([36.4, 127.9], 7);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap", referrerPolicy: "strict-origin-when-cross-origin" }).addTo(LMAP);
  }
  if (LLAYER) LLAYER.remove();
  LLAYER = L.layerGroup().addTo(LMAP);
  const color = { 서울: "#1d4ed8", 경기: "#0f766e", 인천: "#7c3aed", 부산: "#e85d04", 울산: "#b45309", 경남: "#be123c" };
  const other = "#475569";
  const pts = [];
  filteredUnivs().forEach((u) => {
    if (typeof u.lat !== "number" || typeof u.lng !== "number") return;
    pts.push([u.lat, u.lng]);
    L.circleMarker([u.lat, u.lng], { radius: 7, color: "#fff", weight: 2, fillColor: color[u.region] || other, fillOpacity: 0.95 })
      .bindTooltip(esc(u.short || u.name)).on("click", () => showUniv(u.id)).addTo(LLAYER);
  });
  if (pts.length) LMAP.fitBounds(pts, { padding: [30, 30], maxZoom: 12 });
}
function showUniv(id) {
  const u = UMAP[id]; if (!u) return;
  const years = [...new Set((u.questions || []).map((q) => q.year).filter(Boolean))].sort((a, b) => b - a);
  const types = [...new Set((u.questions || []).map((q) => q.type).filter(Boolean))];
  openModal(`
    <h2 style="margin-right:40px">${esc(u.name)} <span class="pill">${esc(u.region)}</span><span class="pill">${esc(u.type || "")}</span></h2>
    <div class="row" style="margin-bottom:8px">
      <a class="btn sm pri" href="${p28link(u)}" target="_blank" rel="noopener">2028 전형 보기 (마산제일여고 자료) ↗</a>
      ${safeUrl(u.admission_url) ? `<a class="btn sm" href="${esc(safeUrl(u.admission_url))}" target="_blank" rel="noopener">입학처 ↗</a>` : ""}
      <a class="btn sm" href="${kakaoMap(u)}" target="_blank" rel="noopener">지도 ↗</a>
    </div>
    <dl class="kv"><dt>위치</dt><dd>${esc(u.address || u.city || "")}${u.campus ? ` <span class="hint">(${esc(u.campus)})</span>` : ""}</dd></dl>
    ${u.talent ? `<h3 style="margin-top:14px">인재상</h3><p>${esc(u.talent.summary)}</p>${(u.talent.keywords || []).map((k) => `<span class="pill acc">${esc(k)}</span>`).join("")} ${srcLink(u.talent.source)}` : ""}
    ${u.doc_eval && u.doc_eval.elements && u.doc_eval.elements.length ? `<h3 style="margin-top:14px">학종 서류평가 요소</h3><table class="t"><tr><th>요소</th><th>비율</th><th>항목</th></tr>${u.doc_eval.elements.map((e) => `<tr><td><b>${esc(e.name)}</b></td><td>${esc(e.weight || "")}</td><td>${esc((e.items || []).join(", "))}</td></tr>`).join("")}</table>${u.doc_eval.note ? `<p class="hint">${esc(u.doc_eval.note)}</p>` : ""} ${srcLink(u.doc_eval.source)}` : ""}
    <h3 style="margin-top:14px">면접 전형 ${u.interviews && u.interviews[0] && u.interviews[0].basis_year ? `<small class="hint">${u.interviews[0].basis_year}학년도 기준</small>` : ""}</h3>
    ${(u.interviews || []).length ? `<table class="t"><tr><th>전형</th><th>방식</th><th>전형 방법</th><th>평가</th></tr>${u.interviews.map((iv) => `<tr><td><b>${esc(iv.track)}</b>${isSpecial(iv) ? ` <span class="pill warn">지원 자격 제한</span>` : ""}<br><span class="hint">${esc(iv.units || "")}</span></td><td>${esc(iv.format || "")}${iv.time_min ? `<br>${iv.time_min}분` : ""}${iv.prep_min ? ` (준비 ${iv.prep_min}분)` : ""}${iv.interviewers ? `<br>면접위원 ${iv.interviewers}명` : ""}</td><td>${esc(iv.stage || "")}${iv.notes ? `<div class="hint">${esc(iv.notes)}</div>` : ""}</td><td>${(iv.eval || []).map((e) => `<b>${esc(e.name)}</b>${e.weight ? " " + esc(e.weight) : ""}${e.desc ? `<div class="hint">${esc(e.desc)}</div>` : ""}`).join("")} ${srcLink(iv.source)}</td></tr>`).join("")}</table>` : `<p class="hint">이 대학은 2028학년도 면접 전형 자료를 찾지 못했거나 면접 전형이 없습니다.</p>`}
    ${u.changes_2028 ? `<div class="note"><b>2028 변경</b>: ${esc(u.changes_2028)}</div>` : ""}
    ${(u.tips || []).length ? `<h3 style="margin-top:14px">대학이 안내한 면접 유의사항</h3><ul>${u.tips.map((t) => `<li>${esc(t.text)} ${srcLink(t.source)}</li>`).join("")}</ul>` : ""}
    ${(u.reviews || []).length ? `<h3 style="margin-top:14px">수험생 면접 후기 <small class="hint">수만휘 카페 '면접+논술 후기' 게시판 · 수험생이 기억으로 남긴 비공식 자료 · ${u.reviews.length}개</small></h3>
      <div class="row"><select id="rvY" style="width:auto"><option value="">전체 학년도</option>${[...new Set(u.reviews.map((r) => r.year).filter(Boolean))].sort((a, b) => b - a).map((y) => `<option>${y}</option>`).join("")}</select><input type="search" id="rvQ" placeholder="학과·낱말 검색" style="max-width:220px"></div><div id="rvList" style="margin-top:8px"></div>` : ""}
    <h3 style="margin-top:14px">우리 학교 선배 면접 후기 <small class="hint">이 PC에만 저장 · 문항 만들 때 함께 씀</small></h3>
    <div id="cuList"></div>
    <div class="row noprint" style="margin-top:6px"><input type="number" id="cuY" placeholder="학년도" style="width:100px" value="${new Date().getFullYear() + (new Date().getMonth() >= 8 ? 1 : 0)}"><input type="text" id="cuU" placeholder="학과" style="width:160px"><input type="text" id="cuQ" class="grow" placeholder="선배가 받은 질문 (학생 이름은 쓰지 마세요)" style="width:auto"><button class="btn sm pri" id="cuAdd">추가</button></div>
    <h3 style="margin-top:14px">기출 문항 <small class="hint">${(u.questions || []).length}개</small></h3>
    ${(u.questions || []).length ? `<div class="row"><select id="pqY" style="width:auto"><option value="">전체 학년도</option>${years.map((y) => `<option>${y}</option>`).join("")}</select>
      <select id="pqT" style="width:auto"><option value="">전체 유형</option>${types.map((t) => `<option>${esc(t)}</option>`).join("")}</select>
      <input type="search" id="pqQ" placeholder="학과·낱말 검색" style="max-width:220px"></div><div id="pqList" style="margin-top:8px"></div>` : `<p class="hint">공식 자료에서 찾은 기출 문항이 없습니다.</p>`}
    ${u.gaps ? `<p class="hint" style="margin-top:10px">자료 공백: ${esc(u.gaps)}</p>` : ""}
    <h3 style="margin-top:14px">출처</h3><ul class="src">${(u.sources || []).map((x) => `<li>${x.year ? x.year + " · " : ""}${safeUrl(x.url) ? `<a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.title || x.url)}</a>` : esc(x.title || "")}</li>`).join("")}</ul>
    <p class="hint">확인일 ${esc(u.checked || "")}</p>`);
  const drawPQ = () => {
    const y = $("#pqY")?.value, t = $("#pqT")?.value, k = ($("#pqQ")?.value || "").trim();
    const list = (u.questions || []).filter((q) => (!y || String(q.year) === y) && (!t || q.type === t) && (!k || (q.q + (q.unit || "") + (q.context || "")).includes(k))).sort((a, b) => (b.year || 0) - (a.year || 0));
    $("#pqList").innerHTML = list.map((q) => `<div class="qcard" style="padding:10px 12px"><div><span class="pill">${q.year || ""}</span><span class="pill">${esc(q.unit || "")}</span><span class="pill acc">${esc(q.type || "")}</span>${isOldBasis(q) ? `<span class="pill bad">현행 미반영 항목 기반</span>` : ""}</div>
      ${q.context ? `<div class="hint">${esc(q.context)}</div>` : ""}<div style="font-weight:700;margin-top:4px">${esc(q.q)}</div>
      ${(q.follow || []).length ? `<div class="hint">꼬리: ${q.follow.map(esc).join(" / ")}</div>` : ""}${q.intent ? `<div class="hint">출제 의도: ${esc(q.intent)}</div>` : ""}
      <div class="src">${esc(q.src_title || "")} ${srcLink(q.source)}</div></div>`).join("") || `<div class="hint">조건에 맞는 문항이 없습니다.</div>`;
  };
  if ($("#pqList")) { drawPQ(); $("#pqY").onchange = drawPQ; $("#pqT").onchange = drawPQ; $("#pqQ").oninput = debounce(drawPQ, 200); }
  drawCustom(u);
  drawReviews(u);
}
function drawReviews(u) {
  const box = $("#rvList"); if (!box) return;
  const draw = () => {
    const y = $("#rvY").value, k = ($("#rvQ").value || "").trim();
    const list = (u.reviews || []).filter((r) => (!y || String(r.year) === y) && (!k || (r.q + (r.unit || "") + (r.track || "")).includes(k))).slice(0, 200);
    box.innerHTML = list.map((r) => `<div class="qcard" style="padding:8px 12px"><span class="pill">${esc(r.year || "")}</span>${r.unit ? `<span class="pill">${esc(r.unit)}</span>` : ""}${r.track ? `<span class="pill">${esc(r.track)}</span>` : ""} <b>${esc(r.q)}</b> ${safeUrl(r.url) ? `<a class="src" href="${esc(safeUrl(r.url))}" target="_blank" rel="noopener noreferrer">[후기]</a>` : ""}</div>`).join("") || `<div class="hint">조건에 맞는 후기가 없습니다.</div>`;
  };
  draw(); $("#rvY").onchange = draw; $("#rvQ").oninput = debounce(draw, 200);
}
function drawCustom(u) {
  const box = $("#cuList"); if (!box) return;
  const arr = (S.custom || {})[u.id] || [];
  box.innerHTML = arr.length ? arr.map((c) => `<div class="qcard" style="padding:8px 12px"><span class="pill">${esc(c.year || "")}</span><span class="pill">${esc(c.unit || "")}</span> <b>${esc(c.q)}</b> <button class="btn sm danger noprint" data-cudel="${c.id}" style="float:right">지우기</button></div>`).join("") : `<p class="hint">아직 없습니다. 선배들이 실제로 받은 질문을 적어 두면 그 대학 문항을 만들 때 우선 반영합니다.</p>`;
  $$("[data-cudel]").forEach((b) => (b.onclick = () => { S.custom[u.id] = arr.filter((c) => c.id !== b.dataset.cudel); save(); drawCustom(u); }));
  const add = $("#cuAdd"); if (add) add.onclick = () => { const q = $("#cuQ").value.trim(); if (!q) return toast("질문을 입력하세요"); S.custom = S.custom || {}; (S.custom[u.id] = S.custom[u.id] || []).push({ id: uid(), year: +$("#cuY").value || "", unit: $("#cuU").value.trim(), q }); save(); $("#cuQ").value = ""; drawCustom(u); };
}
function safeUrl(u) { u = String(u || "").trim(); return /^https?:\/\//i.test(u) ? u : ""; }
function srcLink(url) { url = safeUrl(url); return url ? `<a class="src" href="${esc(url)}" target="_blank" rel="noopener noreferrer">[출처]</a>` : ""; }

// =====================================================================
// ⑤ 도움 자료
// =====================================================================
function viewGuide() { $("#view").innerHTML = `<div class="card">${window.GUIDE_HTML || ""}</div>`; }

// =====================================================================
// ⚙ 설정
// =====================================================================
function viewSettings() {
  const p = AI.provider;
  $("#view").innerHTML = `
  <div class="card">
    <h2>AI 연결</h2>
    <p class="hint">키는 이 브라우저에만 저장되고, 문항을 만들 때 해당 AI 회사로만 직접 전송됩니다.</p>
    <div class="chips">${["gemini", "claude", "openai"].map((k) => `<button class="chip ${k === p ? "on" : ""}" data-prov="${k}">${esc(PROV[k].label)}</button>`).join("")}</div>
    ${p === "gemini" ? `<div class="note"><b>Gemini 무료 키도 쓸 수 있습니다.</b> Google AI Studio에서 카드 없이 받을 수 있고, 분당·하루 요청 수 한도가 있어 요청 사이를 자동으로 4초 띄웁니다. 다만 구글 약관상 무료 사용분은 보낸 내용이 제품 개선에 쓰이고 사람이 검토할 수 있습니다. 이 앱은 보내기 전에 이름·학교명·주민번호·연락처·주소를 가리고 인적사항·출결은 빼지만, '보내기 전 내용 확인 창'을 켜 두고 쓰세요. 결제가 연결된 키는 학습에 쓰이지 않습니다. <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener">약관 보기</a></div>` : `<div class="note blue">${esc(PROV[p].label)} API는 유료이며, 기본 설정에서 API로 보낸 내용을 학습에 쓰지 않는다고 밝히고 있습니다.</div>`}
    <label class="f">API 키</label><input type="password" id="aiKey" value="${esc(AI.keys[p] || "")}" placeholder="키를 붙여 넣으세요" autocomplete="off">
    <div class="hint"><a href="${PROV[p].link}" target="_blank" rel="noopener">${p === "gemini" ? "Google AI Studio에서 무료 키 받기" : "키 받는 곳"} ↗</a></div>
    <label class="f">모델</label><div class="row"><input type="text" id="aiModel" list="mlist" value="${esc(curModel())}" class="grow" style="width:auto"><button class="btn sm" id="aiList">내 키로 쓸 수 있는 모델 불러오기</button></div><datalist id="mlist">${PROV[p].models.map((m) => `<option value="${m}">`).join("")}</datalist>
    <div class="row" style="margin-top:10px">
      <label class="hint"><input type="checkbox" id="aiRemember" ${AI.remember ? "checked" : ""}> 키를 잠금 저장소에 기억하기 (끄면 잠그거나 창을 닫을 때 잊음)</label>
    </div>
    <div class="row" style="margin-top:10px"><button class="btn pri" id="aiSave">저장</button><button class="btn" id="aiTest">연결 시험</button><span id="aiTestOut" class="hint"></span></div>
  </div>
  <div class="card">
    <h2>학생 자료 관리</h2>
    <p class="hint">학생 ${S.students.length}명의 자료가 이 브라우저에 있습니다.</p>
    <div class="row">
      <button class="btn" id="expEnc">암호 걸어 내보내기</button>
      <label class="btn" style="cursor:pointer">불러오기<input type="file" id="impF" accept=".json,.ipenc" hidden></label>
      <button class="btn danger" id="wipe">모든 학생 자료 지우기</button>
    </div>
    <p class="hint">내보낸 파일은 암호 없이는 열 수 없습니다(AES-GCM). 암호를 잊으면 복구할 수 없습니다.</p>
  </div>
  <div class="card"><h3>이 앱에 대해</h3>
    <p class="hint">서버 없이 이 브라우저에서만 돌아가는 웹앱입니다. 대학 자료는 각 대학이 공개한 공식 자료를 정리했으며, 입시 요강은 바뀔 수 있으니 지원 전 반드시 대학 모집요강을 확인하세요. 대학 자료 확인일: ${esc(window.UNIV_DATA_DATE || "")}</p></div>`;
  $$("[data-prov]").forEach((b) => (b.onclick = () => { AI.provider = b.dataset.prov; saveAI(); viewSettings(); }));
  $("#aiSave").onclick = () => { AI.keys[p] = $("#aiKey").value.trim(); AI.models[p] = $("#aiModel").value.trim(); AI.remember = $("#aiRemember").checked; saveAI(); toast("저장했습니다."); };
  $("#aiTest").onclick = async () => {
    const cfg = { provider: p, key: $("#aiKey").value.trim(), model: $("#aiModel").value.trim() || PROV[p].model };
    $("#aiTestOut").innerHTML = `<span class="spin"></span> 시험 중...`;
    try { const t = await callAI("JSON으로만 답하세요.", '{"ok":true} 를 그대로 출력하세요.', cfg); parseJSON(t); $("#aiTestOut").textContent = "연결됐습니다. (저장하려면 '저장'을 누르세요)"; }
    catch (e) { $("#aiTestOut").textContent = "실패: " + (e.message || e); }
  };
  $("#aiList").onclick = async () => {
    const key = $("#aiKey").value.trim(); if (!key) return toast("키를 먼저 넣으세요.");
    try {
      let names = [];
      if (p === "gemini") { const j = await (await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key } })).json(); names = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => m.name.replace(/^models\//, "")).filter((n) => /^gemini/.test(n) && !/image|tts|audio|embedding|live/.test(n)); }
      else if (p === "claude") { const j = await (await fetch("https://api.anthropic.com/v1/models?limit=100", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" } })).json(); names = (j.data || []).map((m) => m.id); }
      else { const j = await (await fetch("https://api.openai.com/v1/models", { headers: { Authorization: "Bearer " + key } })).json(); names = (j.data || []).map((m) => m.id).filter((n) => /^(gpt-|o\d)/.test(n) && !/audio|realtime|transcribe|tts|image|search|embedding/.test(n)); }
      if (!names.length) throw new Error("목록이 비었습니다");
      $("#mlist").innerHTML = names.sort().reverse().map((m) => `<option value="${esc(m)}">`).join("");
      toast(`모델 ${names.length}개를 불러왔습니다. 모델 칸을 누르면 고를 수 있습니다.`, 3500);
    } catch (e) { toast("불러오지 못했습니다: " + (e.message || e), 4000); }
  };
  $("#wipe").onclick = () => { if (confirm("이 브라우저의 모든 학생 자료(생기부, 메모, 문항, 연습 기록, 선배 후기)를 지울까요? 되돌릴 수 없습니다.")) { S.students = []; S.custom = {}; S.active = null; save(); toast("모두 지웠습니다."); viewSettings(); } };
  $("#expEnc").onclick = async () => {
    const pw = await askText("암호 걸어 내보내기", "내보낼 파일의 암호를 정하세요 (10자 이상, 문장형 권장). 잊으면 복구할 수 없습니다.", "", "password"); if (!pw) return; if (pw.length < 10) return toast("10자 이상 암호가 필요합니다.");
    try {
      const blob = await encryptJSON({ v: 1, students: S.students, custom: S.custom || {} }, pw);
      const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `면접준비-학생자료-${new Date().toISOString().slice(0, 10)}.ipenc`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) { toast("내보내지 못했습니다.", 4000); }
  };
  $("#impF").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    if (!f.name.endsWith(".ipenc")) return toast("이 앱에서 내보낸 .ipenc 파일만 불러올 수 있습니다.", 4000);
    try {
      const pw = await askText("파일 암호", "내보낼 때 정한 암호를 입력하세요.", "", "password"); if (!pw) return;
      const data = await decryptJSON(await f.arrayBuffer(), pw);
      const list = (Array.isArray(data.students) ? data.students : []).slice(0, 500).map(cleanStudent);
      const custom = {};
      for (const k in data.custom || {}) { if (!UMAP[k]) continue; custom[k] = (Array.isArray(data.custom[k]) ? data.custom[k] : []).slice(0, 200).map((c) => ({ id: uid(), year: num(c.year, ""), unit: str(c.unit, 100), q: str(c.q, 600) })).filter((c) => c.q); }
      S.students.push(...list); S.custom = S.custom || {}; for (const k in custom) S.custom[k] = (S.custom[k] || []).concat(custom[k]);
      save(); toast(`${list.length}명을 불러왔습니다.`); viewSettings();
    } catch (err) { toast("불러오지 못했습니다. 암호나 파일을 확인하세요.", 4000); }
  };
}
const KDF_IT = 600000;
async function deriveKey(pw, salt, it = KDF_IT) {
  it = Math.min(Math.max(+it || KDF_IT, 100000), 5000000);
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: it, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function encryptJSON(obj, pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await deriveKey(pw, salt, KDF_IT), new TextEncoder().encode(JSON.stringify(obj)));
  return new Blob([new TextEncoder().encode("IPENC2"), salt, iv, new Uint8Array(ct)], { type: "application/octet-stream" });
}
async function decryptJSON(buf, pw) {
  const b = new Uint8Array(buf); if (b.length > 50 * 1024 * 1024) throw new Error("크기");
  const tag = new TextDecoder().decode(b.slice(0, 6)); if (tag !== "IPENC1" && tag !== "IPENC2") throw new Error("형식");
  const salt = b.slice(6, 22), iv = b.slice(22, 34), ct = b.slice(34);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await deriveKey(pw, salt, tag === "IPENC1" ? 250000 : KDF_IT), ct);
  return JSON.parse(new TextDecoder().decode(pt));
}
// 불러온 파일은 그대로 믿지 않고 필드별로 다시 만듦 (ID 재생성, 문자열·길이 제한)
const str = (v, max = 20000) => (typeof v === "string" ? v : v == null ? "" : String(v)).slice(0, max);
const strArr = (v, n = 10, max = 600) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => str(x, max)).filter(Boolean);
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
function cleanQ(q) {
  return { src: ["ai", "rule", "past"].includes(q && q.src) ? q.src : "ai", cat: str(q.cat, 40), q: str(q.q, 600), basis: str(q.basis, 600), area: str(q.area, 80), eval: str(q.eval, 120), frame: strArr(q.frame, 8, 300), answer: str(q.answer, 2000), follow: strArr(q.follow, 6, 300), tip: str(q.tip, 300) };
}
function cleanStudent(x) {
  const appIdMap = {};
  const apps = (Array.isArray(x.apps) ? x.apps : []).slice(0, 6).map((a) => { const id = uid(); appIdMap[str(a.id, 40)] = id; return { id, univ: str(a.univ, 40), trackIdx: num(a.trackIdx, -1), track: str(a.track, 200), unit: str(a.unit, 100) }; });
  const gen = {};
  for (const k in x.gen || {}) { const id = appIdMap[k]; const g = x.gen[k]; if (!id || !g) continue; gen[id] = { at: num(g.at, Date.now()), mode: g.mode === "ai" ? "ai" : "rule", model: str(g.model, 80), summary: g.summary ? { strengths: strArr(g.summary.strengths, 5, 200), risks: strArr(g.summary.risks, 5, 200) } : null, questions: (Array.isArray(g.questions) ? g.questions : []).slice(0, 30).map(cleanQ).filter((q) => q.q) }; }
  return { id: uid(), alias: str(x.alias, 40) || "학생", maskName: str(x.maskName, 20), hope: str(x.hope, 100), memo: str(x.memo, 20000),
    sections: Object.fromEntries(SEC_KEYS.map((k) => [k, str((x.sections || {})[k], 50000)])), apps, gen,
    mock: (Array.isArray(x.mock) ? x.mock : []).slice(-50).map((m) => ({ at: num(m.at), appId: appIdMap[str(m.appId, 40)] || "", n: num(m.n), score: num(m.score), max: num(m.max), note: str(m.note, 300) })), created: num(x.created, Date.now()) };
}

// ---------- 시작 ----------
$("#lockBtn").onclick = () => { persistQ.then(() => { lockNow(); toast("잠갔습니다."); }); };
window.addEventListener("pagehide", () => stopMock());
window.closeModal = closeModal;
window.addEventListener("beforeprint", () => $$("details").forEach((d) => (d.open = true)));
go("students");
