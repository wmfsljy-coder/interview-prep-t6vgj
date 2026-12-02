// @@STATE
// ---------- 저장: 고른 지역·학교·학과, 선배 후기(학생 정보 아님)만 이 브라우저에. 생기부는 저장하지 않음 ----------
const LS_SEL = "ip.sel.v1", LS_CUSTOM = "ip.custom.v1", LS_AI = "ip.ai.v1", LS_AIKEY = "ip.aikey.v1";
const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") || d; } catch (e) { return d; } };
let SEL = Object.assign({ region: "전체", univ: "", unit: "", track: -1, rev: true, old: false, lines: false }, jget(LS_SEL, {}));
function saveSel() { try { localStorage.setItem(LS_SEL, JSON.stringify(SEL)); } catch (e) {} }
const S = { custom: jget(LS_CUSTOM, {}) };
function save() { try { localStorage.setItem(LS_CUSTOM, JSON.stringify(S.custom || {})); } catch (e) {} }
let AI = loadAI();
function loadAI() {
  const o = Object.assign({ provider: "gemini", models: {}, remember: false, count: 10 }, jget(LS_AI, {}));
  let k = null; try { k = JSON.parse(localStorage.getItem(LS_AIKEY) || sessionStorage.getItem(LS_AIKEY) || "null"); } catch (e) {}
  o.keys = k || {};
  return o;
}
function saveAI() {
  const { provider, models, remember, count } = AI;
  localStorage.setItem(LS_AI, JSON.stringify({ provider, models, remember, count }));
  const ks = JSON.stringify(AI.keys || {});
  if (AI.remember) { localStorage.setItem(LS_AIKEY, ks); sessionStorage.removeItem(LS_AIKEY); }
  else { sessionStorage.setItem(LS_AIKEY, ks); localStorage.removeItem(LS_AIKEY); }
}
// 생기부: 이 화면(메모리)에만. 새로고침·닫기 하면 사라짐
let SG = null;
function blankSG() { return { sections: Object.fromEntries(SEC_KEYS.map((k) => [k, ""])), memo: "", maskName: "", hope: "", file: "", result: null }; }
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
  if (a && b && (a.includes(b) || b.includes(a))) return 3;
  const fs = famOf(sel);
  if (FAM_WORD.test(qu.replace(/\s/g, ""))) return famOf(qu) === fs || (fs && qu.includes(fs)) ? 2 : (/공학|이공|자연/.test(qu) && fs === "자연") || (/인문|상경|사회/.test(qu) && fs === "인문") ? 2 : 0;
  return fs && famOf(qu) === fs ? 2 : 0;
}
function selUniv() { return UMAP[SEL.univ] || null; }
function selectorHTML() {
  const regs = ["전체", ...REGIONS];
  const list = UNIVS.filter((u) => SEL.region === "전체" || u.region === SEL.region);
  const u = selUniv();
  const ivs = u ? (u.interviews || []).map((iv, i) => ({ iv, i })).sort((x, y) => isSpecial(x.iv) - isSpecial(y.iv)) : [];
  return `<div class="card noprint">
    <div class="step"><span class="n">1</span><div class="grow"><b>지역</b><div class="chips">${regs.map((r) => `<button class="chip ${SEL.region === r ? "on" : ""}" data-sreg="${r}">${r}</button>`).join("")}</div></div></div>
    <div class="step"><span class="n">2</span><div class="grow"><b>학교</b> <span class="hint">${list.length}곳</span>
      <select id="selU" style="margin-top:4px"><option value="">학교를 고르세요</option>${list.map((x) => `<option value="${x.id}" ${x.id === SEL.univ ? "selected" : ""}>${esc(x.name)} (${esc(x.region)}) · 기출 ${(x.questions || []).length}${(x.reviews || []).length ? " · 후기 " + x.reviews.length : ""}</option>`).join("")}</select></div></div>
    <div class="step"><span class="n">3</span><div class="grow"><b>학과·모집단위</b> <span class="hint">비우면 그 학교 전체 질문</span>
      <div class="row" style="margin-top:4px"><input type="search" id="selUnit" list="unitList" value="${esc(SEL.unit)}" placeholder="예: 기계공학, 간호, 경영" class="grow" style="width:auto">
      ${u && ivs.length ? `<select id="selT" style="width:auto;max-width:360px"><option value="-1">면접 전형: 자동</option>${ivs.map(({ iv, i }) => `<option value="${i}" ${SEL.track === i ? "selected" : ""}>${esc(iv.track)}${isSpecial(iv) ? " (지원 자격 제한)" : ""}</option>`).join("")}</select>` : ""}</div>
      <datalist id="unitList">${u ? unitsOf(u).slice(0, 200).map((x) => `<option value="${esc(x)}">`).join("") : ""}</datalist>
      ${u ? `<div class="chips" style="margin-top:6px">${unitsOf(u).slice(0, 14).map((x) => `<button class="chip sm" data-sunit="${esc(x)}">${esc(x)}</button>`).join("")}</div>` : ""}
    </div></div>
  </div>`;
}
function bindSelector(rerender) {
  $$("[data-sreg]").forEach((b) => (b.onclick = () => { SEL.region = b.dataset.sreg; const u = selUniv(); if (u && SEL.region !== "전체" && u.region !== SEL.region) { SEL.univ = ""; SEL.track = -1; } saveSel(); rerender(); }));
  const su = $("#selU"); if (su) su.onchange = () => { SEL.univ = su.value; SEL.track = -1; saveSel(); rerender(); };
  const st = $("#selT"); if (st) st.onchange = () => { SEL.track = +st.value; saveSel(); rerender(); };
  const un = $("#selUnit"); if (un) { const apply = debounce(() => { SEL.unit = un.value.trim(); saveSel(); rerender(true); }, 450); un.oninput = apply; un.onchange = () => { SEL.unit = un.value.trim(); saveSel(); rerender(true); }; }
  $$("[data-sunit]").forEach((b) => (b.onclick = () => { SEL.unit = b.dataset.sunit; saveSel(); rerender(); }));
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
function viewFind(keepFocus) {
  const focusUnit = keepFocus && document.activeElement && document.activeElement.id === "selUnit";
  const caret = focusUnit ? document.activeElement.selectionStart : 0;
  const u = selUniv();
  $("#view").innerHTML = selectorHTML() + (u ? findResultHTML(u) : `<div class="card empty">지역을 누르고 학교를 고르면 그 학교의 면접 문제가 나옵니다.<br><br>생기부로 맞춤 질문을 만들려면 위의 <b>② 생기부로 질문 만들기</b>로 가세요.</div>`);
  bindSelector(viewFind);
  if (focusUnit) { const el = $("#selUnit"); el.focus(); el.setSelectionRange(caret, caret); }
  if (u) bindFind(u);
}
function collectQs(u) {
  const a = selApp();
  const mine = ((S.custom || {})[u.id] || []).map((c) => ({ year: c.year, unit: c.unit || "공통", type: "선배 후기", q: c.q, src: "custom" }));
  const off = (u.questions || []).filter((q) => SEL.old || !isOldBasis(q)).map((q) => Object.assign({}, q, { src: "official" }));
  const rv = SEL.rev ? (u.reviews || []).map((r) => ({ year: r.year, unit: r.unit, track: r.track, type: "수험생 후기", q: r.q, source: r.url, src: "review" })) : [];
  const all = [...mine, ...off, ...rv].map((q) => Object.assign(q, { lv: unitLevel(q.unit, a.unit) }));
  const pick = (lv) => all.filter((q) => q.lv === lv).sort((x, y) => (x.src === "official" ? 0 : x.src === "custom" ? 1 : 2) - (y.src === "official" ? 0 : y.src === "custom" ? 1 : 2) || (y.year || 0) - (x.year || 0));
  return { unit: pick(3), fam: a.unit ? pick(2) : [], common: pick(1) };
}
const SRC_PILL = { official: (q) => `<span class="pill ok">공식 기출 ${esc(q.year || "")}</span>`, review: (q) => `<span class="pill warn">수험생 후기 ${esc(q.year || "")}</span>`, custom: (q) => `<span class="pill acc">우리 학교 선배 ${esc(q.year || "")}</span>`, generic: () => `<span class="pill">일반 예상 문항</span>` };
function fqHTML(q, n) {
  return `<div class="qcard fq" data-fq>
    <div class="qhead"><label class="noprint" title="인쇄·연습에 넣기"><input type="checkbox" class="pick" checked></label><span class="qnum">${n}</span><div class="qtext">${esc(q.q)}</div></div>
    <div style="margin:4px 0 0 38px">${(SRC_PILL[q.src] || SRC_PILL.generic)(q)}${q.unit && !NOT_UNIT.test(q.unit) ? `<span class="pill">${esc(q.unit)}</span>` : ""}${q.type && q.src === "official" ? `<span class="pill">${esc(q.type)}</span>` : ""}${q.src === "official" && isOldBasis(q) ? `<span class="pill bad">현행 미반영 항목 기반</span>` : ""}
      ${q.context ? `<div class="hint">${esc(q.context)}</div>` : ""}
      ${(q.follow || []).length ? `<div class="hint">꼬리질문: ${q.follow.map(esc).join(" / ")}</div>` : ""}
      ${q.intent ? `<div class="hint">출제 의도: ${esc(q.intent)}</div>` : ""}
      <div class="src noprint">${esc(q.src_title || "")} ${q.source ? srcLink(q.source) : ""}</div>
      ${SEL.lines ? `<div class="lines"></div>` : ""}
    </div></div>`;
}
function ivSummaryHTML(u) {
  const a = selApp(); const iv = appInterview(a);
  const ivs = (u.interviews || []).filter((x) => !isSpecial(x));
  return `<div class="card">
    <div class="row"><h2 class="grow" style="margin:0">${esc(u.name)}${SEL.unit ? ` · ${esc(SEL.unit)}` : ""} <small class="hint">면접 예상 문항</small></h2>
      <div class="row noprint"><button class="btn sm" data-uinfo="${u.id}">대학 정보</button><a class="btn sm" href="${p28link(u)}" target="_blank" rel="noopener">2028 전형 보기 ↗</a></div></div>
    ${iv ? `<dl class="kv" style="margin-top:8px"><dt>면접 전형</dt><dd><b>${esc(iv.track)}</b> · ${esc(iv.format || "")}${iv.time_min ? ` · ${iv.time_min}분` : ""}${iv.prep_min ? ` (준비 ${iv.prep_min}분)` : ""}${iv.basis_year ? ` <span class="hint">${iv.basis_year}학년도 기준</span>` : ""}</dd>
      ${iv.stage ? `<dt>전형 방법</dt><dd>${esc(iv.stage)}</dd>` : ""}
      ${(iv.eval || []).length ? `<dt>평가</dt><dd>${iv.eval.map((e) => `${esc(e.name)}${e.weight ? " " + esc(e.weight) : ""}`).join(" · ")}</dd>` : ""}
      ${iv.notes ? `<dt>특징</dt><dd class="hint">${esc(iv.notes)}</dd>` : ""}</dl>`
      : `<p class="hint">${ivs.length ? "" : (u.interviews || []).length ? "일반 학생이 볼 수 있는 면접 전형이 없습니다(지원 자격 제한 전형만 있음)." : "2028학년도 면접 전형이 없거나 자료를 찾지 못했습니다."}</p>`}
    ${u.talent && u.talent.summary ? `<p style="margin:8px 0 0"><b>인재상</b> ${esc(u.talent.summary)}</p>` : ""}
    ${(u.tips || []).length ? `<details class="noprint"><summary>대학이 안내한 면접 유의사항 ${u.tips.length}개</summary><ul>${u.tips.map((t) => `<li>${esc(t.text)}</li>`).join("")}</ul></details>` : ""}
  </div>`;
}
function findResultHTML(u) {
  const g = collectQs(u);
  const total = g.unit.length + g.fam.length + g.common.length;
  let n = 0;
  const sec = (title, hint, arr) => arr.length ? `<div class="card"><h3>${title} <small class="hint">${arr.length}개 · ${hint}</small></h3>${arr.map((q) => fqHTML(q, ++n)).join("")}</div>` : "";
  const iv = appInterview(selApp());
  const fmt = iv ? (/제시문/.test(iv.format) ? "제시문" : /MMI/.test(iv.format) ? "MMI" : /교직/.test(iv.format) ? "교직적성" : "서류확인") : "서류확인";
  const generic = total < 6 ? GENERIC[fmt].map((q) => ({ q, src: "generic" })) : [];
  return `${ivSummaryHTML(u)}
  <div class="card noprint">
    <div class="row">
      <label class="hint"><input type="checkbox" id="optRev" ${SEL.rev ? "checked" : ""}> 수험생 후기 포함 (수만휘, 비공식)</label>
      <label class="hint"><input type="checkbox" id="optOld" ${SEL.old ? "checked" : ""}> 2023학년도 이전 자소서·수상·독서 질문도 보기</label>
      <label class="hint"><input type="checkbox" id="optLines" ${SEL.lines ? "checked" : ""}> 인쇄할 때 답변 메모 칸</label>
      <span class="grow"></span>
      <button class="btn sm" id="pickAll">모두 선택</button><button class="btn sm" id="pickNone">모두 해제</button>
      <button class="btn sm" id="practice">연습하기(타이머)</button>
      <button class="btn pri sm" id="printFind">선택한 문항 인쇄 / PDF</button>
    </div>
    <p class="hint" style="margin:6px 0 0">문항 앞 상자를 끄면 인쇄·연습에서 빠집니다. 생기부에 맞춘 질문은 <a href="#" id="toSgb">② 생기부로 질문 만들기</a>에서 만드세요.</p>
  </div>
  <div class="print-head">${esc(u.name)}${SEL.unit ? " " + esc(SEL.unit) : ""} 면접 예상 문항 · ${new Date().toLocaleDateString("ko-KR")} · 출처: 대학 공식 자료(선행학습 영향평가 보고서 등)${SEL.rev ? ", 수험생 후기(수만휘, 비공식)" : ""}</div>
  ${SEL.unit ? sec(`${esc(SEL.unit)} 질문`, "학과 이름이 맞는 문항", g.unit) : sec("이 학교 질문", "학과 구분 있는 문항", g.unit)}
  ${sec("같은 계열 질문", `${esc(famOf(SEL.unit) || "계열")} 문항`, g.fam)}
  ${sec("공통 질문", "모든 학과 공통", g.common)}
  ${generic.length ? `<div class="card"><h3>일반 예상 문항 <small class="hint">이 학교 공개 문항이 적어 이 앱이 면접 유형(${fmt})에 맞춰 보탭니다</small></h3>${generic.map((q) => fqHTML(q, ++n)).join("")}</div>` : ""}
  ${!total && !generic.length ? `<div class="card empty">조건에 맞는 문항이 없습니다. 학과 칸을 비우거나 '수험생 후기 포함'을 켜 보세요.</div>` : ""}`;
}
function pickedQs() { return $$("[data-fq]").filter((c) => $(".pick", c).checked).map((c) => $(".qtext", c).textContent); }
function bindFind(u) {
  $$("[data-uinfo]").forEach((b) => (b.onclick = () => showUniv(b.dataset.uinfo)));
  $("#optRev").onchange = (e) => { SEL.rev = e.target.checked; saveSel(); viewFind(); };
  $("#optOld").onchange = (e) => { SEL.old = e.target.checked; saveSel(); viewFind(); };
  $("#optLines").onchange = (e) => { SEL.lines = e.target.checked; saveSel(); viewFind(); };
  $("#pickAll").onclick = () => $$(".pick").forEach((c) => { c.checked = true; c.dispatchEvent(new Event("change")); });
  $("#pickNone").onclick = () => $$(".pick").forEach((c) => { c.checked = false; c.dispatchEvent(new Event("change")); });
  $$(".pick").forEach((c) => (c.onchange = () => c.closest("[data-fq]").classList.toggle("unpicked", !c.checked)));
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
function viewSgb(keepFocus) {
  if (!SG) SG = blankSG();
  const focusUnit = keepFocus && document.activeElement && document.activeElement.id === "selUnit";
  const caret = focusUnit ? document.activeElement.selectionStart : 0;
  const u = selUniv();
  const filled = SEC_KEYS.filter((k) => (SG.sections[k] || "").trim()).length;
  const aiReady = !!(AI.keys[AI.provider] || "").trim();
  $("#view").innerHTML = selectorHTML() + `
  <div class="card noprint">
    <div class="row"><h2 class="grow" style="margin:0">생기부로 질문 만들기</h2>
      <label class="btn acc" style="cursor:pointer">생기부 PDF 첨부<input type="file" id="pdfIn" accept="application/pdf" hidden></label>
      <button class="btn" id="pasteBtn">글 붙여넣기</button>
      ${filled ? `<button class="btn danger sm" id="clearSg">생기부 지우기</button>` : ""}</div>
    <p class="hint">나이스에서 출력한 학교생활기록부 PDF를 넣으면 이 브라우저 안에서 글을 읽어 영역별로 나눕니다. <b>생기부는 어디에도 저장하지 않습니다</b>(새로고침하면 사라짐). AI로 만들 때만 이름·학교명·연락처 등을 가린 글이 선택한 AI로 전송됩니다.</p>
    <div id="pdfStatus">${SG.file ? `<div class="note">${esc(SG.file)} · ${filled}개 영역</div>` : ""}</div>
    ${filled ? `<details><summary>읽은 생기부 확인·고치기 (${filled}개 영역)</summary>
      <div class="secgrid" style="margin-top:8px">${SEC_KEYS.map((k) => `<div><label class="f">${SEC_LABEL[k]}</label><textarea data-sec="${k}">${esc(SG.sections[k] || "")}</textarea></div>`).join("")}</div>
      <label class="f">가릴 실명 (AI로 보내기 전 ○○○로 바꿈)</label><input type="text" id="maskName" value="${esc(SG.maskName)}">
    </details>
    <label class="f">학생 메모 (선택: 활동 계기, 어려웠던 점, 배운 점 등 생기부에 없는 내용)</label><textarea id="memo" style="min-height:70px">${esc(SG.memo)}</textarea>
    <div class="row" style="margin-top:10px">
      <span class="hint">문항 수</span><select id="qCount" style="width:auto">${[6, 8, 10, 12, 15].map((n) => `<option ${n === AI.count ? "selected" : ""}>${n}</option>`).join("")}</select>
      <button class="btn pri" id="genAi" ${u ? "" : "disabled"}>AI로 생기부 질문 만들기</button>
      <button class="btn" id="genRule" ${u ? "" : "disabled"}>AI 없이 만들기</button>
      ${u ? "" : `<span class="hint">위에서 학교를 먼저 고르세요.</span>`}
    </div>
    <p class="hint">AI: ${aiReady ? `<b>${esc(PROV[AI.provider].label)} · ${esc(curModel())}</b>` : `<b>연결 안 됨</b> → ⚙ 설정에서 키를 넣으세요 (Gemini 무료 키 가능). 'AI 없이 만들기'는 키 없이 됩니다.`}</p>` : ""}
  </div>
  <div id="sgOut">${SG.result ? sgResultHTML() : ""}</div>`;
  bindSelector(viewSgb);
  if (focusUnit) { const el = $("#selUnit"); el.focus(); el.setSelectionRange(caret, caret); }
  bindSgb();
}
function sgResultHTML() {
  const g = SG.result; const u = UMAP[g.univ];
  return `<div class="card">
    <div class="row"><h2 class="grow" style="margin:0">${esc(u ? u.name : "")}${g.unit ? " · " + esc(g.unit) : ""} <small class="hint">생기부 맞춤 질문</small></h2>
      <div class="row noprint"><button class="btn sm" id="sgPractice">연습하기(타이머)</button><button class="btn pri sm" id="sgPrint">인쇄 / PDF</button></div></div>
    <p class="hint">${new Date(g.at).toLocaleString("ko-KR")} · ${g.mode === "ai" ? "AI(" + esc(g.model) + ")" : "AI 없이(규칙)"} · ${g.questions.length}문항 · 저장되지 않으니 필요하면 인쇄(PDF로 저장)하세요.</p>
    ${g.summary ? `<div class="note blue"><b>강점</b>: ${(g.summary.strengths || []).map(esc).join(" / ")}<br><b>파고들 만한 약점</b>: ${(g.summary.risks || []).map(esc).join(" / ")}</div>` : ""}
    <div class="print-head">${esc(u ? u.name : "")}${g.unit ? " " + esc(g.unit) : ""} 생기부 맞춤 면접 예상 문항 · ${new Date(g.at).toLocaleDateString("ko-KR")}</div>
    ${g.questions.map((q, i) => qcardHTML(q, i, SG)).join("")}
  </div>`;
}
function bindSgb() {
  $("#pdfIn").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) importSgPdf(f); };
  $("#pasteBtn").onclick = () => {
    openModal(`<h3>생기부 글 붙여넣기</h3><p class="hint">나이스 화면이나 PDF에서 복사한 글을 붙여 넣으면 영역별로 나눕니다. 저장되지 않습니다.</p>
      <textarea id="pasteTa" style="min-height:300px"></textarea><div class="row" style="margin-top:10px"><button class="btn pri" id="pasteGo">나누기</button></div>`);
    $("#pasteGo").onclick = () => { const t = $("#pasteTa").value; if (!t.trim()) return; applySg(t, "붙여 넣은 글"); closeModal(); };
  };
  const cl = $("#clearSg"); if (cl) cl.onclick = () => { SG = blankSG(); viewSgb(); };
  $$("[data-sec]").forEach((ta) => (ta.oninput = () => { SG.sections[ta.dataset.sec] = ta.value; }));
  const mn = $("#maskName"); if (mn) mn.oninput = () => { SG.maskName = mn.value.trim(); };
  const me = $("#memo"); if (me) me.oninput = () => { SG.memo = me.value; };
  const qc = $("#qCount"); if (qc) qc.onchange = () => { AI.count = +qc.value; saveAI(); };
  const ga = $("#genAi"); if (ga) ga.onclick = () => startSgAI();
  const gr = $("#genRule"); if (gr) gr.onclick = () => { const a = selApp(); SG.hope = SEL.unit; const r = genRule(SG, a); SG.result = Object.assign(r, { univ: a.univ, unit: a.unit }); viewSgb(); setTimeout(() => $("#sgOut").scrollIntoView({ behavior: "smooth" }), 50); };
  const sp = $("#sgPrint"); if (sp) sp.onclick = () => printNow();
  const pr = $("#sgPractice"); if (pr) pr.onclick = () => practice(SG.result.questions.map((q) => q.q));
}
async function importSgPdf(file) {
  const st = $("#pdfStatus");
  st.innerHTML = `<div class="note blue"><span class="spin"></span> PDF를 읽는 중입니다 (이 브라우저 안에서만 처리)...</div>`;
  try {
    const { text, pages } = await pdfToText(file);
    if (text.replace(/\s/g, "").length < 200) { st.innerHTML = `<div class="note red">글자를 거의 읽지 못했습니다. 스캔한 이미지 PDF일 수 있습니다. 나이스에서 다시 PDF로 저장하거나 '글 붙여넣기'를 쓰세요.</div>`; return; }
    applySg(text, `${file.name} (${pages}쪽)`);
  } catch (e) { st.innerHTML = `<div class="note red">PDF를 읽지 못했습니다. 암호가 걸렸거나 손상된 파일일 수 있습니다. '글 붙여넣기'를 써 보세요.</div>`; }
}
function applySg(text, label) {
  const parsed = parseSaenggibu(text);
  SG = blankSG(); SG.sections = parsed.sections; SG.maskName = parsed.name || ""; SG.file = label;
  viewSgb();
  const n = SEC_KEYS.filter((k) => (SG.sections[k] || "").trim()).length;
  $("#pdfStatus").innerHTML = `<div class="note">${esc(label)}을(를) 읽어 ${n}개 영역으로 나눴습니다. 인적사항·출결·수상은 질문에 쓰지 않아 뺐습니다. '읽은 생기부 확인·고치기'에서 틀린 곳을 고칠 수 있습니다.</div>`;
}
function startSgAI() {
  const a = selApp(); SG.hope = SEL.unit;
  const cfg = { provider: AI.provider, key: (AI.keys[AI.provider] || "").trim(), model: curModel() };
  if (!cfg.key) { toast("⚙ 설정에서 AI 키를 먼저 넣어 주세요. 키 없이는 'AI 없이 만들기'를 쓰세요.", 4000); return; }
  const user = buildUserPrompt(SG, a, AI.count);
  const onlyEtc = !SEC_KEYS.some((k) => k !== "기타" && (SG.sections[k] || "").trim()) && (SG.sections["기타"] || "").trim();
  openModal(`<h3>AI로 보낼 내용 확인 (필수)</h3>
    <p class="hint">아래 글이 <b>그대로</b> ${esc(PROV[cfg.provider].label)}로 전송됩니다. 이름·학교명·주민번호·연락처·주소·이메일은 자동으로 가렸고, 인적사항·출결·수상·독서는 보내지 않습니다. <b>남은 개인정보가 있으면 이 칸에서 직접 지우고</b> 보내세요.</p>
    ${onlyEtc ? `<div class="note red">생기부가 영역별로 나뉘지 않고 '기타'에만 들어 있습니다. 인적사항이 섞여 있을 수 있으니 특히 꼼꼼히 확인하세요.</div>` : ""}
    ${cfg.provider === "gemini" ? `<div class="note">Gemini <b>무료 키</b>는 보낸 내용이 구글 제품 개선에 쓰이고 사람이 검토할 수 있습니다. 교사 본인 키로 교사가 직접 쓰세요(Gemini 약관상 18세 미만 대상 서비스에는 쓸 수 없음).</div>` : ""}
    <textarea id="payload" style="min-height:340px;font-size:13px">${esc(user)}</textarea>
    <div id="piiMsg"></div>
    <div class="row" style="margin-top:12px"><button class="btn pri" id="sendGo">확인했고 보냅니다</button><button class="btn" id="sendNo">취소</button></div>`);
  $("#sendNo").onclick = closeModal;
  $("#sendGo").onclick = () => {
    const t = $("#payload").value; const hits = residualPII(t, SG);
    if (hits.length) { $("#piiMsg").innerHTML = `<div class="note red">아직 남아 있는 것 같습니다: <b>${esc(hits.join(", "))}</b>. 지운 뒤 다시 누르세요.</div>`; return; }
    closeModal(); runSgAI(a, t, cfg);
  };
}
async function runSgAI(a, user, cfg) {
  const out = $("#sgOut");
  if (out) { out.innerHTML = `<div class="card"><div class="note blue"><span class="spin"></span> ${esc(PROV[cfg.provider].label)}가 생기부를 읽고 질문을 만드는 중입니다 (보통 30초~1분)...</div></div>`; out.scrollIntoView({ behavior: "smooth" }); }
  try {
    const text = await callAI(SYS, user, cfg);
    const j = parseJSON(text);
    if (!j || typeof j !== "object") throw new Error("AI 답 형식이 맞지 않습니다.");
    const qs = (Array.isArray(j.questions) ? j.questions : []).filter((q) => q && typeof q.q === "string" && q.q.trim()).slice(0, AI.count).map((q) => cleanQ(Object.assign({}, q, { src: "ai" })));
    if (!qs.length) throw new Error("문항이 비어 있습니다. 다시 시도해 보세요.");
    const u = UMAP[a.univ];
    if (u) pastFor(u, a).slice(0, 2).forEach((p) => qs.push(cleanQ({ src: "past", cat: (p.type === "수험생 후기" ? "수험생 후기" : "대학 기출") + " (" + (p.year || "") + ")", basis: (p.src_title || "") + (p.context ? " · " + p.context : ""), q: p.q, follow: p.follow || [], tip: p.intent || "" })));
    const sum = j.summary && typeof j.summary === "object" ? { strengths: strArr(j.summary.strengths, 5, 200), risks: strArr(j.summary.risks, 5, 200) } : null;
    SG.result = { at: Date.now(), mode: "ai", model: cfg.model, summary: sum, questions: qs, univ: a.univ, unit: a.unit };
    const bad = qs.filter((q) => q.src === "ai" && checkBasis(q.basis, SG) === "bad").length;
    if ($("#sgOut")) { $("#sgOut").innerHTML = sgResultHTML(); bindSgb(); }
    toast(bad ? `만들었습니다. ${bad}개 문항은 근거를 생기부에서 못 찾았습니다(빨간 표시). 확인하세요.` : "만들었습니다.", 4500);
  } catch (e) {
    const o2 = $("#sgOut"); if (o2) o2.innerHTML = `<div class="card"><div class="note red">만들지 못했습니다: ${esc(String(e.message || e).slice(0, 300))}</div></div>`;
  }
}

// @@SETTINGS
// =====================================================================
// ⚙ 설정 (AI 연결)
// =====================================================================
function viewSettings() {
  const p = AI.provider;
  $("#view").innerHTML = `
  <div class="card">
    <h2>AI 연결</h2>
    <p class="hint">생기부 맞춤 질문을 AI로 만들 때만 씁니다. 키는 이 브라우저에만 있고, 질문을 만들 때 그 AI 회사로만 직접 전송됩니다.</p>
    <div class="chips">${["gemini", "claude", "openai"].map((k) => `<button class="chip ${k === p ? "on" : ""}" data-prov="${k}">${esc(PROV[k].label)}</button>`).join("")}</div>
    ${p === "gemini" ? `<div class="note"><b>Gemini 무료 키도 쓸 수 있습니다.</b> Google AI Studio에서 카드 없이 받을 수 있고, 무료 키는 분당 요청 수 한도가 있어 요청 사이를 자동으로 띄웁니다. 구글 약관상 무료 사용분은 보낸 내용이 제품 개선에 쓰이고 사람이 검토할 수 있으며, 18세 이상만 쓸 수 있습니다. 교사 본인 키로 교사가 직접 쓰세요. <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer">약관 보기</a></div>` : `<div class="note blue">${esc(PROV[p].label)} API는 유료이며, 기본 설정에서 API로 보낸 내용을 학습에 쓰지 않는다고 밝히고 있습니다.</div>`}
    <label class="f">API 키</label><input type="password" id="aiKey" value="${esc(AI.keys[p] || "")}" placeholder="키를 붙여 넣으세요" autocomplete="off">
    <div class="hint"><a href="${PROV[p].link}" target="_blank" rel="noopener noreferrer">${p === "gemini" ? "Google AI Studio에서 무료 키 받기" : "키 받는 곳"} ↗</a></div>
    <label class="f">모델</label><div class="row"><input type="text" id="aiModel" list="mlist" value="${esc(curModel())}" class="grow" style="width:auto"><button class="btn sm" id="aiList">내 키로 쓸 수 있는 모델 불러오기</button></div><datalist id="mlist">${PROV[p].models.map((m) => `<option value="${m}">`).join("")}</datalist>
    <div class="row" style="margin-top:10px"><label class="hint"><input type="checkbox" id="aiRemember" ${AI.remember ? "checked" : ""}> 이 PC에 키 기억하기 (끄면 브라우저 창을 닫을 때 잊음 · 공용 PC에서는 끄세요)</label></div>
    <div class="row" style="margin-top:10px"><button class="btn pri" id="aiSave">저장</button><button class="btn" id="aiTest">연결 시험</button><span id="aiTestOut" class="hint"></span></div>
  </div>
  <div class="card"><h3>이 앱에 대해</h3>
    <p class="hint">서버 없이 이 브라우저에서만 돌아가는 교사용 웹앱입니다. 생기부는 저장하지 않습니다. 이 PC에 남는 것은 고른 지역·학교·학과, 우리 학교 선배 후기 문항, (기억하기를 켰다면) AI 키뿐입니다. 대학 자료는 각 대학 공식 자료를 정리했고, 수험생 후기는 수만휘 카페 면접 후기에서 질문만 뽑은 비공식 자료입니다. 입시 요강은 바뀔 수 있으니 지원 전 반드시 대학 모집요강을 확인하세요. 대학 자료 확인일: ${esc(window.UNIV_DATA_DATE || "")}</p>
    <div class="row"><button class="btn danger sm" id="wipeAll">이 PC에 남은 이 앱 자료 모두 지우기</button></div></div>`;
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
  $("#wipeAll").onclick = () => { if (!confirm("고른 학교·학과, 선배 후기 문항, 저장된 AI 키를 이 PC에서 지울까요?")) return; ["ip.sel.v1", "ip.custom.v1", "ip.ai.v1", "ip.aikey.v1", "ip.enc.v1", "ip.v1"].forEach((k) => { localStorage.removeItem(k); sessionStorage.removeItem(k); }); location.reload(); };
}

// ---------- 시작 ----------
window.closeModal = closeModal;
window.addEventListener("beforeprint", () => $$("details").forEach((d) => (d.open = true)));
go(location.hash === "#sgb" ? "sgb" : "find");
