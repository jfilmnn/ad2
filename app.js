// ===== 채점 엔진 =====
// 띄어쓰기·대소문자·일부 문장부호(→ - , . 등)를 무시하고 키워드가 답안에 들어 있는지 확인합니다.
function norm(s) {
  return String(s).toLowerCase().replace(/[\s.,·!?()\[\]{}"'`’“”→←\-~/:;<>_]/g, "");
}

function grade(question, answer) {
  const a = norm(answer);
  const items = question.groups.map(g => {
    const hit = g.any.map(norm).filter(k => k.length > 0).some(k => a.includes(k));
    return { label: g.label, pts: g.pts, hit, self: false };
  });
  return items;
}

// ===== 저장(오답노트) — 브라우저에만 저장됩니다 =====
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  },
  set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
};

// ===== 상태 =====
const state = {
  ch: "all", type: "서술형", mode: "random",
  pool: [], idx: 0, current: null, items: null, graded: false,
  session: { solved: 0, sum: 0, max: 0 },
  wrong: new Set(store.get("adquiz-wrong", [])),
};

const $ = id => document.getElementById(id);

function buildPool() {
  let list = QUESTIONS.filter(q =>
    (state.ch === "all" || String(q.ch) === state.ch) &&
    (state.type === "all" || q.type === state.type));
  if (state.mode === "star") list = list.filter(q => q.star);
  if (state.mode === "wrong") list = list.filter(q => state.wrong.has(q.id));
  if (state.mode !== "order") list = shuffle(list.slice());
  state.pool = list; state.idx = 0;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function render() {
  renderStats();
  if (!state.pool.length) {
    $("card").classList.add("hidden");
    $("empty").classList.remove("hidden");
    $("empty").textContent = state.mode === "wrong"
      ? "오답노트가 비어 있어요. 60점 미만 문제가 자동으로 여기에 모입니다."
      : "조건에 맞는 문제가 없어요.";
    return;
  }
  $("card").classList.remove("hidden");
  $("empty").classList.add("hidden");
  const q = state.pool[state.idx % state.pool.length];
  state.current = q; state.items = null; state.graded = false;
  $("qmeta").innerHTML =
    `<span class="tag">${q.ch}장</span><span class="tag">${q.type}</span>` +
    (q.star ? `<span class="tag star">★ 교수님 강조</span>` : "") +
    `<span class="tag">${(state.idx % state.pool.length) + 1} / ${state.pool.length}</span>`;
  $("qtext").textContent = q.q;
  $("answer").value = "";
  $("answer").disabled = false;
  $("answer").style.minHeight = q.type === "단답형" ? "80px" : "170px";
  $("result").classList.add("hidden");
  $("gradeBtn").classList.remove("hidden");
  $("skipBtn").classList.remove("hidden");
  $("nextBtn").classList.add("hidden");
  $("answer").focus();
}

function renderStats() {
  const s = state.session;
  const avg = s.max ? Math.round((s.sum / s.max) * 100) : 0;
  $("stats").innerHTML =
    `이번 학습: <b>${s.solved}</b>문제 · 평균 <b>${avg}</b>점 · 오답노트 <b>${state.wrong.size}</b>문제`;
}

function showResult() {
  const q = state.current, items = state.items;
  const max = items.reduce((t, i) => t + i.pts, 0);
  const got = items.reduce((t, i) => t + ((i.hit || i.self) ? i.pts : 0), 0);
  const pct = Math.round((got / max) * 100);

  $("score").textContent = `${pct}점`;
  $("barFill").style.width = pct + "%";
  $("verdict").textContent =
    pct >= 90 ? "완벽해요! 이대로 쓰면 됩니다." :
    pct >= 70 ? "좋아요. 빠진 키워드만 보충하세요." :
    pct >= 40 ? "절반 정도 맞았어요. 모범 답안의 키워드를 확인하세요." :
                "핵심 키워드가 많이 빠졌어요. 모범 답안을 읽고 다시 써보세요.";
  $("verdict").style.color = pct >= 70 ? "var(--ok)" : pct >= 40 ? "var(--gr)" : "var(--no)";

  $("rubric").innerHTML = items.map((i, n) => {
    const cls = i.hit ? "ok" : i.self ? "self" : "no";
    const mark = i.hit ? "✓" : i.self ? "◎ 인정" : "✗";
    return `<li class="${cls}" data-n="${n}"><span>${mark} ${i.label}</span><span class="pts">${(i.hit || i.self) ? i.pts : 0} / ${i.pts}</span></li>`;
  }).join("");
  $("rubric").querySelectorAll("li.no, li.self").forEach(li => {
    li.onclick = () => { const it = state.items[+li.dataset.n]; it.self = !it.self; updateRecord(); showResult(); };
  });

  // 모범 답안에서 놓친 항목 키워드 하이라이트
  const keys = [];
  items.filter(i => !i.hit && !i.self).forEach(i => {
    const g = q.groups.find(g => g.label === i.label);
    g.any.forEach(k => { if (k.length >= 2) keys.push(k); });
  });
  let model = escapeHtml(q.model);
  if (keys.length) {
    keys.sort((x, y) => y.length - x.length);
    const re = new RegExp(keys.map(escapeReg).join("|"), "gi");
    model = model.replace(re, m => `<mark>${m}</mark>`);
  }
  $("model").innerHTML = model;
  $("result").classList.remove("hidden");
  return pct;
}

// 첫 채점 점수 기록 + 인정 반영
function updateRecord() {
  const items = state.items;
  const max = items.reduce((t, i) => t + i.pts, 0);
  const got = items.reduce((t, i) => t + ((i.hit || i.self) ? i.pts : 0), 0);
  const pct = (got / max) * 100;
  if (pct < 60) state.wrong.add(state.current.id); else state.wrong.delete(state.current.id);
  store.set("adquiz-wrong", [...state.wrong]);
  state.session.sum += got - (state.lastGot || 0);
  state.lastGot = got;
  renderStats();
}

function onGrade() {
  const ans = $("answer").value.trim();
  if (!ans) { $("answer").focus(); return; }
  state.items = grade(state.current, ans);
  state.graded = true;
  const max = state.items.reduce((t, i) => t + i.pts, 0);
  state.session.solved += 1; state.session.max += max; state.lastGot = 0;
  updateRecord();
  showResult();
  $("gradeBtn").classList.add("hidden");
  $("skipBtn").classList.add("hidden");
  $("nextBtn").classList.remove("hidden");
  $("nextBtn").focus();
}

function next() {
  state.idx += 1;
  if (state.mode === "wrong") { buildPool(); }
  else if (state.idx % state.pool.length === 0 && state.mode !== "order") shuffle(state.pool);
  render();
}

function escapeHtml(s) { return s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
function escapeReg(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

// ===== 이벤트 =====
function bindSeg(id, key) {
  $(id).querySelectorAll("button").forEach(b => {
    b.onclick = () => {
      $(id).querySelectorAll("button").forEach(x => x.classList.remove("on"));
      b.classList.add("on"); state[key] = b.dataset.v; buildPool(); render();
    };
  });
}
bindSeg("chSeg", "ch"); bindSeg("typeSeg", "type"); bindSeg("modeSeg", "mode");
$("gradeBtn").onclick = onGrade;
$("skipBtn").onclick = next;
$("nextBtn").onclick = next;
$("answer").addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); state.graded ? next() : onGrade(); }
});

buildPool(); render();

// 테스트용(Node)에서 채점 함수 사용
if (typeof module !== "undefined") module.exports = { norm, grade };
