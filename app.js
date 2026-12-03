(function () {
  'use strict';
  const D = window.Dive;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const HEIGHT_LABEL = { '1': '1m', '3': '3m', '5': '5m', '7.5': '7.5m', '10': '10m' };
  const HEIGHT_FULL = { '1': '1m 스프링보드', '3': '3m 스프링보드', '5': '5m 플랫폼', '7.5': '7.5m 플랫폼', '10': '10m 플랫폼' };

  // ---------- 탭 ----------
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => showTab(btn.dataset.tab));
  });
  window.showTab = showTab;
  function showTab(name) {
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === name));
    if (name === 'list') renderList();
  }

  // ---------- 공통: DD 표 ----------
  function ddTable(p, highlightPos, highlightHeight) {
    const m = D.ddMatrix(p);
    let html = '<div class="table-wrap"><table><thead><tr><th>높이</th>';
    for (const pos of ['A', 'B', 'C', 'D']) html += `<th>${pos} ${D.POS[pos].ko}</th>`;
    html += '</tr></thead><tbody>';
    for (const h of D.HEIGHTS) {
      const sb = h === '1' || h === '3';
      html += `<tr><th>${HEIGHT_LABEL[h]} <span class="board-badge tb ${sb ? 'sb' : 'pf'}">${sb ? '스프링보드' : '플랫폼'}</span></th>`;
      for (const pos of ['A', 'B', 'C', 'D']) {
        const r = m[h][pos];
        const hl = pos === highlightPos && (!highlightHeight || h === highlightHeight);
        const go = ` data-go="${esc(p.code + pos)}" data-h="${h}"`;
        html += !r.ok
          ? `<td class="na" title="${esc(r.reason)}">–</td>`
          : r.official
            ? `<td class="num pick${hl ? ' hl' : ''}"${go}>${r.dd.toFixed(1)}</td>`
            : `<td class="num pick unoff${hl ? ' hl' : ''}"${go} title="공식 DD 표에는 없는 칸이라, 규정 공식으로 계산한 참고값이에요">(${r.dd.toFixed(1)})</td>`;
      }
      html += '</tr>';
    }
    return html + '</tbody></table></div><p class="note">– 는 불가능한 조합이에요 (칸에 마우스를 올리면 이유가 보여요). 괄호 (흐린 숫자)는 공식 DD 표에 없는 칸이라 규정 공식으로 계산한 참고값이에요.</p>';
  }

  function partsHtml(r) {
    if (!r.ok || !r.parts) return '';
    const P = r.parts;
    const lbl = { A: '도는 바퀴 수', B: '자세', C: '비틀기', D: '출발 방식', E: '물 못 보고 입수' };
    return '<div class="parts">' + Object.keys(lbl).map((k) =>
      `<span class="part">${lbl[k]} ${P[k] >= 0 ? '+' : ''}${P[k].toFixed(1)}</span>`).join('') + '</div>';
  }

  function digitsHtml(p) {
    const c = p.code.split('');
    const cells = [];
    if (p.kind === 'normal') {
      cells.push([c[0], `${D.DIR_KO[p.dir]} (공식: ${D.DIR_OFFICIAL[p.dir]})`]);
      cells.push([c[1], c[1] === '1' ? '플라잉 (처음엔 몸 펴고)' : '보통 (플라잉 아님)']);
      cells.push([p.code.slice(2), `반 바퀴 × ${p.h} = ${D.halfKo(p.h)} 돌기`]);
    } else if (p.kind === 'twist') {
      cells.push([c[0], '비틀기 다이브']);
      cells.push([c[1], `${D.DIR_KO[p.dir]} (공식: ${D.DIR_OFFICIAL[p.dir]})`]);
      cells.push([c[2], `반 바퀴 × ${p.h} = ${D.halfKo(p.h)} 돌기`]);
      cells.push([c[3], `반 바퀴 × ${p.t} = ${D.halfKo(p.t)} 비틀기`]);
    } else {
      cells.push([c[0], '물구나무 다이브']);
      cells.push([c[1], p.legacy600 ? '예전 번호(=610)' : `${D.ARM_DIR_KO[p.dir]} (공식: ${D.DIR_OFFICIAL[p.dir]})`]);
      cells.push([c[2], p.h === 0 ? '돌지 않음' : `반 바퀴 × ${p.h} = ${D.halfKo(p.h)} 돌기`]);
      if (c[3]) cells.push([c[3], `반 바퀴 × ${p.t} = ${D.halfKo(p.t)} 비틀기`]);
    }
    if (p.pos) cells.push([p.pos, '공중 자세: ' + D.POS[p.pos].ko]);
    return '<div class="digits">' + cells.map(([d, t]) => `<div class="digit"><b>${esc(d)}</b><span>${esc(t)}</span></div>`).join('') + '</div>';
  }

  // ---------- 다이브 보기: 요약 카드 + 높이·자세별 표 ----------
  const EXAMPLES = ['101A', '107C', '205B', '305C', '405B', '5253B', '5337D', '5152B', '626B', '6243D', '112B', '109C'];
  $('examples').innerHTML = EXAMPLES.map((e) => `<button class="chip" data-v="${e}">${e}</button>`).join('');
  $('examples').addEventListener('click', (e) => {
    const v = e.target.dataset && e.target.dataset.v;
    if (v) window.openMotion(v, null, false);
  });

  // 공식 DD 표에 없는 번호·자세면 안내
  function officialNote(p, pos, height) {
    if (p.legacy600) return '<div class="card warn">ℹ 600은 예전 번호예요. 지금 공식 번호는 <b>610</b>(물을 등지고 물구나무 섰다가 떨어지기)이고 난이도도 같아요.</div>';
    if (!D.inTable(p.code)) {
      return '<div class="card warn">⚠ <b>공식 DD 표에 없는 번호예요.</b> 규정 공식으로 난이도를 계산할 수는 있지만, 실제 대회에서 하는 다이브 목록에는 없어요. 아래 값은 참고용이에요.</div>';
    }
    if (pos && height) {
      const r = D.computeDD(p, pos, height);
      if (r.ok && !r.official) return `<div class="card warn">⚠ ${esc(p.code + pos)}는 ${HEIGHT_FULL[height]} 칸이 공식 DD 표에 비어 있어요. 난이도는 규정 공식으로 계산한 참고값이에요.</div>`;
    } else if (pos && !D.HEIGHTS.some((h) => D.isOfficial(p.code, pos, h)) && D.HEIGHTS.some((h) => D.computeDD(p, pos, h).ok)) {
      return `<div class="card warn">⚠ ${esc(p.code)}는 공식 DD 표에 있지만 ${esc(pos)} 자세 칸은 비어 있어요. 괄호 속 값은 참고값이에요.</div>`;
    }
    return '';
  }


  /** 번호 요약(뜻·자리별 설명·이 높이 난이도)과 높이·자세별 표 */
  function renderSummary(p, pos, height) {
    const sum = $('mSummary'), tbl = $('mTable');
    if (!p || !p.ok) { sum.innerHTML = ''; tbl.innerHTML = ''; return; }
    const name = D.describe(p);
    const r = pos ? D.computeDD(p, pos, height) : { ok: false, reason: '번호 끝에 자세 알파벳(A·B·C·D)이 없어요' };
    const sb = height === '1' || height === '3';
    let html = officialNote(p, pos);
    html += `<div class="card summary"><div class="result-head">
        <span class="big-num">${esc(p.code + (pos || ''))}</span>
        <span class="board-badge ${sb ? 'sb' : 'pf'}">${HEIGHT_FULL[height]}</span>
        <span class="name-ko">${esc(name.ko)}${pos ? ', ' + D.POS[pos].ko : ''}</span>
        <span class="name-en">${esc(name.en)}${pos ? ' · ' + D.POS[pos].en : ''}</span>
      </div>${digitsHtml(Object.assign({}, p, { pos }))}`;
    html += r.ok
      ? `<p class="dd-line">${HEIGHT_FULL[height]} 난이도(DD): <span class="dd-big">${r.dd.toFixed(1)}</span>${r.official ? '' : ' <span class="note">(공식 표에 없는 칸 — 참고값)</span>'}</p>${partsHtml(r)}`
      : `<p class="error">${HEIGHT_FULL[height]}에서 불가능: ${esc(r.reason)}</p>`;
    html += '<p class="actions"><button class="chip" id="toScore">이 번호로 점수 계산 →</button></p></div>';
    sum.innerHTML = html;
    $('toScore').addEventListener('click', () => {
      $('sNum').value = p.code + (pos || ''); $('sHeight').value = height;
      sPicker.refresh(); sPicker.sync(); syncScoreDD(); renderScore(); showTab('score'); window.scrollTo({ top: 0 });
    });
    tbl.innerHTML = `<div class="card"><h3 style="margin-top:0">높이·자세별 난이도(DD)</h3><p class="note" style="margin-top:-4px">칸을 누르면 그 높이·자세로 바뀌어요. 지금 보고 있는 칸은 파랗게 표시돼요.</p>${ddTable(p, pos, height)}</div>`;
  }
  window.DiveSummary = { render: renderSummary };
  $('mTable').addEventListener('click', (e) => {
    const td = e.target.closest('td[data-go]');
    if (td) window.openMotion(td.dataset.go, td.dataset.h, false);
  });

  // ---------- 3. 전체 목록 ----------
  const listCache = {};
  ['lHeight', 'lGroup', 'lSort'].forEach((id) => $(id).addEventListener('change', renderList));
  $('lSearch').addEventListener('input', renderList);

  function renderList() {
    const height = $('lHeight').value;
    if (!listCache[height]) listCache[height] = D.allDives(height);
    let rows = listCache[height];
    const g = $('lGroup').value;
    if (g) rows = rows.filter((r) => r.number[0] === g);
    const q = $('lSearch').value.trim().toLowerCase();
    if (q) rows = rows.filter((r) => (r.number + ' ' + r.name.ko + ' ' + r.name.en).toLowerCase().includes(q));
    const sort = $('lSort').value;
    if (sort === 'ddAsc') rows = rows.slice().sort((a, b) => a.dd - b.dd);
    if (sort === 'ddDesc') rows = rows.slice().sort((a, b) => b.dd - a.dd);
    $('listCount').textContent = `${HEIGHT_FULL[height]} 공식 DD 표에 실린 다이브 ${rows.length}개. 줄을 누르면 자세히 볼 수 있어요.`;
    const shown = rows.slice(0, 600);
    $('listTable').innerHTML = '<thead><tr><th>번호</th><th>이름</th><th class="nw">자세</th><th class="nw">난이도</th></tr></thead><tbody>' +
      shown.map((r) => `<tr data-n="${r.number}"><td><b>${r.number}</b></td><td>${esc(r.name.ko)}<br><span class="note">${esc(r.name.en)}</span></td><td>${D.POS[r.pos].ko}</td><td class="num"><b>${r.dd.toFixed(1)}</b></td></tr>`).join('') +
      '</tbody>';
  }
  $('listTable').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-n]');
    if (!tr) return;
    window.openMotion(tr.dataset.n, $('lHeight').value, false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // ---------- 4. 점수 계산 ----------
  function buildJudges() {
    const n = Number($('sJudges').value);
    const prev = Array.from(document.querySelectorAll('#judges input')).map((i) => i.value);
    const defaults = ['7.5', '8.0', '7.0', '8.5', '7.5', '8.0', '7.5'];
    $('judges').innerHTML = Array.from({ length: n }, (_, i) =>
      `<div><label>심판 ${i + 1}</label><input type="number" min="0" max="10" step="0.5" value="${prev[i] || defaults[i]}"></div>`).join('');
    document.querySelectorAll('#judges input').forEach((i) => i.addEventListener('input', renderScore));
  }
  function syncScoreDD() {
    const p = D.parse($('sNum').value);
    if (p.ok && p.pos) {
      const r = D.computeDD(p, p.pos, $('sHeight').value);
      $('sDD').value = r.ok ? r.dd.toFixed(1) : '';
    }
  }
  $('sNum').addEventListener('input', () => { syncScoreDD(); renderScore(); });
  $('sHeight').addEventListener('change', () => { sPicker.refresh(); syncScoreDD(); renderScore(); });
  $('sJudges').addEventListener('change', () => { buildJudges(); renderScore(); });
  $('sDD').addEventListener('input', renderScore);

  function renderScore() {
    const out = $('scoreResult');
    const inputs = Array.from(document.querySelectorAll('#judges input'));
    inputs.forEach((i) => i.classList.remove('dropped'));
    const vals = inputs.map((i) => Number(i.value));
    const bad = inputs.some((i) => i.value === '' || isNaN(Number(i.value)) || Number(i.value) < 0 || Number(i.value) > 10 || (Number(i.value) * 2) % 1 !== 0);
    const dd = Number($('sDD').value);
    const p = D.parse($('sNum').value);
    let info = '';
    if (p.ok) {
      info = `${esc(p.code + (p.pos || ''))} · ${esc(D.describe(p).ko)} · <b>${HEIGHT_FULL[$('sHeight').value]}</b>`;
      if (p.pos) {
        const r = D.computeDD(p, p.pos, $('sHeight').value);
        if (!r.ok) info += ` <span class="error">(${HEIGHT_FULL[$('sHeight').value]}에서 불가능: ${esc(r.reason)} — 난이도를 직접 입력하세요)</span>`;
        else if (!r.official) info += ' <span class="note">(공식 DD 표에 없는 칸 — 난이도는 참고값)</span>';
      } else info += ' <span class="note">(번호 끝에 자세 알파벳 A·B·C·D를 붙이면 난이도가 자동으로 들어가요)</span>';
    }
    if (bad) { out.innerHTML = `<div class="card error">점수는 0~10 사이, 0.5 단위로 입력하세요.</div>`; return; }
    if (!dd || dd <= 0) { out.innerHTML = `<div class="card">${info}<p class="error">난이도(DD)를 입력하세요.</p></div>`; return; }
    const s = D.score(vals, dd);
    // 제외된 점수 표시 (정렬 기준으로 낮은 쪽·높은 쪽)
    const order = vals.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const drop = vals.length === 7 ? 2 : 1;
    [...order.slice(0, drop), ...order.slice(order.length - drop)].forEach(([, i]) => inputs[i].classList.add('dropped'));
    out.innerHTML = `<div class="card">${info}
      <p>남은 점수 ${s.kept.map((v) => v.toFixed(1)).join(' + ')} = <b>${s.sum.toFixed(1)}</b> × 난이도 <b>${dd.toFixed(1)}</b></p>
      <div>총점 <span class="total">${s.total.toFixed(2)}</span></div>
      <p class="note">회색 줄이 그어진 칸은 빼는 점수(가장 높은·낮은 점수)예요.</p></div>`;
  }

  // ---------- 번호 고르기(그룹 → 다이브 셀렉트) 붙이기 ----------
  const sPicker = window.DivePicker({ input: $('sNum'), mount: $('sPick'), getHeight: () => $('sHeight').value, onSelect: () => { syncScoreDD(); renderScore(); } });

  // 그룹(출발 방향) 뜻 풀이
  for (const id of ['mGroup', 'lGroup']) { const el = document.getElementById(id); if (el && window.groupHelp) window.groupHelp(el); }

  // ---------- 시작 ----------
  buildJudges();
  syncScoreDD();
  renderScore();
})();
