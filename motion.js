/*
 * 다이빙 모션 엔진 (v2)
 * - 몸을 3D 관절로 만들고 비틀기(세로축)·공중회전(가로축)을 적용한 뒤 옆에서 본 2D로 그려요.
 * - 스프링보드와 플랫폼의 도약을 다르게 표현해요.
 *     · 스프링보드 앞으로/반대로: 걸어가기 → 허들 → 발판 누르기(발판이 휨) → 반동으로 도약
 *     · 스프링보드 뒤로/안쪽으로: 끝에 뒤돌아 서서 팔 올리기 → 팔 내리며 발판 누르기 → 반동으로 도약
 *     · 플랫폼: 휘지 않는 단단한 발판에서 제자리 팔 흔들기 → 도약 (도약 높이가 낮음)
 *     · 물구나무: 플랫폼 끝에서 물구나무 균형 → 떨어지기
 * 교육용으로 단순화한 모션이에요. 실제 선수의 타이밍과는 차이가 있어요.
 */
(function (root) {
  'use strict';

  const S = 0.0102;           // 골격 단위 → 미터 (키 약 1.75m)
  const COM = [0, 22, 0];     // 무게중심(골격 좌표)
  const WAIST = [0, 22, 0];   // 허리(상체가 굽혀지는 점)
  const G = 9.8;
  const DEG = Math.PI / 180;

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const lerp3 = (p, q, k) => [lerp(p[0], q[0], k), lerp(p[1], q[1], k), lerp(p[2], q[2], k)];
  const add = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const mul = (p, k) => [p[0] * k, p[1] * k, p[2] * k];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const len = (p) => Math.hypot(p[0], p[1], p[2]);
  const norm = (p) => mul(p, 1 / (len(p) || 1));

  // x축(몸의 좌우축) 기준 회전: +a 이면 위쪽(+y)이 앞쪽(+z)으로 숙여짐
  function rotX(p, a, center) {
    const c = sub(p, center), ca = Math.cos(a * DEG), sa = Math.sin(a * DEG);
    return add(center, [c[0], c[1] * ca - c[2] * sa, c[1] * sa + c[2] * ca]);
  }

  const POS_INFO = {
    A: { name: '몸 쭉 펴기(A)', phi: 0, kappa: 0, spine: -9, neck: -6, inertia: 1.0 },   // 등을 살짝 젖힌 백조 자세
    B: { name: '접기(B)', phi: 150, kappa: 0, spine: 30, neck: 14, inertia: 0.5 },   // 가슴이 다리에 붙을 만큼 완전히 접음
    C: { name: '웅크리기(C)', phi: 140, kappa: 152, spine: 36, neck: 26, inertia: 0.33 },   // 무릎을 가슴에 꽉 붙이고 뒤꿈치는 엉덩이 쪽
    D: { name: '자유 자세(D)', phi: 0, kappa: 0, spine: 0, neck: 0, inertia: 0.95 },
  };
  const PHASE_COLOR = {
    walk: '#cbd5e1', hurdle: '#a78bfa', press: '#f472b6', take: '#64748b', ready: '#cbd5e1', swing: '#f9a8d4', hand: '#c4b5fd',
    rise: '#7dd3fc', pos: '#0a74c4', twist: '#f59e0b', open: '#22c55e', entry: '#1e3a8a',
  };

  // ---------- 손 위치(상체 기준 좌표, 오른쪽 기준 → 왼쪽은 x 반전) ----------
  const HAND = {
    side: [20, -3, 3],
    sideTight: [13, -2, 3],
    up: [10, 101, 4],
    upf: [11, 96, 15],
    entryUp: [1.5, 104, 3],       // 머리 입수: 두 팔을 귀 옆에 붙여 쭉 뻗고 손을 포갬
    back: [19, 0.6, -31.4],       // 팔을 쭉 편 채(팔꿈치·손가락 펴고) 뒤로 뺌: 허들 준비·발판 누르기
    frontLow: [17, 24, 16],
    fwdSwing: [18, 6, 15],
    backSwing: [18, 6, -13],
    cross: [-7, 36, 10],
    stand: [11, 101, 0],
    swan: [70, 49, 2],           // 몸 펴기(A): 팔을 어깨 높이에서 양옆으로 쭉(옆으로 나란히) — 하늘을 나는 백조 자세
    reachLegs: [12, -12, 24],    // 비틀기 끝 파이크 아웃: 팔을 다리 쪽으로
    wide: [56, 60, 14],          // 비틀기 준비·킥 아웃: 두 팔을 넓게 벌림
    down: [16, -4, 9],           // 허들 착지: 팔을 아래로 내림
    pressUp: [13, 64, 48],       // 발판 누르며 팔을 쭉 편 채 앞·위로 들어올림(허벅지 옆을 스쳐 지나옴)
    pressHigh: [11, 86, 17],
  };
  // 비틀기 시작: 한 팔은 머리 위에 두고 다른 팔은 아래로 당김
  const ONE_UP = { L: [-9, 102, 4], R: [21, 2, 8] };
  const both = (v) => ({ L: [-v[0], v[1], v[2]], R: [v[0], v[1], v[2]] });

  // ---------- 골격 ----------
  /**
   * pose: { phiL, phiR, kL, kR, ankL, ankR, spine, neck, hands: [[target, weight], ...] }
   *   phi: 엉덩이 굽힘(+ 다리가 앞으로), k: 무릎 굽힘, ank: 발목(90 = 발바닥 평평, 0 = 발끝 쭉 폄)
   *   target: 'tuck' | 'pike' | HAND 이름 | {L:[..],R:[..]}
   */
  function skeleton(pose) {
    const j = { legs: {}, arms: {} };
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? -8.5 : 8.5;
      const phi = (side === 'L' ? pose.phiL : pose.phiR) * DEG;
      const k = (side === 'L' ? pose.kL : pose.kR) * DEG;
      const ank = (side === 'L' ? pose.ankL : pose.ankR) * DEG;
      const thigh = [0, -Math.cos(phi), Math.sin(phi)];
      const sa = phi - k;
      const shin = [0, -Math.cos(sa), Math.sin(sa)];
      const fa = sa + ank;
      const footDir = [0, -Math.cos(fa), Math.sin(fa)];
      const hip = [sx, 0, 0];
      // 턱 자세에서는 무릎을 살짝 벌림(어깨너비)
      const spread = (pose.spread || 0) * (side === 'L' ? -1 : 1);
      // 다리 모으기: 엉덩이 관절은 골반 너비만큼 떨어져 있지만 허벅지가 안쪽으로 모여 무릎·발목이 서로 붙음
      const inw = side === 'L' ? 1 : -1;
      const knee = add(add(hip, mul(thigh, 42)), [spread + inw * 4.0, 0, 0]);
      const ankle = add(add(knee, mul(shin, 41)), [-spread * 0.6 + inw * 1.7, 0, 0]);
      const toe = add(ankle, mul(footDir, 13));
      const heel = add(ankle, mul(footDir, -3.5));
      j.legs[side] = { hip, knee, ankle, toe, heel, calf: add(lerp3(knee, ankle, 0.33), mul([0, Math.sin(sa), Math.cos(sa)], -1.2)) };
    }
    // 상체(허리 위)는 spine 각도만큼 숙여짐, 머리는 neck 만큼 더 숙여짐
    const up = (p) => rotX(p, pose.spine, WAIST);
    const neckBase = up([0, 50, 0]);
    const headUp = (p) => rotX(up(p), pose.neck, neckBase);
    j.pelvis = [0, 3, 0];
    j.waist = WAIST;
    j.chest = up([0, 38, 0]);
    j.neck = neckBase;
    j.neckTop = headUp([0, 56, 0]);
    j.head = headUp([0, 65, 0]);
    j.hair = headUp([0, 67, -3.2]);
    j.nose = headUp([0, 63.5, 10.4]);
    j.eyeL = headUp([-3.8, 66.5, 8.8]);
    j.eyeR = headUp([3.8, 66.5, 8.8]);
    j.earL = headUp([-9.4, 64.5, -1.2]);
    j.earR = headUp([9.4, 64.5, -1.2]);
    j.logo = up([0, 30, 11.5]);
    j.headUp = headUp;

    const resolve = (target, side) => {
      if (typeof target === 'object') return up(target[side]);
      const lg = j.legs[side];
      const s = side === 'L' ? -1 : 1;
      if (target === 'tuck') return add(lerp3(lg.knee, lg.ankle, 0.38), [s * 3.5, 0, 3]);
      if (target === 'pike') return add(lerp3(lg.knee, lg.ankle, 0.45), [s * -0.5, 0, 4]);   // 팔로 다리(오금~종아리)를 감싸 잡음
      // 비틀기 팔 감기: 한 팔은 머리 위에서 ㄱ자로 굽혀 손이 머리 위를 덮고, 다른 팔은 ㄴ자로 접어 가슴 앞에 붙임
      // 백조 팔: 팔을 쭉 편 채 어깨를 중심으로 머리 위(0°)에서 옆(90°)으로 원을 그리며 내림
      if (target === 'swanArc') {
        const a = (pose.swanA || 0) * DEG;
        return up([s * (17 + 54 * Math.sin(a)), 45.5 + 54 * Math.cos(a), 3]);
      }
      if (target === 'cross') return up(side === 'L' ? [4, 82, 2] : [-4, 46, 12.5]);
      const v = HAND[target];
      return up([s * v[0], v[1], v[2]]);
    };
    for (const side of ['L', 'R']) {
      const sh = up([side === 'L' ? -17 : 17, 45.5, 0]);   // 어깨를 살짝 내려 목이 보이게
      let hand = resolve('side', side);
      for (const [target, w] of pose.hands) if (w > 0.0001) hand = lerp3(hand, resolve(target, side), clamp(w, 0, 1));
      // 팔을 감을 때는 팔꿈치가 아래(옆구리)로, 평소에는 바깥·뒤로 굽음
      const crossW = pose.hands.reduce((m, [tg, w]) => (tg === 'cross' ? Math.max(m, w) : m), 0);
      // 가슴 팔(ㄴ)은 팔꿈치가 옆구리 아래로, 머리 위 팔(ㄱ)은 팔꿈치가 바깥 위로
      const el = elbow(sh, hand, side, pose.spine, side === 'R' ? crossW : 0, side === 'L' ? crossW : 0);
      const fore = norm(sub(hand, el));
      // 머리 입수(플랫 핸드 그랩): 손목을 꺾어 손바닥이 물을 향하게 평평하게 포갬 → 손이 팔과 직각
      const flat = pose.flatHand || 0;
      const palmDir = flat > 0 ? norm(add(mul(fore, 1 - flat * 0.97), mul(rotX([0, 0, 1], pose.spine, [0, 0, 0]), flat))) : fore;
      // 위에 포갠 손은 살짝 바깥(몸 앞쪽)으로 밀려 두 손이 겹쳐 보임
      const handP = flat > 0 && side === 'R' ? add(hand, mul(palmDir, -1.2 * flat)) : hand;
      j.arms[side] = { sh, el, hand: handP, tip: add(handP, mul(palmDir, 7.5)) };
    }
    return j;
  }

  // ---------- 몸의 질량 분포 (Dempster 신체 분절 비율) ----------
  // 각 분절: [시작점, 끝점, 질량비, 분절 무게중심 위치(시작점에서의 비율)]
  function massSegments(j) {
    const segs = [
      [j.neck, j.head, 0.081, 1.0],
      [j.pelvis, j.neck, 0.497, 0.5],
    ];
    for (const side of ['L', 'R']) {
      const a = j.arms[side], l = j.legs[side];
      segs.push([a.sh, a.el, 0.028, 0.436], [a.el, a.hand, 0.016, 0.43], [a.hand, a.tip, 0.006, 0.5]);
      segs.push([l.hip, l.knee, 0.1, 0.433], [l.knee, l.ankle, 0.0465, 0.433], [l.heel, l.toe, 0.0145, 0.5]);
    }
    return segs;
  }
  /** 자세에 따른 실제 무게중심(골격 좌표) */
  function comOf(j) {
    let c = [0, 0, 0];
    for (const [a, b, m, r] of massSegments(j)) c = add(c, mul(lerp3(a, b, r), m));
    return c;
  }
  /** 공중회전 축(몸의 좌우축)에 대한 관성모멘트 — 몸을 웅크릴수록 작아져 빨리 돎 */
  function inertiaOf(j) {
    const c = comOf(j);
    let I = 0;
    for (const [a, b, m, r] of massSegments(j)) {
      const p = sub(lerp3(a, b, r), c);
      const seg = sub(b, a);
      const Lp = Math.hypot(seg[1], seg[2]);        // 회전축에 수직인 길이
      I += m * (p[1] * p[1] + p[2] * p[2]) + (m * Lp * Lp) / 12;
    }
    return I;
  }

  function elbow(sh, hand, side, spine, wrapW, overW) {
    const L = 27.5;
    const d = sub(hand, sh);
    const dist = len(d);
    const mid = lerp3(sh, hand, 0.5);
    if (dist >= 2 * L - 0.01) return mid;
    const u = mul(d, 1 / (dist || 1));
    const sx = side === 'L' ? -1 : 1;
    let hv = lerp3([sx * 0.9, -0.5, -0.7], [sx * 0.3, -1, 0.35], clamp(wrapW || 0, 0, 1));
    hv = lerp3(hv, [sx * 1, 0.7, 0], clamp(overW || 0, 0, 1));
    const hint = rotX(hv, spine, [0, 0, 0]);
    const n = norm(sub(hint, mul(u, dot(hint, u))));
    const h = Math.sqrt(L * L - (dist / 2) * (dist / 2));
    return add(mid, mul(n, h));
  }

  // ---------- 키프레임 ----------
  const NUM_FIELDS = ['fx', 'air', 'd', 'lean', 'phiL', 'phiR', 'kL', 'kR', 'ankL', 'ankR', 'spine', 'neck'];
  function K(t, o) {
    const base = { t, fx: 0, air: 0, d: 0, lean: 0, phiL: 0, phiR: 0, kL: 0, kR: 0, ankL: 90, ankR: 90, spine: 0, neck: 0, hL: both(HAND.side).L, hR: both(HAND.side).R };
    const r = Object.assign(base, o);
    if (o.h) { const b = both(o.h); r.hL = b.L; r.hR = b.R; }
    return r;
  }
  // 단조 3차(Fritsch–Carlson) 보간: 키프레임을 지날 때 멈추지 않고 부드럽게 이어지며, 값이 키 사이를 넘어가지 않음
  function mono(keys, get, i, t) {
    const n = keys.length;
    const tan = (m) => {
      if (m === 0 || m === n - 1) return 0;                    // 처음·끝은 정지
      const h0 = keys[m].t - keys[m - 1].t, h1 = keys[m + 1].t - keys[m].t;
      const d0 = (get(keys[m]) - get(keys[m - 1])) / h0, d1 = (get(keys[m + 1]) - get(keys[m])) / h1;
      if (d0 * d1 <= 0) return 0;                               // 꺾이는 점(최고·최저)은 정지
      return (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
    };
    const a = keys[i], b = keys[i + 1], h = b.t - a.t;
    const u = clamp((t - a.t) / h, 0, 1), u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * get(a) + (u3 - 2 * u2 + u) * h * tan(i) + (-2 * u3 + 3 * u2) * get(b) + (u3 - u2) * h * tan(i + 1);
  }
  function interpKeys(keys, t) {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1].t) i++;
    const r = {};
    for (const f of NUM_FIELDS) r[f] = mono(keys, (k) => k[f], i, t);
    // 팔은 어깨를 중심으로 원을 그리며 흔듦(진자): 손 위치를 어깨 기준 거리·각도로 보간
    //  → 뒤에서 앞으로 올릴 때 손이 허리 앞을 가로지르지 않고 허벅지 옆을 스치며 앞·위로 감
    const arc = (key, sx) => {
      const h = keys.map((k) => k[key]);
      const pol = h.map((v) => {
        const y = v[1] - 45.5, z = v[2];
        let a = Math.atan2(z, -y) / DEG;          // 0 = 아래(허벅지 옆), +90 = 앞, 180 = 머리 위, -90 = 뒤
        if (a < -135) a += 360;
        return [v[0] - sx, Math.hypot(y, z), a];
      });
      const x = mono(keys, (k) => pol[keys.indexOf(k)][0], i, t) + sx;
      const d = mono(keys, (k) => pol[keys.indexOf(k)][1], i, t);
      const a = mono(keys, (k) => pol[keys.indexOf(k)][2], i, t) * DEG;
      return [x, 45.5 - d * Math.cos(a), d * Math.sin(a)];
    };
    r.hL = arc('hL', -17);
    r.hR = arc('hR', 17);
    return r;
  }

  // 물구나무 출발 때 다리를 차 내린 뒤의 접힘 정도(자세별)
  function armFold(pos) {
    // 차고 난 직후: 곧은 다리가 물 쪽 대각선 위(엉덩이 약간 접힘). 자세(B·C)는 그 뒤 공중에서 잡음
    return pos === 'A' ? { phi: 30, k: 0, spine: 2 } : { phi: 55, k: 0, spine: 6 };
  }

  /** 도약 방식별 키프레임과 구간 */
  function prepFor(kind, dir, H, pos) {
    const deep = H <= 1 ? -0.42 : -0.58;   // 발판이 휘는 깊이(m)
    if (kind === 'sbRun') {
      // 앞으로/반대로 스프링보드: 걷기 → 허들 → 착지·누르기 → 도약
      const fw = dir === 0 ? 1 : 0.35;
      const keys = [
        // 걷기: 두 팔을 쭉 편 채 같은 방향으로 함께 앞뒤로 흔듦(앞→아래→뒤→아래→앞, 마지막에 뒤로 빼고 허들)
        // 다이빙 스텝(영상 참고): 상체를 곧게 세우고 통통 튀지 않게 미끄러지듯 고른 보폭으로 걸음.
        //  앞발은 뒤꿈치부터 길게 내딛고, 뒷발은 발끝으로 끝까지 밀어 줌. 지나가는 다리는 무릎을 살짝만 굽혀 낮게 앞으로.
        //  마지막 걸음은 앞 무릎을 깊이 굽히는 긴 런지(중심은 앞다리 위) → 그 다리로 차고 반대 무릎을 올려 허들
        //  3걸음: 두 발 모으고 선 자세 → ①오른발 → ②왼발 → ③오른발 런지 → 허들
        K(0.00, { fx: -3.1, hL: [-18, -9.2, 1], hR: [18, -9.2, 1], lean: 0.5 }),
        K(0.19, { fx: -2.88, phiL: -2, kL: 8, ankL: 100, phiR: 30, kR: 55, ankR: 75, hL: [-18, -9.2, 1], hR: [18, -9.2, 1], lean: 0.5 }),
        K(0.38, { fx: -2.6, phiL: -22, kL: 30, ankL: 77, phiR: 26, kR: 4, ankR: 78, hL: [-18, -7.4, 14.2], hR: [18, -7.4, 14.2], lean: 0.5 }),
        K(0.57, { fx: -2.3, phiL: 30, kL: 55, ankL: 75, phiR: -2, kR: 8, ankR: 100, hL: [-18, -9.2, 1], hR: [18, -9.2, 1], lean: 0.5 }),
        K(0.76, { fx: -2.0, phiL: 26, kL: 4, ankL: 78, phiR: -22, kR: 30, ankR: 77, hL: [-18, -7.4, -14.2], hR: [18, -7.4, -14.2], lean: 0.5 }),
        K(0.98, { fx: -1.55, phiL: -37, kL: 8, ankL: 67, phiR: 38, kR: 44, ankR: 96, h: HAND.back, lean: 2, spine: 3 }),
        K(1.20, { fx: -1.15, air: 0.08, phiL: 85, kL: 95, phiR: -4, kR: 3, ankL: 40, ankR: 15, h: HAND.upf, lean: 2 }),
        K(1.48, { fx: -0.55, air: 0.62, phiL: 70, kL: 85, phiR: 2, kR: 5, ankL: 30, ankR: 15, h: HAND.up, lean: 1 }),
        K(1.74, { fx: -0.13, air: 0.02, phiL: 22, kL: 30, phiR: 22, kR: 30, ankL: 70, ankR: 70, h: HAND.down, lean: 3, spine: 6, d: deep * 0.3 }),
        K(1.86, { fx: -0.12, phiL: 50, kL: 78, phiR: 50, kR: 78, ankL: 95, ankR: 95, h: HAND.back, spine: 20, lean: 5 * fw, d: deep }),
        K(2.02, { fx: -0.12, phiL: 30, kL: 45, phiR: 30, kR: 45, ankL: 80, ankR: 80, h: HAND.pressUp, spine: 8, lean: 8 * fw, d: deep * 0.75 }),
        K(2.22, { fx: -0.12, air: 0.04, phiL: 0, kL: 0, phiR: 0, kR: 0, ankL: 15, ankR: 15, h: HAND.upf, spine: -3, lean: 10 * fw, d: 0 }),
      ];
      return {
        keys, T0: 2.22,
        segs: [['walk', '진입동작: 3걸음 (마지막 걸음에 팔 뒤로)', 0, 0.98], ['hurdle', '허들동작: 한 발로 뛰어오르기 (무릎 올리고 팔 머리 위로)', 0.98, 1.74], ['press', '도약동작: 착지하며 보드 누르기 (팔을 뒤로 뺐다가 허벅지를 스치며 앞으로)', 1.74, 2.02], ['take', '도약동작: 발판 반동으로 뛰어오르기 (팔 머리 위)', 2.02, 2.22]],
      };
    }
    if (kind === 'sbStand') {
      // 뒤로/안쪽으로 스프링보드: 끝에 뒤돌아 서서 팔 올리고 → 내리며 누르기 → 도약
      const lean = dir === 3 ? 7 : -3;
      const keys = [
        K(0.00, { fx: -0.04, h: HAND.side }),
        K(0.55, { fx: -0.04, air: 0.04, ankL: 55, ankR: 55, h: HAND.up }),
        K(1.00, { fx: -0.04, phiL: 52, kL: 82, phiR: 52, kR: 82, ankL: 92, ankR: 92, h: HAND.back, spine: 18, lean: lean * 0.6, d: deep * 0.85 }),
        K(1.28, { fx: -0.04, air: 0.04, ankL: 15, ankR: 15, h: HAND.upf, spine: -3, lean, d: 0 }),
      ];
      return { keys, T0: 1.28, segs: [['ready', '준비자세: 끝에 뒤돌아 서서 팔 올리기', 0, 0.55], ['press', '도약동작: 팔 내리며 보드 누르기 (발판이 휨)', 0.55, 1.0], ['take', '도약동작: 발판 반동으로 뛰어오르기', 1.0, 1.28]] };
    }
    if (kind === 'plStand') {
      // 플랫폼: 단단한 발판이라 휘지 않음. 제자리 팔 흔들기로 도약
      const lean = dir === 0 ? 12 : dir === 3 ? 8 : dir === 2 ? 3 : -3;
      const fx = dir === 1 || dir === 3 ? -0.04 : -0.12;   // 뒤로 선 경우 발뒤꿈치가 끝 밖으로
      const keys = [
        K(0.00, { fx, h: HAND.side }),
        K(0.45, { fx, ankL: 70, ankR: 70, h: HAND.up }),
        K(0.92, { fx, phiL: 60, kL: 95, phiR: 60, kR: 95, ankL: 95, ankR: 95, h: HAND.back, spine: 28, lean: lean * 0.7 }),
        K(1.2, { fx, air: 0.02, ankL: 15, ankR: 15, h: HAND.upf, spine: -2, lean }),
      ];
      return { keys, T0: 1.2, segs: [['ready', '준비자세: 끝에 서기', 0, 0.45], ['swing', '도약동작: 팔 흔들며 앉기 (발판 안 휨)', 0.45, 0.92], ['take', '도약동작: 다리 힘으로 뛰어오르기', 0.92, 1.2]] };
    }
    // 물구나무 (실제 영상 기준): 균형 → 무릎을 굽혀 발뒤꿈치를 떨어뜨림 →
    // 공 차듯 무릎을 쭉 펴면서 엉덩이를 접어 곧은 다리를 물 쪽 대각선으로 차 내리고, 손으로 밀어 떠남
    const fold = armFold(pos);
    const keys = [
      K(0.00, { fx: -0.1, ankL: 10, ankR: 10, h: HAND.stand }),
      K(0.9, { fx: -0.1, ankL: 10, ankR: 10, h: HAND.stand }),
      K(1.16, { fx: -0.1, kL: 95, kR: 95, ankL: 20, ankR: 20, lean: 4, h: HAND.stand }),
      K(1.4, { fx: -0.1, phiL: fold.phi, phiR: fold.phi, kL: 0, kR: 0, ankL: 4, ankR: 4, spine: fold.spine, lean: 34, h: HAND.stand }),
    ];
    return { keys, T0: 1.4, segs: [['hand', '준비자세: 물구나무(암스탠드)로 균형 잡기', 0, 0.9], ['press', '도약동작: 무릎 굽히기 (발뒤꿈치 떨어뜨림)', 0.9, 1.16], ['take', '도약동작: 무릎 쭉 펴며 다리 차기 + 손으로 밀기', 1.16, 1.4]] };
  }

  const HIP_W = 0.6, HIP_SIGN = 1;   // 접을 때 상체가 접힌 각도의 60%만큼 숙여짐(엉덩이가 들림)
  // ---------- 다이브 계획 ----------
  function plan(p, pos, height) {
    const H = Number(height);
    const springboard = H <= 3;
    const arm = !!p.arm;
    const fwdRot = p.dir === 0 || p.dir === 3;
    const f = (p.dir === 0 || p.dir === 2) ? 1 : -1;  // 서 있을 때 앞면 방향 (+1 물 쪽). 물구나무는 거꾸로라 실제 앞면은 반대
    const rotSign = fwdRot ? f : -f;
    const theta0 = arm ? 180 : 0;
    const totalRot = p.h * 180;
    const totalTwist = p.t * 180;
    const info = POS_INFO[pos];
    const twist = p.t > 0;

    const kind = arm ? 'arm' : springboard ? ((p.dir === 0 || p.dir === 2) ? 'sbRun' : 'sbStand') : 'plStand';
    const prep = prepFor(kind, p.dir, H, pos);
    const T0 = prep.T0;

    // 비행 일정(s: 0~1)
    //  pIn: 자세(A·B·C)로 들어가는 정도, oneUp: 비틀기 시작(한 팔 위·한 팔 아래), q: 팔 감기,
    //  tw: 비틀기 진행, pikeOut: 비틀기 끝나고 살짝 접었다 펴기, open: 킥 아웃 시작 시점
    const zero = () => 0;
    let sched, foldLate = false, sApex = 0.3;
    let posPhi = info.phi;
    if (!twist) {
      const ps = p.fly ? 0.3 : 0.06;
      // 1½바퀴 이하(101~103 등)는 몸을 편 채 올라가다가 최고점 근처에서 접음(사람은 접힌 채로 높이 못 올라감)
      foldLate = !arm && !p.fly && p.h <= 3;
      if (foldLate && pos === 'B') posPhi = 125;   // 1½바퀴 이하는 조금 열린 접기(손으로 정강이를 잡는 정도)
      sched = {
        pIn: arm ? (s) => smooth(0.02, 0.12, s) : foldLate ? (s) => smooth(sApex - 0.1, sApex + 0.02, s) : (s) => smooth(ps, ps + 0.12, s), oneUp: zero, q: zero, tw: zero, pikeOut: zero, open: 0.72,
        segs: [['rise', p.fly ? '공중동작: 플라잉 (몸 쭉 편 채 날기)' : arm ? '공중동작: 손 떼고 떠오르기' : '공중동작: 발판에서 떠오르기', 0, ps + 0.06], ['pos', `공중동작: ${info.name} 자세로 돌기`, ps + 0.06, 0.74], ['open', '공중동작: 몸 펴기 (다리 먼저, 팔은 나중에)', 0.74, 0.9], ['entry', '입수동작: 물 들어갈 준비 (물 보기)', 0.9, 1]],
      };
    } else if (p.h === 1 && pos !== 'D') {
      // ½바퀴 회전 + 비틀기(예: 5111A·5312A): 양팔 넓게 벌림 → 접으며 ㄱ·ㄴ자로 감고 비틀기 → 팔 풀고 몸 펴기
      sched = {
        // B·C는 ㄱ·ㄴ으로 먼저 비튼 뒤 팔을 풀고 자세(접기·웅크리기)를 잡음
        pIn: pos === 'A' ? (s) => smooth(0.06, 0.18, s) : (s) => smooth(0.5, 0.58, s), oneUp: zero,
        wide: (s) => smooth(0.05, 0.11, s) * (1 - smooth(0.15, 0.22, s)),
        q: pos === 'A' ? (s) => smooth(0.15, 0.22, s) * (1 - smooth(0.62, 0.7, s)) : (s) => smooth(0.15, 0.22, s) * (1 - smooth(0.46, 0.54, s)),
        tw: pos === 'A' ? (s) => smooth(0.18, 0.66, s) : (s) => smooth(0.18, 0.48, s), pikeOut: zero, open: pos === 'A' ? 0.72 : 0.76,
        segs: pos === 'A' ? [['rise', arm ? '공중동작: 손 떼고 떠오르기' : '공중동작: 발판에서 떠오르기', 0, 0.06], ['twist', '공중동작: 양팔 넓게 벌리기', 0.06, 0.17], ['twist', '공중동작: 팔을 접으며 ㄱ·ㄴ자로 감고 비틀며 돌기', 0.17, 0.72],
          ['open', '공중동작: 몸 펴기', 0.72, 0.9], ['entry', '입수동작: 물 들어갈 준비 (물 보기)', 0.9, 1]]
          : [['rise', arm ? '공중동작: 손 떼고 떠오르기' : '공중동작: 발판에서 떠오르기', 0, 0.06], ['twist', '공중동작: 양팔 넓게 벌리기', 0.06, 0.17], ['twist', '공중동작: 팔을 접으며 ㄱ·ㄴ자로 감고 비틀며 돌기', 0.17, 0.5], ['pos', `공중동작: ${info.name} 자세 잡기`, 0.5, 0.76], ['open', '공중동작: 몸 펴기 (다리 먼저, 팔은 나중에)', 0.76, 0.9], ['entry', '입수동작: 물 들어갈 준비 (물 보기)', 0.9, 1]],
      };
    } else if (pos === 'D' || p.h <= 3) {
      // 자유(D) 비틀기: 팔 위로 → 양팔 넓게 벌림 → 접으며 ㄱ·ㄴ자로 팔 감고 비틀기 → 팔 풀며 살짝 파이크 → 펴서 입수
      sched = {
        pIn: zero,
        oneUp: zero,
        wide: (s) => smooth(0.05, 0.12, s) * (1 - smooth(0.18, 0.26, s)),
        q: (s) => smooth(0.18, 0.26, s) * (1 - smooth(0.58, 0.66, s)),
        tw: (s) => smooth(0.16, 0.62, s),
        pikeOut: (s) => smooth(0.6, 0.7, s) * (1 - smooth(0.82, 0.9, s)),
        open: 0.8,
        segs: [['rise', arm ? '공중동작: 손 떼고 떠오르기' : '공중동작: 발판에서 떠오르기 (팔 머리 위)', 0, 0.06], ['twist', '공중동작: 양팔 넓게 벌리기', 0.06, 0.2], ['twist', '공중동작: 팔을 접으며 ㄱ·ㄴ자로 감고 비틀며 돌기', 0.2, 0.62], ['pos', '공중동작: 팔 풀고 몸 접기 (손으로 정강이 잡기)', 0.62, 0.82], ['open', '공중동작: 몸 펴기 (팔을 옆으로 돌려 머리 위로)', 0.82, 0.92], ['entry', '입수동작: 물 들어갈 준비 (손 맞잡기)', 0.92, 1]],
      };
    } else {
      // B·C 비틀기(예: 5253B): 이륙 직후 양팔을 넓게 벌림 → 접으면서 ㄱ·ㄴ자로 감고 비틀기 → 자세 잡고 회전
      sched = {
        pIn: (s) => smooth(0.46, 0.56, s),
        oneUp: zero,
        wide: (s) => smooth(0.02, 0.07, s) * (1 - smooth(0.1, 0.17, s)),
        q: (s) => smooth(0.1, 0.17, s) * (1 - smooth(0.42, 0.5, s)),
        tw: (s) => smooth(0.09, 0.44, s), pikeOut: zero, open: 0.76,
        segs: [['rise', arm ? '공중동작: 손 떼고 떠오르기' : '공중동작: 발판에서 떠오르기', 0, 0.06], ['twist', '공중동작: 양팔 넓게 벌리기', 0.06, 0.12], ['twist', '공중동작: 팔을 접으며 ㄱ·ㄴ자로 감고 비틀며 돌기', 0.12, 0.46], ['pos', `공중동작: ${info.name} 자세로 돌기`, 0.46, 0.77], ['open', '공중동작: 몸 펴기 (다리 먼저, 팔은 나중에)', 0.77, 0.9], ['entry', '입수동작: 물 들어갈 준비 (물 보기)', 0.9, 1]],
      };
    }

    const Te = 0.9;
    // 이륙 속도: 스프링보드는 발판 반동으로 높이 뜨고, 플랫폼은 다리 힘만으로 뛰어 낮게 뜸
    const v0 = arm ? (rotSign > 0 ? 0.3 : 1.5) : kind === 'sbRun' ? (H <= 1 ? 4.8 : 5.4) : kind === 'sbStand' ? (H <= 1 ? 4.5 : 5.1) : 3.8;   // 실제 선수 수준: 3m 약 1.3~1.5m, 1m 약 1.0~1.2m, 플랫폼 약 0.75m 더 올라감
    // 수평 속도: 발판에서 충분히 멀어지도록(안쪽·물구나무 반대/안쪽은 발판 쪽으로 돌기 때문에 더 멀리 밀어냄)
    const vx = arm ? 2.2 : kind === 'sbRun' ? 1.0 : kind === 'sbStand' ? (p.dir === 3 ? 1.15 : 1.0) : (p.dir === 3 ? 1.4 : p.dir === 2 ? 1.35 : p.dir === 1 ? 1.25 : 1.1);
    const headFirst = Math.cos((theta0 + rotSign * totalRot) * DEG) < 0;

    // 발판 모양: 받침점(fulcrum) 바깥쪽만 휘어짐
    const XF = -2.3;
    const boardY = (x, d) => (springboard && x > XF ? H + d * Math.pow((x - XF) / -XF, 2) : H);

    // 균형: 발판 위에 서 있는 동안 무게중심이 발 앞꿈치(볼) 바로 위에 오도록 다리는 그대로 두고 상체를 엉덩이에서 숙이거나 폄
    //  (무릎을 굽혀 앉을 때 상체가 서 있으면 무게중심이 발뒤꿈치 뒤로 빠져 뒤로 넘어지는 모양이 됨)
    const ballX = (pose) => {
      const j = skeleton(pose), c0 = comOf(j);
      const b = lerp3(lerp3(j.legs.L.heel, j.legs.L.toe, 0.7), lerp3(j.legs.R.heel, j.legs.R.toe, 0.7), 0.5);
      return toWorld(b, 0, pose.theta, f, [0, 0], c0).x;   // 무게중심(0) 기준 앞꿈치의 x
    };
    const thighX = (pose) => { const j = skeleton(pose), c0 = comOf(j); const a = toWorld(j.legs.R.hip, 0, pose.theta, f, [0, 0], c0), b = toWorld(j.legs.R.knee, 0, pose.theta, f, [0, 0], c0); return Math.atan2(b.y - a.y, b.x - a.x); };
    let legKeep = 0, wholeSgn = 0;   // 엉덩이를 δ만큼 굽힐 때 다리 방향을 유지하려고 몸 전체를 돌리는 방향(+1/-1)
    const balW = (t) => arm ? 0 : kind === 'sbRun' ? smooth(1.6, 1.74, t) : 1;
    function balanced(pose, w) {
      if (w <= 0) return pose;
      if (!legKeep) { const t0 = thighX(pose); legKeep = Math.abs(thighX({ ...pose, phiL: pose.phiL + 5, phiR: pose.phiR + 5, theta: pose.theta + 5 }) - t0) < Math.abs(thighX({ ...pose, phiL: pose.phiL + 5, phiR: pose.phiR + 5, theta: pose.theta - 5 }) - t0) ? 1 : -1; }
      const hf = clamp(((pose.kL + pose.kR) / 2) / 50, 0.25, 1);   // 엉덩이로 맞추는 비율
      if (!wholeSgn) {
        const x0 = ballX(pose);
        const dh = ballX({ ...pose, phiL: pose.phiL + 1, phiR: pose.phiR + 1, theta: pose.theta + (legKeep || 1) }) - x0;
        const dt = ballX({ ...pose, theta: pose.theta + 1 }) - x0;
        wholeSgn = dh * dt >= 0 ? 1 : -1;
      }
      const tilt = (d) => ({ ...pose, phiL: pose.phiL + d * hf, phiR: pose.phiR + d * hf, theta: pose.theta + legKeep * d * hf + wholeSgn * d * (1 - hf) });
      let d = 0;
      for (let it = 0; it < 3; it++) {
        const g0 = ballX(tilt(d)), g1 = ballX(tilt(d + 1));
        if (Math.abs(g1 - g0) < 1e-6) break;
        d = clamp(d - g0 / (g1 - g0), -20, 40);
      }
      return tilt(d * w);
    }
    function prepPose(t) {
      const k = interpKeys(prep.keys, t);
      let lean = k.lean, phiL = k.phiL, phiR = k.phiR;
      if (arm) { lean += 1.6 * Math.sin(t * 4.4); phiL += 2 * Math.sin(t * 3.1); phiR += 2 * Math.sin(t * 3.1 + 0.6); }
      const pose = {
        phiL, phiR, kL: k.kL, kR: k.kR, ankL: k.ankL, ankR: k.ankR, spine: k.spine, neck: k.neck,
        hands: [[{ L: k.hL, R: k.hR }, 1]],
        theta: theta0 + (arm ? (rotSign > 0 ? lean : 0) : 0), fx: k.fx, air: k.air, d: k.d,   // 물구나무는 도는 방향으로 넘어감
      };
      // 균형을 먼저 맞춘 뒤, 키프레임의 lean(도약 방향으로 기울이기)은 그 위에 더함
      const b = balanced(pose, balW(t) * (1 - clamp(k.air / 0.06, 0, 1)));
      if (!arm) {
        b.theta += f * lean;
        // 고개: 상체를 숙여도 머리는 거의 세운 채(눈은 발판 끝·앞을 봄) → 머리가 앞으로 20°보다 더 숙여지지 않게 목으로 받쳐 줌
        const j = skeleton(b), c0 = comOf(j);
        const a = toWorld(j.neck, 0, b.theta, f, [0, 0], c0), h = toWorld(j.head, 0, b.theta, f, [0, 0], c0);
        const tiltFwd = Math.atan2(h.x - a.x, h.y - a.y) / DEG * f;   // 앞(+)으로 숙여진 각도
        if (tiltFwd > 20) b.neck -= Math.min(tiltFwd - 20, 40);
      }
      return b;
    }

    // 발(또는 손)이 발판 위에 오도록 몸 위치 계산
    function anchorCom(pose) {
      const j = skeleton(pose);
      const c0 = comOf(j);
      const pts = arm ? [j.arms.L.tip, j.arms.R.tip, j.arms.L.hand, j.arms.R.hand] : [j.legs.L.toe, j.legs.R.toe, j.legs.L.heel, j.legs.R.heel];
      const w = pts.map((q) => toWorld(q, 0, pose.theta, f, [0, 0], c0));
      const meanX = w.reduce((a, q) => a + q.x, 0) / w.length;
      const cx = pose.fx - meanX;
      let low = w[0];
      for (const q of w) if (q.y < low.y) low = q;
      return [cx, boardY(cx + low.x, pose.d) + pose.air - low.y];
    }

    const prepEnd = prepPose(T0);
    const com0 = anchorCom(prepEnd);
    // 물구나무: 어깨 중간점(손 바로 위)의 월드 좌표
    const shMid = (pose) => rotX([0, 47, 0], pose.spine, WAIST);
    const shOff = (pose, psi, theta) => toWorld(shMid(pose), psi, theta, f, [0, 0], comOf(skeleton(pose)));
    const sh0 = (() => { const o = shOff(prepEnd, 0, prepEnd.theta); return [com0[0] + o.x, com0[1] + o.y]; })();
    const yEnd = 0.95;
    const tf = (v0 + Math.sqrt(v0 * v0 + 2 * G * (com0[1] - yEnd))) / G;
    const vEnd = v0 - G * tf;
    if (foldLate) {
      sApex = clamp((v0 / G) / tf, 0.14, 0.5);   // 비행 중 최고점에 이르는 시점(0~1)
      sched.segs[0] = ['rise', '공중동작: 몸 편 채 올라가기 (팔은 머리 위로 만세)', 0, sApex - 0.04];
      sched.segs[1] = ['pos', pos === 'A' ? '공중동작: 최고점에서 팔을 양옆으로 펼치고 돌기 (백조 자세)' : `공중동작: 최고점에서 엉덩이를 들며 ${info.name} 자세로 접기`, sApex - 0.04, 0.74];
      if (pos !== 'A') {
        // 접었으면 오래 버티지 않고 바로 폄: 최고점에서 접은 뒤 필요한 만큼만 돌고(½바퀴는 짧게) 곧장 펴서 쭉 편 채 내려감
        const o = Math.min(0.72, sApex + 0.1 + 0.07 * (p.h - 1));
        sched.open = o;
        sched.segs[1][3] = o + 0.02;
        sched.segs[2] = ['open', '공중동작: 바로 몸 펴기 (다리 먼저, 팔은 나중에)', o + 0.02, Math.min(0.9, o + 0.18)];
        if (o + 0.18 < 0.88) sched.segs.splice(3, 0, ['open', '공중동작: 몸 쭉 편 채 물 쪽으로 내려가기', o + 0.18, 0.9]);
      }
    }
    const T = T0 + tf + Te;

    function flightPose(s) {
      const a = sched.open;
      const carry = arm ? 1 - smooth(0, 0.14, s) : 0, AF = armFold(pos);
      const pin = sched.pIn(s), qq = sched.q(s), oneUp = sched.oneUp(s), po = sched.pikeOut(s), wd = sched.wide ? sched.wide(s) : 0;
      // 킥 아웃: 다리가 먼저 펴지고(엉덩이·무릎), 조금 뒤에 상체와 팔이 펴짐
      const legOpen = smooth(a, a + 0.09, s);
      const armOpen = smooth(a + 0.05, a + 0.16, s);
      const pLeg = pin * (1 - legOpen), pArm = pin * (1 - armOpen);
      const e = smooth(a + 0.08, Math.min(0.97, a + 0.22), s);     // 입수 자세(팔)
      // 1½바퀴 이하: 최고점까지 두 팔을 머리 위로 쭉 뻗은 채(만세) 올라감
      const up0 = foldLate ? 1 - smooth(sApex - 0.08, sApex + 0.02, s) : 1 - smooth(0, 0.12, s);
      // 몸 펴기(A)는 팔을 옆으로 벌린 백조 자세, 비틀기 중이면 팔을 감음
      const posHands = pos === 'C' ? 'tuck' : pos === 'B' ? 'pike' : (pos === 'A' && !(twist && p.h > 1) ? 'swan' : 'sideTight');
      const posW = pos === 'A' ? pArm * (1 - qq) : pArm;
      // 몸 펴기(비틀기 없음): 만세로 올라간 뒤 팔을 양옆으로 내려 나는 자세 → 입수 전에 다시 머리 위로
      const swanArc = posHands === 'swan' && !twist;
      const swanA = swanArc ? 72 * Math.min(1 - up0, 1 - armOpen) : 0;
      const point = lerp(90, 6, smooth(0, 0.08, s));   // 공중에서는 발끝을 쭉 폄
      // 물 보기(spotting): 킥 아웃 무렵 턱을 당겨 물을 확인한 뒤, 머리 입수면 머리를 팔 사이에 넣음
      const spot = smooth(a - 0.02, a + 0.06, s) * (1 - smooth(a + 0.12, a + 0.22, s));
      // 킥 아웃 때 팔을 옆으로 돌려 머리 위로 가져감(자세에서 나올 때)
      const sweep = headFirst && (pos !== 'A' || twist) ? smooth(a + 0.02, a + 0.07, s) * (1 - smooth(a + 0.08, a + 0.15, s)) : 0;
      const straightArch = pos === 'A' ? info.spine * (1 - qq) * smooth(0.05, 0.2, s) * (1 - armOpen) : 0;
      return {
        phiL: Math.max(posPhi * pLeg + 105 * po, AF.phi * carry), phiR: Math.max(posPhi * pLeg + 105 * po, AF.phi * carry),
        kL: Math.max(info.kappa * pLeg, AF.k * carry), kR: Math.max(info.kappa * pLeg, AF.k * carry),
        ankL: point, ankR: point,
        spread: pos === 'C' ? 6 * pLeg : 0,
        spine: Math.max(info.spine * pArm + straightArch + 20 * po, AF.spine * carry),
        neck: info.neck * pArm + 14 * spot + 10 * po + (headFirst ? -6 : 0) * e,
        swanA,
        flatHand: headFirst ? smooth(a + 0.12, Math.min(0.97, a + 0.22), s) : 0,
        hands: [['swanArc', swanArc ? 1 : 0], [foldLate ? 'up' : 'upf', swanArc ? 0 : up0], ['wide', wd], [ONE_UP, oneUp], ['cross', qq], [posHands, swanArc ? 0 : posW], ['pike', po], ['wide', sweep], [headFirst ? 'entryUp' : 'sideTight', e]],
      };
    }

    // 공중회전 속도 = 각운동량 / 관성모멘트 (실제 몸 모양으로 계산). 몸을 웅크릴수록 빨리 돎
    const N = 400;
    const cum = new Float64Array(N + 1);
    const inertia = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) inertia[i] = inertiaOf(skeleton(flightPose(i / N)));
    for (let i = 1; i <= N; i++) {
      const s = (i - 0.5) / N;
      const I = (inertia[i - 1] + inertia[i]) / 2;
      // 뒤·반대로 접기(1½바퀴 이하): 올라가는 동안은 거의 곧게 서서 올라가고, 최고점에서 다리를 들어 접은 뒤부터 돎
      const riseSlow = foldLate && !fwdRot && pos !== 'A' ? lerp(0.15, 1, smooth(sApex - 0.12, sApex + 0.02, s)) : 1;
      cum[i] = cum[i - 1] + riseSlow * (0.55 + 0.45 * smooth(0, 0.05, s)) / I;   // 처음 아주 잠깐은 발판에서 막 떨어지는 중
    }
    for (let i = 0; i <= N; i++) cum[i] /= cum[N];
    const rotFrac = (s) => { const x = clamp(s, 0, 1) * N; const i = Math.floor(x); return i >= N ? 1 : lerp(cum[i], cum[i + 1], x - i); };
    const inertiaRange = [Math.min(...inertia), Math.max(...inertia)];

    function boardAfter(tau) { return springboard ? 0.22 * Math.exp(-2.4 * tau) * Math.sin(2 * Math.PI * 1.9 * tau) : 0; }

    function state(t) {
      t = clamp(t, 0, T);
      if (t < T0) {
        const pp = prepPose(t);
        const com = anchorCom(pp);
        const seg = prep.segs.find((g) => t >= g[2] && t <= g[3]) || prep.segs[0];
        return { t, stage: seg[0], label: seg[1], com, theta: pp.theta, psi: 0, pose: pp, rot: 0, twist: 0, board: pp.d };
      }
      if (t < T0 + tf) {
        const tt = t - T0, s = tt / tf;
        let com = [com0[0] + vx * tt, com0[1] + v0 * tt - 0.5 * G * tt * tt];
        const fp = flightPose(s);
        // 접을 때 다리를 들어 올리는 게 아니라 상체가 숙여지며 엉덩이가 들어 올려지게:
        // 회전은 몸 전체(상체와 다리 사이) 축 기준으로 계산하고, 상체는 접힌 각도의 일부만큼 더 앞서 나감
        const baseTheta = prepEnd.theta + (theta0 + rotSign * totalRot - prepEnd.theta) * rotFrac(s);
        // 단, 상체가 마지막 입수 방향(머리가 물을 향한 수직)을 넘어서까지 돌면 엉덩이가 넘어가 버리므로 그 앞에서 멈춤
        const left = Math.max(0, totalRot - rotSign * (baseTheta - theta0));
        const hipW = foldLate ? (fwdRot ? 0.35 : 0) : HIP_W;   // 뒤·반대로 돌기는 엉덩이(무게중심)를 축으로 다리가 올라와 접힘
        const hipLift = arm ? 0 : HIP_SIGN * rotSign * Math.min(hipW * (fp.phiL + fp.phiR) / 2, left - fp.spine - fp.neck * 0.5);   // 허리·목이 굽은 만큼도 빼서 머리가 수직을 안 넘게
        const theta = baseTheta + hipLift;
        const psi = totalTwist * sched.tw(s);
        if (arm && rotSign > 0) {
          // 손(어깨) 쪽을 중심으로 몸이 넘어가며 떨어짐 → 점점 자유 낙하 포물선으로
          const pose = flightPose(s), o = shOff(pose, psi, theta);
          const piv = [sh0[0] - o.x + vx * 1.0 * tt, sh0[1] - o.y - 0.5 * G * tt * tt];
          const w = smooth(0, 0.22, tt);
          com = [lerp(piv[0], com[0], w), lerp(piv[1], com[1], w)];
        }
        if (foldLate && fwdRot && posPhi > 0) {
          // 접는 만큼 엉덩이(몸)를 위로 들어 올림 → 상체가 숙여지는 게 아니라 엉덩이가 올라가며 접히는 모양
          const fold = clamp((fp.phiL + fp.phiR) / 2 / posPhi, 0, 1);
          com = [com[0], com[1] + 0.32 * fold];
        }
        const seg = sched.segs.find((g) => s >= g[2] && s <= g[3]) || sched.segs[0];
        return { t, stage: seg[0], label: seg[1], com, theta, psi, pose: fp, rot: Math.abs(theta - theta0) / 360, twist: psi / 360, board: boardAfter(tt) };
      }
      const te = t - T0 - tf, k = te / Te;
      const com = [com0[0] + vx * tf + vx * 0.3 * te, yEnd + vEnd * te * (1 - k / 2)];
      return { t, stage: 'entry', label: '입수동작: 물에 들어가기', com, theta: theta0 + rotSign * totalRot, psi: totalTwist, pose: flightPose(1), rot: totalRot / 360, twist: totalTwist / 360, entryT: te, board: boardAfter(tf + te) };
    }

    const segments = prep.segs.map((g) => ({ kind: g[0], label: g[1], t0: g[2], t1: g[3] }));
    for (const g of sched.segs) segments.push({ kind: g[0], label: g[1], t0: T0 + g[2] * tf, t1: T0 + g[3] * tf });
    segments.push({ kind: 'entry', label: '입수동작: 물에 들어가기', t0: T0 + tf, t1: T });

    const ticks = [];
    const sample = (fn, total, kindName) => {
      if (!total) return;
      let k = 1, prev = 0;
      for (let i = 1; i <= 600 && k * 180 <= total + 1e-6; i++) {
        const s = i / 600, v = fn(s) * total;
        while (k * 180 <= total + 1e-6 && v >= k * 180 - 1e-6) {
          const sp = (i - 1) / 600 + (k * 180 - prev) / Math.max(v - prev, 1e-9) / 600;
          ticks.push({ kind: kindName, t: T0 + sp * tf, label: halfLabel(k) });
          k++;
        }
        prev = v;
      }
    };
    sample(rotFrac, totalRot, 'rot');
    sample(sched.tw, totalTwist, 'twist');

    const takeoffText = {
      sbRun: `${H}m 스프링보드: 걸어가서 허들로 뛰어올라 발판 끝을 누르고, 휘었던 발판이 튕기는 힘으로 높이 떠요.`,
      sbStand: `${H}m 스프링보드: 발판 끝에 뒤돌아 서서 팔을 흔들며 발판을 눌러, 발판 반동으로 높이 떠요.`,
      plStand: `${H}m 플랫폼: 발판이 휘지 않아 제자리에서 팔 흔들기와 다리 힘만으로 뛰어요. 그래서 스프링보드보다 낮게 뜨고, 높이가 높아 떨어지는 시간이 길어요.`,
      arm: `${H}m 플랫폼 물구나무: 플랫폼 끝에서 물구나무로 균형을 잡고, 무릎을 굽혔다가 공 차듯 쭉 펴며 다리를 물 쪽으로 차고, 손으로 밀어 출발해요.`,
    }[kind];

    return { T, T0, tf, Te, H, springboard, arm, f, state, segments, ticks, headFirst, posName: info.name, kind, takeoffText, boardY, apex: com0[1] + (v0 * v0) / (2 * G), spinRatio: inertiaRange[1] / inertiaRange[0] };
  }

  function halfLabel(k) {
    const w = Math.floor(k / 2);
    return (w ? w : '') + (k % 2 ? '½' : '') || '0';
  }

  function toWorld(q, psi, theta, f, com, c0) {
    const c = sub(q, c0 || COM);
    const cp = Math.cos(psi * DEG), sp = Math.sin(psi * DEG);
    const x1 = c[0] * cp + c[2] * sp;
    const z1 = -c[0] * sp + c[2] * cp;
    const X = f * z1, Y = c[1];
    const ct = Math.cos(theta * DEG), st = Math.sin(theta * DEG);
    return { x: com[0] + (X * ct + Y * st) * S, y: com[1] + (-X * st + Y * ct) * S, d: x1 * f };
  }

  // ---------- 그리기 ----------
  function hexLerp(a, b, k) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (sh) => Math.round(lerp((pa >> sh) & 255, (pb >> sh) & 255, k));
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  }
  const PAL = {
    skin: ['#b98468', '#f2c4a2'],
    suit: ['#16285e', '#2b4aa6'],
    L: ['#1e40af', '#60a5fa'],
    R: ['#c2410c', '#fb923c'],
  };

  const OUTLINE = 'rgba(48,30,22,0.55)';
  const bumps = (list, t) => { let v = 0; for (const [c, w, a] of list || []) v += a * Math.exp(-((t - c) / w) * ((t - c) / w)); return v; };
  // prof: { f: 앞쪽 볼록 [[중심,폭,크기]...], b: 뒤쪽 볼록 }, nf: 화면에서 몸 앞쪽 방향(없으면 양쪽 같게)
  function muscle(ctx, A, B, ra, rb, prof, nf, grow, px, color) {
    const dx = B.x - A.x, dy = B.y - A.y;
    const l = Math.hypot(dx, dy) || 1e-6;
    let nx = -dy / l, ny = dx / l;
    if (nf && nx * nf.x + ny * nf.y < 0) { nx = -nx; ny = -ny; }
    const N = 14, sideF = [], sideB = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, r = ra + (rb - ra) * t + grow;
      const rf = r + bumps(prof.f, t) * px, rbk = r + bumps(nf ? prof.b : prof.f, t) * px;
      const x = A.x + dx * t, y = A.y + dy * t;
      sideF.push([x + nx * rf, y + ny * rf]);
      sideB.push([x - nx * rbk, y - ny * rbk]);
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(sideF[0][0], sideF[0][1]);
    for (let i = 1; i <= N; i++) ctx.lineTo(sideF[i][0], sideF[i][1]);
    for (let i = N; i >= 0; i--) ctx.lineTo(sideB[i][0], sideB[i][1]);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath(); ctx.arc(A.x, A.y, ra + grow, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(B.x, B.y, rb + grow, 0, Math.PI * 2); ctx.fill();
  }
  function capsuleOutline(ctx, A, B, ra, rb, ow) {
    capsule(ctx, A, B, ra + ow, rb + ow, OUTLINE);
  }
  function capsule(ctx, A, B, ra, rb, color) {
    const dx = B.x - A.x, dy = B.y - A.y;
    const l = Math.hypot(dx, dy) || 1e-6;
    const nx = -dy / l, ny = dx / l;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(A.x + nx * ra, A.y + ny * ra);
    ctx.lineTo(B.x + nx * rb, B.y + ny * rb);
    ctx.lineTo(B.x - nx * rb, B.y - ny * rb);
    ctx.lineTo(A.x - nx * ra, A.y - ny * ra);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath(); ctx.arc(A.x, A.y, ra, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(B.x, B.y, rb, 0, Math.PI * 2); ctx.fill();
  }

  function drawDiver(ctx, pl, st, view, alpha, lrColors) {
    const j = skeleton(st.pose);
    const c0 = comOf(j);
    const W = (q) => { const w = toWorld(q, st.psi, st.theta, pl.f, st.com, c0); return { x: view.sx(w.x), y: view.sy(w.y), d: w.d }; };
    const px = view.scale * S;
    const shade = (pal, d) => hexLerp(pal[0], pal[1], clamp((d + 22) / 44, 0, 1));
    const parts = [];
    const cap = (a, b, ra, rb, palName, bias, isArm) => {
      const A = W(a), B = W(b);
      parts.push({ A, B, ra: ra * px, rb: rb * px, pal: palName, d: (A.d + B.d) / 2 + (bias || 0), arm: !!isArm });
      return parts[parts.length - 1];
    };
    // 몸 앞쪽 방향(골격 좌표의 법선)을 화면 방향으로
    const frontDir = (pt, n) => { const a = W(pt), b = W(add(pt, mul(n, 6))); const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; };
    const legFront = (a, b) => { const d = norm(sub(b, a)); return [0, d[2], -d[1]]; };
    const mus = (a, b, ra, rb, palName, prof, nfS, bias, isArm) => {
      const pt = cap(a, b, ra, rb, palName, bias, isArm);
      pt.prof = prof; pt.nf = nfS ? frontDir(lerp3(a, b, 0.5), nfS) : null;
      return pt;
    };
    for (const side of ['L', 'R']) {
      const lg = j.legs[side], am = j.arms[side];
      const limb = lrColors ? side : 'skin';
      // 허벅지: 앞쪽(대퇴근)·뒤쪽(햄스트링) 볼록, 무릎으로 가늘어짐
      mus(lg.hip, lg.knee, 7.8, 4.9, limb, { f: [[0.42, 0.3, 1.3]], b: [[0.25, 0.28, 1.1]] }, legFront(lg.hip, lg.knee));
      // 정강이: 뒤쪽 종아리 근육이 위쪽에서 볼록, 발목은 가늘게
      mus(lg.knee, lg.ankle, 4.8, 2.7, limb, { f: [[0.15, 0.15, 0.4]], b: [[0.28, 0.2, 2.2]] }, legFront(lg.knee, lg.ankle));
      const ball = lerp3(lg.heel, lg.toe, 0.72);
      cap(lg.ankle, lg.heel, 2.9, 2.7, limb, 0.5);             // 발목 → 뒤꿈치
      cap(lg.heel, ball, 2.7, 2.1, limb, 0.5);                 // 발바닥(아치)
      cap(ball, lg.toe, 2.1, 1.4, limb, 0.5);                  // 발가락
      cap(am.sh, lerp3(am.sh, am.el, 0.35), 5.6, 4.6, limb, 0.2, true);   // 어깨(삼각근)
      mus(am.sh, am.el, 4.4, 3.3, limb, { f: [[0.45, 0.25, 0.8]] }, null, 0, true);   // 위팔(이두·삼두)
      mus(am.el, am.hand, 3.5, 2.2, limb, { f: [[0.22, 0.2, 0.8]] }, null, 0, true);   // 아래팔(팔꿈치 쪽 볼록)
      const palm = lerp3(am.hand, am.tip, 0.48);
      cap(am.hand, palm, 2.6, 2.9, limb, 0.5, true);           // 손바닥
      cap(palm, am.tip, 2.6, 1.3, limb, 0.5, true);            // 손가락
    }
    // 몸통(수영복) + 어깨 + 목
    cap(j.legs.L.hip, j.legs.R.hip, 9.5, 9.5, 'suit', -1);
    // 몸통: 엉덩이(뒤쪽 볼록) → 잘록한 허리 → 가슴(앞쪽 볼록)·등
    mus(j.pelvis, j.waist, 11.2, 9.8, 'suit', { f: [[0.3, 0.3, 0.3]], b: [[0.1, 0.25, 1.8]] }, [0, 0, 1], -1);
    mus(j.waist, j.chest, 9.8, 12.2, 'suit', { f: [[0.78, 0.22, 1.3]], b: [[0.82, 0.2, 0.7]] }, rotX([0, 0, 1], st.pose.spine, [0, 0, 0]), -1);
    cap(j.arms.L.sh, j.arms.R.sh, 6.4, 6.4, lrColors ? 'suit' : 'skin', -1.5);
    parts[parts.length - 1].torso = true;
    cap(j.neck, j.neckTop, 4.8, 4.4, 'skin', -1);
    parts[parts.length - 1].torso = true;
    parts.sort((a, b) => a.d - b.d);

    ctx.save();
    ctx.globalAlpha = alpha;
    const torsoD = W(j.chest).d;
    const head = W(j.head), hair = W(j.hair), nose = W(j.nose);
    // 머리보다 앞쪽(보는 사람 쪽)에 있는 팔은 머리를 그린 뒤에 그림 → 입수 때 손·팔이 머리에 가려지지 않음
    const overHead = (pt) => pt.arm && pt.d > head.d + 0.5;
    const ow = Math.max(0.8, 1.1 * px);   // 윤곽선 두께
    const fillPart = (pt) => pt.prof
      ? muscle(ctx, pt.A, pt.B, Math.max(1, pt.ra), Math.max(1, pt.rb), pt.prof, pt.nf, 0, px, shade(PAL[pt.pal], pt.d))
      : capsule(ctx, pt.A, pt.B, Math.max(1, pt.ra), Math.max(1, pt.rb), shade(PAL[pt.pal], pt.d));
    const outlinePart = (pt) => pt.prof
      ? muscle(ctx, pt.A, pt.B, Math.max(1, pt.ra), Math.max(1, pt.rb), pt.prof, pt.nf, ow, px, OUTLINE)
      : capsuleOutline(ctx, pt.A, pt.B, Math.max(1, pt.ra), Math.max(1, pt.rb), ow);
    // 한 묶음(같은 깊이)의 부위는 윤곽선을 먼저 모두 그린 뒤 색을 칠함 → 관절 이음새에는 선이 안 보이고 바깥 윤곽만 남음
    const drawGroup = (list) => { list.forEach(outlinePart); list.forEach(fillPart); };
    const isTorso = (pt) => pt.pal === 'suit' || pt.torso;
    // 몸통보다 뒤쪽 팔다리 → 몸통 → 앞쪽 팔다리
    drawGroup(parts.filter((pt) => !isTorso(pt) && pt.d < torsoD - 2 && !overHead(pt)));
    drawGroup(parts.filter(isTorso));
    // 수영복 앞면 로고(몸 앞쪽 표시)
    const logo = W(j.logo);
    if (logo.d > torsoD - 6) {
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.arc(logo.x, logo.y, Math.max(1, 1.7 * px), 0, Math.PI * 2); ctx.fill();
    }
    drawGroup(parts.filter((pt) => !isTorso(pt) && pt.d >= torsoD - 2 && !overHead(pt)));

    // 머리: 두개골(뒤통수) + 얼굴(광대·턱) + 턱끝이 이어진 사람 머리 모양
    const H = (q) => W(j.headUp(q));
    const R = (r) => Math.max(1, r * px);
    const HAIR = '#3b2618', skinC = shade(PAL.skin, 15);
    const skull = { c: H([0, 66.5, -1.2]), r: R(10.2) };
    const blobs = [skull, { c: H([0, 60.8, 3.2]), r: R(7.6) }, { c: H([0, 57.6, 6.0]), r: R(4.0) }];
    const bun = { c: H([0, 69.5, -11.2]), r: R(4.6) };
    const dot = (c, r, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.fill(); };
    // 윤곽선 → 묶은 머리 → 얼굴
    for (const b of [...blobs, bun]) dot(b.c, b.r + ow, OUTLINE);
    dot(bun.c, bun.r, HAIR);
    for (const b of blobs) dot(b.c, b.r, skinC);
    // 머리카락: 두개골의 위·뒤쪽을 덮고 이마는 드러남
    ctx.save();
    ctx.beginPath(); ctx.arc(skull.c.x, skull.c.y, skull.r, 0, Math.PI * 2); ctx.clip();
    const hairC = H([0, 70.5, -6.5]);
    dot(hairC, R(11.2), HAIR);
    ctx.restore();
    const faceVis = (q, k) => W(j.headUp(q)).d > head.d - (k || 0);
    // 귀
    for (const sx of [-1, 1]) {
      const e = H([sx * 9.6, 62.5, -0.5]);
      if (e.d > head.d + 2) {
        ctx.fillStyle = shade(PAL.skin, 4);
        ctx.beginPath(); ctx.ellipse(e.x, e.y, R(2.1), R(3.0), Math.atan2(skull.c.y - e.y, skull.c.x - e.x), 0, Math.PI * 2); ctx.fill();
      }
    }
    // 코(옆에서 보면 삼각형으로 튀어나옴)
    if (faceVis([0, 63, 11], 9)) {
      const a = H([0, 66, 9.4]), t = H([0, 62.4, 12.4]), b = H([0, 61.2, 9.6]);
      ctx.fillStyle = shade(PAL.skin, 12);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(t.x, t.y); ctx.lineTo(b.x, b.y); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(120,70,50,0.55)'; ctx.lineWidth = Math.max(0.6, 0.5 * px);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(t.x, t.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    // 눈·눈썹
    for (const sx of [-1, 1]) {
      const e = H([sx * 3.6, 65.8, 8.2]);
      if (e.d > head.d - 1) {
        const e2 = H([sx * 3.6 + 1, 65.8, 9.2]);
        ctx.fillStyle = '#1f1410';
        ctx.beginPath(); ctx.ellipse(e.x, e.y, R(1.5), R(1.0), Math.atan2(e2.y - e.y, e2.x - e.x), 0, Math.PI * 2); ctx.fill();
        const b0 = H([sx * 1.6, 68.8, 9.0]), b1 = H([sx * 5.8, 69.0, 7.4]);
        ctx.strokeStyle = HAIR; ctx.lineWidth = Math.max(0.7, 0.9 * px); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(b0.x, b0.y); ctx.lineTo(b1.x, b1.y); ctx.stroke();
      }
    }
    // 입
    if (faceVis([0, 59, 9], 2)) {
      const m0 = H([-2.4, 58.9, 8.4]), m1 = H([2.4, 58.9, 8.4]), mc = H([0, 58.9, 9.4]);
      ctx.strokeStyle = 'rgba(140,60,50,0.8)'; ctx.lineWidth = Math.max(0.6, 0.7 * px); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(m0.x, m0.y); ctx.quadraticCurveTo(mc.x, mc.y, m1.x, m1.y); ctx.stroke();
    }
    drawGroup(parts.filter(overHead));
    ctx.restore();
  }

  function makeView(canvas, pl, st, mode) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    let scale, cx, cy;
    if (mode === 'follow') {
      scale = Math.min(w, h) / 3.6;
      cx = st.com[0]; cy = Math.max(st.com[1], -0.2);
    } else {
      const top = Math.max(pl.H + 3, pl.apex + 1.4), bottom = -1.6, left = -3.6, right = 4.4;
      scale = Math.min(w / (right - left), h / (top - bottom));
      cx = (left + right) / 2; cy = (top + bottom) / 2;
    }
    return { scale, w, h, sx: (x) => w / 2 + (x - cx) * scale, sy: (y) => h / 2 - (y - cy) * scale };
  }

  // 발판 종류 표시: 화면 왼쪽 위 배지 + 발판/플랫폼 위 글씨
  function pill(ctx, x, y, text, bg, fg, size) {
    ctx.font = `700 ${size}px "Pretendard","Malgun Gothic",sans-serif`;
    const tw = ctx.measureText(text).width, padX = size * 0.7, hgt = size * 1.7;
    ctx.fillStyle = bg;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, tw + padX * 2, hgt, hgt / 2); else ctx.rect(x, y, tw + padX * 2, hgt);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + padX, y + hgt / 2 + 1);
    ctx.textBaseline = 'alphabetic';
    return tw + padX * 2;
  }
  function drawBoardLabel(ctx, pl, view, w) {
    const name = pl.springboard ? '스프링보드' : '플랫폼';
    const bg = pl.springboard ? '#0ea5e9' : '#475569';
    const sub = pl.springboard ? '휘어지는 발판' : '휘지 않는 단단한 다이빙대';
    // 왼쪽 위 배지(항상 보임)
    const bw = pill(ctx, 12, 12, `${pl.H}m ${name}`, bg, '#fff', 15);
    ctx.font = '12px "Pretendard","Malgun Gothic",sans-serif';
    ctx.fillStyle = 'rgba(15,23,42,0.6)';
    ctx.fillText(sub, 12 + bw + 8, 12 + 15 * 0.85 + 2);
    // 발판/플랫폼 위 글씨
    const { sx, sy, scale } = view;
    const size = clamp(0.16 * scale, 10, 14);
    ctx.font = `700 ${size}px "Pretendard","Malgun Gothic",sans-serif`;
    const lw = ctx.measureText(name).width + size * 1.4;
    // 발판 끝(물 쪽) 바로 아래, 화면 안쪽으로 맞춤
    const tipX = sx(-0.35);
    const x = clamp(tipX - lw, 8, Math.max(8, tipX - lw));
    const y = sy(pl.H) + (pl.springboard ? Math.max(10, 0.14 * scale) : Math.max(8, 0.34 * scale));
    if (tipX - lw > -lw * 0.5 && y > 40 && y < view.h - 10) {
      pill(ctx, x, y, name, pl.springboard ? 'rgba(14,165,233,0.92)' : 'rgba(71,85,105,0.92)', '#fff', size);
    }
  }

  function drawBoard(ctx, pl, view, d) {
    const { sx, sy, scale } = view;
    if (pl.springboard) {
      // 받침대
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(sx(-5.2), sy(pl.H - 0.06), sx(-4.6) - sx(-5.2), sy(0) - sy(pl.H - 0.06));
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(sx(-2.3) - 0.12 * scale, sy(0)); ctx.lineTo(sx(-2.3), sy(pl.H - 0.08)); ctx.lineTo(sx(-2.3) + 0.12 * scale, sy(0)); ctx.fill();
      ctx.fillStyle = '#475569';
      ctx.beginPath(); ctx.arc(sx(-2.3), sy(pl.H - 0.07), Math.max(3, 0.07 * scale), 0, Math.PI * 2); ctx.fill();
      // 휘어지는 발판
      const th = Math.max(3, 0.07 * scale);
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = th; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const x = -4.9 + (4.9 * i) / 40;
        const y = pl.boardY(x, d) - 0.035;
        if (i === 0) ctx.moveTo(sx(x), sy(y)); else ctx.lineTo(sx(x), sy(y));
      }
      ctx.stroke();
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = Math.max(1, th * 0.35);
      ctx.stroke();
    } else {
      // 콘크리트 플랫폼
      ctx.fillStyle = '#d6dde6';
      ctx.fillRect(sx(-7), sy(pl.H - 0.3), sx(-1.4) - sx(-7), sy(0) - sy(pl.H - 0.3));
      ctx.fillStyle = '#9aa7b5';
      ctx.fillRect(sx(-7), sy(pl.H), sx(0) - sx(-7), Math.max(4, 0.3 * scale));
      ctx.fillStyle = '#7b8a9a';
      ctx.fillRect(sx(-7), sy(pl.H), sx(0) - sx(-7), Math.max(1.5, 0.04 * scale));
    }
  }

  function drawScene(canvas, pl, t, opts) {
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const st = pl.state(t);
    const view = makeView(canvas, pl, st, opts.view);
    const { sx, sy, scale } = view;

    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#dbeefe'); sky.addColorStop(1, '#f8fafc');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(15,23,42,0.07)'; ctx.lineWidth = 1;
    ctx.fillStyle = 'rgba(15,23,42,0.38)'; ctx.font = '11px sans-serif';
    for (let m = 0; m <= Math.ceil(pl.apex) + 3; m++) {
      const y = sy(m);
      if (y < -10 || y > h + 10) continue;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      ctx.fillText(m + 'm', w - 34, y - 3);
    }

    drawBoard(ctx, pl, view, st.board || 0);
    drawBoardLabel(ctx, pl, view, w);

    if (opts.trail) {
      const n = 14;
      for (let i = 0; i <= n; i++) {
        const tt = pl.T0 + (pl.tf * i) / n;
        if (tt > t) break;
        drawDiver(ctx, pl, pl.state(tt), view, 0.18, opts.lr);
      }
    }

    ctx.strokeStyle = 'rgba(10,116,196,0.35)'; ctx.setLineDash([4, 5]); ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const c = pl.state(pl.T0 + (pl.tf * i) / 60).com;
      if (i === 0) ctx.moveTo(sx(c[0]), sy(c[1])); else ctx.lineTo(sx(c[0]), sy(c[1]));
    }
    ctx.stroke(); ctx.setLineDash([]);

    drawDiver(ctx, pl, st, view, 1, opts.lr);

    const wy = sy(0);
    if (wy < h) {
      const water = ctx.createLinearGradient(0, wy, 0, h);
      water.addColorStop(0, 'rgba(14,116,184,0.82)'); water.addColorStop(1, 'rgba(8,47,73,0.95)');
      ctx.fillStyle = water; ctx.fillRect(0, wy, w, h - wy);
      ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, wy); ctx.lineTo(w, wy); ctx.stroke();
    }
    if (st.stage === 'entry') {
      const k = st.entryT / pl.Te;
      const ex = sx(pl.state(pl.T0 + pl.tf).com[0]);
      ctx.strokeStyle = `rgba(255,255,255,${0.9 * (1 - k)})`; ctx.lineWidth = 2;
      for (let r = 0; r < 3; r++) {
        const rad = (0.15 + k * (0.6 + r * 0.35)) * scale;
        ctx.beginPath(); ctx.ellipse(ex, wy, rad, rad * 0.18, 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = `rgba(255,255,255,${0.85 * (1 - k)})`;
      for (let i = 0; i < 9; i++) {
        const a = (i / 8) * Math.PI, r = k * 0.5 * scale;
        ctx.beginPath(); ctx.arc(ex + Math.cos(a) * r, wy - Math.sin(a) * r * 0.8 * (1 - k), Math.max(1.5, 0.03 * scale), 0, Math.PI * 2); ctx.fill();
      }
      // 물속 공기방울: 몸이 지나간 길을 따라 생겼다가 위로 떠오름
      const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
      const depth = Math.max(0.2, 1 - st.com[1]);
      ctx.strokeStyle = `rgba(224,242,254,${0.75 * (1 - k * 0.6)})`; ctx.lineWidth = 1;
      ctx.fillStyle = `rgba(224,242,254,${0.25 * (1 - k * 0.6)})`;
      for (let i = 0; i < 26; i++) {
        const born = rnd(i) * 0.6;                         // 생기는 시점(입수 진행 비율)
        if (k < born) continue;
        const age = (k - born) * pl.Te;
        const y0 = -rnd(i + 50) * depth;                   // 생긴 깊이
        const y = Math.min(-0.03, y0 + age * (0.4 + rnd(i + 9) * 0.5));
        const x = pl.state(pl.T0 + pl.tf).com[0] + (rnd(i + 20) - 0.5) * 0.45 + Math.sin(age * 9 + i) * 0.03;
        const r = (0.012 + rnd(i + 33) * 0.03) * scale;
        ctx.beginPath(); ctx.arc(sx(x), sy(y), Math.max(1, r), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    return st;
  }

  root.Motion = { plan, drawScene, PHASE_COLOR, _debug: { skeleton, toWorld, comOf, inertiaOf, drawDiver } };
})(this);
