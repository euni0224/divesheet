/*
 * 다이빙 번호 해석 + 난이도(DD) 계산 엔진
 * 출처: World Aquatics Competition Regulations, Part Four: Diving Rules
 *       (in force from 9 November 2024), Appendix 8 (Springboard) / Appendix 10 (Platform)
 *       "Degree of difficulty – Formula and components":  DD = A + B + C + D + E
 */
(function (root) {
  'use strict';

  const F = 0, B = 1, R = 2, I = 3, ARM = 4;
  const HEIGHTS = ['1', '3', '5', '7.5', '10'];
  const SPRINGBOARD = ['1', '3'];
  const N = null; // 불가능

  // ---------- A. 공중회전(somersault): 반 바퀴 수(0..11)별 값 ----------
  const A_TABLE = {
    '1':   [0.9, 1.1, 1.2, 1.6, 2.0, 2.4, 2.7, 3.0, 3.3, 3.8],
    '3':   [1.0, 1.3, 1.3, 1.5, 1.8, 2.2, 2.3, 2.8, 2.9, 3.5],
    '5':   [0.9, 1.1, 1.2, 1.6, 2.0, 2.4, 2.7, 3.0, N, N, N, N],
    '7.5': [1.0, 1.3, 1.3, 1.5, 1.8, 2.2, 2.3, 2.8, 3.5, 3.5, N, N],
    '10':  [1.0, 1.3, 1.4, 1.5, 1.9, 2.1, 2.5, 2.7, 3.5, 3.5, N, 4.5],
  };

  // ---------- B. 자세(flight position) ----------
  // 회전 구간: 0:0~1회전, 1:1½~2, 2:2½, 3:3~3½, 4:4~4½, 5:5½
  function somRange(h) {
    if (h <= 2) return 0;
    if (h <= 4) return 1;
    if (h === 5) return 2;
    if (h <= 7) return 3;
    if (h <= 9) return 4;
    if (h === 11) return 5;
    return -1;
  }
  // [회전구간][방향 F,B,R,I]
  const B_SPRING = {
    C: [[0.1, 0.1, 0.1, -0.3], [0, 0, 0, 0.1], [0, 0.1, 0, 0.2], [0, 0, 0, 0.3], [0, 0.1, 0.2, 0.4]],
    B: [[0.2, 0.2, 0.2, -0.2], [0.1, 0.3, 0.3, 0.3], [0.2, 0.3, 0.2, 0.5], [0.3, 0.3, 0.3, 0.6], [0.4, 0.4, 0.5, 0.8]],
    A: [[0.3, 0.3, 0.3, 0.1], [0.4, 0.5, 0.6, 0.8], [0.6, 0.7, 0.6, N], [N, N, N, N], [N, N, N, N]],
    D: [[0.1, 0.1, 0.1, -0.1], [0, -0.1, -0.1, 0.2], [0, -0.1, -0.2, 0.4], [0, 0, 0, N], [N, N, N, N]],
    E: [[0.2, 0.1, 0.1, 0.4], [0.2, 0.2, 0.2, 0.5], [0.3, 0.3, 0.3, 0.7], [0.4, N, N, N], [N, N, N, N]],
  };
  // [회전구간][방향 F,B,R,I,ARM]
  const B_PLAT = {
    C: [[0.1, 0.1, 0.1, -0.3, 0.1], [0, 0, 0, 0.1, 0], [0, 0.1, 0, 0.2, 0.1], [0, 0, 0, 0.3, 0.2], [0, 0.1, 0.3, 0.4, 0.3], [0, N, N, N, N]],
    B: [[0.2, 0.2, 0.2, -0.2, 0.3], [0.1, 0.3, 0.3, 0.3, 0.3], [0.2, 0.3, 0.2, 0.5, 0], [0.3, 0.3, 0.3, 0.6, 0.4], [0.4, 0.4, 0.6, 0.7, 0.5], [N, N, N, N, N]],
    A: [[0.3, 0.3, 0.3, 0.1, 0.4], [0.4, 0.5, 0.6, 0.8, 0.5], [0.6, 0.7, 0.6, N, N], [N, N, N, N, N], [N, N, N, N, N], [N, N, N, N, N]],
    D: [[0.1, 0.1, 0.1, -0.1, 0], [0, -0.1, -0.1, 0.2, 0], [0, -0.1, -0.2, 0.4, 0], [0, 0, 0, N, N], [N, N, N, N, N], [N, N, N, N, N]],
    E: [[0.2, 0.1, 0.1, 0.4, N], [0.2, 0.2, 0.2, 0.5, N], [0.3, 0.3, 0.3, 0.7, N], [0.4, N, N, N, N], [N, N, N, N, N], [N, N, N, N, N]],
  };

  // ---------- C. 비틀기(twist) ----------
  // 열 번호: 반 비틀기 수 t, 반 바퀴 회전 수 h 로 결정
  function twistCol(t, h, springboard) {
    if (h > 7) return -1;
    switch (t) {
      case 1: return h <= 2 ? 0 : h <= 4 ? 1 : h === 5 ? 2 : 3;
      case 2: return 4;
      case 3: return h <= 4 ? 5 : 6;
      case 4: return 7;
      case 5: return h <= 4 ? 8 : 9;
      case 6: return 10;
      case 7: return springboard ? 11 : (h <= 4 ? 11 : 12);
      case 8: return springboard ? 12 : 13;
      case 9: return springboard ? 13 : (h <= 4 ? 14 : 15);
      default: return -1;
    }
  }
  const C_SPRING = [
    [0.4, 0.4, 0.4, 0.4, 0.6, 0.8, 0.8, 1.0, 1.2, 1.2, 1.5, 1.6, 1.9, 2.0], // 앞
    [0.2, 0.4, 0, 0, 0.4, 0.8, 0.7, 0.8, 1.2, 1.1, 1.4, 1.7, 1.8, 2.1],     // 뒤
    [0.2, 0.4, 0, 0, 0.4, 0.8, 0.6, 0.8, 1.2, 1.0, 1.4, 1.8, 1.8, 2.1],     // 반대
    [0.2, 0.4, 0.2, 0.4, 0.4, 0.8, 0.8, 0.8, 1.2, 1.2, 1.5, 1.6, 1.9, 2.0], // 안쪽
  ];
  const C_PLAT = [
    [0.4, 0.4, 0.4, 0.4, 0.6, 0.8, 0.8, 1.0, 1.2, 1.2, 1.5, 1.6, 1.6, 1.9, 2.0, 2.0],
    [0.2, 0.4, 0, 0, 0.4, 0.8, 0.6, 0.8, 1.2, 1.0, 1.4, 1.7, 1.5, 1.8, 2.1, 1.9],
    [0.2, 0.4, 0, 0, 0.4, 0.8, 0.6, 0.8, 1.2, 1.0, 1.4, 1.7, 1.5, 1.8, 2.1, 1.9],
    [0.2, 0.4, 0.2, 0.4, 0.4, 0.8, 0.8, 0.8, 1.2, 1.2, 1.5, 1.6, 1.6, 1.9, 2.0, 2.0],
  ];
  const C_ARM_FWD = [0.4, 0.5, 0.5, 0.4, 1.2, 1.3, 1.3, 1.5, 1.7, 1.7, 1.9, 2.1, 2.1, 2.3, 2.5, 2.5];
  const C_ARM_BR = [0.4, 0.5, 0.5, 0.5, 1.2, 1.3, 1.3, 1.3, 1.7, 1.7, 1.9, 2.1, 2.1, 2.3, 2.5, 2.5];

  // ---------- D. 도약 방식(approach) ----------
  function approach(dir, h, height) {
    const sb = height === '1' || height === '3';
    const pick = (o) => o[height];
    if (sb) {
      switch (dir) {
        case F: return h <= 7 ? 0 : pick({ '1': 0.5, '3': 0.3 });
        case B: return h <= 6 ? 0.2 : pick({ '1': 0.6, '3': 0.4 });
        case R: return h <= 6 ? 0.3 : pick({ '1': 0.5, '3': 0.3 });
        case I: return h <= 2 ? pick({ '1': 0.6, '3': 0.3 }) : pick({ '1': 0.5, '3': 0.3 });
      }
    } else {
      switch (dir) {
        case F: return h <= 7 ? 0 : pick({ '5': 0.5, '7.5': 0.3, '10': 0.2 });
        case B: return h <= 6 ? 0.2 : pick({ '5': 0.5, '7.5': 0.3, '10': 0.2 });
        case R: return h <= 4 ? 0.3 : h <= 6 ? 0.4 : pick({ '5': 0.6, '7.5': 0.4, '10': 0.3 });
        case I: return h <= 2 ? pick({ '5': 0.6, '7.5': 0.3, '10': 0.3 }) : pick({ '5': 0.5, '7.5': 0.3, '10': 0.2 });
      }
    }
    return 0;
  }
  // 물구나무(비틀기 없는 경우만)
  function armApproach(dir, h) {
    switch (dir) {
      case F: return h <= 4 ? 0.2 : 0.4;
      case B: return h <= 1 ? 0.2 : 0.4;
      case R: return h <= 1 ? 0.3 : 0.5;
      case I: return h <= 4 ? 0.3 : 0.5;
    }
    return 0;
  }

  // ---------- E. 부자연스러운 입수(unnatural entry) — 비틀기 다이브에는 적용 안 함 ----------
  const ENTRY_SPRING = { fi: { 2: 0.1, 4: 0.2, 6: 0.2, 8: 0.2 }, br: { 1: 0.1, 3: 0.2, 5: 0.3, 7: 0.4, 9: 0.4 } };
  const ENTRY_PLAT = { fi: { 2: 0.1, 4: 0.2, 6: 0.2, 8: 0 }, br: { 1: 0.1, 3: 0.2, 5: 0.3, 7: 0.4, 9: 0.4, 11: 0 } };
  const ENTRY_ARM = { br: { 2: 0.1, 4: 0.2, 6: 0.2, 8: 0.3 }, fi: { 1: 0.1, 3: 0.2, 5: 0.3, 7: 0.4, 9: 0.4 } };
  function entry(dir, h, sb, arm) {
    const tbl = arm ? ENTRY_ARM : sb ? ENTRY_SPRING : ENTRY_PLAT;
    const row = dir === F || dir === I ? tbl.fi : tbl.br;
    return row[h] || 0;
  }

  // ---------- 번호 해석 ----------
  // 초보자용 이름: 어느 쪽을 보고 서서 어느 쪽으로 도는지. 공식 이름은 DIR_OFFICIAL
  const DIR_KO = ['물 보고 앞돌기', '물 등지고 뒤돌기', '물 보고 뒤돌기', '물 등지고 앞돌기'];
  const DIR_OFFICIAL = ['앞으로', '뒤로', '반대로', '안쪽으로'];
  // 물구나무는 몸이 거꾸로라 보는 방향이 반대
  const ARM_DIR_KO = ['물 등지고 앞돌기', '물 보고 뒤돌기', '물 등지고 뒤돌기', '물 보고 앞돌기'];
  const GROUP_KO = ['', ...DIR_KO, '비틀기', '물구나무'];
  const DIR_EN = ['Forward', 'Back', 'Reverse', 'Inward'];
  const POS = {
    A: { ko: '몸 쭉 펴기', en: 'Straight' },
    B: { ko: '접기(파이크)', en: 'Pike' },
    C: { ko: '웅크리기(턱)', en: 'Tuck' },
    D: { ko: '자유 자세', en: 'Free' },
  };

  function half(n) { // 반 단위 수 -> "2½"
    const w = Math.floor(n / 2);
    const hf = n % 2 === 1;
    if (w === 0) return hf ? '½' : '0';
    return w + (hf ? '½' : '');
  }

  function halfKo(n) { // 반 단위 수 -> "2바퀴 반"
    const w = Math.floor(n / 2);
    const hf = n % 2 === 1;
    if (w === 0) return hf ? '반 바퀴' : '0바퀴';
    return w + '바퀴' + (hf ? ' 반' : '');
  }

  /**
   * 번호 문자열 파싱. 반환: { ok, error?, code, pos, kind, dir, fly, h, t, arm }
   *   kind: 'normal' | 'twist' | 'arm'
   */
  function parse(input) {
    const s = String(input || '').toUpperCase().replace(/\s+/g, '');
    const m = s.match(/^(\d{3,4})([ABCD])?$/);
    if (!m) return { ok: false, error: '번호는 숫자 3~4자리 + 자세 알파벳(A/B/C/D) 형식이에요. 예: 107C, 5253B' };
    const code = m[1];
    const pos = m[2] || null;
    const d = code.split('').map(Number);
    const g = d[0];
    if (g >= 1 && g <= 4) {
      if (d[1] !== 0 && d[1] !== 1) return { ok: false, error: '1~4번 종류는 둘째 자리가 0(보통) 또는 1(플라잉)이어야 해요.' };
      const h = code.length === 4 ? Number(code.slice(2)) : d[2];
      if (h < 1) return { ok: false, error: '셋째 자리(반 바퀴 도는 횟수)는 1 이상이어야 해요.' };
      return { ok: true, code, pos, kind: 'normal', dir: g - 1, fly: d[1] === 1, h, t: 0, arm: false };
    }
    if (g === 5) {
      if (code.length !== 4) return { ok: false, error: '비틀기(5번 종류) 번호는 숫자 4자리예요. 예: 5253B' };
      if (d[1] < 1 || d[1] > 4) return { ok: false, error: '비틀기 번호의 둘째 자리는 방향(1 물 보고 앞돌기, 2 물 등지고 뒤돌기, 3 물 보고 뒤돌기, 4 물 등지고 앞돌기)이에요.' };
      if (d[2] < 1) return { ok: false, error: '셋째 자리(반 바퀴 도는 횟수)는 1 이상이어야 해요.' };
      if (d[3] < 1) return { ok: false, error: '넷째 자리(반 비틀기 수)는 1 이상이어야 해요.' };
      return { ok: true, code, pos, kind: 'twist', dir: d[1] - 1, fly: false, h: d[2], t: d[3], arm: false };
    }
    if (g === 6) {
      // 600: 예전 번호(물구나무 다이브) -> 610과 같음
      let dirDigit = d[1] === 0 ? 1 : d[1];
      if (dirDigit < 1 || dirDigit > 4) return { ok: false, error: '물구나무 번호의 둘째 자리는 방향(1 물 등지고 앞돌기, 2 물 보고 뒤돌기, 3 물 등지고 뒤돌기, 4 물 보고 앞돌기)이에요.' };
      const t = code.length === 4 ? d[3] : 0;
      if (code.length === 4 && t < 1) return { ok: false, error: '넷째 자리(반 비틀기 수)는 1 이상이어야 해요.' };
      return { ok: true, code, pos, kind: 'arm', dir: dirDigit - 1, fly: false, h: d[2], t, arm: true, legacy600: code === '600' };
    }
    return { ok: false, error: '첫째 자리는 1~6이어야 해요 (1~4 도는 방향, 5 비틀기, 6 물구나무).' };
  }

  /** 다이브 이름(한국어/영어) */
  function describe(p) {
    const somKo = p.h === 0 ? '' : p.h === 1 ? '반 바퀴만 돌기' : `공중돌기 ${halfKo(p.h)}`;
    const twKo = p.t ? ` · 비틀기 ${halfKo(p.t)}` : '';
    let ko, en;
    const somEn = p.h === 1 ? 'Dive' : p.h === 2 ? 'Somersault' : `${half(p.h)} Somersaults`;
    const twEn = p.t ? ` ${half(p.t)} ${p.t <= 2 ? 'Twist' : 'Twists'}` : '';
    if (p.arm) {
      if (p.h === 0) {
        ko = p.dir === I ? '물구나무 섰다가 그대로 떨어지기 (물을 보고)' : '물구나무 섰다가 그대로 떨어지기 (물을 등지고)';
        en = p.dir === I ? 'Armstand Dive (front to water)' : 'Armstand Dive (back to water)';
      } else {
        ko = `물구나무에서 ${ARM_DIR_KO[p.dir]} · ${somKo}${twKo}`;
        const s = p.h === 1 ? '½ Somersault' : p.h === 2 ? 'Somersault' : `${half(p.h)} Somersaults`;
        en = `Armstand ${DIR_EN[p.dir]} ${s}${twEn}`;
      }
    } else {
      const fly = p.fly ? ' · 플라잉' : '';
      ko = `${DIR_KO[p.dir]}${fly} · ${somKo}${twKo}`;
      en = `${DIR_EN[p.dir]} ${p.fly ? 'Flying ' : ''}${somEn}${twEn}`;
    }
    return { ko, en };
  }

  // ---------- 공식 DD 표(부록 9·11)에 실린 다이브 ----------
  // "번호:높이=자세들" 목록. 표에 값이 있는 칸만 실려 있음(빈칸·'-' 제외)
  const OFFICIAL_SRC = '101:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 102:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 103:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 104:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 105:1=BC,3=ABC,5=BC,7.5=BC,10=ABC 106:1=BC,3=BC,5=BC,7.5=BC,10=BC 107:1=BC,3=BC,5=C,7.5=BC,10=BC 108:1=C,3=BC,10=BC 109:1=C,3=BC,10=BC 112:1=BC,3=BC 113:1=BC,3=BC 115:3=BC 201:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 202:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 203:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 204:1=BC,3=ABC,5=BC,7.5=ABC,10=ABC 205:1=BC,3=BC,5=BC,7.5=BC,10=ABC 206:1=BC,3=BC,5=BC,7.5=BC,10=BC 207:3=BC,7.5=C,10=BC 208:3=BC,5=BC,7.5=BC,10=BC 209:3=BC,10=BC 212:1=BC,3=BC,5=BC,7.5=BC,10=BC 213:3=BC 215:3=BC 301:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 302:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 303:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 304:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 305:1=BC,3=ABC,5=BC,7.5=ABC,10=ABC 306:1=BC,3=BC,5=BC,7.5=BC,10=BC 307:3=BC,10=BC 308:3=BC,7.5=BC,10=BC 309:3=BC,10=BC 312:1=BC,3=BC,5=BC,7.5=BC,10=BC 313:1=BC,3=BC 401:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 402:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 403:1=BC,3=BC,5=BC,7.5=BC,10=BC 404:1=BC,3=BC,5=BC,7.5=BC,10=BC 405:1=BC,3=BC,5=BC,7.5=BC,10=BC 406:5=BC,7.5=BC,10=BC 407:3=BC,7.5=C,10=BC 408:10=BC 409:3=BC,10=BC 412:1=BC,3=BC,5=BC,7.5=BC,10=BC 413:1=BC,3=BC 610:5=A,7.5=A,10=A 611:5=ABC,7.5=ABC,10=ABC 612:5=ABC,7.5=ABC,10=ABC 614:5=BC,7.5=BC,10=BC 616:10=BC 621:5=ABC,7.5=ABC,10=ABC 622:5=ABC,7.5=ABC,10=ABC 623:5=BC,7.5=BC,10=BC 624:5=ABC,7.5=ABC,10=ABC 626:5=C,7.5=BC,10=BC 628:10=BC 631:5=ABC,7.5=ABC,10=ABC 632:5=BC,7.5=BC,10=BC 633:5=BC,7.5=BC,10=BC 634:5=BC,7.5=BC,10=BC 636:7.5=C,10=BC 638:10=BC 1011:10=C 5111:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 5112:1=AB,3=AB,5=AB,7.5=AB,10=AB 5121:1=D,3=D,5=D,7.5=D,10=D 5122:1=D,3=D,5=D,7.5=D,10=D 5124:1=D,3=D,5=D,7.5=D,10=D 5126:1=D,3=D 5131:1=D,3=D,5=D,7.5=D,10=D 5132:1=D,3=D,5=D,7.5=D,10=D 5134:1=D,3=D,5=D,7.5=D,10=D 5136:1=D,3=D,5=D,7.5=D,10=D 5138:1=D,3=D,5=D,7.5=D,10=D 5151:1=BC,3=BC 5152:1=BC,3=BC,5=BC,7.5=BC,10=BC 5154:1=BC,3=BC,5=BC,7.5=BC,10=BC 5156:3=BC,10=BC 5172:3=BC,7.5=BC,10=BC 5211:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 5212:1=A,3=A,5=A,7.5=A,10=A 5221:1=D,3=D,5=D,7.5=D,10=D 5222:1=D,3=D,5=D,7.5=D,10=D 5223:1=D,3=D,5=D,7.5=D,10=D 5225:1=D,3=D,5=D,7.5=D,10=D 5227:1=D,3=D 5231:1=D,3=D,5=D,7.5=D,10=D 5233:1=D,3=D,5=D,7.5=D,10=D 5235:1=D,3=D,5=D,7.5=D,10=D 5237:3=D,5=D,7.5=D,10=D 5239:3=D,5=D,7.5=D,10=D 5251:1=BC,3=BC,5=BC,7.5=BC,10=BC 5253:3=BC,7.5=BC,10=BC 5255:3=BC,10=BC 5257:10=BC 5271:10=BC 5273:10=BC 5275:10=BC 5311:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 5312:1=A,3=A,5=A,7.5=A,10=A 5321:1=D,3=D,5=D,7.5=D,10=D 5322:1=D,3=D,5=D,7.5=D,10=D 5323:1=D,3=D,5=D,7.5=D,10=D 5325:1=D,3=D,5=D,7.5=D,10=D 5331:1=D,3=D,5=D,7.5=D,10=D 5333:1=D,3=D,5=D,7.5=D,10=D 5335:1=D,3=D,5=D,7.5=D,10=D 5337:1=D,3=D,5=D,7.5=D,10=D 5339:3=D,7.5=D,10=D 5351:1=BC,3=BC,5=BC,7.5=BC,10=BC 5353:1=BC,3=BC,5=C,7.5=BC,10=BC 5355:1=BC,3=BC,5=C,7.5=BC,10=BC 5371:3=BC,10=BC 5373:3=C,10=C 5375:3=C,10=C 5411:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 5412:1=ABC,3=ABC,5=ABC,7.5=ABC,10=ABC 5421:1=D,3=D,5=D,7.5=D,10=D 5422:1=D,3=D,5=D,7.5=D,10=D 5432:1=D,3=D,5=D,7.5=D,10=D 5434:1=D,3=D,5=D,7.5=D,10=D 5436:3=D,10=D 6122:5=D,7.5=D,10=D 6124:5=D,7.5=D,10=D 6142:5=D,7.5=D,10=D 6144:5=D,7.5=D,10=D 6162:10=C 6221:5=D,7.5=D,10=D 6241:5=BC,7.5=BC,10=BC 6243:5=D,7.5=D,10=D 6245:5=D,7.5=D,10=D 6247:10=D 6261:5=BC,7.5=BC,10=BC 6263:10=BC 6265:10=BC';
  const OFFICIAL = {};
  for (const item of OFFICIAL_SRC.split(' ')) {
    const [code, rest] = item.split(':');
    OFFICIAL[code] = {};
    for (const hp of rest.split(',')) { const [h, ps] = hp.split('='); OFFICIAL[code][h] = ps; }
  }
  /** 공식 표에 그 번호가 실려 있는지 */
  function inTable(code) { return !!OFFICIAL[code]; }
  /** 공식 표에 그 번호·자세·높이 칸 값이 있는지 */
  function isOfficial(code, pos, height) { const o = OFFICIAL[code]; return !!(o && o[height] && o[height].includes(pos)); }

  // 공식 표가 '-'(불가능)로 표시했지만 공식만으로는 계산되는 조합
  const TABLE_EXCLUDED = new Set(['5237D@1', '5239D@1', '5339D@1', '5172B@5', '5172C@5', '5339D@5']);
  // 공식 표에는 있지만 공식의 A표(5m는 3½바퀴까지)로는 계산되지 않는 조합
  const TABLE_EXTRA = { '208B@5': 4.4, '208C@5': 4.1 };

  function r1(x) { return Math.round(x * 10) / 10; }

  /**
   * 한 높이·자세에서 DD 계산.
   * 반환: { ok:true, dd, parts:{A,B,C,D,E} } 또는 { ok:false, reason }
   */
  function computeDD(p, pos, height) {
    const r = computeRaw(p, pos, height);
    if (r.ok) r.official = isOfficial(p.code, pos, height);
    return r;
  }
  function computeRaw(p, pos, height) {
    const sb = SPRINGBOARD.includes(height);
    const key = `${p.code}${pos}@${height}`;
    if (TABLE_EXCLUDED.has(key)) return { ok: false, reason: '공식 표에서 이 높이에는 불가능(-)으로 되어 있어요' };
    if (TABLE_EXTRA[key]) return { ok: true, dd: TABLE_EXTRA[key], parts: null };
    if (p.arm && sb) return { ok: false, reason: '물구나무 다이브는 플랫폼에서만 해요' };
    const aRow = A_TABLE[height];
    const a = aRow[p.h];
    if (a === undefined || a === null) return { ok: false, reason: '이 높이에서는 이만큼 돌 수 없어요' };

    const rng = somRange(p.h);
    if (rng < 0) return { ok: false, reason: '이만큼 돌 수 없어요' };
    const Btbl = sb ? B_SPRING : B_PLAT;
    const col = p.arm ? ARM : p.dir;
    if (sb && rng === 5) return { ok: false, reason: '이만큼 돌 수 없어요' };

    // 자세 제한
    if (p.t > 0) {
      if (p.arm) {
        if (p.dir === I) return { ok: false, reason: '물구나무 안쪽 비틀기는 표에 없어요' };
        if (p.h === 1) { if (pos === 'D') return { ok: false, reason: '반 바퀴 돌기 + 비틀기는 A·B·C 자세만 돼요' }; }
        else if (p.h <= (p.t === 1 ? 3 : 4)) { if (pos !== 'D') return { ok: false, reason: '이 물구나무 비틀기는 D(자유) 자세만 돼요' }; }
        else if (pos !== 'B' && pos !== 'C') return { ok: false, reason: '이 물구나무 비틀기는 B·C 자세만 돼요' };
      } else {
        if (p.h === 1) { if (pos === 'D') return { ok: false, reason: '반 바퀴 돌기 + 비틀기는 A·B·C 자세만 돼요' }; }
        else if (p.h <= 3) { if (pos !== 'D') return { ok: false, reason: '1바퀴~1바퀴 반 돌기 + 비틀기는 D(자유 자세)만 돼요' }; }
        else if (pos !== 'B' && pos !== 'C') return { ok: false, reason: '2바퀴 이상 돌기 + 비틀기는 B(접기)·C(웅크리기)만 돼요' };
      }
    } else {
      if (pos === 'D') return { ok: false, reason: '비틀기 없는 다이브는 D(자유 자세)가 없어요' };
      if (p.h === 0 && pos !== 'A') return { ok: false, reason: '물구나무 다이브는 A 자세만 돼요' };
      if (p.fly && pos !== 'B' && pos !== 'C') return { ok: false, reason: '플라잉 다이브는 B(접기)·C(웅크리기)만 돼요' };
      if (p.fly && p.h < 2) return { ok: false, reason: '플라잉은 1바퀴 이상 돌아야 해요' };
    }

    let b = Btbl[pos][rng] ? Btbl[pos][rng][col] : N;
    if (b === N || b === undefined) return { ok: false, reason: '이만큼 돌 때는 이 자세가 안 돼요' };
    if (p.fly) {
      const e = Btbl.E[rng][col];
      if (e === N || e === undefined) return { ok: false, reason: '이만큼 돌 때는 플라잉이 안 돼요' };
      b += e;
    }

    let c = 0;
    if (p.t > 0) {
      const tc = twistCol(p.t, p.h, sb);
      if (tc < 0) return { ok: false, reason: '이 회전·비틀기 조합은 불가능해요' };
      let row;
      if (p.arm) row = p.dir === F ? C_ARM_FWD : C_ARM_BR;
      else row = (sb ? C_SPRING : C_PLAT)[p.dir];
      c = row[tc];
      if (c === undefined) return { ok: false, reason: '이 회전·비틀기 조합은 불가능해요' };
    }

    let d;
    if (p.arm) d = p.t > 0 ? 0 : armApproach(p.dir, p.h);
    else d = approach(p.dir, p.h, height);

    const e = p.t > 0 ? 0 : entry(p.dir, p.h, sb, p.arm);

    return { ok: true, dd: r1(a + b + c + d + e), parts: { A: a, B: r1(b), C: c, D: d, E: e } };
  }

  /** 번호(자세 포함/미포함) → 모든 높이·자세별 DD 표 */
  function ddMatrix(p) {
    const out = {};
    for (const h of HEIGHTS) {
      out[h] = {};
      for (const pos of ['A', 'B', 'C', 'D']) out[h][pos] = computeDD(p, pos, h);
    }
    return out;
  }

  /** 구성 요소 → 번호 */
  function build({ group, fly, h, t }) {
    // group: 1~4 방향, 6x: 물구나무 (armDir 1~4)
    if (group.arm) {
      const base = `6${group.dir + 1}${h}`;
      return t > 0 ? base + t : base;
    }
    if (t > 0) return `5${group.dir + 1}${h}${t}`;
    if (h >= 10) return `${group.dir + 1}${fly ? 1 : 0}${h}`;
    return `${group.dir + 1}${fly ? 1 : 0}${h}`;
  }

  /** 공식 표에 실린 다이브 목록(높이 하나 기준) */
  function allDives(height) {
    const list = [];
    for (const code of Object.keys(OFFICIAL)) {
      const ps = OFFICIAL[code][height];
      if (!ps) continue;
      const p = parse(code);
      for (const pos of ps) {
        const r = computeDD(p, pos, height);
        if (r.ok) list.push({ number: code + pos, p, pos, dd: r.dd, name: describe(p) });
      }
    }
    return list;
  }

  /** (참고) 규정 공식으로만 계산되는 모든 조합 — 표에 없는 것 포함 */
  function allFormulaDives(height) {
    const list = [];
    const push = (p) => {
      for (const pos of ['A', 'B', 'C', 'D']) {
        const r = computeDD(p, pos, height);
        if (r.ok) list.push({ number: p.code + pos, p, pos, dd: r.dd, name: describe(p) });
      }
    };
    const maxH = height === '10' ? 11 : 9;
    for (let dir = 0; dir < 4; dir++) {
      for (let h = 1; h <= maxH; h++) {
        if (h === 10) continue;
        for (const fly of [false, true]) {
          const code = `${dir + 1}${fly ? 1 : 0}${h}`;
          push({ code, kind: 'normal', dir, fly, h, t: 0, arm: false });
        }
      }
      for (let h = 1; h <= 7; h++) for (let t = 1; t <= 9; t++) {
        push({ code: `5${dir + 1}${h}${t}`, kind: 'twist', dir, fly: false, h, t, arm: false });
      }
    }
    if (!SPRINGBOARD.includes(height)) {
      for (let dir = 0; dir < 4; dir++) {
        for (let h = 0; h <= 9; h++) {
          if (h === 0 && dir !== F && dir !== I) continue;
          push({ code: `6${dir + 1}${h}`, kind: 'arm', dir, fly: false, h, t: 0, arm: true });
          if (h >= 1 && h <= 7) for (let t = 1; t <= 9; t++)
            push({ code: `6${dir + 1}${h}${t}`, kind: 'arm', dir, fly: false, h, t, arm: true });
        }
      }
    }
    return list;
  }

  /** 점수 계산: 개인 종목 5명/7명 심판 */
  function score(scores, dd) {
    const s = scores.slice().sort((x, y) => x - y);
    const drop = s.length === 7 ? 2 : s.length === 5 ? 1 : 0;
    const kept = s.slice(drop, s.length - drop);
    const sum = kept.reduce((x, y) => x + y, 0);
    return { kept, dropped: [...s.slice(0, drop), ...s.slice(s.length - drop)], sum, total: Math.round(sum * dd * 100) / 100 };
  }

  const api = { HEIGHTS, POS, GROUP_KO, DIR_KO, DIR_OFFICIAL, ARM_DIR_KO, halfKo, parse, describe, computeDD, ddMatrix, build, allDives, allFormulaDives, inTable, isOfficial, score, half };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Dive = api;
})(this);
