/* 면접 준비 도우미 - 서버 없는 정적 웹앱 (교사용).
   지역·학교·학과를 고르면 면접 문제를 보고 인쇄. 생기부 PDF는 브라우저 안에서만 읽고 저장하지 않음. AI 호출은 사용자가 넣은 키로 브라우저에서 직접. */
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
// 전형 이름만 본다(모집단위 설명에 군사학과·농어촌 등이 섞여 있어도 일반 전형일 수 있음). 일반·전 전형을 함께 적은 묶음 전형은 일반으로
const isSpecial = (iv) => { const t = String(iv.track || ""); return SPECIAL.test(t) && !/일반|전 전형|교직|면접형|지역인재|동일 방식|인재전형/.test(t); };
// 마산제일여고 자료는 복제·2차 가공 금지라 첫 화면 링크만 연결 (대학별 바로가기 키를 쓰지 않음)
function p28link() { return P28; }
function kakaoMap(u) { return "https://map.kakao.com/?q=" + encodeURIComponent(u.name); }
const OLD_TYPES = /자기소개서|자소서|수상|독서활동|독서 활동|읽은 책|자율동아리|개인봉사/;
function isOldBasis(q) { return (q.year && q.year <= 2023 && OLD_TYPES.test((q.q || "") + (q.context || ""))); }

const SEC_KEYS = ["자율", "동아리", "진로", "봉사", "세특", "행특", "독서", "기타"];
const SEC_LABEL = { 자율: "자율(·자치)활동", 동아리: "동아리활동", 진로: "진로활동", 봉사: "봉사활동", 세특: "교과 세부능력 및 특기사항", 행특: "행동특성 및 종합의견", 독서: "독서활동(대입 미반영, 참고용)", 기타: "기타(분류 안 된 글)" };
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function appInterview(a) { const u = UMAP[a.univ]; if (!u) return null; const ivs = u.interviews || []; if (a.trackIdx >= 0 && ivs[a.trackIdx]) return ivs[a.trackIdx]; return ivs.find((iv) => !isSpecial(iv)) || null; }

// ---------- 저장: 고른 지역·학교·학과, 선배 후기(학생 정보 아님)만 이 브라우저에. 생기부는 저장하지 않음 ----------
// 예전 판의 잠금 암호(학생 목록) 저장분은 더 쓰지 않으므로 지움
try { localStorage.removeItem("ip.enc.v1"); localStorage.removeItem("ip.v1"); } catch (e) {}
const LS_SEL = "ip.sel.v1", LS_CUSTOM = "ip.custom.v1", LS_AI = "ip.ai.v1", LS_AIKEY = "ip.aikey.v1";
const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") || d; } catch (e) { return d; } };
let SEL = Object.assign({ region: "전체", univ: "", unit: "", track: -1, rev: true, old: false, lines: false, gen: false }, jget(LS_SEL, {}));
SEL.gen = false;
function saveSel() { try { localStorage.setItem(LS_SEL, JSON.stringify(SEL)); } catch (e) {} }
const S = { custom: jget(LS_CUSTOM, {}) };
function save() { try { localStorage.setItem(LS_CUSTOM, JSON.stringify(S.custom || {})); } catch (e) {} }
let AI = loadAI();
// AI 키: 기본은 이 화면(메모리)에만 두고, '기억하기'를 켠 경우에만 localStorage에 둠
function loadAI() {
  const o = Object.assign({ provider: "claude", models: {}, remember: false, count: 10, geminiPaidFor: "" }, jget(LS_AI, {}));
  let k = null; try { k = JSON.parse(localStorage.getItem(LS_AIKEY) || "null"); sessionStorage.removeItem(LS_AIKEY); } catch (e) {}
  o.keys = (o.remember && k) || {};
  if (!o.remember) { try { localStorage.removeItem(LS_AIKEY); } catch (e) {} }
  return o;
}
// Gemini 결제 연결 표시는 표시할 때의 키에만 붙음(키를 바꾸면 다시 표시해야 함). 교사 본인 확인이며 앱이 검증하지는 못함
const keyTag = (k) => { k = String(k || ""); let h = 0; for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0; return k.length + ":" + h.toString(36); };
function geminiPaidOk(key) { return !!key && AI.geminiPaidFor === keyTag(key); }
function setGeminiPaid(key, on) { AI.geminiPaidFor = on && key ? keyTag(key) : ""; }
function saveAI() {
  // 키 지우기를 먼저, 따로 (설정 저장이 실패해도 키는 지워지게)
  if (!AI.remember) { try { localStorage.removeItem(LS_AIKEY); } catch (e) {} }
  try { sessionStorage.removeItem(LS_AIKEY); } catch (e) {}
  const { provider, models, remember, count } = AI;
  try { localStorage.setItem(LS_AI, JSON.stringify({ provider, models, remember, count, geminiPaidFor: AI.remember ? AI.geminiPaidFor || "" : "" })); } catch (e) {}
  if (AI.remember) { try { localStorage.setItem(LS_AIKEY, JSON.stringify(AI.keys || {})); } catch (e) { toast("키를 이 PC에 기억하지 못했습니다."); } }
}
// 생기부: 이 화면(메모리)에만. 새로고침·닫기 하면 사라짐
let SG = null;
let SG_GEN = 0; // 학생을 바꾸거나 지우면 올라감: 늦게 도착한 PDF·AI 결과를 버리는 데 씀
let AI_CTRL = null; // 진행 중인 AI 요청(학생을 바꾸거나 지우면 취소)
function stopSgWork() { if (document.getElementById("payload")) closeModal(); SG_GEN++; if (typeof PDF_JOB !== "undefined") PDF_JOB++; if (AI_CTRL) { try { AI_CTRL.abort(); } catch (e) {} AI_CTRL = null; } }
function blankSG() { stopSgWork(); return { sections: Object.fromEntries(SEC_KEYS.map((k) => [k, ""])), memo: "", maskName: "", maskOthers: "", schools: [], hope: "", file: "", result: null }; }
window.addEventListener("beforeunload", (e) => { if (SG && (SG.result || SEC_KEYS.some((k) => SG.sections[k]))) { e.preventDefault(); e.returnValue = ""; } });

// ---------- 탭 ----------
const TABS = { find: viewFind, sgb: viewSgb, univ: viewUniv, guide: viewGuide, settings: viewSettings };
function go(tab) {
  if (!TABS[tab]) tab = "find";
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  TABS[tab](); window.scrollTo(0, 0);
}
$$("#tabs button").forEach((b) => b.addEventListener("click", () => go(b.dataset.tab)));

// ---------- 지역 → 학교 → 학과 고르기 (두 화면이 함께 씀) ----------
const NOT_UNIT = /^(공통|전체|전 모집단위|전모집단위|모든 모집단위|-)?$/;
function unitsOf(u) {
  const cnt = {};
  [...(u.questions || []), ...(u.reviews || [])].forEach((q) => { const x = String(q.unit || "").trim(); if (!NOT_UNIT.test(x) && x.length <= 30) cnt[x] = (cnt[x] || 0) + 1; });
  return Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || a.localeCompare(b, "ko"));
}
const FAM = [["의약", /의예|치의|한의|약학|수의|간호|의학|의과|보건|임상|물리치료|작업치료|방사선|치위생|응급|의약/], ["사범", /교육|사범|교대|유아|초등/],
  ["예체능", /미술|디자인|음악|체육|스포츠|무용|연기|영화|공연|애니|만화|사진|패션|예체능|예술/],
  ["자연", /공학|공과|기계|전기|전자|컴퓨터|소프트|화학|물리|생명|수학|통계|건축|토목|환경|에너지|반도체|신소재|산업|정보|데이터|인공지능|AI|항공|자동차|로봇|식품|농|생물|지구|천문|해양|자연|이과|이공|과학/],
  ["인문", /경영|경제|행정|법|정치|외교|국어|국문|영어|영문|사학|역사|철학|심리|사회|미디어|언론|신문|광고|문헌|어문|문학|중국|일본|독어|불어|무역|회계|관광|호텔|복지|인문|문과|상경|신학|종교/]];
function famOf(t) { t = String(t || ""); for (const [k, re] of FAM) if (re.test(t)) return k; return ""; }
const FAM_WORD = /^(인문|자연|의약|사범|예체능|인문계열|자연계열|의약계열|인문사회|자연과학|공학|상경|인문·사회|이공|공과대학)$/;
function stemUnit(x) { return String(x || "").replace(/\s/g, "").replace(/(학과|학부|전공|계열|대학)$/g, "").replace(/과$/, ""); }
// 질문이 고른 학과와 얼마나 맞는지: 3 학과, 2 계열, 1 공통, 0 다른 학과
function unitLevel(qUnit, sel) {
  const qu = String(qUnit || "").trim();
  if (NOT_UNIT.test(qu)) return 1;
  if (!sel) return 3;
  const a = stemUnit(qu), b = stemUnit(sel);
  if (a && b && a === b) return 3;
  // '경영' → '경영정보'처럼 이름이 겹치기만 하면 비슷한 학과(2)로
  if (a && b && (a.includes(b) || b.includes(a))) return 2;
  const fs = famOf(sel);
  if (FAM_WORD.test(qu.replace(/\s/g, ""))) return famOf(qu) === fs || (fs && qu.includes(fs)) ? 2 : (/공학|이공|자연/.test(qu) && fs === "자연") || (/인문|상경|사회/.test(qu) && fs === "인문") ? 2 : 0;
  return fs && famOf(qu) === fs ? 2 : 0;
}
function selUniv() { return UMAP[SEL.univ] || null; }
// 학교 상태: 면접 없음 / 공식 문항 없음 / 공식 n개
function univStatus(u) {
  const all = u.interviews || [], gen = all.filter((iv) => !isSpecial(iv));
  if (!all.length) return { cls: "none", label: "면접 없음" };
  if (!gen.length) return { cls: "none", label: "일반 학생 면접 없음" };
  const n = (u.questions || []).length + (u.edu || []).length;
  return n ? { cls: "", label: `문항 ${n}` } : { cls: "zero", label: "공개 문항 없음" };
}
let UPICK_OPEN = false; // 학교를 고른 뒤 '학교 바꾸기'로 목록 다시 펼치기
function selectorHTML() {
  const regs = ["전체", ...REGIONS];
  const list = UNIVS.filter((u) => SEL.region === "전체" || u.region === SEL.region);
  const u = selUniv();
  const ivs = u ? (u.interviews || []).map((iv, i) => ({ iv, i })).sort((x, y) => isSpecial(x.iv) - isSpecial(y.iv)) : [];
  const showList = !u || UPICK_OPEN;
  const allMode = SEL.region === "전체";
  return `<div class="card noprint">
    <div class="step"><span class="n">1</span><div class="grow"><b>지역</b><div class="chips">${regs.map((r) => `<button class="chip ${SEL.region === r ? "on" : ""}" data-sreg="${esc(r)}">${esc(r)}</button>`).join("")}</div></div></div>
    <div class="step"><span class="n">2</span><div class="grow"><b>학교</b> <span class="hint">${list.length}곳</span>
      ${u ? `<div class="row" style="margin-top:4px"><span class="uchip on">${esc(u.name)}<small>${esc(univStatus(u).label)}</small></span><button class="btn sm" id="uOpen">${UPICK_OPEN ? "목록 접기" : "학교 바꾸기"}</button></div>` : ""}
      <div id="uPick" ${showList ? "" : "hidden"}>
        <input type="search" id="uFind" placeholder="학교 이름으로 찾기 (예: 창원, 부산대)" style="margin-top:6px;max-width:420px" autocomplete="off">
        <div class="uchips" id="uChips">${list.map((x) => { const st = univStatus(x); return `<button class="uchip ${st.cls} ${x.id === SEL.univ ? "on" : ""}" data-su="${esc(x.id)}" data-nm="${esc(x.name + " " + (x.short || "") + " " + (x.city || ""))}" ${allMode ? "hidden" : ""}>${esc(x.name)}${allMode ? ` <span class="hint">${esc(x.region)}</span>` : ""}<small>${esc(st.label)}</small></button>`; }).join("")}</div>
        <p class="hint" id="uChipsHint" ${allMode ? "" : "hidden"}>위에서 지역을 누르거나 학교 이름을 입력하세요.</p>
      </div></div></div>
    ${u && ivs.length ? `<div class="step"><span class="n">3</span><div class="grow"><b>면접 전형</b>
      <div class="chips"><button class="chip sm ${SEL.track < 0 ? "on" : ""}" data-st="-1">자동</button>${ivs.map(({ iv, i }) => `<button class="chip sm ${SEL.track === i ? "on" : ""}" data-st="${i}">${esc(iv.track)}${isSpecial(iv) ? " · 지원 자격 제한" : ""}</button>`).join("")}</div></div></div>` : ""}
    <div class="step"><span class="n">${u && ivs.length ? 4 : 3}</span><div class="grow"><b>학과·모집단위</b> <span class="hint">비우면 그 학교 전체 질문</span>
      <input type="search" id="selUnit" value="${esc(SEL.unit)}" placeholder="예: 기계공학, 간호, 경영" style="margin-top:4px;max-width:420px" autocomplete="off">
      ${u ? `<div class="chips" style="margin-top:6px">${unitsOf(u).slice(0, 14).map((x) => `<button class="chip sm" data-sunit="${esc(x)}">${esc(x)}</button>`).join("")}</div>` : ""}
    </div></div>
  </div>`;
}
// rerender: 학교·지역·전형이 바뀔 때 화면 전체 / onUnit: 학과 글자만 바뀔 때 (입력 칸은 그대로 두고 결과만 다시 그림)
function pickUniv(id) { if (SEL.univ !== id) { SEL.univ = id; SEL.track = -1; SEL.unit = ""; } UPICK_OPEN = false; const u = UMAP[id]; if (u && SEL.region !== "전체" && SEL.region !== u.region) SEL.region = u.region; saveSel(); }
function bindSelector(rerender, onUnit) {
  $$("[data-sreg]").forEach((b) => (b.onclick = () => { SEL.region = b.dataset.sreg; const u = selUniv(); if (u && SEL.region !== "전체" && u.region !== SEL.region) { SEL.univ = ""; SEL.track = -1; SEL.unit = ""; } UPICK_OPEN = true; saveSel(); rerender(); }));
  $$("[data-su]").forEach((b) => (b.onclick = () => { pickUniv(b.dataset.su); rerender(); }));
  const uo = $("#uOpen"); if (uo) uo.onclick = () => { UPICK_OPEN = !UPICK_OPEN; rerender(); };
  const uf = $("#uFind");
  if (uf) uf.oninput = () => {
    const k = uf.value.replace(/\s/g, "").toLowerCase(); const all = SEL.region === "전체"; let shown = 0;
    $$("#uChips [data-su]").forEach((b) => { const ok = k ? b.dataset.nm.replace(/\s/g, "").toLowerCase().includes(k) : !all; b.hidden = !ok; if (ok) shown++; });
    const h = $("#uChipsHint"); if (h) { h.hidden = !!shown; h.textContent = k ? "맞는 학교가 없습니다." : "위에서 지역을 누르거나 학교 이름을 입력하세요."; }
  };
  $$("[data-st]").forEach((b) => (b.onclick = () => { SEL.track = +b.dataset.st; saveSel(); rerender(); }));
  const un = $("#selUnit");
  if (un) {
    const univAt = SEL.univ;
    const apply = () => { if (!un.isConnected || SEL.univ !== univAt) return; const v = un.value.trim(); if (v === SEL.unit) return; SEL.unit = v; saveSel(); if (onUnit) onUnit(); };
    const later = debounce(apply, 400);
    un.addEventListener("input", (e) => { if (!e.isComposing) later(); });
    un.addEventListener("compositionend", later);
    un.addEventListener("change", apply);
  }
  $$("[data-sunit]").forEach((b) => (b.onclick = () => { SEL.unit = b.dataset.sunit; if (un) un.value = SEL.unit; saveSel(); if (onUnit) onUnit(); }));
}
function selApp() { return { id: "sel", univ: SEL.univ, unit: SEL.unit, trackIdx: SEL.track, track: (appInterview({ univ: SEL.univ, trackIdx: SEL.track }) || {}).track || "" }; }

// 공식 자료에 질문이 없을 때 보여 줄 일반 예상 문항 (이 앱 제공)
const GENERIC = {
  서류확인: ["우리 대학, 이 학과에 지원한 동기를 말해 보세요.", "생기부 활동 중 가장 의미 있었던 탐구 활동 하나를 골라, 계기와 과정, 배운 점을 말해 보세요.", "그 활동에 쓰인 교과 개념을 설명해 보세요.", "고등학교 때 가장 열심히 공부한 과목과 그 이유는 무엇인가요?", "진로와 관련해 선택한 과목과 그 과목에서 배운 점을 말해 보세요.", "모둠 활동에서 의견이 맞지 않았던 경험과 해결 방법을 말해 보세요.", "본인의 강점과 보완할 점을 하나씩 말해 보세요.", "입학 후 학업 계획과 졸업 후 진로를 말해 보세요."],
  제시문: ["제시문의 핵심 주장을 요약하고, 그 근거를 말해 보세요.", "제시문 두 개의 관점을 비교하고 본인의 입장을 근거와 함께 말해 보세요.", "제시문의 개념을 다른 사례에 적용해 설명해 보세요.", "본인 주장의 한계나 반론은 무엇이 있을까요?"],
  MMI: ["친구가 부정행위를 하는 것을 보았다면 어떻게 하겠습니까?", "의료 자원이 한정된 상황에서 환자 우선순위를 어떻게 정해야 할까요?", "팀 과제에서 참여하지 않는 팀원이 있을 때 어떻게 하겠습니까?", "본인의 실수로 다른 사람이 피해를 입었다면 어떻게 대처하겠습니까?"],
  교직적성: ["교사가 되고 싶은 이유와 본인이 생각하는 좋은 교사는 무엇인가요?", "수업에 참여하지 않는 학생이 있다면 어떻게 지도하겠습니까?", "학교폭력 상황을 알게 되었을 때 교사로서 어떻게 대처하겠습니까?", "교육 봉사나 멘토링 경험에서 배운 점을 말해 보세요."],
};

// =====================================================================
// ① 면접 문제 찾기
// =====================================================================
function viewFind() {
  $("#view").innerHTML = selectorHTML() + `<div id="res"></div>`;
  bindSelector(viewFind, drawFindRes);
  drawFindRes();
}
function drawFindRes() {
  const u = selUniv(); const box = $("#res"); if (!box) return;
  box.innerHTML = u ? findResultHTML(u) : `<div class="card empty">지역을 누르고 학교를 고르면 그 학교의 면접 문제가 나옵니다.<br><br>생기부로 맞춤 질문을 만들려면 위의 <b>② 생기부로 질문 만들기</b>로 가세요.</div>`;
  if (u) bindFind(u);
}
// 공식 문항의 종류: 실제 기출 / 대학이 공개한 예시·예상 문항
function qKind(q) { if (q.kind === "기출" || q.kind === "예시") return q.kind; return /예시|예상|사례|가이드|안내|연습|샘플|사전\s*공개|질문지/.test((q.src_title || "") + " " + (q.track || "") + " " + (q.context || "")) ? "예시" : "공개"; }
const KIND_LABEL = { 기출: "대학 공개 실제 기출", 예시: "대학 공개 예시", 공개: "대학 공개 문항" };
// 고른 전형이 일반 전형이면 재외국민·특성화고 등 자격 제한 전형 문항은 숨김
// 일반 전형을 고르면 자격 제한 전형 문항을 숨기고, 자격 제한 전형을 고르면 공통 문항과 그 전형 문항만 보여 줌.
// 일반 학생 면접이 아예 없는 학교(iv 없음)는 걸러 내지 않고 전형 이름을 붙여 다 보여 줌.
const SPECIAL_G = new RegExp(SPECIAL.source, "g");
const TRK_STOP = /^(학생부|학생부종합|학생부교과|종합|교과|수시|정시|정원외|정원내|실기|실적|실기실적|위주|기반|서류|일반|면접|전형|모집|학과|계열|공통)$/;
function trkTokens(t) { return String(t || "").replace(/[()（）·\/,\[\]~:]/g, " ").split(/\s+/).map((w) => w.replace(/(전형|면접형|면접)$/, "")).filter((w) => w.length >= 2 && !TRK_STOP.test(w)); }
const TRK_COMMON = /공통|전\s*전형|모든\s*전형|전형\s*공통/;
function trackGeneric(q) { const qt = String(q.track || ""); return !qt.trim() || TRK_COMMON.test(qt) || !trkTokens(qt).length; }
function trackMatch(q, iv) { if (trackGeneric(q)) return true; const tk = trkTokens(iv.track); return !tk.length || tk.some((w) => String(q.track).includes(w)); }
function trackOk(q, iv, explicit) {
  const qs = isSpecial({ track: q.track });
  if (!iv) return true;
  if (!isSpecial(iv)) return !qs && (!explicit || trackMatch(q, iv));
  if (!qs) return trackGeneric(q);
  const kw = String(iv.track || "").match(SPECIAL_G) || [];
  return kw.some((k) => String(q.track || "").includes(k));
}
const SRC_ORDER = { official: 0, edu: 1, custom: 2 };
function collectQs(u) {
  const a = selApp(); const iv = appInterview(a);
  const mine = ((S.custom || {})[u.id] || []).map((c) => ({ year: c.year, unit: c.unit || "공통", type: "선배 후기", q: c.q, src: "custom" }));
  const off = (u.questions || []).filter((q) => (SEL.old || !isOldBasis(q)) && trackOk(q, iv, a.trackIdx >= 0)).map((q) => Object.assign({}, q, { src: "official", kind: qKind(q) }));
  const edu = SEL.rev ? (u.edu || []).filter((q) => trackOk(q, iv, a.trackIdx >= 0)).map((r) => Object.assign({}, r, { type: "수험생 후기", src: "edu" })) : [];
  const all = [...mine, ...off, ...edu].map((q) => Object.assign(q, { lv: unitLevel(q.unit, a.unit) }));
  const pick = (lv) => all.filter((q) => q.lv === lv).sort((x, y) => (SRC_ORDER[x.src] ?? 3) - (SRC_ORDER[y.src] ?? 3) || (x.kind === "기출" ? 0 : 1) - (y.kind === "기출" ? 0 : 1) || (y.year || 0) - (x.year || 0));
  return { unit: pick(3), fam: a.unit ? pick(2) : [], common: pick(1) };
}
const SRC_PILL = {
  official: (q) => `<span class="pill ${q.kind === "기출" ? "ok" : ""}">${KIND_LABEL[q.kind] || "대학 공개 문항"} ${esc(q.year || "")}</span>`,
  edu: (q) => `<span class="pill warn">교육청 수험생 후기 ${esc(q.year || "")}</span>`,
  custom: (q) => `<span class="pill acc">우리 학교 선배 ${esc(q.year || "")}</span>`,
  generic: () => `<span class="pill">이 앱이 만든 연습 문항</span>` };
const SRC_NAME = { "official-기출": "대학 공개 실제 기출", "official-예시": "대학 공개 예시", "official-공개": "대학 공개 문항(선행학습 영향평가 보고서 등)", official: "대학 공식 자료", edu: "교육청 면접 후기 자료(수험생 기억)", custom: "우리 학교 선배 후기", generic: "이 앱의 일반 연습 문항" };
// 인쇄·연습에서 뺀 문항 (다시 그려도 유지)
const UNPICK = new Set();
const pickKey = (q) => [SEL.univ, q.src, q.year || "", q.track || "", q.src_title || "", q.q].join("|");
function fqHTML(q, n) {
  const key = pickKey(q); const on = !UNPICK.has(key);
  let host = ""; try { host = q.source ? new URL(q.source).hostname : ""; } catch (e) {}
  const srcTxt = [q.src_title || (q.src === "edu" ? q.edu_src || "" : "") || host, q.year && q.src !== "generic" ? q.year + "학년도" : ""].filter(Boolean).join(" · ");
  return `<div class="qcard fq ${on ? "" : "unpicked"}" data-fq data-src="${esc(q.src === "official" ? "official-" + q.kind : q.src)}" data-key="${esc(key)}">
    <div class="qhead"><label class="noprint" title="인쇄·연습에 넣기"><input type="checkbox" class="pick" ${on ? "checked" : ""}></label><span class="qnum">${on ? n : "–"}</span><div class="qtext">${esc(q.q)}</div></div>
    <div style="margin:4px 0 0 38px">${(SRC_PILL[q.src] || SRC_PILL.generic)(q)}${q.unit && !NOT_UNIT.test(q.unit) ? `<span class="pill">${esc(q.unit)}</span>` : ""}${q.track && q.src !== "generic" ? `<span class="pill">${esc(String(q.track).slice(0, 40))}</span>` : ""}${q.type && q.src === "official" ? `<span class="pill">${esc(q.type)}</span>` : ""}${q.src === "official" && isOldBasis(q) ? `<span class="pill bad">현행 미반영 항목 기반</span>` : ""}
      ${q.context ? `<div class="hint">${esc(q.context)}</div>` : ""}
      ${(q.follow || []).length ? `<div class="hint">꼬리질문: ${q.follow.map(esc).join(" / ")}</div>` : ""}
      ${q.intent ? `<div class="hint">출제 의도: ${esc(q.intent)}</div>` : ""}
      ${srcTxt || q.source ? `<div class="src">출처: ${esc(srcTxt)} ${q.source ? srcLink(q.source) : ""}</div>` : ""}
      ${SEL.lines ? `<div class="lines"><i></i><i></i><i></i></div>` : ""}
    </div></div>`;
}
function ivSummaryHTML(u) {
  const a = selApp(); const iv = appInterview(a);
  const ivs = (u.interviews || []).filter((x) => !isSpecial(x));
  return `<div class="card">
    <div class="row"><h2 class="grow" style="margin:0">${esc(u.name)}${SEL.unit ? ` · ${esc(SEL.unit)}` : ""} <small class="hint">면접 예상 문항</small></h2>
      <div class="row noprint"><button class="btn sm" data-uinfo="${esc(u.id)}">대학 정보</button>${safeUrl(u.admission_url) ? `<a class="btn sm" href="${esc(safeUrl(u.admission_url))}" target="_blank" rel="noopener noreferrer">입학처 ↗</a>` : ""}</div></div>
    ${iv ? `<dl class="kv" style="margin-top:8px"><dt>면접 전형</dt><dd><b>${esc(iv.track)}</b> · ${esc(iv.format || "")}${num(iv.time_min) ? ` · ${num(iv.time_min)}분` : ""}${num(iv.prep_min) ? ` (준비 ${num(iv.prep_min)}분)` : ""} ${yearPill(iv.basis_year, iv)}</dd>
      ${iv.stage ? `<dt>전형 방법</dt><dd>${esc(iv.stage)}</dd>` : ""}
      ${(iv.eval || []).length ? `<dt>평가</dt><dd>${iv.eval.map((e) => `${esc(e.name)}${e.weight ? " " + esc(e.weight) : ""}`).join(" · ")}</dd>` : ""}
      ${iv.notes ? `<dt>특징</dt><dd class="hint">${esc(iv.notes)}</dd>` : ""}</dl>`
      : `<p class="hint">${ivs.length ? "" : (u.interviews || []).length ? "일반 학생이 볼 수 있는 면접 전형이 없습니다(지원 자격 제한 전형만 있음)." : "2028학년도 면접 전형이 없거나 자료를 찾지 못했습니다."}</p>`}
    ${u.talent && u.talent.summary ? `<p style="margin:8px 0 0"><b>인재상</b> ${esc(u.talent.summary)}</p>` : ""}
    ${(u.tips || []).length ? `<details class="noprint"><summary>대학이 안내한 면접 유의사항 ${u.tips.length}개</summary><ul>${u.tips.map((t) => `<li>${esc(t.text)}</li>`).join("")}</ul></details>` : ""}
  </div>`;
}
// 전형의 기준 학년도 표시: 2028이 아니면 '2028 계획 미확인'으로 알림
function yearPill(y, iv) {
  const mix = iv && num(y, 0) >= 2028 && /2027/.test(String(iv.notes || "") + String(iv.stage || "") + String(iv.track || "") + JSON.stringify(iv.eval || []));
  if (mix) return `<span class="pill warn">2028 계획 + 일부 2027 자료 · 출처 확인</span>`;
  y = num(y, 0); if (!y) return `<span class="pill warn">기준 학년도 미확인</span>`;
  return y >= 2028 ? `<span class="pill ok">${y}학년도 자료 기준</span>` : `<span class="pill warn">${y}학년도 자료 · 2028 미확인</span>`;
}
function findResultHTML(u) {
  const g = collectQs(u);
  const total = g.unit.length + g.fam.length + g.common.length;
  let n = 0;
  const sec = (title, hint, arr) => arr.length ? `<div class="card"><h3>${title} <small class="hint">${arr.length}개 · ${hint}</small></h3>${arr.map((q) => fqHTML(q, ++n)).join("")}</div>` : "";
  const iv = appInterview(selApp());
  const fmt = iv ? (/제시문/.test(iv.format) ? "제시문" : /MMI/.test(iv.format) ? "MMI" : /교직/.test(iv.format) ? "교직적성" : "서류확인") : "서류확인";
  const st = univStatus(u);
  const offN = (u.questions || []).length;
  const generic = SEL.gen ? GENERIC[fmt].map((q) => ({ q, src: "generic" })) : [];
  const links = u.revLinks || [];
  return `<div class="print-head">${esc(u.name)}${SEL.unit ? " " + esc(SEL.unit) : ""} 면접 예상 문항 · ${new Date().toLocaleDateString("ko-KR")} · 출처: <span id="phSrc"></span></div>
  ${ivSummaryHTML(u)}
  ${st.cls === "none" ? `<div class="note red"><b>${esc(st.label)}</b>: ${esc(String(u.gaps || "").slice(0, 160))}</div>` : !offN ? `<div class="note"><b>이 학교는 대학이 공개한 면접 문항을 찾지 못했습니다.</b> ${esc(String(u.gaps || "").slice(0, 160))}</div>` : ""}
  <div class="card noprint">
    <div class="row">
      ${(u.edu || []).length ? `<label class="hint"><input type="checkbox" id="optRev" ${SEL.rev ? "checked" : ""}> 교육청 면접 후기 자료 포함 (수험생 기억, 비공식)</label>` : ""}
      <label class="hint"><input type="checkbox" id="optOld" ${SEL.old ? "checked" : ""}> 2023학년도 이전 자소서·수상·독서 질문도 보기</label>
      <label class="hint"><input type="checkbox" id="optLines" ${SEL.lines ? "checked" : ""}> 인쇄할 때 답변 메모 칸</label>
      <span class="grow"></span>
      <button class="btn sm" id="pickAll">모두 선택</button><button class="btn sm" id="pickNone">모두 해제</button>
      <button class="btn sm" id="practice">연습하기(타이머)</button>
      <button class="btn pri sm" id="printFind">선택한 문항 인쇄 / PDF</button>
    </div>
    <p class="hint" style="margin:6px 0 0">문항 앞 상자를 끄면 인쇄·연습에서 빠집니다. <b>공식 기출</b>은 실제 면접에 나온 문항, <b>대학 공개 예시</b>는 대학이 연습용으로 공개한 문항입니다. 생기부에 맞춘 질문은 <a href="#" id="toSgb">② 생기부로 질문 만들기</a>에서 만드세요.</p>
  </div>
  ${SEL.unit ? sec(`${esc(SEL.unit)} 질문`, "학과 이름이 같은 문항", g.unit) : sec("이 학교 질문", "학과 구분 있는 문항", g.unit)}
  ${sec("비슷한 학과·같은 계열 질문", `${esc(famOf(SEL.unit) || "계열")} 문항`, g.fam)}
  ${sec("공통 질문", "모든 학과 공통", g.common)}
  ${total < 6 || SEL.gen ? `<div class="card noprint"><div class="row"><span class="grow hint">${total ? `지금 고른 조건에 맞는 문항이 ${total}개뿐입니다.` : offN ? "지금 고른 조건에 맞는 문항이 없습니다." : "이 학교는 공개 문항이 없습니다."} 면접 유형(${fmt})에 맞춘 일반 연습 문항을 따로 볼 수 있습니다(이 학교 기출 아님).</span><button class="btn sm" id="genToggle">${SEL.gen ? "일반 연습 문항 숨기기" : "일반 연습 문항 보기"}</button></div></div>` : ""}
  ${generic.length ? `<div class="card"><h3>일반 연습 문항 <small class="hint">이 앱이 면접 유형(${fmt})에 맞춰 만든 문항 · 이 학교 기출 아님</small></h3>${generic.map((q) => fqHTML(q, ++n)).join("")}</div>` : ""}
  ${!total && !generic.length ? `<div class="card empty">조건에 맞는 문항이 없습니다. 학과 칸을 비워 보세요.</div>` : ""}
  ${links.length ? `<div class="card noprint"><details><summary>수험생 면접 후기 원글 바로가기 ${links.length}건 <span class="hint">(수만휘 카페 · 비공식 · 카페 회원만 볼 수 있는 글도 있음)</span></summary>
    <p class="hint">질문 내용은 이 앱에 옮기지 않고 원글 주소만 모았습니다. 눌러서 원글에서 확인하세요.</p>
    <div class="rvlinks">${links.slice(0, 120).map((r) => safeNaver(r.url) ? `<a href="${esc(safeNaver(r.url))}" target="_blank" rel="noopener noreferrer">${esc(r.year || "")} ${esc(r.unit || "학과 미상")}${r.track ? " · " + esc(r.track) : ""}</a>` : "").join("")}</div></details></div>` : ""}`;
}
function pickedQs() { return $$("[data-fq]").filter((c) => $(".pick", c).checked).map((c) => $(".qtext", c).textContent); }
function bindFind(u) {
  $$("[data-uinfo]").forEach((b) => (b.onclick = () => showUniv(b.dataset.uinfo)));
  const orv = $("#optRev"); if (orv) orv.onchange = (e) => { SEL.rev = e.target.checked; saveSel(); drawFindRes(); };
  $("#optOld").onchange = (e) => { SEL.old = e.target.checked; saveSel(); drawFindRes(); };
  $("#optLines").onchange = (e) => { SEL.lines = e.target.checked; saveSel(); drawFindRes(); };
  const gt = $("#genToggle"); if (gt) gt.onclick = () => { SEL.gen = !SEL.gen; drawFindRes(); };
  const renum = () => {
    let n = 0;
    $$("[data-fq]").forEach((card) => { const on = $(".pick", card).checked; card.classList.toggle("unpicked", !on); $(".qnum", card).textContent = on ? ++n : "–"; if (on) UNPICK.delete(card.dataset.key); else UNPICK.add(card.dataset.key); });
    // 인쇄 제목의 출처: 실제로 고른 문항의 자료 종류만
    const kinds = [...new Set($$("[data-fq]").filter((c) => $(".pick", c).checked).map((c) => c.dataset.src))];
    const ph = $("#phSrc"); if (ph) ph.textContent = kinds.map((k) => SRC_NAME[k] || k).join(", ");
  };
  $("#pickAll").onclick = () => { $$(".pick").forEach((c) => (c.checked = true)); renum(); };
  $("#pickNone").onclick = () => { $$(".pick").forEach((c) => (c.checked = false)); renum(); };
  $$(".pick").forEach((c) => (c.onchange = renum));
  renum();
  $("#printFind").onclick = () => { if (!pickedQs().length) return toast("인쇄할 문항을 하나 이상 고르세요."); printNow(); };
  $("#practice").onclick = () => practice(pickedQs());
  $("#toSgb").onclick = (e) => { e.preventDefault(); go("sgb"); };
}

// ---------- 연습하기: 고른 문항을 하나씩, 타이머 ----------
let PR = null;
function practice(list) {
  if (!list.length) return toast("연습할 문항을 고르세요.");
  list = list.slice().sort(() => Math.random() - 0.5);
  PR = { list, i: 0, limit: 90 };
  const show = () => {
    clearInterval(PR.t);
    openModal(`<div class="row"><span class="pill">${PR.i + 1} / ${PR.list.length}</span><span class="grow"></span>
      <select id="prLim" style="width:auto">${[60, 90, 120].map((s) => `<option ${s === PR.limit ? "selected" : ""}>${s}</option>`).join("")}</select><span class="hint">초</span></div>
      <div class="mockq">${esc(PR.list[PR.i])}</div><div class="timer" id="prT">${PR.limit}</div>
      <div class="row" style="justify-content:center;margin-top:10px"><button class="btn" id="prPrev" ${PR.i ? "" : "disabled"}>← 이전</button><button class="btn pri" id="prNext">${PR.i + 1 < PR.list.length ? "다음 질문 →" : "끝내기"}</button></div>
      <p class="hint" style="text-align:center;margin-top:10px">결론부터 → 내가 한 일 → 어려움과 해결 → 배운 점 → 학과와 연결</p>`);
    let left = PR.limit; const T = $("#prT");
    PR.t = setInterval(() => { if (!T.isConnected) return clearInterval(PR.t); left--; T.textContent = left >= 0 ? left : "+" + -left; T.classList.toggle("over", left < 0); }, 1000);
    $("#prLim").onchange = (e) => { PR.limit = +e.target.value; show(); };
    $("#prPrev").onclick = () => { PR.i--; show(); };
    $("#prNext").onclick = () => { if (PR.i + 1 < PR.list.length) { PR.i++; show(); } else { clearInterval(PR.t); closeModal(); } };
  };
  show();
}

// =====================================================================
// ② 생기부로 질문 만들기 (생기부는 저장하지 않음)
// =====================================================================
function viewSgb() {
  if (!SG) SG = blankSG();
  const u = selUniv();
  const filled = SEC_KEYS.filter((k) => (SG.sections[k] || "").trim()).length;
  const aiReady = !!(AI.keys[AI.provider] || "").trim();
  $("#view").innerHTML = selectorHTML() + `
  <div class="card noprint">
    <div class="row"><h2 class="grow" style="margin:0">생기부로 질문 만들기</h2>
            <button class="btn" id="pasteBtn">글 붙여넣기</button>
      ${filled ? `<button class="btn danger sm" id="clearSg">생기부 지우기</button>` : ""}</div>
    <label class="drop" id="dropZone"><input type="file" id="pdfIn" accept="application/pdf" hidden><b>생기부 PDF를 여기로 끌어다 놓으세요</b><span>또는 눌러서 파일 고르기</span></label>
    <p class="hint">나이스에서 출력한 학교생활기록부 PDF를 넣으면 이 브라우저 안에서 글을 읽어 영역별로 나눕니다. <b>생기부는 이 PC에 저장하지 않습니다</b>(새로고침하면 사라짐). <b>'AI 없이 만들기'</b>는 이 PC 안에서만 처리합니다. 'AI로 만들기'를 누르면 교사가 고르고 확인한 가린 글만 AI 회사로 전송되며, 그 회사 정책에 따라 일정 기간 보관될 수 있습니다.</p>
    <div id="pdfStatus">${SG.file ? `<div class="note">${esc(SG.file)} · ${filled}개 영역</div>` : ""}</div>
    ${filled ? `<details><summary>읽은 생기부 확인·고치기 (${filled}개 영역)</summary>
      <div class="secgrid" style="margin-top:8px">${SEC_KEYS.map((k) => `<div><label class="f">${SEC_LABEL[k]}</label><textarea data-sec="${k}">${esc(SG.sections[k] || "")}</textarea></div>`).join("")}</div>
      <label class="f">가릴 학생 실명 (AI로 보내기 전 ○○○로 바꿈)</label><input type="text" id="maskName" value="${esc(SG.maskName)}">
      <label class="f">같이 가릴 이름·학교 (쉼표로 구분: 담임·친구 이름, 우리 학교·출신 중학교 이름 등)</label><input type="text" id="maskOthers" value="${esc(SG.maskOthers)}" placeholder="예: 홍길동, 박서연, 웅천고">
    </details>
    <label class="f">학생 메모 (선택: 활동 계기, 어려웠던 점, 배운 점 등 생기부에 없는 내용)</label><textarea id="memo" style="min-height:70px">${esc(SG.memo)}</textarea>
    <div class="row" style="margin-top:10px">
      <span class="hint">문항 수</span><select id="qCount" style="width:auto">${[6, 8, 10, 12, 15].map((n) => `<option ${n === AI.count ? "selected" : ""}>${n}</option>`).join("")}</select>
      <button class="btn pri big" id="genRule" ${u ? "" : "disabled"}>AI 없이 만들기 (이 PC 안에서만)</button>
      <button class="btn" id="genAi" ${u ? "" : "disabled"}>AI로 만들기 (가린 글을 AI 회사로 전송)</button>
      ${u ? "" : `<span class="hint">위에서 학교를 먼저 고르세요.</span>`}
    </div>
    <p class="hint">AI: ${aiReady ? `<b>${esc(PROV[AI.provider].label)} · ${esc(curModel())}</b> <button class="btn sm" id="keyBtn">키 바꾸기</button>` : `<b>연결 안 됨</b> · AI로 만들려면 유료 API 키가 필요합니다. <button class="btn sm" id="keyBtn">API 키 넣기</button>`}</p>` : ""}
  </div>
  <div id="sgOut">${SG.result ? sgResultHTML() : ""}</div>`;
  bindSelector(viewSgb, null);
  bindSgb();
}
function sgResultHTML() {
  const g = SG.result; const u = UMAP[g.univ];
  return `<div class="print-head">${esc(u ? u.name : "")}${g.unit ? " " + esc(g.unit) : ""} 생기부 맞춤 면접 예상 문항 · ${new Date(g.at).toLocaleDateString("ko-KR")}</div><div class="card">
    <div class="row"><h2 class="grow" style="margin:0">${esc(u ? u.name : "")}${g.unit ? " · " + esc(g.unit) : ""} <small class="hint">생기부 맞춤 질문</small></h2>
      <div class="row noprint"><button class="btn sm" id="sgPractice">연습하기(타이머)</button><button class="btn pri sm" id="sgPrint">인쇄 / PDF</button><button class="btn danger sm" id="clearSg2">학생 자료 지우기</button></div></div>
    <p class="hint">${new Date(g.at).toLocaleString("ko-KR")} · ${g.mode === "ai" ? "AI(" + esc(g.model) + ")" : "AI 없이(규칙)"} · ${g.questions.length}문항 · 저장되지 않으니 필요하면 인쇄(PDF로 저장)하세요.</p>
    ${g.summary ? `<div class="note blue"><b>강점</b>: ${(g.summary.strengths || []).map(esc).join(" / ")}<br><b>파고들 만한 약점</b>: ${(g.summary.risks || []).map(esc).join(" / ")}</div>` : ""}
    ${g.questions.map((q, i) => qcardHTML(q, i, SG)).join("")}
  </div>`;
}
function bindSgb() {
  $("#pdfIn").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) importSgPdf(f); };
  const kb = $("#keyBtn"); if (kb) kb.onclick = () => keyWizard(() => viewSgb());
  $("#pasteBtn").onclick = () => {
    openModal(`<h3>생기부 글 붙여넣기</h3><p class="hint">나이스 화면이나 PDF에서 복사한 글을 붙여 넣으면 영역별로 나눕니다. 저장되지 않습니다.</p>
      <textarea id="pasteTa" style="min-height:300px"></textarea><div class="row" style="margin-top:10px"><button class="btn pri" id="pasteGo">나누기</button></div>`);
    $("#pasteGo").onclick = () => { const t = $("#pasteTa").value; if (!t.trim()) return; applySg(t, "붙여 넣은 글"); closeModal(); };
  };
  const cl = $("#clearSg"); if (cl) cl.onclick = () => { SG = blankSG(); viewSgb(); };
  const cl2 = $("#clearSg2"); if (cl2) cl2.onclick = () => { SG = blankSG(); viewSgb(); toast("생기부와 결과를 지웠습니다."); };
  $$("[data-sec]").forEach((ta) => (ta.oninput = () => { SG.sections[ta.dataset.sec] = ta.value; }));
  const mn = $("#maskName"); if (mn) mn.oninput = () => { SG.maskName = mn.value.trim(); };
  const mo = $("#maskOthers"); if (mo) mo.oninput = () => { SG.maskOthers = mo.value; };
  const me = $("#memo"); if (me) me.oninput = () => { SG.memo = me.value; };
  const qc = $("#qCount"); if (qc) qc.onchange = () => { AI.count = +qc.value; saveAI(); };
  const ga = $("#genAi"); if (ga) ga.onclick = () => startSgAI();
  const gr = $("#genRule"); if (gr) gr.onclick = () => { if (AI_CTRL) { AI_CTRL.abort(); AI_CTRL = null; } const a = selApp(); SG.hope = SEL.unit; const r = genRule(SG, a); SG.result = Object.assign(r, { univ: a.univ, unit: a.unit }); viewSgb(); setTimeout(() => $("#sgOut").scrollIntoView({ behavior: "smooth" }), 50); };
  const sp = $("#sgPrint"); if (sp) sp.onclick = () => printNow();
  const pr = $("#sgPractice"); if (pr) pr.onclick = () => practice(SG.result.questions.map((q) => q.q));
}
function isPdf(f) { return f && (f.type === "application/pdf" || /\.pdf$/i.test(f.name)); }
let dragDepth = 0;
window.addEventListener("dragenter", (e) => { if (![...(e.dataTransfer?.types || [])].includes("Files")) return; e.preventDefault(); dragDepth++; const z = $("#dropZone"); if (z) z.classList.add("over"); });
window.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault(); });
window.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) { const z = $("#dropZone"); if (z) z.classList.remove("over"); } });
window.addEventListener("drop", (e) => {
  if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
  e.preventDefault(); dragDepth = 0; const z = $("#dropZone"); if (z) z.classList.remove("over");
  const f = [...(e.dataTransfer.files || [])].find(isPdf);
  if (!f) return toast("PDF 파일만 넣을 수 있습니다.");
  if (!$("#modal").hidden) closeModal();
  if (!$("#dropZone")) { go("sgb"); }
  importSgPdf(f);
});
// API 키 넣기 창 (Gemini 무료 키 받는 법 안내 포함)
function keyWizard(after) {
  let p = AI.provider;
  const draw = () => {
    openModal(`<h3>AI 연결: API 키 넣기</h3>
      <p class="hint">생기부를 AI로 읽어 질문을 만들려면 AI 회사의 <b>유료</b> API 키가 필요합니다. 키는 기본으로 이 화면에만 있고(새로고침하면 잊음), 질문을 만들 때 그 회사로만 직접 전송됩니다.</p>
      <div class="chips">${["claude", "openai", "gemini"].map((k) => `<button class="chip ${k === p ? "on" : ""}" data-kp="${k}">${esc(PROV[k].label)}</button>`).join("")}</div>
      ${p === "gemini" ? GEMINI_NOTE
        : `<div class="note blue">${esc(PROV[p].label)} API는 유료입니다. <a href="${PROV[p].link}" target="_blank" rel="noopener noreferrer">키 받는 곳 ↗</a></div>`}
      <label class="f">API 키</label><input type="password" id="kwKey" value="${esc(AI.keys[p] || "")}" placeholder="여기에 붙여 넣기" autocomplete="off">
      ${p === "gemini" ? `<label class="hint" style="display:block;margin-top:8px"><input type="checkbox" id="kwPaid" ${geminiPaidOk(AI.keys.gemini) ? "checked" : ""}> (교사 본인 확인) 이 키의 구글 프로젝트에 <b>결제(유료 등급)가 연결돼 있습니다</b> · 키를 바꾸면 다시 표시해야 합니다</label>` : ""}
      <label class="hint" style="display:block;margin-top:8px"><input type="checkbox" id="kwRem" ${AI.remember ? "checked" : ""}> 이 PC에 키 기억하기 (같은 주소의 다른 앱도 읽을 수 있는 곳에 저장됩니다 · 공용 PC에서는 끄세요)</label>
      <div class="row" style="margin-top:12px"><button class="btn pri" id="kwGo">연결 시험하고 저장</button><button class="btn" id="kwNo">취소</button><span id="kwMsg" class="hint"></span></div>`);
    $$("[data-kp]").forEach((b) => (b.onclick = () => { p = b.dataset.kp; draw(); }));
    const kk = $("#kwKey"); if (kk) kk.addEventListener("input", () => { const c = $("#kwPaid"); if (c) c.checked = false; });
    $("#kwNo").onclick = closeModal;
    $("#kwGo").onclick = async () => {
      const key = $("#kwKey").value.trim(); if (!key) return ($("#kwMsg").textContent = "키를 붙여 넣으세요.");
      const paidNow = !!($("#kwPaid") && $("#kwPaid").checked), remNow = $("#kwRem").checked, provNow = p;
      $("#kwMsg").innerHTML = '<span class="spin"></span> 확인 중...';
      const cfg = { provider: p, key, model: (AI.models[p] || PROV[p].model).trim() };
      try { parseJSON(await callAI("JSON으로만 답하세요.", '{"ok":true} 를 그대로 출력하세요.', cfg)); }
      catch (e) { $("#kwMsg").textContent = "연결 실패: " + String(e.message || e).slice(0, 160); return; }
      const kk2 = $("#kwKey"); if (!kk2 || kk2.value.trim() !== key || p !== provNow) return; // 시험 중에 창을 닫거나 키·회사를 바꿈
      if ($("#kwPaid") && $("#kwPaid").checked !== paidNow) return ($("#kwMsg").textContent = "시험 중에 표시가 바뀌었습니다. 다시 누르세요.");
      AI.provider = p; AI.keys[p] = key; AI.remember = remNow; if (p === "gemini") setGeminiPaid(key, paidNow); saveAI();
      closeModal(); toast("연결됐습니다."); if (after) after();
    };
  };
  draw();
}
var PDF_JOB = 0;
async function importSgPdf(file) {
  stopSgWork(); const my = PDF_JOB, gen = SG_GEN;
  const st = $("#pdfStatus");
  if (file.size > 30 * 1024 * 1024) { st.innerHTML = `<div class="note red">파일이 너무 큽니다(30MB 초과). 나이스에서 다시 PDF로 저장하거나 '글 붙여넣기'를 쓰세요.</div>`; return; }
  st.innerHTML = `<div class="note blue"><span class="spin"></span> PDF를 읽는 중입니다 (이 브라우저 안에서만 처리)... <button class="btn sm" id="pdfCancel">취소</button></div>`;
  const pc = $("#pdfCancel"); if (pc) pc.onclick = () => { SG = blankSG(); viewSgb(); toast("읽기를 멈추고 지웠습니다."); };
  try {
    const { text, pages, emptyPages } = await pdfToText(file);
    if (my !== PDF_JOB || gen !== SG_GEN) return; // 그사이 다른 파일을 넣거나 지움
    const st2 = $("#pdfStatus");
    if (text.replace(/\s/g, "").length < 200) { if (st2) st2.innerHTML = `<div class="note red">글자를 거의 읽지 못했습니다. 스캔한 이미지 PDF일 수 있습니다. 나이스에서 다시 PDF로 저장하거나 '글 붙여넣기'를 쓰세요.</div>`; return; }
    applySg(text, `${file.name} (${pages}쪽)`, emptyPages);
  } catch (e) {
    if (my !== PDF_JOB || gen !== SG_GEN) return;
    const msg = e && e.name === "PasswordException" ? "암호가 걸린 PDF입니다. 암호 없이 다시 저장해 넣으세요." : e && e.name === "InvalidPDFException" ? "PDF 파일이 손상됐거나 PDF가 아닙니다." : "PDF를 읽지 못했습니다.";
    const st2 = $("#pdfStatus"); if (st2) st2.innerHTML = `<div class="note red">${esc(msg)} '글 붙여넣기'를 써 보세요.</div>`;
  }
}
function applySg(text, label, emptyPages) {
  const parsed = parseSaenggibu(text);
  SG = blankSG(); SG.sections = parsed.sections; SG.maskName = parsed.name || ""; SG.file = label;
  SG.schools = parsed.schools || [];
  SG.maskOthers = [...(parsed.others || []), ...SG.schools.map((x) => x + "고")].filter((v, i, a) => v && a.indexOf(v) === i).join(", ");
  viewSgb();
  const n = SEC_KEYS.filter((k) => (SG.sections[k] || "").trim()).length;
  const onlyEtc = n === 1 && (SG.sections["기타"] || "").trim();
  $("#pdfStatus").innerHTML = onlyEtc
    ? `<div class="note red">${esc(label)}을(를) 읽었지만 <b>영역을 나누지 못했습니다</b>. 모든 글이 '기타'에 들어갔고 인적사항·출결이 섞여 있을 수 있어 AI로는 보낼 수 없습니다. 'AI 없이 만들기'를 쓰거나, '읽은 생기부 확인·고치기'에서 필요한 활동만 알맞은 칸에 옮겨 주세요.</div>`
    : `<div class="note">${esc(label)}을(를) 읽어 ${n}개 영역으로 나눴습니다. 인적사항·출결·수상은 질문에 쓰지 않아 뺐습니다. '읽은 생기부 확인·고치기'에서 틀린 곳과 가릴 이름을 확인하세요.${emptyPages && emptyPages.length ? ` <b>글자를 못 읽은 쪽: ${esc(emptyPages.join(", "))}</b>(스캔 이미지일 수 있음)` : ""}</div>`;
}
const GEMINI_NOTE = `<div class="note red"><b>Gemini 무료 키로는 학생 생기부를 보내지 마세요.</b> 구글 약관상 무료(결제 없는) 사용분은 보낸 내용이 구글의 AI 개발에 쓰이고 사람이 검토할 수 있으며, 개인정보·민감 정보를 넣지 말라고 되어 있습니다. 이 앱은 <b>결제가 연결된(유료 등급) 키</b>일 때만 생기부를 Gemini로 보냅니다. <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer">약관 보기</a> · <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">키·결제 관리</a></div>`;
const SEND_DEFAULT = ["세특", "자율", "동아리", "진로", "봉사", "행특"];
function startSgAI() {
  const a = selApp(); SG.hope = SEL.unit;
  const cfg = { provider: AI.provider, key: (AI.keys[AI.provider] || "").trim(), model: curModel() };
  if (!SEC_KEYS.some((k) => k !== "기타" && k !== "독서" && (SG.sections[k] || "").trim())) { toast("영역별로 나뉜 기록이 없어 AI로 보낼 수 없습니다. 'AI 없이 만들기'를 쓰거나 '읽은 생기부 확인·고치기'에서 활동을 알맞은 칸에 옮기세요.", 6000); return; }
  if (!cfg.key) { keyWizard(() => startSgAI()); return; }
  if (cfg.provider === "gemini" && !geminiPaidOk(cfg.key)) {
    openModal(`<h3>Gemini 키 확인</h3>${GEMINI_NOTE}<p class="hint">결제가 연결된 키라면 '키 바꾸기'에서 '결제가 연결돼 있습니다'에 표시하세요. 아니면 'AI 없이 만들기'를 쓰거나 Claude·OpenAI 유료 키를 쓰세요.</p><div class="row"><button class="btn pri" id="gpKey">키 바꾸기</button><button class="btn" id="gpNo">닫기</button></div>`);
    $("#gpKey").onclick = () => keyWizard(() => viewSgb()); $("#gpNo").onclick = closeModal; return;
  }
  const has = SEC_KEYS.filter((k) => k !== "독서" && (SG.sections[k] || "").trim());
  if (!has.some((k) => k !== "기타")) { toast("영역별로 나뉜 기록이 없어 AI로 보낼 수 없습니다. 'AI 없이 만들기'를 쓰거나 '읽은 생기부 확인·고치기'에서 활동을 알맞은 칸에 옮기세요.", 6000); return; }
  const chosen = new Set(has.filter((k) => SEND_DEFAULT.includes(k)));
  let useMemo = false;
  const gen = SG_GEN;
  const build = () => buildUserPrompt(SG, a, AI.count, [...chosen], useMemo);
  openModal(`<h3>AI로 보낼 내용 고르고 확인 (필수)</h3>
    <p class="hint">보낼 영역만 고르세요. 아래 글이 <b>그대로</b> ${esc(PROV[cfg.provider].label)}로 전송되고, 그 회사 정책에 따라 일정 기간 보관될 수 있습니다. 이름·학교명·날짜·학년반·연락처·주소는 자동으로 가렸지만 <b>완벽하지 않습니다.</b> 남은 개인정보나 학생을 알아볼 수 있는 내용(특이한 대회명, 지역 기관명 등)은 이 칸에서 직접 지우고 보내세요.</p>
    <div class="chips">${has.map((k) => `<label class="chip sm ${k === "기타" ? "warnc" : ""}"><input type="checkbox" data-send="${k}" ${chosen.has(k) ? "checked" : ""}> ${esc(SEC_LABEL[k])}</label>`).join("")}${(SG.memo || "").trim() ? `<label class="chip sm"><input type="checkbox" id="sendMemo"> 학생 메모</label>` : ""}</div>
    <p class="hint">'기타(분류 안 된 글)'에는 인적사항·출결이 섞여 있을 수 있어 기본으로 빼 두었습니다. 영역을 바꾸면 아래 글이 다시 만들어집니다(직접 고친 내용은 사라짐).</p>
    <textarea id="payload" style="min-height:320px;font-size:13px">${esc(build())}</textarea>
    <div id="piiMsg"></div>
    <div class="row" style="margin-top:12px"><button class="btn pri" id="sendGo">확인했고 보냅니다</button><button class="btn" id="sendNo">취소</button></div>`);
  const refresh = () => { $("#payload").value = build(); $("#piiMsg").innerHTML = ""; };
  $$("[data-send]").forEach((c) => (c.onchange = () => { if (c.checked) chosen.add(c.dataset.send); else chosen.delete(c.dataset.send); refresh(); }));
  const sm = $("#sendMemo"); if (sm) sm.onchange = () => { useMemo = sm.checked; refresh(); };
  $("#sendNo").onclick = closeModal;
  $("#sendGo").onclick = () => {
    if (gen !== SG_GEN) { closeModal(); return toast("그사이 학생 자료가 바뀌었습니다. 다시 눌러 주세요."); }
    if (![...chosen].some((k) => k !== "기타")) { $("#piiMsg").innerHTML = `<div class="note red">'기타' 말고 영역별로 나뉜 기록을 하나 이상 고르세요.</div>`; return; }
    const t = $("#payload").value;
    const rec = t.indexOf("[학생 기록]") >= 0 ? t.slice(t.indexOf("[학생 기록]") + 7).replace(/위 학생이 이 대학 면접에서[\s\S]*$/, "") : "";
    if (rec.replace(/\[[^\]]*\]/g, "").replace(/\s/g, "").length < 30) { $("#piiMsg").innerHTML = `<div class="note red">보낼 학생 기록이 거의 없습니다. '[학생 기록]' 아래에 활동 내용이 있어야 합니다.</div>`; return; }
    const hits = residualPII(t, SG);
    if (hits.length) { $("#piiMsg").innerHTML = `<div class="note red">아직 남아 있는 것 같습니다: <b>${esc(hits.join(", "))}</b>. 지우거나 <button class="btn sm" id="remask">다시 자동 가리기</button>를 누른 뒤 다시 보내세요.</div>`; const rm = $("#remask"); if (rm) rm.onclick = () => { $("#payload").value = maskText($("#payload").value, SG); $("#piiMsg").innerHTML = `<div class="note">다시 가렸습니다. 확인하고 보내세요.</div>`; }; return; }
    closeModal(); runSgAI(a, t, cfg, gen);
  };
}
async function runSgAI(a, user, cfg, gen) {
  if (AI_CTRL) return toast("이미 만드는 중입니다.");
  const ctrl = new AbortController(); AI_CTRL = ctrl; cfg = Object.assign({}, cfg, { signal: ctrl.signal, gen });
  const out = $("#sgOut");
  if (out) { out.innerHTML = `<div class="card"><div class="note blue"><span class="spin"></span> ${esc(PROV[cfg.provider].label)}가 생기부를 읽고 질문을 만드는 중입니다 (보통 30초~1분)...</div></div>`; out.scrollIntoView({ behavior: "smooth" }); }
  try {
    const text = await callAI(SYS, user, cfg);
    if (gen !== SG_GEN || ctrl.signal.aborted) return; // 그사이 학생을 바꾸거나 지움: 결과 버림
    const j = parseJSON(text);
    if (!j || typeof j !== "object") throw new Error("AI 답 형식이 맞지 않습니다.");
    const qs = (Array.isArray(j.questions) ? j.questions : []).filter((q) => q && typeof q.q === "string" && q.q.trim()).slice(0, AI.count).map((q) => cleanQ(Object.assign({}, q, { src: "ai" })));
    if (!qs.length) throw new Error("문항이 비어 있습니다. 다시 시도해 보세요.");
    const u = UMAP[a.univ];
    if (u) pastFor(u, a).slice(0, 2).forEach((p) => qs.push(cleanQ({ src: "past", cat: (p.type === "선배 후기" ? "우리 학교 선배" : KIND_LABEL[qKind(p)]) + " (" + (p.year || "") + ")", basis: (p.src_title || "") + (p.context ? " · " + p.context : ""), q: p.q, follow: p.follow || [], tip: p.intent || "" })));
    const sum = j.summary && typeof j.summary === "object" ? { strengths: strArr(j.summary.strengths, 5, 200), risks: strArr(j.summary.risks, 5, 200) } : null;
    SG.result = { at: Date.now(), mode: "ai", model: cfg.model, summary: sum, questions: qs, univ: a.univ, unit: a.unit };
    const bad = qs.filter((q) => q.src === "ai" && checkBasis(q.basis, SG) === "bad").length;
    if ($("#sgOut")) { $("#sgOut").innerHTML = sgResultHTML(); bindSgb(); }
    toast(bad ? `만들었습니다. ${bad}개 문항은 근거를 생기부에서 못 찾았습니다(빨간 표시). 확인하세요.` : "만들었습니다.", 4500);
  } catch (e) {
    if (gen !== SG_GEN || ctrl.signal.aborted) return;
    const o2 = $("#sgOut"); if (o2) o2.innerHTML = `<div class="card"><div class="note red">만들지 못했습니다: ${esc(String(e.message || e).slice(0, 300))}</div><p class="hint">키·한도 문제면 ⚙ 설정에서 확인하고, 급하면 'AI 없이 만들기'를 쓰세요.</p></div>`;
  } finally { if (AI_CTRL === ctrl) AI_CTRL = null; }
}


document.addEventListener("click", (e) => { const b = e.target.closest("[data-gofind]"); if (!b) return; const u = UMAP[b.dataset.gofind]; if (!u) return; pickUniv(u.id); SEL.track = -1; if (SEL.region !== "전체" && SEL.region !== u.region) SEL.region = u.region; saveSel(); closeModal(); go("find"); });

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
    page.cleanup();
  }
  const emptyPages = pages.map((t, i) => (t.replace(/\s/g, "").length < 20 ? i + 1 : 0)).filter(Boolean);
  const n = doc.numPages; doc.destroy();
  return { text: pages.join("\n"), pages: n, emptyPages };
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
  const nm = raw.match(/성\s*명\s*[:：]?\s*([가-힣]{2,4})(?=\s|$)/); if (nm) name = nm[1];
  // 같이 가릴 이름: 담임·보호자 등 (쪽 머리 줄을 지우기 전 원문에서)
  const others = new Set();
  const NAME_LABEL = /(담\s*임\s*(?:성\s*명)?|보\s*호\s*자|부\s*성\s*명|모\s*성\s*명|교\s*사|지도\s*교사)\s*[:：]?\s*([가-힣]{2,4})(?=\s|$|[,)])/g;
  let mm; while ((mm = NAME_LABEL.exec(raw))) { const v = mm[2]; if (v !== name && !NOT_NAME.test(v)) others.add(v); }
  // 학교 이름(웅천고등학교 → '웅천')
  const schools = new Set();
  const SCH = /([가-힣]{2,10}?)\s*(?:여자\s*)?(?:고등|중|초등)\s*학\s*교/g;
  while ((mm = SCH.exec(raw))) { const v = mm[1].replace(/(국립|사립|공립|부설|\s)/g, ""); if (v.length >= 2 && !/^(해당|출신|졸업|입학|재학|위)$/.test(v)) schools.add(v); }
  // 머리글 위치 모으기
  const marks = [];
  for (const [k, re] of HEADS) { const g = new RegExp(re.source, "g"); let m; while ((m = g.exec(text))) marks.push({ k, i: m.index, end: m.index + m[0].length }); }
  marks.sort((a, b) => a.i - b.i);
  const buckets = {};
  if (!marks.length) return { sections: Object.assign(Object.fromEntries(SEC_KEYS.map((k) => [k, ""])), { 기타: tidy(text) }), name, others: [...others], schools: [...schools] };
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
  return { sections: out, name, others: [...others], schools: [...schools] };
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
const NOT_NAME = /^(선생님|선생|교사|담임|지도|교과|담당|동아리|진로|상담|보건|체육|음악|미술|사서|원어민|학교|교육|국어|영어|수학|과학|사회|정보|기술|가정|역사|지리|물리|화학|생명|지구|한문|학급|학년|전담|교생|실습|대학|성명|이름|없음|해당)$/;
const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function maskList(s) {
  const list = [s.maskName, ...String(s.maskOthers || "").split(/[,，;\n]/)].map((x) => String(x || "").trim()).filter((x) => x.length >= 2);
  return [...new Set(list)].sort((a, b) => b.length - a.length);
}
function maskText(t, s) {
  let x = String(t || "");
  // 학교 이름: 찾은 학교 이름의 앞부분 + 고등학교/고교/여고/고/중학교/중 모두
  for (const st of s.schools || []) x = x.replace(new RegExp(reEsc(st) + "\\s*(여자\\s*)?(고등\\s*학교|중\\s*학교|초등\\s*학교|고교|여고|여중|고|중)", "g"), "○○학교");
  // 이름·직접 넣은 낱말 (띄어 쓴 경우 포함)
  for (const n of maskList(s)) {
    const core = n.replace(/\s/g, "");
    if (/(고|중|고교|학교)$/.test(core)) { x = x.replace(new RegExp(core.split("").map(reEsc).join("\\s*"), "g"), "○○학교"); continue; }
    x = x.replace(new RegExp(core.split("").map(reEsc).join("\\s*"), "g"), "○○○");
    // 성을 뺀 이름(민준이는, 민준, 민준에게)
    if (/^[가-힣]{3}$/.test(core)) x = x.replace(new RegExp("(^|[^가-힣])" + core.slice(1) + "(?=[이가은는을를의와과도에야아께,.\\s)]|$)", "g"), "$1○○");
  }
  x = x.replace(/\d{6}\s*-?\s*[1-8]\d{6}/g, "[주민번호]")
    .replace(/\+?\s*82[-\s.]*\(?\s*0?1[016789]\s*\)?[-\s.]*\d{3,4}[-\s.]*\d{4}/g, "[전화]")
    .replace(/0\d{1,2}[-\s.)]*\d{3,4}[-\s.]*\d{4}/g, "[전화]")
    .replace(/(19|20)\d{2}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}\s*일?\.?/g, "[날짜]")
    .replace(/(^|[^\d.])\d{2}\s*[.\-/]\s*\d{1,2}\s*[.\-/]\s*\d{1,2}\.?(?![\d.])/g, "$1[날짜]")
    .replace(/(^|[^\d])\d{2}\s*년\s*\d{1,2}\s*월\s*\d{1,2}\s*일/g, "$1[날짜]")
    .replace(/[가-힣]{1,12}\s*(여자\s*)?고등\s*학교/g, "○○고등학교")
    .replace(/[가-힣]{1,12}\s*(여자\s*)?중\s*학교/g, "○○중학교")
    .replace(/[가-힣]{1,12}(여고|여중|고교)(?=[\s,.)]|$)/g, "○○$1")
    .replace(/[가-힣]{2,8}(고|중)(?=\s*\d\s*학년|\s*(졸업|입학|재학|출신|에서|에\s))/g, "○○$1")
    .replace(/\d\s*학년[\s/·,\-]*\d{1,2}\s*반([\s/·,\-]*\d{1,2}\s*번)?/g, "[학년·반]")
    .replace(/\d{1,2}\s*반[\s/·,\-]*\d{1,2}\s*번/g, "[반·번호]")
    .replace(/학\s*번\s*[:：]?\s*\d{3,}/g, "학번 [가림]")
    .replace(/[가-힣A-Za-z0-9]+\s*(아파트|빌라|맨션|타운|하이츠)\s*\d+\s*(동|-)\s*\d+\s*호?/g, "[주소]")
    .replace(/[가-힣A-Za-z0-9]+\s*(아파트|빌라|맨션|타운|하이츠)\s*\d+\s*동/g, "[주소]")
    .replace(/(^|[^가-힣])(?!(?:사고|최고|참고|광고|보고|신고|경고|재고|원고|창고|제고|그리고|하고|라고|다고|이고|되고|싶고|있고|없고|같고|좋고)(?:와|과|에서|에|의|로|를|을))([가-힣]{2,6}(?:여고|고|여중|중))(?=와|과|에서|에|의|로|를|을|\s*(?:학생|선생|교사|친구|교류|방문|연합))/g, "$1○○학교")
    .replace(/[가-힣]+(시|군|구)\s+[가-힣0-9]+(로|길)\s*\d+(-\d+)?(\s*\d+동)?(\s*\d+호)?/g, "[주소]")
    .replace(/[가-힣]+(시|군)\s+[가-힣]+(구|읍|면)(\s+[가-힣0-9]+(동|리|가))?/g, "[주소]")
    .replace(/[가-힣]+(동|읍|면|리)\s*\d+(-\d+\s*(번지)?|\s*번지)/g, "[주소]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[이메일]")
    .replace(/(^|[^\[가-힣])(성\s*명|주\s*소|보호자|생년월일)\s*[:：]?\s*(?!\[)[^\s\[\]]+/g, "$1$2 [가림]");
  // 복성(남궁·황보·제갈·선우·독고·사공·서문) 이름
  x = x.replace(/(남궁|황보|제갈|선우|독고|사공|서문)[가-힣]{1,2}(?=\s*(선생님|교사|교수|친구|학생)|(과|와|이|가|은|는|을|를|의|에게|도)(?=함께|[^가-힣]|$)|[^가-힣]|$)/g, "○○○");
  // '○○○ 선생님' 앞의 다른 사람 이름(성씨로 시작하는 2~4글자)
  x = x.replace(/(^|[^가-힣])([김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예봉경][가-힣]{1,2})(?=\s*(선생님|교사|교수님|교수|친구|학생)(?:[이가은는을를의와과께도에,.\s]|$))/g, (m0, p, nm2) => (NOT_NAME.test(nm2) ? m0 : p + "○○○"));
  // '친구 박서연과'처럼 사람을 가리키는 말 뒤에 오는 세 글자 이름
  x = x.replace(/(친구|짝꿍|짝|후배|선배|동생|언니|오빠|누나|형|부원|조원|팀원)\s+([김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예봉경][가-힣]{2})(?=(과|와|이|가|은|는|을|를|의|에게|도)(?=함께|[^가-힣]|$))/g, (m0, rel, nm3) => (/^(이야기|이야|이름)/.test(nm3) ? m0 : rel + " ○○○"));
  return x;
}
function studentTextForAI(s, keys, useMemo) {
  const parts = [];
  for (const k of ["세특", "자율", "동아리", "진로", "봉사", "행특", "기타"]) { if (keys && !keys.includes(k)) continue; const v = (s.sections[k] || "").trim(); if (v) parts.push(`[${SEC_LABEL[k]}]\n${v}`); }
  if (useMemo && (s.memo || "").trim()) parts.push(`[학생 메모 (학생이 직접 쓴 보충 설명, 생기부 아님)]\n${s.memo.trim()}`);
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
const BASIS_PILL = { ok: `<span class="pill ok">근거 확인됨</span>`, near: `<span class="pill ok">근거 거의 일치</span>`, weak: `<span class="pill warn">근거 일부만 일치, 확인 필요</span>`, bad: `<span class="pill bad">기록에서 근거를 못 찾음: 지어낸 내용일 수 있음</span>`, none: `<span class="pill warn">근거 없음</span>`, rule: `<span class="pill ok">생기부 문장에서 뽑음</span>`, past: `<span class="pill">참고 문항</span>` };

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
    pastFor(u, a).slice(0, 3).forEach((p) => qs.push({ src: "past", cat: (p.type === "선배 후기" ? "우리 학교 선배" : KIND_LABEL[qKind(p)]) + " (" + (p.year || "") + ")", basis: (p.src_title || "") + (p.context ? " · " + p.context : ""), q: p.q, follow: p.follow || [], frame: [], tip: p.intent || "" }));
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
  const iv = a ? appInterview(a) : null;
  const qs = mine.concat((u.questions || []).filter((q) => !isOldBasis(q) && trackOk(q, iv, !!(a && a.trackIdx >= 0))));
  const score = (q) => ((lv) => (lv === 3 ? 5 : lv === 2 ? 2 : 0))(unitLevel(q.unit, unit)) + (q.unit === "공통" ? 2 : 0) + (q.year || 0) / 10000 + (q.type === "생기부기반" ? 1 : 0) + (q.type === "선배 후기" ? 3 : 0);
  return qs.slice().sort((x, y) => score(y) - score(x));
}

// ---------- AI로 만들기 ----------
const PROV = {
  claude: { label: "Claude", model: "claude-sonnet-5-5", models: ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"], link: "https://platform.claude.com/settings/keys" },
  openai: { label: "OpenAI", model: "gpt-5-mini", models: ["gpt-5-mini", "gpt-5", "gpt-5-nano"], link: "https://platform.openai.com/api-keys" },
  gemini: { label: "Gemini (결제 연결 키)", model: "gemini-3.5-flash-lite", models: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"], link: "https://aistudio.google.com/apikey" },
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
  let last = "";
  const live = () => !(cfg.signal && cfg.signal.aborted) && (cfg.gen === undefined || cfg.gen === SG_GEN);
  const wait = (ms) => new Promise((res) => { const t = setTimeout(res, ms); if (cfg.signal) cfg.signal.addEventListener("abort", () => { clearTimeout(t); res(); }, { once: true }); });
  for (let attempt = 0; attempt < 3; attempt++) {
    await pace(cfg.provider);
    if (!live()) throw new Error("취소했습니다.");
    let r;
    const sig = cfg.signal && AbortSignal.any ? AbortSignal.any([cfg.signal, AbortSignal.timeout(90000)]) : AbortSignal.timeout(90000);
    try { r = await fetch(req.url, { method: "POST", headers: req.headers, body: req.body, signal: sig }); }
    catch (e) { if (!live()) throw new Error("취소했습니다."); last = e && e.name === "TimeoutError" ? "응답이 90초 안에 오지 않았습니다." : "인터넷 연결 또는 AI 서버 접속에 실패했습니다."; await wait(3000 * (attempt + 1)); continue; }
    if (r.status === 429 || r.status === 529 || r.status === 503 || r.status === 500 || r.status === 502) {
      const ra = Math.min(30, +r.headers.get("retry-after") || 0);
      last = r.status === 429 ? "요청 한도에 걸렸습니다." : "AI 서버가 바쁩니다.";
      await wait(ra ? ra * 1000 : 5000 * (attempt + 1)); continue;
    }
    let j; try { j = await r.json(); } catch (e) { if (!live()) throw new Error("취소했습니다."); if (r.ok) throw new Error(e && e.name === "TimeoutError" ? "응답을 다 받기 전에 시간이 지났습니다. 다시 해 보세요." : "AI 응답을 읽지 못했습니다."); j = {}; }
    if (!r.ok) {
      const m = (j.error && (j.error.message || j.error.type)) || "HTTP " + r.status;
      if (r.status === 401 || r.status === 403) throw new Error("키가 틀렸거나 권한이 없습니다: " + m);
      if (r.status === 402) throw new Error("결제·크레딧이 부족합니다: " + m);
      if (r.status === 404) throw new Error("모델 이름을 찾을 수 없습니다(⚙ 설정에서 모델을 바꿔 보세요): " + m);
      throw new Error(m);
    }
    const { text, cut } = readResult(cfg.provider, j);
    if (cut) throw new Error("답이 길어 중간에 끊겼습니다. 문항 수를 줄여 다시 해 보세요.");
    if (!String(text || "").trim()) throw new Error("AI가 빈 답을 보냈습니다(안전 기준으로 막혔을 수 있음). 내용을 줄이거나 다른 모델로 해 보세요.");
    return text;
  }
  throw new Error(last + " 잠시 뒤 다시 하거나 'AI 없이 만들기'를 쓰세요.");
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
  const past = pastFor(u, a).filter((p) => p.type !== "선배 후기").slice(0, 12);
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
function buildUserPrompt(s, a, n, keys, useMemo) {
  return maskText(`[대학·전형 정보]\n${univBrief(UMAP[a.univ], a)}\n\n[희망 진로] ${s.hope || "(미입력)"}\n\n[학생 기록]\n${studentTextForAI(s, keys, useMemo)}\n\n위 학생이 이 대학 면접에서 받을 만한 예상 질문 ${n}개를 만드세요.`, s);
}
function residualPII(t, s) {
  const hits = [];
  const sp = (n) => new RegExp(n.replace(/\s/g, "").split("").map(reEsc).join("\\s*"));
  for (const n of maskList(s)) if (sp(n).test(t)) hits.push(n === s.maskName ? "학생 실명" : "'" + n + "'");
  for (const st of s.schools || []) if (new RegExp(reEsc(st) + "\\s*(고|중|여고|고교|고등|중학)").test(t)) hits.push("학교 이름(" + st + "…)");
  if (/\d{6}\s*-?\s*[1-8]\d{6}/.test(t)) hits.push("주민등록번호 모양의 숫자");
  if (/(01[016789]|\+82)[-\s.]*1?\d{3,4}[-\s.]*\d{4}/.test(t)) hits.push("휴대전화 번호");
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) hits.push("이메일");
  if (/(19|20)\d{2}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}/.test(t)) hits.push("날짜(생년월일일 수 있음)");
  if (/\d\s*학년\s*\d{1,2}\s*반/.test(t)) hits.push("학년·반·번호");
  if (maskText(t, s) !== t) hits.push("자동으로 가릴 수 있는 내용(이름·학교·날짜·번호·주소 등)");
  if (/(^|[^\d])\d{2,4}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}(?!\d)/.test(t)) hits.push("날짜 모양의 숫자");
  if (/\+\s*82|(^|[^\d])01[016789][^\d가-힣]{0,3}\d{3,4}/.test(t)) hits.push("전화번호 모양의 숫자");
  if (/\d{1,2}\s*반[^가-힣\d]{0,3}\d{1,2}\s*번/.test(t)) hits.push("반·번호");
  if (/(생년월일|생일|연락처|전화|휴대폰|핸드폰|주소|주민)[^\n\[]{0,12}\d/.test(t)) hits.push("인적사항 낱말 뒤의 숫자");
  if (/(남궁|황보|제갈|선우|독고|사공|서문)[가-힣]{1,2}/.test(t)) hits.push("사람 이름(복성)");
  if (/(친구|짝꿍|후배|선배|부원|조원|팀원)\s+[가-힣]{3}(과|와|에게|의|이|가)/.test(t.replace(/○○○/g, ""))) hits.push("친구·선후배 이름");
  if (/[가-힣]{1,12}(고등\s*학교|중\s*학교)/.test(t.replace(/○○(고등학교|중학교)/g, ""))) hits.push("학교 이름");
  if (/(성\s*명|주\s*소|주민등록|생년월일|보호자|학\s*번)\s*[:：]\s*(?!\[)\S/.test(t)) hits.push("인적사항 항목");
  return [...new Set(hits)];
}

// =====================================================================
let UF = { region: "전체", fmt: "전체", q: "", nat: false };
let MAP_ON = false;
function viewUniv() {
  $("#view").innerHTML = `
  <div class="card">
    <div class="row"><h2 class="grow" style="margin:0">대학 정보 <small class="hint">${UNIVS.length}곳 · 전국 4년제 대학(분교·교대·과기원 포함)</small></h2>
      <a class="btn sm" href="${P28}" target="_blank" rel="noopener noreferrer">2028 대입전형시행계획 찾아보기(마산제일여고) ↗</a></div>
    <p class="hint">인재상, 면접 전형, 평가요소, 기출 문항은 각 대학 공식 자료(입학처, 선행학습 영향평가 보고서, 학종 가이드북, 전형시행계획)에서 모았습니다. 전형마다 기준 학년도를 표시했고, 2028 시행계획을 확인하지 못한 전형은 '2028 미확인'으로 표시합니다.</p>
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
  $("#ugrid").innerHTML = list.length ? list.map((u) => `<button type="button" class="ucard" data-u="${esc(u.id)}">
    <b>${esc(u.name)}</b> <span class="pill">${esc(u.region)}</span><span class="pill">${esc(u.type || "")}</span><br>
    <span class="hint">${esc(u.city || "")}</span>
    <div style="margin-top:4px">${(u.interviews || []).filter((i) => !isSpecial(i)).length ? [...new Set(u.interviews.filter((i) => !isSpecial(i)).map((i) => i.format))].map((f) => `<span class="pill acc">${esc(f)}</span>`).join("") : (u.interviews || []).length ? `<span class="pill warn">일반 학생 면접 없음</span>` : `<span class="pill warn">면접 전형 없음</span>`}
    <span class="pill ${(u.questions || []).length ? "" : "warn"}">공개 문항 ${(u.questions || []).length}</span></div></button>`).join("") : `<div class="empty">조건에 맞는 대학이 없습니다.</div>`;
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
      <button class="btn sm acc" data-gofind="${esc(u.id)}">이 학교 면접 문제 보기</button><a class="btn sm" href="${P28}" target="_blank" rel="noopener noreferrer">2028 전형 찾아보기(마산제일여고) ↗</a>
      ${safeUrl(u.admission_url) ? `<a class="btn sm" href="${esc(safeUrl(u.admission_url))}" target="_blank" rel="noopener">입학처 ↗</a>` : ""}
      <a class="btn sm" href="${kakaoMap(u)}" target="_blank" rel="noopener">지도 ↗</a>
    </div>
    <dl class="kv"><dt>위치</dt><dd>${esc(u.address || u.city || "")}${u.campus ? ` <span class="hint">(${esc(u.campus)})</span>` : ""}</dd></dl>
    ${u.talent ? `<h3 style="margin-top:14px">인재상</h3><p>${esc(u.talent.summary)}</p>${(u.talent.keywords || []).map((k) => `<span class="pill acc">${esc(k)}</span>`).join("")} ${srcLink(u.talent.source)}` : ""}
    ${u.doc_eval && u.doc_eval.elements && u.doc_eval.elements.length ? `<h3 style="margin-top:14px">학종 서류평가 요소</h3><table class="t"><tr><th>요소</th><th>비율</th><th>항목</th></tr>${u.doc_eval.elements.map((e) => `<tr><td><b>${esc(e.name)}</b></td><td>${esc(e.weight || "")}</td><td>${esc((e.items || []).join(", "))}</td></tr>`).join("")}</table>${u.doc_eval.note ? `<p class="hint">${esc(u.doc_eval.note)}</p>` : ""} ${srcLink(u.doc_eval.source)}` : ""}
    <h3 style="margin-top:14px">면접 전형 <small class="hint">전형마다 기준 학년도 표시</small></h3>
    ${(u.interviews || []).length ? `<div class="tscroll"><table class="t"><tr><th>전형</th><th>방식</th><th>전형 방법</th><th>평가</th></tr>${u.interviews.map((iv) => `<tr><td><b>${esc(iv.track)}</b>${isSpecial(iv) ? ` <span class="pill warn">지원 자격 제한</span>` : ""}<br>${yearPill(iv.basis_year, iv)}<br><span class="hint">${esc(iv.units || "")}</span></td><td>${esc(iv.format || "")}${num(iv.time_min) ? `<br>${num(iv.time_min)}분` : ""}${num(iv.prep_min) ? ` (준비 ${num(iv.prep_min)}분)` : ""}${num(iv.interviewers) ? `<br>면접위원 ${num(iv.interviewers)}명` : ""}</td><td>${esc(iv.stage || "")}${iv.notes ? `<div class="hint">${esc(iv.notes)}</div>` : ""}</td><td>${(iv.eval || []).map((e) => `<b>${esc(e.name)}</b>${e.weight ? " " + esc(e.weight) : ""}${e.desc ? `<div class="hint">${esc(e.desc)}</div>` : ""}`).join("")} ${srcLink(iv.source)}</td></tr>`).join("")}</table></div>` : `<p class="hint">이 대학은 면접 전형이 없거나 자료를 찾지 못했습니다. 아래 '자료 공백'을 확인하세요.</p>`}
    ${u.changes_2028 ? `<div class="note"><b>2028 변경</b>: ${esc(u.changes_2028)}</div>` : ""}
    ${(u.tips || []).length ? `<h3 style="margin-top:14px">대학이 안내한 면접 유의사항</h3><ul>${u.tips.map((t) => `<li>${esc(t.text)} ${srcLink(t.source)}</li>`).join("")}</ul>` : ""}
    ${(u.revLinks || []).length ? `<h3 style="margin-top:14px">수험생 면접 후기 원글 <small class="hint">수만휘 카페 · 비공식 · 원글 주소만 ${u.revLinks.length}건</small></h3>
      <div class="rvlinks">${u.revLinks.slice(0, 120).map((r) => safeNaver(r.url) ? `<a href="${esc(safeNaver(r.url))}" target="_blank" rel="noopener noreferrer">${esc(r.year || "")} ${esc(r.unit || "학과 미상")}${r.track ? " · " + esc(r.track) : ""}</a>` : "").join("")}</div>` : ""}
    <h3 style="margin-top:14px">우리 학교 선배 면접 후기 <small class="hint">이 PC에만 저장 · 문항 만들 때 함께 씀</small></h3>
    <div id="cuList"></div>
    <div class="row noprint" style="margin-top:6px"><input type="number" id="cuY" placeholder="학년도" style="width:100px" value="${new Date().getFullYear() + (new Date().getMonth() >= 8 ? 1 : 0)}"><input type="text" id="cuU" placeholder="학과" style="width:160px"><input type="text" id="cuQ" class="grow" placeholder="선배가 받은 질문 (학생 이름은 쓰지 마세요)" style="width:auto"><button class="btn sm pri" id="cuAdd">추가</button></div>
    <h3 style="margin-top:14px">공개 면접 문항 <small class="hint">${(u.questions || []).length}개 (공식 기출 ${(u.questions || []).filter((q) => qKind(q) === "기출").length} · 대학 공개 예시 ${(u.questions || []).filter((q) => qKind(q) === "예시").length})</small></h3>
    ${(u.questions || []).length ? `<div class="row"><select id="pqY" style="width:auto"><option value="">전체 학년도</option>${years.map((y) => `<option>${y}</option>`).join("")}</select>
      <select id="pqT" style="width:auto"><option value="">전체 유형</option>${types.map((t) => `<option>${esc(t)}</option>`).join("")}</select>
      <input type="search" id="pqQ" placeholder="학과·낱말 검색" style="max-width:220px"></div><div id="pqList" style="margin-top:8px"></div>` : `<p class="hint">공식 자료에서 찾은 기출 문항이 없습니다.</p>`}
    ${u.gaps ? `<p class="hint" style="margin-top:10px">자료 공백: ${esc(u.gaps)}</p>` : ""}
    <h3 style="margin-top:14px">출처</h3><ul class="src">${(u.sources || []).map((x) => `<li>${num(x.year) ? num(x.year) + " · " : ""}${safeUrl(x.url) ? `<a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.title || x.url)}</a>` : esc(x.title || "")}</li>`).join("")}</ul>
    <p class="hint">확인일 ${esc(u.checked || "")}</p>`);
  const drawPQ = () => {
    const y = $("#pqY")?.value, t = $("#pqT")?.value, k = ($("#pqQ")?.value || "").trim();
    const list = (u.questions || []).filter((q) => (!y || String(q.year) === y) && (!t || q.type === t) && (!k || (q.q + (q.unit || "") + (q.context || "")).includes(k))).sort((a, b) => (b.year || 0) - (a.year || 0));
    $("#pqList").innerHTML = list.map((q) => `<div class="qcard" style="padding:10px 12px"><div><span class="pill ${qKind(q) === "기출" ? "ok" : ""}">${qKind(q) === "기출" ? "공식 기출" : "대학 공개 예시"}</span><span class="pill">${esc(q.year || "")}</span><span class="pill">${esc(q.unit || "")}</span><span class="pill acc">${esc(q.type || "")}</span>${isOldBasis(q) ? `<span class="pill bad">현행 미반영 항목 기반</span>` : ""}</div>
      ${q.context ? `<div class="hint">${esc(q.context)}</div>` : ""}<div style="font-weight:700;margin-top:4px">${esc(q.q)}</div>
      ${(q.follow || []).length ? `<div class="hint">꼬리: ${q.follow.map(esc).join(" / ")}</div>` : ""}${q.intent ? `<div class="hint">출제 의도: ${esc(q.intent)}</div>` : ""}
      <div class="src">${esc(q.src_title || "")} ${srcLink(q.source)}</div></div>`).join("") || `<div class="hint">조건에 맞는 문항이 없습니다.</div>`;
  };
  if ($("#pqList")) { drawPQ(); $("#pqY").onchange = drawPQ; $("#pqT").onchange = drawPQ; $("#pqQ").oninput = debounce(drawPQ, 200); }
  drawCustom(u);
}
function drawCustom(u) {
  const box = $("#cuList"); if (!box) return;
  const arr = (S.custom || {})[u.id] || [];
  box.innerHTML = arr.length ? arr.map((c) => `<div class="qcard" style="padding:8px 12px"><span class="pill">${esc(c.year || "")}</span><span class="pill">${esc(c.unit || "")}</span> <b>${esc(c.q)}</b> <button class="btn sm danger noprint" data-cudel="${esc(c.id)}" style="float:right">지우기</button></div>`).join("") : `<p class="hint">아직 없습니다. 선배들이 실제로 받은 질문을 적어 두면 그 대학 문항을 만들 때 우선 반영합니다.</p>`;
  $$("[data-cudel]").forEach((b) => (b.onclick = () => { S.custom[u.id] = arr.filter((c) => c.id !== b.dataset.cudel); save(); drawCustom(u); }));
  const add = $("#cuAdd"); if (add) add.onclick = () => { const q = $("#cuQ").value.trim(); if (!q) return toast("질문을 입력하세요"); S.custom = S.custom || {}; (S.custom[u.id] = S.custom[u.id] || []).push({ id: uid(), year: +$("#cuY").value || "", unit: $("#cuU").value.trim(), q }); save(); $("#cuQ").value = ""; drawCustom(u); };
}
function safeNaver(u) { try { const x = new URL(String(u || "")); return x.protocol === "https:" && x.hostname === "cafe.naver.com" ? x.href : ""; } catch (e) { return ""; } }
function safeUrl(u) { u = String(u || "").trim(); return /^https?:\/\//i.test(u) ? u : ""; }
function srcLink(url) { url = safeUrl(url); return url ? `<a class="src" href="${esc(url)}" target="_blank" rel="noopener noreferrer">[출처]</a>` : ""; }

// =====================================================================
// ⑤ 도움 자료
// =====================================================================
function viewGuide() { $("#view").innerHTML = `<div class="card">${window.GUIDE_HTML || ""}</div>`; }

// 불러온 파일은 그대로 믿지 않고 필드별로 다시 만듦 (ID 재생성, 문자열·길이 제한)
const str = (v, max = 20000) => (typeof v === "string" ? v : v == null ? "" : String(v)).slice(0, max);
const strArr = (v, n = 10, max = 600) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => str(x, max)).filter(Boolean);
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
function cleanQ(q) {
  return { src: ["ai", "rule", "past"].includes(q && q.src) ? q.src : "ai", cat: str(q.cat, 40), q: str(q.q, 600), basis: str(q.basis, 600), area: str(q.area, 80), eval: str(q.eval, 120), frame: strArr(q.frame, 8, 300), answer: str(q.answer, 2000), follow: strArr(q.follow, 6, 300), tip: str(q.tip, 300) };
}

// =====================================================================
// ⚙ 설정 (AI 연결)
// =====================================================================
function viewSettings() {
  const p = AI.provider;
  $("#view").innerHTML = `
  <div class="card">
    <h2>AI 연결</h2>
    <p class="hint">생기부 맞춤 질문을 AI로 만들 때만 씁니다. 키는 이 브라우저에만 있고, 질문을 만들 때 그 AI 회사로만 직접 전송됩니다.</p>
    <div class="chips">${["claude", "openai", "gemini"].map((k) => `<button class="chip ${k === p ? "on" : ""}" data-prov="${k}">${esc(PROV[k].label)}</button>`).join("")}</div>
    ${p === "gemini" ? GEMINI_NOTE + `<label class="hint" style="display:block"><input type="checkbox" id="aiPaid" ${geminiPaidOk(AI.keys.gemini) ? "checked" : ""}> (교사 본인 확인) 이 키의 구글 프로젝트에 <b>결제(유료 등급)가 연결돼 있습니다</b> · 키를 바꾸면 다시 표시해야 합니다</label>` : `<div class="note blue">${esc(PROV[p].label)} API는 유료이며, 기본 설정에서 API로 보낸 내용을 학습에 쓰지 않는다고 밝히고 있습니다.</div>`}
    <label class="f">API 키</label><input type="password" id="aiKey" value="${esc(AI.keys[p] || "")}" placeholder="키를 붙여 넣으세요" autocomplete="off">
    <div class="hint"><a href="${PROV[p].link}" target="_blank" rel="noopener noreferrer">키 받는 곳 ↗</a></div>
    <label class="f">모델</label><div class="row"><input type="text" id="aiModel" list="mlist" value="${esc(curModel())}" class="grow" style="width:auto"><button class="btn sm" id="aiList">내 키로 쓸 수 있는 모델 불러오기</button></div><datalist id="mlist">${PROV[p].models.map((m) => `<option value="${m}">`).join("")}</datalist>
    <div class="row" style="margin-top:10px"><label class="hint"><input type="checkbox" id="aiRemember" ${AI.remember ? "checked" : ""}> 이 PC에 키 기억하기 (끄면 새로고침할 때 잊음 · 켜면 같은 주소 wmfsljy-coder.github.io 의 다른 앱도 읽을 수 있는 곳에 저장됨 · 공용 PC에서는 끄세요)</label></div>
    <div class="row" style="margin-top:10px"><button class="btn pri" id="aiSave">저장</button><button class="btn" id="aiTest">연결 시험</button><span id="aiTestOut" class="hint"></span></div>
  </div>
  <div class="card"><h3>이 앱에 대해</h3>
    <p class="hint">서버 없이 이 브라우저에서만 돌아가는 교사용 웹앱입니다. 생기부는 이 PC에 저장하지 않습니다. 'AI로 만들기'를 누르면 교사가 고르고 확인한 가린 글만 그 AI 회사로 전송되고, 그 회사 정책에 따라 일정 기간 보관될 수 있습니다. 이 PC에 남는 것은 고른 지역·학교·학과, 우리 학교 선배 후기 문항, (기억하기를 켰다면) AI 키뿐입니다. 대학 자료는 각 대학 공식 자료를 정리했고, 수험생 후기는 질문을 옮기지 않고 원글 주소만 연결합니다. 입시 요강은 바뀔 수 있으니 지원 전 반드시 대학 모집요강을 확인하세요. 대학 자료 확인일: ${esc(window.UNIV_DATA_DATE || "")}</p>
    <div class="row"><button class="btn danger sm" id="wipeAll">이 PC에 남은 이 앱 자료 모두 지우기</button></div></div>`;
  $$("[data-prov]").forEach((b) => (b.onclick = () => { AI.provider = b.dataset.prov; saveAI(); viewSettings(); }));
  const ak = $("#aiKey"); if (ak) ak.addEventListener("input", () => { const c = $("#aiPaid"); if (c) c.checked = false; });
  $("#aiSave").onclick = () => { AI.keys[p] = $("#aiKey").value.trim(); AI.models[p] = $("#aiModel").value.trim(); AI.remember = $("#aiRemember").checked; if (p === "gemini") setGeminiPaid(AI.keys.gemini, !!($("#aiPaid") && $("#aiPaid").checked)); else if (AI.provider !== "gemini") setGeminiPaid(AI.keys.gemini, geminiPaidOk(AI.keys.gemini)); saveAI(); toast("저장했습니다."); };
  $("#aiTest").onclick = async () => {
    const cfg = { provider: p, key: $("#aiKey").value.trim(), model: $("#aiModel").value.trim() || PROV[p].model };
    $("#aiTestOut").innerHTML = `<span class="spin"></span> 시험 중...`;
    try { const t = await callAI("JSON으로만 답하세요.", '{"ok":true} 를 그대로 출력하세요.', cfg); if (!parseJSON(t).ok) throw new Error("시험 답이 맞지 않습니다"); $("#aiTestOut").textContent = "연결됐습니다. (저장하려면 '저장'을 누르세요)"; }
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
  $("#wipeAll").onclick = () => { if (!confirm("고른 학교·학과, 선배 후기 문항, 저장된 AI 키를 이 PC에서 지울까요?")) return; ["ip.sel.v1", "ip.custom.v1", "ip.ai.v1", "ip.aikey.v1", "ip.enc.v1", "ip.v1"].forEach((k) => { localStorage.removeItem(k); sessionStorage.removeItem(k); }); location.reload(); };
}

// ---------- 시작 ----------
window.closeModal = closeModal;
window.addEventListener("beforeprint", () => $$("details").forEach((d) => (d.open = true)));
go(location.hash === "#sgb" ? "sgb" : "find");
