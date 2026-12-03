(function () {
  'use strict';
  const D = window.Dive, M = window.Motion;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FRAME = 1 / 30;

  let pl = null;        // 현재 모션 계획
  let lastNum = '';     // 마지막으로 보여 준 번호(이름 검색하다 그냥 나가면 되돌림)
  let t = 0;            // 현재 시간(초)
  let playing = false;
  let last = 0;

  const canvas = $('mCanvas');

  function fmtTurns(x) {
    const halves = Math.floor(x * 2 + 1e-6);
    return `${x.toFixed(2)}바퀴` + (halves ? ` (${D.halfKo(halves)} 완료)` : '');
  }

  function load() {
    const raw = $('mNum').value.trim();
    const height = $('mHeight').value;
    const msg = $('mMsg');
    const p = D.parse(raw);
    if (p.ok) lastNum = raw.toUpperCase();
    pause();
    if (!p.ok) { msg.innerHTML = `<div class="card error">${esc(p.error)}</div>`; pl = null; clear(); summary(null); return; }
    let pos = p.pos;
    if (!pos) {
      pos = ['C', 'B', 'A', 'D'].find((x) => D.computeDD(p, x, height).official) ||
        ['C', 'B', 'A', 'D'].find((x) => D.computeDD(p, x, height).ok) || 'B';
    }
    let r = D.computeDD(p, pos, height);
    let note = '';
    // 지금 높이에서 안 되면 되는 높이로 바꿔 줌 (예: 물구나무를 스프링보드에서 고른 경우)
    if (!r.ok) {
      const order = ['3', '10', '1', '5', '7.5'];
      const alt = order.find((h) => D.computeDD(p, pos, h).official) || order.find((h) => D.computeDD(p, pos, h).ok);
      if (alt) {
        note = `${height}m에서는 할 수 없어서 ${alt}m ${alt === '1' || alt === '3' ? '스프링보드로' : '플랫폼으로'} 바꿨어요.`;
        $('mHeight').value = alt;
        fillPick();
        return loadAt(p, pos, alt, note);
      }
    }
    if (!r.ok) {
      msg.innerHTML = '';
      pl = null; clear(); summary(p, pos, height); return;
    }
    return loadAt(p, pos, height, note);
  }
  function summary(p, pos, height) { if (window.DiveSummary) window.DiveSummary.render(p, pos, height); }
  function loadAt(p, pos, height, note) {
    const msg = $('mMsg');
    const r = D.computeDD(p, pos, height);
    msg.innerHTML = note ? `<div class="card warn">ℹ ${esc(note)}</div>` : '';
    summary(p, pos, height);
    pl = M.plan(p, pos, height);
    $('mTakeoff').textContent = `${pl.takeoffText} (최고 높이 약 ${pl.apex.toFixed(1)}m, 공중에 떠 있는 시간 ${pl.tf.toFixed(2)}초)`;
    buildTimeline();
    requestAnimationFrame(fitTimeline);
    seek(0);
  }

  function clear() {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    $('mSegs').innerHTML = ''; $('mTicks').innerHTML = '';
    $('mTrack').style.height = ''; $('mSegs').style.top = ''; $('mPhases').innerHTML = '';
    $('mTakeoff').textContent = '';
  }

  function buildTimeline() {
    const pct = (x) => (x / pl.T) * 100;
    $('mSegs').innerHTML = pl.segments.filter((s) => s.t1 > s.t0 + 1e-6).map((s) =>
      `<div class="seg" style="left:${pct(s.t0)}%;width:${pct(s.t1 - s.t0)}%;background:${M.PHASE_COLOR[s.kind]}" title="${esc(s.label)}">${esc(s.label)}</div>`).join('');
    $('mTicks').innerHTML = pl.ticks.map((k) =>
      `<div class="tick ${k.kind}" data-t="${k.t}" style="left:${pct(k.t)}%" title="${k.kind === 'rot' ? '공중돌기' : '비틀기'} ${k.label}바퀴"><span>${k.label}</span></div>`).join('');
    $('mPhases').innerHTML = pl.segments.filter((s) => s.t1 > s.t0 + 1e-6).map((s, i) =>
      `<button class="phase-btn" data-i="${i}" data-t="${s.t0}"><i style="background:${M.PHASE_COLOR[s.kind]}"></i>${esc(s.label)}</button>`).join('') +
      '<span class="note" style="align-self:center">눈금: 막대 위 <b style="color:#0a74c4">파랑</b> = 공중돌기 바퀴, 막대 아래 <b style="color:#d97706">주황</b> = 비틀기 바퀴. 지나간 바퀴는 색이 채워져요. 숫자가 많으면 선만 보일 수 있어요.</span>';
  }

  // 좁은 화면: 구간 이름이 칸에 안 들어가면 숨기고(아래 목록에 다 있음), 겹치는 눈금 숫자도 숨김
  function fitTimeline() {
    document.querySelectorAll('#mSegs .seg').forEach((el) => {
      el.classList.remove('tight');
      if (el.scrollWidth > el.clientWidth + 1) el.classList.add('tight');
    });
    // 눈금 숫자: 공중돌기(파랑)는 막대 위, 비틀기(주황)는 막대 아래.
    // 숫자가 겹치면 한 칸 더 위(아래) 줄로 올려서 서로 안 겹치게 함
    const track = $('mTrack');
    const W = track.clientWidth;
    if (!W) return;
    const ROW = 20, BAR = 26, GAP = 4;
    const levels = { rot: 0, twist: 0 };
    const MAXLV = 2;   // 숫자 줄은 위·아래 각각 최대 2줄
    // 이전에 숨긴 숫자는 폭이 0으로 재져서 다시 보이게 한 뒤 잼
    document.querySelectorAll('#mTicks .tick.nolabel').forEach((el) => el.classList.remove('nolabel'));
    for (const kind of ['rot', 'twist']) {
      const els = Array.from(document.querySelectorAll('#mTicks .tick.' + kind));
      // 마지막 값(전체 바퀴 수) → 온 바퀴(1, 2, 3…) → 반 바퀴(½) 순서로 자리 잡음
      const isWhole = (el) => !el.textContent.includes('½');
      const rest = els.slice(0, -1);
      const order = [...els.slice(-1), ...rest.filter(isWhole), ...rest.filter((el) => !isWhole(el))];
      const rows = [];   // 줄마다 차지한 구간 [left, right]
      for (const el of order) {
        const span = el.querySelector('span');
        const w = span.offsetWidth;
        const x = (Number(el.dataset.t) / pl.T) * W;
        const left = Math.max(0, Math.min(W - w, x - w / 2));
        let lv = -1;
        for (let r = 0; r < MAXLV; r++) {
          if (!rows[r]) rows[r] = [];
          if (rows[r].every(([l, rt]) => left > rt + GAP || left + w < l - GAP)) { lv = r; break; }
        }
        el.classList.toggle('nolabel', lv < 0);
        if (lv >= 0) rows[lv].push([left, left + w]);
        el.dataset.lv = Math.max(lv, 0);
        span.style.left = `${left - x}px`;   // 끝에 붙은 숫자는 막대 안으로 밀어 넣음
      }
      levels[kind] = rows.filter((r) => r && r.length).length;
    }
    const topH = levels.rot * ROW, botH = levels.twist * ROW;
    track.style.height = `${topH + BAR + botH}px`;
    $('mSegs').style.top = `${topH}px`;
    document.querySelectorAll('#mTicks .tick').forEach((el) => {
      const lv = Number(el.dataset.lv);
      if (el.classList.contains('nolabel')) {   // 숫자 없이 선만 (막대 안)
        el.style.top = `${topH}px`; el.style.height = `${BAR}px`;
      } else if (el.classList.contains('rot')) {
        // 숫자는 위쪽 줄, 선은 숫자 아래에서 막대 끝까지
        el.style.top = `${(levels.rot - 1 - lv) * ROW}px`;
        el.style.height = `${(lv + 1) * ROW + BAR}px`;
      } else {
        el.style.top = `${topH}px`;
        el.style.height = `${BAR + (lv + 1) * ROW}px`;
      }
    });
  }

  function render() {
    if (!pl) return;
    const st = M.drawScene(canvas, pl, t, { view: $('mView').value, trail: $('mTrail').checked, lr: $('mLR').checked });
    $('rStage').textContent = st.label;
    $('rRot').textContent = fmtTurns(st.rot);
    $('rTwist').textContent = st.twist ? fmtTurns(st.twist) : '없음';
    $('rHeight').textContent = st.com[1] > 0 ? `${st.com[1].toFixed(1)} m` : '물속';
    $('mTime').textContent = `${t.toFixed(2)}s / ${pl.T.toFixed(2)}s`;
    $('mSlider').value = Math.round((t / pl.T) * 1000);
    $('mHead').style.left = `${(t / pl.T) * 100}%`;
    // 지난 눈금은 진하게 채워서 지금 몇 바퀴째인지 한눈에 보이게
    document.querySelectorAll('#mTicks .tick').forEach((el) => el.classList.toggle('done', Number(el.dataset.t) <= t + 1e-6));
    document.querySelectorAll('#mPhases .phase-btn').forEach((b) => {
      const s = pl.segments.filter((x) => x.t1 > x.t0 + 1e-6)[Number(b.dataset.i)];
      b.classList.toggle('active', t >= s.t0 && (t < s.t1 || (s.t1 >= pl.T - 1e-6 && t >= s.t0)));
    });
  }

  function seek(x) { if (!pl) return; t = Math.max(0, Math.min(pl.T, x)); render(); }

  function play() {
    if (!pl) return;
    if (t >= pl.T - 1e-6) t = 0;
    playing = true; last = performance.now();
    $('mPlay').textContent = '⏸ 정지';
    requestAnimationFrame(loop);
  }
  function pause() { playing = false; $('mPlay').textContent = '▶ 재생'; }
  function loop(now) {
    if (!playing || !pl) return;
    const dt = Math.min(0.1, (now - last) / 1000) * Number($('mSpeed').value);
    last = now;
    t += dt;
    if (t >= pl.T) {
      if ($('mLoop').checked) t = 0; else { t = pl.T; pause(); }
    }
    render();
    if (playing) requestAnimationFrame(loop);
  }

  // ---------- 이벤트 ----------
  $('mPlay').addEventListener('click', () => (playing ? pause() : play()));
  $('mStart').addEventListener('click', () => { pause(); seek(0); });
  $('mEnd').addEventListener('click', () => { pause(); seek(pl ? pl.T : 0); });
  $('mBack').addEventListener('click', () => { pause(); seek(t - FRAME); });
  $('mFwd').addEventListener('click', () => { pause(); seek(t + FRAME); });
  $('mSlider').addEventListener('input', (e) => { pause(); seek((Number(e.target.value) / 1000) * (pl ? pl.T : 0)); });
  $('mPhases').addEventListener('click', (e) => {
    const b = e.target.closest('.phase-btn'); if (!b) return;
    pause(); seek(Number(b.dataset.t) + 0.001);
  });
  // 트랙 클릭·드래그로 이동
  let dragging = false;
  const trackSeek = (e) => {
    const r = $('mTrack').getBoundingClientRect();
    seek(((e.clientX - r.left) / r.width) * pl.T);
  };
  $('mTrack').addEventListener('pointerdown', (e) => { if (!pl) return; dragging = true; pause(); $('mTrack').setPointerCapture(e.pointerId); trackSeek(e); });
  $('mTrack').addEventListener('pointermove', (e) => { if (dragging) trackSeek(e); });
  $('mTrack').addEventListener('pointerup', () => { dragging = false; });

  // ---------- 다이브 고르기: 번호 입력 ↔ 목록 ↔ 구성 셀렉트 (서로 맞춰짐) ----------
  // 그룹 → 다이브 셀렉트 (번호 입력칸과 서로 맞춰짐)
  // 높이·구성은 셀렉트(숨김)를 그대로 두고, 화면에는 누르는 버튼으로 보여 줌
  const SHORT = {
    // 방향은 공식 이름으로 짧게 (뜻은 아래 설명 줄에)
    mGroup: (o) => { const m = o.textContent.match(/^([0-9]+).*공식 이름 “([^”]+)”/); return m ? `${m[1]} ${m[2]}` : o.textContent.split(' — ')[0]; },
    mSom: (o) => (o.value === '0' ? '안 돎' : fracTurns(Number(o.value))),
    mTwist: (o) => (o.value === '0' ? '없음' : fracTurns(Number(o.value))),
    mPos: (o) => ({ A: 'A 펴기', B: 'B 접기', C: 'C 웅크리기', D: 'D 자유' }[o.value] || o.value),
    mHeight: (o) => o.textContent.replace('스프링보드', '').replace('플랫폼', '').trim(),
  };
  function fracTurns(h) { const w = Math.floor(h / 2); return h % 2 ? (w ? `${w}½` : '½') : String(w); }
  function chipsFor(sel, box) {
    const sb = $('mHeight').value === '1' || $('mHeight').value === '3';
    // 스프링보드에서는 물구나무(플랫폼 전용) 버튼을 아예 숨김
    box.innerHTML = Array.from(sel.options).filter((o) => !(sel.id === 'mGroup' && sb && o.value.startsWith('a'))).map((o) => {
      const dis = o.disabled;
      const sub = sel.id === 'mHeight' ? `<small>${o.value === '1' || o.value === '3' ? '스프링보드' : '플랫폼'}</small>` : '';
      return `<button type="button" class="sb-btn${o.value === sel.value ? ' on' : ''}" data-v="${esc(o.value)}"${dis ? ' disabled' : ''} title="${esc(o.textContent)}" aria-pressed="${o.value === sel.value}">${esc(SHORT[sel.id](o))}${sub}</button>`;
    }).join('');
  }
  function renderChips() {
    chipsFor($('mHeight'), $('mHeightBtns'));
    document.querySelectorAll('.seg-btns[data-for]').forEach((box) => chipsFor($(box.dataset.for), box));
  }
  function bindChips(box, sel) {
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled || sel.value === b.dataset.v) return;
      sel.value = b.dataset.v;
      sel.dispatchEvent(new Event('change'));
      renderChips();
    });
  }
  bindChips($('mHeightBtns'), $('mHeight'));
  document.querySelectorAll('.seg-btns[data-for]').forEach((box) => bindChips(box, $(box.dataset.for)));
  function fillPick() { renderChips(); }
  function syncPick() { renderChips(); }
  function setOptions(sel, items, value) {
    sel.innerHTML = items.map(([v, label, dis]) => `<option value="${v}"${dis ? ' disabled' : ''}>${label}</option>`).join('');
    sel.value = String(value);
    if (sel.value !== String(value) && items.length) sel.value = String(items[0][0]);
  }
  // 공식 표(지금 높이)에 있는 다이브만 고를 수 있게: 방향 → 공중돌기 → 비틀기 → 플라잉 → 자세 순서로 좁혀 감
  const offCache = {};
  function officialParts(height) {
    if (!offCache[height]) {
      offCache[height] = D.allDives(height).map((r) => ({ g: r.p.arm ? 'a' + r.p.dir : String(r.p.dir), h: r.p.h, t: r.p.t, fly: !!r.p.fly, pos: r.pos }));
    }
    return offCache[height];
  }
  // want: 번호에서 온 값(그대로 보여 줌). 없으면 버튼으로 고른 것 → 공식 표에 없는 값은 가능한 값으로 옮김
  function refreshParts(want) {
    const height = $('mHeight').value;
    const off = officialParts(height);
    // 방향
    Array.from($('mGroup').options).forEach((o) => { o.disabled = !off.some((x) => x.g === o.value); });
    if (!want && $('mGroup').selectedOptions[0] && $('mGroup').selectedOptions[0].disabled) {
      const ok = Array.from($('mGroup').options).find((o) => !o.disabled);
      if (ok) $('mGroup').value = ok.value;
    }
    const g = $('mGroup').value, arm = g.startsWith('a');
    const inG = off.filter((x) => x.g === g);
    // 공중돌기
    const maxH = height === '10' && !arm ? 11 : 9;
    const soms = [];
    for (let h = arm ? 0 : 1; h <= maxH; h++) {
      if (h === 10) continue;
      soms.push([h, h === 0 ? '돌지 않음 (물구나무 다이브)' : D.halfKo(h), !inG.some((x) => x.h === h)]);
    }
    pickOption($('mSom'), soms, want ? want.h : $('mSom').value, !want);
    const hs = Number($('mSom').value);
    const inS = inG.filter((x) => x.h === hs);
    // 비틀기
    const tws = [];
    for (let tw = 0; tw <= 9; tw++) tws.push([tw, tw === 0 ? '없음' : D.halfKo(tw), !inS.some((x) => x.t === tw)]);
    pickOption($('mTwist'), tws, want ? want.t : $('mTwist').value, !want);
    const ts = Number($('mTwist').value);
    const inT = inS.filter((x) => x.t === ts);
    // 플라잉: 공식 표에 있는 쪽만
    const flyOk = inT.some((x) => x.fly), plainOk = inT.some((x) => !x.fly);
    $('mFly').disabled = !(flyOk && plainOk);
    if (want) $('mFly').checked = !!want.fly;
    else if (flyOk && !plainOk) $('mFly').checked = true;
    else if (!flyOk) $('mFly').checked = false;
    const inF = inT.filter((x) => x.fly === $('mFly').checked);
    // 자세
    const items = ['A', 'B', 'C', 'D'].map((pos) => [pos, `${pos} ${D.POS[pos].ko}`, !inF.some((x) => x.pos === pos)]);
    pickOption($('mPos'), items, want && want.pos ? want.pos : $('mPos').value, !want);
    renderChips();
  }
  // 선택지 채우고 값 고르기. move가 참이면 막힌 값은 가능한 첫 값으로 옮김
  function pickOption(sel, items, value, move) {
    setOptions(sel, items, value);
    if (move && sel.selectedOptions[0] && sel.selectedOptions[0].disabled) {
      const ok = items.find((x) => !x[2]);
      if (ok) sel.value = String(ok[0]);
    }
  }
  function partsCode() {
    const g = $('mGroup').value, arm = g.startsWith('a');
    const dir = Number(arm ? g.slice(1) : g);
    const h = Number($('mSom').value), tw = Number($('mTwist').value);
    if (arm && h === 0 && dir !== 0 && dir !== 3) return null;
    return D.build({ group: { arm, dir }, fly: $('mFly').checked, h, t: tw });
  }
  // 번호 → 구성 셀렉트
  function syncPartsFromNumber() {
    const p = D.parse($('mNum').value);
    if (!p.ok) return;
    $('mGroup').value = p.arm ? 'a' + p.dir : String(p.dir);
    refreshParts({ h: p.h, t: p.t, fly: p.fly, pos: p.pos });
  }
  function onPartsChange() {
    refreshParts();
    const code = partsCode();
    if (!code) {
      $('mMsg').innerHTML = '<div class="card error">돌지 않는 물구나무 다이브는 610(물을 등지고) 또는 640(물을 보고)만 있어요.</div>';
      return;
    }
    $('mNum').value = code + $('mPos').value;
    $('mNum').classList.remove('invalid');
    syncPick();
    load();
  }
  ['mGroup', 'mSom', 'mTwist', 'mPos', 'mFly'].forEach((id) => $(id).addEventListener('change', onPartsChange));

  // ---------- 번호·이름 검색(자동 완성) ----------
  //  "10" → 10으로 시작하는 번호, "앞돌기 비틀기" → 이름에 두 낱말이 모두 들어간 다이브 (지금 높이 기준)
  const acCache = {};
  function acList(h) {
    if (!acCache[h]) {
      acCache[h] = D.allDives(h).map((r) => ({ number: r.number, name: `${r.name.ko}, ${D.POS[r.pos].ko}`, dd: r.dd }))
        .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
    }
    return acCache[h];
  }
  const sug = $('mSuggest');
  let acItems = [], acIdx = -1;
  function acShow() {
    const q = $('mNum').value.trim();
    const Q = q.toUpperCase();
    const words = q.split(/\s+/).filter(Boolean);
    const match = (all) => (!q ? all
      : /^[0-9]/.test(q) ? all.filter((r) => r.number.startsWith(Q))
      : all.filter((r) => words.every((w) => r.name.includes(w) || r.number.includes(w.toUpperCase()))));
    acItems = match(acList($('mHeight').value)).map((r) => ({ ...r, h: null }));
    // 지금 높이에 없으면(예: 스프링보드에서 물구나무) 다른 높이에서 찾아 고르면 높이도 같이 바꿔 줌
    if (!acItems.length && q) {
      const seen = new Set();
      for (const ht of ['3', '1', '10', '7.5', '5']) {
        for (const r of match(acList(ht))) if (!seen.has(r.number)) { seen.add(r.number); acItems.push({ ...r, h: ht }); }
      }
      acItems.sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
    }
    acItems = acItems.slice(0, 60);
    acIdx = acItems.findIndex((r) => r.number === Q);
    if (!acItems.length) {
      sug.innerHTML = `<li class="ac-empty">${esc($('mHeight').selectedOptions[0].textContent)}에 맞는 다이브가 없어요</li>`;
    } else {
      sug.innerHTML = acItems.map((r, i) => `<li role="option" data-i="${i}" class="${i === acIdx ? 'on' : ''}"><b>${r.number}</b><span>${esc(r.name)}</span><em>${r.h ? `<i>${r.h}m</i>` : ''}난이도 ${r.dd.toFixed(1)}</em></li>`).join('');
    }
    sug.hidden = false;
    $('mNum').setAttribute('aria-expanded', 'true');
    const on = sug.querySelector('li.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }
  function acHide() { sug.hidden = true; $('mNum').setAttribute('aria-expanded', 'false'); }
  function acPick(i) {
    const r = acItems[i];
    if (!r) return;
    $('mNum').value = r.number;
    if (r.h) { $('mHeight').value = r.h; renderChips(); }
    acHide();
    clearTimeout(typeTimer);
    onNumberTyped(true);
  }
  function acMove(d) {
    if (sug.hidden) { acShow(); return; }
    if (!acItems.length) return;
    acIdx = (acIdx + d + acItems.length) % acItems.length;
    sug.querySelectorAll('li').forEach((li, i) => li.classList.toggle('on', i === acIdx));
    const on = sug.querySelector('li.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }
  sug.addEventListener('mousedown', (e) => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); acPick(Number(li.dataset.i)); } });
  $('mNum').addEventListener('focus', () => { $('mNum').select(); acShow(); });
  $('mNum').addEventListener('click', () => { if (sug.hidden) acShow(); });
  $('mNum').addEventListener('input', acShow);
  $('mNum').addEventListener('blur', () => setTimeout(() => {
    acHide();
    if (!/^[0-9]/.test($('mNum').value.trim()) && lastNum) { $('mNum').value = lastNum; $('mNum').classList.remove('invalid'); }
  }, 120));
  $('mNum').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); acMove(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); acMove(-1); }
    else if (e.key === 'Escape') acHide();
    else if (e.key === 'Enter' && !sug.hidden && acItems.length && (acIdx >= 0 || !/^[0-9]/.test($('mNum').value.trim()))) {
      // 고른 줄이 있으면 그 줄, 이름으로 찾는 중이면 첫 줄
      e.preventDefault(); e.stopImmediatePropagation(); acPick(Math.max(0, acIdx));
    }
    else if (e.key === 'Enter') acHide();
  });

  // 번호를 입력하면 바로 반영 (자세 알파벳까지 입력했을 때)
  let typeTimer = null;
  function onNumberTyped(force) {
    const p = D.parse($('mNum').value);
    // 이름으로 검색 중(숫자로 시작하지 않음)일 때는 빨간 테두리를 띄우지 않음
    $('mNum').classList.toggle('invalid', !p.ok && /^[0-9]/.test($('mNum').value.trim()));
    if (!p.ok && !/^[0-9]/.test($('mNum').value.trim())) return;
    if (!p.ok) { if (force) load(); return; }
    if (!p.pos && !force) return;
    syncPartsFromNumber();
    syncPick();
    load();
  }
  $('mNum').addEventListener('input', () => { clearTimeout(typeTimer); typeTimer = setTimeout(() => onNumberTyped(false), 300); });
  $('mNum').addEventListener('change', () => onNumberTyped(true));
  $('mNum').addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(typeTimer); onNumberTyped(true); } });
  // 높이를 바꿨을 때 지금 번호가 그 높이의 공식 표에 없으면, 가능한 다이브로 맞춰 옮김
  $('mHeight').addEventListener('change', () => {
    fillPick();
    syncPartsFromNumber();
    const p = D.parse($('mNum').value);
    if (p.ok && p.pos && !D.isOfficial(p.code, p.pos, $('mHeight').value)) onPartsChange();
    else load();
  });
  $('mView').addEventListener('change', render);
  $('mTrail').addEventListener('change', render);
  $('mLR').addEventListener('change', () => { $('lrLegend').hidden = !$('mLR').checked; render(); });
  window.addEventListener('resize', () => { render(); fitTimeline(); });
  // 탭이 숨겨져 있다가 보일 때(폭이 0 → 실제 폭)도 다시 맞춤
  if (window.ResizeObserver) new ResizeObserver(fitTimeline).observe($('mTrack'));

  document.addEventListener('keydown', (e) => {
    if (!$('motion').classList.contains('active')) return;
    if (e.target.matches('input[type=text], select')) return;
    if (e.code === 'Space') { e.preventDefault(); playing ? pause() : play(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); pause(); seek(t - FRAME); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); pause(); seek(t + FRAME); }
    else if (e.key === 'Home') { pause(); seek(0); }
    else if (e.key === 'End') { pause(); seek(pl ? pl.T : 0); }
  });

  // 다른 탭에서 "동작 보기" 버튼
  window.openMotion = function (number, height, autoplay) {
    $('mNum').value = number;
    $('mNum').classList.remove('invalid');
    if (height) $('mHeight').value = height;
    window.showTab('motion');
    fillPick();
    syncPick();
    syncPartsFromNumber();
    load();
    if (autoplay !== false) play();
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-motion]');
    if (!b) return;
    window.openMotion(b.dataset.motion, b.dataset.height);
  });
  // 탭이 처음 보일 때 캔버스 크기 맞춰 다시 그리기
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.tab === 'motion') { if (!pl) load(); else render(); }
  }));

  // 처음 상태: 다이브 보기 탭이 첫 화면
  fillPick();
  syncPick();
  syncPartsFromNumber();
  load();
})();
