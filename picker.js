/*
 * 다이빙 번호 고르기 컴포넌트: 그룹 셀렉트 + 다이브 셀렉트
 * 기존 입력칸(input)과 서로 맞춰져요. 입력칸에 치면 셀렉트가 따라가고, 셀렉트로 고르면 입력칸이 바뀌어요.
 *
 *   DivePicker({ input, mount, getHeight, onSelect })
 *     input     : 번호 입력칸 <input>
 *     mount     : 셀렉트를 넣을 요소
 *     getHeight : () => '1' | '3' | '5' | '7.5' | '10' | 'all'  (all = 모든 높이의 다이브)
 *     onSelect  : (번호) => void   셀렉트로 골랐을 때
 */
(function (root) {
  'use strict';
  const D = root.Dive;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const GROUPS = [
    ['1', '1 · 물 보고 앞돌기 — 공식 이름 “앞으로” · 물을 보고 서서 물 쪽으로 돌아요'], ['2', '2 · 물 등지고 뒤돌기 — 공식 이름 “뒤로” · 물을 등지고 서서 물 쪽으로 돌아요'], ['3', '3 · 물 보고 뒤돌기 — 공식 이름 “반대로” · 물을 보고 서서 발판 쪽으로 돌아요'],
    ['4', '4 · 물 등지고 앞돌기 — 공식 이름 “안쪽으로” · 물을 등지고 서서 발판 쪽으로 돌아요'], ['5', '5 · 비틀기 — 공중에서 돌면서 몸을 옆으로 비틀어요'], ['6', '6 · 물구나무 — 플랫폼 끝에서 물구나무 섰다가 시작해요 (플랫폼만)'],
  ];
  const HL = { '1': '1m', '3': '3m', '5': '5m', '7.5': '7.5m', '10': '10m' };
  const cache = {};

  function listFor(h) {
    if (cache[h]) return cache[h];
    let list;
    if (h === 'all') {
      const map = new Map();
      for (const ht of D.HEIGHTS) {
        for (const r of D.allDives(ht)) {
          if (!map.has(r.number)) map.set(r.number, { number: r.number, name: r.name, pos: r.pos, dd: {} });
          map.get(r.number).dd[ht] = r.dd;
        }
      }
      list = Array.from(map.values()).map((r) => {
        const dds = D.HEIGHTS.filter((x) => r.dd[x] != null).map((x) => `${HL[x]} ${r.dd[x].toFixed(1)}`).join(' · ');
        return { number: r.number, label: `${r.number} — ${r.name.ko}, ${D.POS[r.pos].ko}  [난이도 ${dds}]` };
      });
    } else {
      list = D.allDives(h).map((r) => ({ number: r.number, label: `${r.number} — ${r.name.ko}, ${D.POS[r.pos].ko} (난이도 ${r.dd.toFixed(1)})` }));
    }
    list.sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
    cache[h] = list;
    return list;
  }

  function DivePicker(opts) {
    const { input, mount, getHeight, onSelect } = opts;
    const wrap = document.createElement('div');
    wrap.className = 'picker';
    wrap.innerHTML =
      `<select class="pk-group" aria-label="종류 선택"><option value="">종류 전체</option>${GROUPS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>` +
      '<select class="pk-dive" aria-label="다이브 선택"></select>';
    mount.appendChild(wrap);
    const gSel = wrap.querySelector('.pk-group');
    const dSel = wrap.querySelector('.pk-dive');

    function fill() {
      const h = getHeight();
      const g = gSel.value;
      // 물구나무는 플랫폼에서만 → 스프링보드면 그룹 6을 흐리게
      const sb = h === '1' || h === '3';
      gSel.querySelector('option[value="6"]').disabled = sb;
      if (sb && g === '6') gSel.value = '';
      const items = listFor(h).filter((r) => !gSel.value || r.number[0] === gSel.value);
      const head = `<option value="">— ${gSel.value ? '이 종류에서' : '목록에서'} 고르기 (${items.length}개) —</option>`;
      dSel.innerHTML = head + items.map((r) => `<option value="${r.number}">${esc(r.label)}</option>`).join('');
      select();
    }
    // 입력칸 값과 같은 다이브가 목록에 있으면 선택해 둠
    function select() {
      const v = input.value.trim().toUpperCase();
      dSel.value = Array.from(dSel.options).some((o) => o.value === v) ? v : '';
    }
    // 입력칸이 바뀌면: 그룹도 그 번호의 그룹으로 맞추고 목록에서 선택
    function sync() {
      const v = input.value.trim().toUpperCase();
      const p = D.parse(v);
      if (p.ok && gSel.value && gSel.value !== v[0]) {
        const opt = gSel.querySelector(`option[value="${v[0]}"]`);
        if (opt && !opt.disabled) { gSel.value = v[0]; fill(); return; }
      }
      select();
    }

    gSel.addEventListener('change', fill);
    dSel.addEventListener('change', () => {
      if (!dSel.value) return;
      input.value = dSel.value;
      input.classList.remove('invalid');
      onSelect(dSel.value);
    });
    input.addEventListener('input', sync);
    input.addEventListener('change', sync);

    fill();
    groupHelp(gSel, wrap);
    return { refresh: fill, sync };
  }

  /**
   * 그룹(출발 방향) 셀렉트 아래에 고른 그룹의 뜻을 풀어서 보여줌.
   * 옵션 글자 "이름 — 설명" 에서 설명 부분을 꺼내 씀. 닫힌 셀렉트는 글자가 잘리기 때문.
   */
  const helps = [];
  function groupHelp(select, after) {
    const box = document.createElement('div');
    box.className = 'group-help';
    (after || select).insertAdjacentElement('afterend', box);
    let last = null;
    const update = () => {
      const opt = select.options[select.selectedIndex];
      const txt = opt ? opt.textContent : '';
      if (txt === last) return;
      last = txt;
      const i = txt.indexOf(' — ');
      box.textContent = i >= 0 ? txt.slice(0, i).replace(/^[\d·\s]+/, '') + ': ' + txt.slice(i + 3) : '';
      box.hidden = i < 0;
    };
    select.addEventListener('change', update);
    helps.push(update);
    update();
  }
  // 코드에서 값을 바꾸는 경우(번호 입력 → 셀렉트 맞춤)도 따라가도록 가볍게 확인
  setInterval(() => helps.forEach((f) => f()), 250);

  root.groupHelp = groupHelp;
  root.DivePicker = DivePicker;
})(this);
