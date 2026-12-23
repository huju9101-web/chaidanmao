/* ============================================================
   拆弹猫 · 牌效果动画引擎（window.FX）
   参考本机 Bomb Cats App 的 GameEffect 预制体与动画剪辑节奏：
   - 甩锅  sg(0.5s ×0.7 倍速)：平底锅砸落 + 煎蛋 + 12 片蛋液飞溅 + 烟雾
   - 转向  otherCard(0.92s)：霓虹双箭头旋转 + 光环扩散
   - 透视  xray(0.42s) + xray02(2s 循环)：眼睛图标 + 三张牌扇出 + 扫描线
   - 预言  prediction01(0.83s) + prediction02(2s 循环)：灯泡落下 + 大字 + 小牌列
   - 索要  askForIn(0.58s)：猫爪拍下 + 对手头像震动 + 牌被抽回
   - 交换  ExchangeCards：两张牌背交叉换位
   - 跳过  effect_skip：闪电禁行图标砸下 + 被跳过者印章
   - 拆除  DisarmBomb(bomb_in 0.17s + bomb_cx 循环)：炸弹 + 火花闪烁 + 剪线
   - 炸弹  BoomSelf/BoomExplodeOther(boom 1.0s)：蓄爆 + 冲击波 + 碎片 + 烟雾
   - 放回  MatePutBackBomb(0.47s + 循环)：炸弹缩小飞回牌堆 + 烟雾
   - 通用  MotionStreak 拖尾 / avatarShake / currentGamerChange / chooseArrow
   ============================================================ */
(() => {
  'use strict';

  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ======================= App 原版特效贴图（public/assets/fx） ======================= */
  const FXI = 'assets/fx/';
  // 输出一张 App 原版贴图；name 可不带 .png
  function fimg(name, cls) {
    const file = /\.png$/i.test(name) ? name : name + '.png';
    return '<img class="fx-img' + (cls ? ' ' + cls : '') + '" src="' + FXI + file + '" alt="" draggable="false" />';
  }

  /* ======================= 基础工具 ======================= */
  function stageEl() { return document.getElementById('game-stage'); }
  function sRect() {
    const s = stageEl();
    return s ? s.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
  }
  function elCenter(el) {
    if (!el) return null;
    const s = sRect();
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    return {
      x: r.left - s.left + r.width / 2,
      y: r.top - s.top + r.height / 2,
      w: r.width,
      h: r.height,
    };
  }
  function stageCenter(ratio) {
    const s = sRect();
    return { x: s.width / 2, y: s.height * (ratio == null ? 0.45 : ratio) };
  }
  function layer() {
    let l = document.getElementById('fx-layer');
    if (!l) {
      const s = stageEl();
      if (!s) return document.body;
      l = document.createElement('div');
      l.id = 'fx-layer';
      l.className = 'fx-layer';
      s.appendChild(l);
    }
    return l;
  }
  function group() {
    const g = document.createElement('div');
    g.className = 'fx-group';
    g.setAttribute('aria-hidden', 'true');
    g.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;';
    layer().appendChild(g);
    return g;
  }
  function box(x, y, w, h, html, cls) {
    const p = document.createElement('div');
    p.className = 'fx-pos' + (cls ? ' ' + cls : '');
    p.style.left = x.toFixed(1) + 'px';
    p.style.top = y.toFixed(1) + 'px';
    if (w) p.style.width = w + 'px';
    if (h) p.style.height = h + 'px';
    if (html) p.innerHTML = html;
    return p;
  }
  function anim(el, kf, opts) {
    if (!el || typeof el.animate !== 'function') return null;
    try {
      return el.animate(kf, Object.assign({ fill: 'both' }, opts));
    } catch (e) {
      return null;
    }
  }
  function flash(bg, ms, peak) {
    const f = document.createElement('div');
    f.className = 'fx-flash';
    f.style.background = bg;
    layer().appendChild(f);
    anim(f, [
      { opacity: 0, offset: 0 },
      { opacity: peak == null ? 0.7 : peak, offset: 0.16 },
      { opacity: 0, offset: 1 },
    ], { duration: ms || 380, easing: 'ease-out' });
    setTimeout(() => { try { f.remove(); } catch (e) {} }, (ms || 380) + 60);
  }
  function shake(el) {
    if (!el) return;
    el.classList.remove('fx-shake');
    void el.offsetWidth;
    el.classList.add('fx-shake');
    setTimeout(() => el.classList.remove('fx-shake'), 300);
  }
  function turnPop(el) {
    if (!el) return;
    el.classList.remove('fx-turn-pop');
    void el.offsetWidth;
    el.classList.add('fx-turn-pop');
    setTimeout(() => el.classList.remove('fx-turn-pop'), 300);
  }
  function shakeStage() {
    const s = stageEl();
    if (!s) return;
    s.classList.remove('fx-stage-shake');
    void s.offsetWidth;
    s.classList.add('fx-stage-shake');
    setTimeout(() => s.classList.remove('fx-stage-shake'), 380);
  }
  function cardEl(img, w, h, cls) {
    const d = document.createElement('div');
    d.className = 'fx-card' + (cls ? ' ' + cls : '');
    d.style.width = w + 'px';
    d.style.height = h + 'px';
    d.innerHTML = '<img src="' + img + '" alt="" />';
    return d;
  }
  // 通用飞牌（可带残影拖尾，对应 MotionStreak）
  function flyCard(o) {
    const L = layer();
    const run = (ghost, idx) => {
      const el = cardEl(o.img, o.w, o.h, (o.cls || '') + (ghost ? ' fx-ghost' : '') + (o.bare ? ' fx-bare' : ''));
      L.appendChild(el);
      const scaleEnd = o.scaleEnd == null ? 1 : o.scaleEnd;
      const scaleEndY = o.scaleEndY == null ? scaleEnd : o.scaleEndY;
      const dx = o.to.x - o.from.x, dy = o.to.y - o.from.y;
      const x0 = o.from.x - o.w / 2, y0 = o.from.y - o.h / 2;
      const peak = ghost ? 0.26 : 1;
      const rot0 = o.rot0 == null ? 0 : o.rot0;
      const rot1 = o.rot1 == null ? 0 : o.rot1;
      const arc = o.arc || 0;
      const kf = [
        {
          transform: 'translate(' + x0.toFixed(1) + 'px,' + y0.toFixed(1) + 'px) rotate(' + rot0 + 'deg) scale(1)',
          opacity: o.fadeIn ? 0 : peak, offset: 0,
        },
        {
          transform: 'translate(' + (x0 + dx * 0.55).toFixed(1) + 'px,' + (y0 + dy * 0.55 - arc).toFixed(1) + 'px) rotate(' + ((rot0 + rot1) / 2) + 'deg) scale(' + ((1 + scaleEnd) / 2).toFixed(3) + ')',
          opacity: peak, offset: 0.55,
        },
        {
          transform: 'translate(' + (x0 + dx).toFixed(1) + 'px,' + (y0 + dy).toFixed(1) + 'px) rotate(' + rot1 + 'deg) scale(' + scaleEnd + ',' + scaleEndY + ')',
          opacity: o.fadeOut ? 0 : peak, offset: 1,
        },
      ];
      const dur = o.dur || 420;
      const delay = (o.delay || 0) + (ghost ? idx * 26 : 0);
      const a = anim(el, kf, {
        duration: dur, delay: delay, easing: o.easing || 'cubic-bezier(.22,.85,.3,1)',
      });
      const done = () => {
        try { el.remove(); } catch (e) {}
        if (!ghost && o.onDone) o.onDone();
      };
      if (a) { a.onfinish = done; a.oncancel = done; }
      else setTimeout(done, delay + dur);
    };
    if (o.trail) {
      for (let i = o.trail; i >= 1; i--) run(true, i);
    }
    run(false, 0);
  }

  /* ======================= 1. 甩锅：平底锅 + 煎蛋飞溅（App Transfer/sg） ======================= */
  function fxBlame(o) {
    o = o || {};
    const to = elCenter(o.toEl);
    if (!to) return;
    const st = sRect();
    const tx = clamp(to.x, 46, st.width - 46);
    const ty = clamp(to.y, 70, st.height - 70);
    const count = Math.max(1, parseInt(o.count, 10) || 1);
    const g = group();

    // 1) 被砸头像上的煎蛋（App g01）
    const faceSize = Math.max(to.w, to.h) * 1.46;
    const face = box(tx, ty, faceSize, faceSize * 0.9,
      '<div class="fx-face-splat">' + fimg('fx-egg.png') + '</div>');
    g.appendChild(face);
    const faceIn = face.firstElementChild;
    anim(faceIn, [
      { transform: 'scale(.2) rotate(0deg)', opacity: 0, offset: 0 },
      { transform: 'scale(1.12) rotate(9deg)', opacity: 1, offset: 0.5 },
      { transform: 'scale(1) rotate(4deg)', opacity: 1, offset: 0.75 },
      { transform: 'scale(1) rotate(4deg)', opacity: 1, offset: 1 },
    ], { duration: 260, delay: 165, easing: 'cubic-bezier(.3,1.4,.5,1)' });
    anim(faceIn, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: 900, easing: 'ease-out' });

    // 2) 落点爆裂光（App g_bg01）
    const burst = box(tx, ty, 250, 250, '<div class="fx-burst-wrap">' + fimg('fx-burst.png') + '</div>');
    g.appendChild(burst);
    anim(burst.firstElementChild, [
      { transform: 'scale(.35) rotate(-14deg)', opacity: 0, offset: 0 },
      { transform: 'scale(1.05) rotate(0deg)', opacity: .95, offset: 0.34 },
      { transform: 'scale(1.42) rotate(6deg)', opacity: .8, offset: 0.7 },
      { transform: 'scale(1.62) rotate(10deg)', opacity: 0, offset: 1 },
    ], { duration: 440, delay: 155, easing: 'cubic-bezier(.2,.7,.3,1)' });

    // 3) 烟雾（App Bomb/smoke）
    [[-20, 14, 54], [24, -12, 62], [-8, -28, 48], [32, 26, 56]].forEach((p, i) => {
      const sm = box(tx + p[0], ty + p[1], p[2], p[2] * 1.15, '<div class="fx-smoke-pic">' + fimg('fx-smoke-big.png') + '</div>');
      g.appendChild(sm);
      anim(sm.firstElementChild, [
        { transform: 'scale(.3) rotate(0deg)', opacity: 0, offset: 0 },
        { transform: 'scale(1) rotate(' + (i % 2 ? 16 : -14) + 'deg)', opacity: .9, offset: 0.35 },
        { transform: 'scale(1.7) rotate(' + (i % 2 ? 30 : -26) + 'deg)', opacity: 0, offset: 1 },
      ], { duration: 540, delay: 185 + i * 32, easing: 'ease-out' });
    });

    // 4) 平底锅从上方砸落（App g02：y 614 → 161 → 146，scale 2.5 → 2 → 1.1 → 1.3 → 1.2）
    // 锅体（贴图下部 68%）对准目标头像，容器整体上移
    const pan = box(tx, ty - 58, 168, 290,
      '<div class="fx-pan-inner">' + fimg('fx-pan.png') + fimg('fx-egg.png', 'fx-egg-on-pan') + '</div>');
    g.appendChild(pan);
    const panIn = pan.firstElementChild;
    anim(panIn, [
      { transform: 'translate(14px,-320px) rotate(-34deg) scale(2.4)', opacity: 0, offset: 0 },
      { transform: 'translate(0px,-158px) rotate(-14deg) scale(1.66)', opacity: 1, offset: 0.3 },
      { transform: 'translate(0px,8px) rotate(4deg) scale(1.06)', opacity: 1, offset: 0.66 },
      { transform: 'translate(0px,10px) rotate(2deg) scale(1.2,.94)', opacity: 1, offset: 0.77 },
      { transform: 'translate(0px,2px) rotate(0deg) scale(1.02)', opacity: 1, offset: 0.88 },
      { transform: 'translate(0px,0px) rotate(0deg) scale(1)', opacity: 1, offset: 1 },
    ], { duration: 600, easing: 'cubic-bezier(.3,.68,.4,1)' });
    anim(panIn, [{ opacity: 1 }, { opacity: 0 }], { duration: 210, delay: 630, easing: 'ease-in' });

    // 5) 11 片碎片飞溅（App g03 共用碎片图 ×11 层，另加 1 片蛋液）
    const fragCount = 12;
    for (let i = 0; i < fragCount; i++) {
      const ang = (i / fragCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.42;
      const dist = 66 + Math.random() * 74;
      const dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist * 0.86;
      const sz = i === 0 ? 26 : 16 + Math.random() * 16;
      const f = box(tx, ty, sz, sz,
        '<div class="fx-frag-pic' + (i === 0 ? ' is-egg' : '') + '">' + fimg(i === 0 ? 'fx-egg.png' : 'fx-smoke.png') + '</div>');
      g.appendChild(f);
      const rot = (170 + Math.random() * 280) * (i % 2 ? 1 : -1);
      anim(f.firstElementChild, [
        { transform: 'translate(0,0) rotate(0deg) scale(.25)', opacity: 0, offset: 0 },
        { transform: 'translate(' + (dx * 0.5).toFixed(1) + 'px,' + (dy * 0.5 - 8).toFixed(1) + 'px) rotate(' + (rot * 0.45).toFixed(0) + 'deg) scale(1.15)', opacity: 1, offset: 0.42 },
        { transform: 'translate(' + dx.toFixed(1) + 'px,' + (dy + 28).toFixed(1) + 'px) rotate(' + rot.toFixed(0) + 'deg) scale(.5)', opacity: 0, offset: 1 },
      ], { duration: 400 + Math.random() * 110, delay: 178 + Math.random() * 28, easing: 'cubic-bezier(.15,.65,.3,1)' });
    }

    // 6) 甩锅张数徽章
    const badge = box(tx, ty - to.h / 2 - 28, 0, 0,
      '<div class="fx-count">甩锅 ×' + count + '</div>');
    g.appendChild(badge);
    anim(badge.firstElementChild, [
      { transform: 'scale(.3) translateY(10px)', opacity: 0, offset: 0 },
      { transform: 'scale(1.18) translateY(-4px)', opacity: 1, offset: 0.35 },
      { transform: 'scale(1) translateY(0px)', opacity: 1, offset: 0.5 },
      { transform: 'scale(1) translateY(-6px)', opacity: 1, offset: 0.78 },
      { transform: 'scale(.96) translateY(-24px)', opacity: 0, offset: 1 },
    ], { duration: 1080, delay: 80, easing: 'ease-out' });

    // 7) 目标头像震动 + 舞台震动
    setTimeout(() => { shake(o.toEl); shakeStage(); }, 170);
    setTimeout(() => { try { g.remove(); } catch (e) {} }, 1380);
  }

  /* ======================= 2. 转向（App effect_revert） ======================= */
  function fxReverse(o) {
    o = o || {};
    const c = o.at || stageCenter(0.45);
    const sign = o.dir === -1 ? -1 : 1;
    const g = group();
    const wrap = box(c.x, c.y, 150, 176,
      '<div class="fx-revert-main fx-ico">' + fimg('fx-ico-revert.png') + '</div>' +
      '<div class="fx-revert-ring">' + fimg('fx-ring.png') + '</div>');
    g.appendChild(wrap);
    const main = wrap.querySelector('.fx-revert-main');
    const ring = wrap.querySelector('.fx-revert-ring');
    // otherCard：0→0.167s 弹出到 1，保持到 0.5s，0.917s 缩到 0.7 淡出
    anim(main, [
      { transform: 'scale(0) rotate(0deg)', opacity: 0, offset: 0 },
      { transform: 'scale(1.12) rotate(' + (22 * sign) + 'deg)', opacity: 1, offset: 0.18 },
      { transform: 'scale(1) rotate(' + (48 * sign) + 'deg)', opacity: 1, offset: 0.3 },
      { transform: 'scale(1) rotate(' + (215 * sign) + 'deg)', opacity: 1, offset: 0.56 },
      { transform: 'scale(.68) rotate(' + (360 * sign) + 'deg)', opacity: 0, offset: 1 },
    ], { duration: 920, easing: 'cubic-bezier(.28,.62,.35,1)' });
    const ringEl = ring.firstElementChild;
    anim(ring, [
      { transform: 'scale(.72)', opacity: 0, offset: 0 },
      { transform: 'scale(1)', opacity: .85, offset: 0.3 },
      { transform: 'scale(1.55)', opacity: 0, offset: 1 },
    ], { duration: 440, delay: 460, easing: 'ease-out' });
    // 环形图（jiant02）
    void ringEl;
    setTimeout(() => { try { g.remove(); } catch (e) {} }, 1040);
  }

  /* ======================= 3. 跳过（App effect_skip） ======================= */
  function fxSkip(o) {
    o = o || {};
    let c = o.at;
    if (!c) {
      // 大叉图标放在舞台中央，避免靠右的牌区把贴图挤出屏幕
      const st = sRect();
      c = { x: st.width / 2, y: st.height * 0.42 };
    }
    const g = group();
    const wrap = box(c.x, c.y, 148, 152,
      '<div class="fx-skip-ico fx-ico">' + fimg('fx-ico-skip.png') + '</div>' +
      '<div class="fx-skip-ring">' + fimg('fx-ring.png') + '</div>');
    g.appendChild(wrap);
    const ico = wrap.querySelector('.fx-skip-ico');
    const ring = wrap.querySelector('.fx-skip-ring');
    anim(ico, [
      { transform: 'scale(2.3) rotate(-24deg)', opacity: 0, offset: 0 },
      { transform: 'scale(.92) rotate(4deg)', opacity: 1, offset: 0.26 },
      { transform: 'scale(1.06) rotate(0deg)', opacity: 1, offset: 0.38 },
      { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 0.5 },
      { transform: 'scale(1.04) rotate(10deg)', opacity: 1, offset: 0.68 },
      { transform: 'scale(.35) rotate(34deg)', opacity: 0, offset: 1 },
    ], { duration: 700, easing: 'cubic-bezier(.25,.9,.4,1)' });
    anim(ring, [
      { transform: 'scale(.7)', opacity: 0, offset: 0 },
      { transform: 'scale(1.05)', opacity: .85, offset: 0.35 },
      { transform: 'scale(1.55)', opacity: 0, offset: 1 },
    ], { duration: 420, delay: 190, easing: 'ease-out' });

    const txt = box(c.x, c.y + 96, 0, 0, '<div class="fx-skip-text">跳过</div>');
    g.appendChild(txt);
    anim(txt.firstElementChild, [
      { transform: 'scale(.4) translateY(-8px)', opacity: 0, offset: 0 },
      { transform: 'scale(1.12) translateY(0)', opacity: 1, offset: 0.4 },
      { transform: 'scale(1) translateY(0)', opacity: 1, offset: 0.55 },
      { transform: 'scale(.94) translateY(4px)', opacity: 0, offset: 1 },
    ], { duration: 720, delay: 170, easing: 'ease-out' });

    const sk = elCenter(o.skippedEl);
    if (sk) {
      const stamp = box(sk.x, sk.y, sk.w, sk.h, '<div class="fx-skip-stamp">跳过!</div>');
      stamp.style.display = 'flex';
      stamp.style.alignItems = 'center';
      stamp.style.justifyContent = 'center';
      g.appendChild(stamp);
      anim(stamp.firstElementChild, [
        { transform: 'scale(1.8) rotate(-18deg)', opacity: 0, offset: 0 },
        { transform: 'scale(.95) rotate(-8deg)', opacity: 1, offset: 0.45 },
        { transform: 'scale(1.04) rotate(-10deg)', opacity: 1, offset: 0.6 },
        { transform: 'scale(1.04) rotate(-10deg)', opacity: 1, offset: 0.78 },
        { transform: 'scale(.9) rotate(-10deg) translateY(-10px)', opacity: 0, offset: 1 },
      ], { duration: 780, delay: 160, easing: 'ease-out' });
      setTimeout(() => shake(o.skippedEl), 180);
    }
    setTimeout(() => { try { g.remove(); } catch (e) {} }, 1020);
  }

  /* ======================= 4. 索要（App AskFor：猫爪 + 给牌按钮） ======================= */
  function fxFavor(o) {
    o = o || {};
    const from = elCenter(o.fromEl);
    const to = elCenter(o.toEl);
    if (!from || !to) return;
    const g = group();
    const st = sRect();
    const rise = Math.max(280, st.height - to.y + 120);

    // 猫爪从屏幕底部猛地拍上来（App CatPaw：y 1594 → 790 → 878，摆角 3 → -3 → 1 → 0）
    // 爪心在贴图下部约 80% 处，容器整体上移让爪心落在目标头像上
    const paw = box(to.x, to.y - 68, 100, 218,
      '<div class="fx-paw-pop">' + fimg('fx-paw.png') + '</div>');
    g.appendChild(paw);
    anim(paw.firstElementChild, [
      { transform: 'translateY(' + rise + 'px) scale(1.08) rotate(6deg)', opacity: 0, offset: 0 },
      { transform: 'translateY(0px) scale(1) rotate(-3deg)', opacity: 1, offset: 0.4 },
      { transform: 'translateY(14px) scale(1.02) rotate(3deg)', opacity: 1, offset: 0.52 },
      { transform: 'translateY(12px) scale(1) rotate(0deg)', opacity: 1, offset: 1 },
    ], { duration: 600, easing: 'cubic-bezier(.2,.78,.3,1)' });
    // 拍下后的回弹摆动（App 0.3~0.5s）
    anim(paw.firstElementChild, [
      { transform: 'translateY(14px) rotate(3deg)' },
      { transform: 'translateY(12px) rotate(-3deg)', offset: .3 },
      { transform: 'translateY(12px) rotate(1deg)', offset: .6 },
      { transform: 'translateY(11px) rotate(0deg)' },
    ], { duration: 300, delay: 300, easing: 'ease-in-out' });
    anim(paw.firstElementChild, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, delay: 780, easing: 'ease-out' });

    // 目标光环（App / effect 圆环）
    const pr = box(to.x, to.y, to.w + 34, to.w + 34, '<div class="fx-pull-ring">' + fimg('fx-ring.png') + '</div>');
    g.appendChild(pr);
    anim(pr.firstElementChild, [
      { transform: 'scale(.85)', opacity: 0, offset: 0 },
      { transform: 'scale(1)', opacity: .9, offset: 0.4 },
      { transform: 'scale(1.38)', opacity: 0, offset: 1 },
    ], { duration: 520, delay: 150, easing: 'ease-out' });

    // 「给牌」按钮弹出（App GiveBtn 0.167~0.35s：0 → 1.1 → 1），放在头像与牌数徽章下方
    const give = box(to.x, to.y + to.h / 2 + 60, 92, 46,
      '<div class="fx-give-pop">' + fimg('fx-give.png') + '</div>');
    g.appendChild(give);
    anim(give.firstElementChild, [
      { transform: 'scale(0) translateY(8px)', opacity: 0, offset: 0 },
      { transform: 'scale(1.1) translateY(0)', opacity: 1, offset: 0.45 },
      { transform: 'scale(1) translateY(0)', opacity: 1, offset: 0.62 },
      { transform: 'scale(1) translateY(0)', opacity: 1, offset: 0.85 },
      { transform: 'scale(.96) translateY(-8px)', opacity: 0, offset: 1 },
    ], { duration: 900, delay: 440, easing: 'ease-out' });

    setTimeout(() => shake(o.toEl), 160);

    flyCard({
      img: 'cards/back.png',
      from: { x: to.x, y: to.y }, to: { x: from.x, y: from.y },
      w: 48, h: 66, scaleEnd: 0.84, arc: 70, rot0: 12, rot1: -14,
      dur: 460, delay: 330, trail: 2, cls: 'fx-glow', fadeIn: true,
    });
    setTimeout(() => { try { g.remove(); } catch (e) {} }, 1420);
  }

  /* ======================= 5. 交换（两张牌背交叉飞行） ======================= */
  function fxSwap(o) {
    const a = elCenter(o.aEl), b = elCenter(o.bEl);
    if (!a || !b) return;
    const g = group();
    flyCard({
      img: 'cards/back.png', from: { x: a.x, y: a.y }, to: { x: b.x, y: b.y },
      w: 50, h: 68, scaleEnd: 0.92, arc: 78, rot0: -8, rot1: 16,
      dur: 620, trail: 2, cls: 'fx-glow', easing: 'cubic-bezier(.3,.1,.3,1)',
    });
    flyCard({
      img: 'cards/back.png', from: { x: b.x, y: b.y }, to: { x: a.x, y: a.y },
      w: 50, h: 68, scaleEnd: 0.92, arc: -56, rot0: 8, rot1: -16,
      dur: 620, trail: 2, cls: 'fx-glow', easing: 'cubic-bezier(.3,.1,.3,1)',
    });
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const ico = box(mid.x, mid.y, 82, 96,
      '<div class="fx-swap-ico fx-ico">' + fimg('fx-ico-revert.png') + '</div>');
    g.appendChild(ico);
    anim(ico.firstElementChild, [
      { transform: 'scale(0) rotate(0deg)', opacity: 0, offset: 0 },
      { transform: 'scale(1.15) rotate(160deg)', opacity: 1, offset: 0.3 },
      { transform: 'scale(1) rotate(340deg)', opacity: 1, offset: 0.5 },
      { transform: 'scale(.7) rotate(360deg)', opacity: 0, offset: 1 },
    ], { duration: 720, delay: 80, easing: 'cubic-bezier(.3,.7,.35,1)' });

    [[a, o.aEl], [b, o.bEl]].forEach((pair, i) => {
      const c = pair[0], el = pair[1];
      const r = box(c.x, c.y, c.w + 46, c.w + 46, '<div class="fx-pair-ring">' + fimg('fx-ring.png') + '</div>');
      g.appendChild(r);
      anim(r.firstElementChild, [
        { transform: 'scale(.8)', opacity: 0, offset: 0 },
        { transform: 'scale(1)', opacity: .95, offset: 0.4 },
        { transform: 'scale(1.42)', opacity: 0, offset: 1 },
      ], { duration: 520, delay: 160 + i * 60, easing: 'ease-out' });
      setTimeout(() => shake(el), 150 + i * 60);
    });
    setTimeout(() => { try { g.remove(); } catch (e) {} }, 1020);
  }

  /* ======================= 6. 拆除（App bomb_in + bomb_cx） ======================= */
  function fxDefuse(o) {
    o = o || {};
    const st = sRect();
    const c = { x: st.width / 2, y: st.height * 0.46 };
    const g = group();

    const mask = document.createElement('div');
    mask.className = 'fx-defuse-mask';
    g.appendChild(mask);
    anim(mask, [
      { opacity: 0, offset: 0 },
      { opacity: 1, offset: 0.18 },
      { opacity: 1, offset: 0.8 },
      { opacity: 0, offset: 1 },
    ], { duration: 880, easing: 'ease-out' });

    const glow = box(c.x, c.y, 300, 300,
      '<div class="fx-defuse-glow">' + fimg('fx-light.png', 'fx-glow-img') + '</div>');
    g.appendChild(glow);
    anim(glow.firstElementChild, [
      { transform: 'scale(.3)', opacity: 0, offset: 0 },
      { transform: 'scale(1)', opacity: 1, offset: 0.25 },
      { transform: 'scale(1.18)', opacity: 0.75, offset: 0.75 },
      { transform: 'scale(1.35)', opacity: 0, offset: 1 },
    ], { duration: 880, easing: 'ease-out' });

    // App bomb01 炸弹 + bombfire 引线火花
    const bomb = box(c.x, c.y, 140, 150,
      '<div class="fx-bomb-ico fx-ico">' + fimg('fx-bomb.png') + fimg('fx-fuse.png', 'fx-fuse-ico') + '</div>');
    g.appendChild(bomb);
    const bi = bomb.firstElementChild;
    // bomb_in：0→0.17s 弹出（0→1.1→1）
    anim(bi, [
      { transform: 'scale(0) rotate(-18deg)', opacity: 0, offset: 0 },
      { transform: 'scale(1.16) rotate(4deg)', opacity: 1, offset: 0.16 },
      { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 0.24 },
      { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 1 },
    ], { duration: 880, easing: 'linear' });
    // 抖动（bomb_cx 0.5s 循环感）
    const jk = [];
    for (let i = 0; i <= 14; i++) {
      const sgn = i % 2 ? 1 : -1;
      jk.push({
        transform: 'scale(' + (i % 2 ? 1.04 : 0.99) + ') rotate(' + (sgn * (i > 7 ? 4 : 2.5)) + 'deg) translate(' + (sgn * 1.6) + 'px,0)',
        offset: i / 14,
      });
    }
    anim(bi, jk, { duration: 450, delay: 200, easing: 'linear', fill: 'none' });
    anim(bi, [{ opacity: 1 }, { opacity: 0 }], { duration: 190, delay: 690, easing: 'ease-in' });

    // 引线火花闪烁（App bombfire）
    const fuse = bomb.querySelector('.fx-fuse-ico');
    anim(fuse, [
      { transform: 'scale(1) rotate(0deg)', opacity: 1 },
      { transform: 'scale(.42) rotate(60deg)', opacity: .55, offset: .5 },
      { transform: 'scale(1.12) rotate(120deg)', opacity: 1 },
    ], { duration: 240, delay: 90, iterations: 3, direction: 'alternate', easing: 'linear' });

    // 拆弹徽章（App effect_disarm）
    const badge = box(c.x + 78, c.y - 44, 64, 72,
      '<div class="fx-disarm-badge fx-ico">' + fimg('fx-ico-disarm.png') + '</div>');
    g.appendChild(badge);
    anim(badge.firstElementChild, [
      { transform: 'scale(0) rotate(40deg)', opacity: 0, offset: 0 },
      { transform: 'scale(1.14) rotate(-8deg)', opacity: 1, offset: 0.5 },
      { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 0.7 },
      { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 0.9 },
      { transform: 'scale(.8) rotate(14deg)', opacity: 0, offset: 1 },
    ], { duration: 460, delay: 470, easing: 'cubic-bezier(.3,1.4,.5,1)' });

    // 剪线闪光
    const cut = box(c.x - 6, c.y - 34, 170, 6, '<div class="fx-cut"></div>');
    cut.style.transform = 'translate(-50%,-50%) rotate(-26deg)';
    g.appendChild(cut);
    anim(cut.firstElementChild, [
      { transform: 'scaleX(0)', opacity: 0, offset: 0 },
      { transform: 'scaleX(1.08)', opacity: 1, offset: 0.45 },
      { transform: 'scaleX(1.1)', opacity: 0, offset: 1 },
    ], { duration: 260, delay: 490, easing: 'ease-out' });

    // 冲击环（App jiant02）
    const ring = box(c.x, c.y, 160, 162, '<div class="fx-defuse-ring">' + fimg('fx-ring.png') + '</div>');
    g.appendChild(ring);
    anim(ring.firstElementChild, [
      { transform: 'scale(.7)', opacity: 0, offset: 0 },
      { transform: 'scale(1)', opacity: .95, offset: 0.3 },
      { transform: 'scale(1.55)', opacity: 0, offset: 1 },
    ], { duration: 420, delay: 500, easing: 'ease-out' });

    const txt = box(c.x, c.y + 104, 0, 0, '<div class="fx-defuse-text">拆除！</div>');
    g.appendChild(txt);
    anim(txt.firstElementChild, [
      { transform: 'scale(.3) translateY(10px)', opacity: 0, offset: 0 },
      { transform: 'scale(1.14) translateY(0)', opacity: 1, offset: 0.5 },
      { transform: 'scale(1)', opacity: 1, offset: 0.66 },
      { transform: 'scale(1)', opacity: 0, offset: 1 },
    ], { duration: 430, delay: 500, easing: 'ease-out' });

    setTimeout(() => {
      flash('radial-gradient(circle at 50% 46%, rgba(215,255,246,.85), rgba(125,243,214,.28) 55%, transparent 80%)', 360, 0.8);
      shakeStage();
    }, 480);

    setTimeout(() => { try { g.remove(); } catch (e) {} }, 990);
  }

  /* ======================= 7. 炸弹爆炸（App BoomSelf / BoomExplodeOther） ======================= */
  function fxBombBoom(o) {
    o = o || {};
    const st = sRect();
    const c = elCenter(o.playerEl) || stageCenter(0.45);
    // 爆炸主视觉不超出屏幕边缘（头像在四角时）
    const bx = clamp(c.x, 132, Math.max(132, st.width - 132));
    const by = clamp(c.y, 128, Math.max(128, st.height - 150));
    const g = group();

    // 蓄爆：炸弹出现并抖动 0~320ms（App bomb01 + bombfire）
    const bomb = box(c.x, c.y, 124, 132,
      '<div class="fx-bomb-ico fx-ico">' + fimg('fx-bomb.png') + fimg('fx-fuse.png', 'fx-fuse-ico') + '</div>');
    g.appendChild(bomb);
    const bi = bomb.firstElementChild;
    anim(bi, [
      { transform: 'scale(0) rotate(-16deg)', opacity: 0, offset: 0 },
      { transform: 'scale(1.2) rotate(5deg)', opacity: 1, offset: 0.4 },
      { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 0.62 },
      { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 1 },
    ], { duration: 320, easing: 'cubic-bezier(.3,1.4,.5,1)' });
    const jk = [];
    for (let i = 0; i <= 12; i++) {
      const sgn = i % 2 ? 1 : -1;
      jk.push({
        transform: 'scale(' + (i % 2 ? 1.06 : 0.98) + ') rotate(' + (sgn * 5) + 'deg) translate(' + (sgn * 2) + 'px,0)',
        offset: i / 12,
      });
    }
    anim(bi, jk, { duration: 240, delay: 100, easing: 'linear', fill: 'none' });
    anim(bi, [{ opacity: 1 }, { opacity: 0 }], { duration: 90, delay: 305, easing: 'linear' });
    const fuse = bomb.querySelector('.fx-fuse-ico');
    anim(fuse, [
      { transform: 'scale(.5) rotate(0deg)', opacity: .5 },
      { transform: 'scale(1.15) rotate(90deg)', opacity: 1 },
    ], { duration: 120, delay: 80, iterations: 2, direction: 'alternate', easing: 'linear' });

    // 焦痕
    const scorch = box(c.x, c.y, 124, 124, '<div class="fx-scorch"></div>');
    g.appendChild(scorch);
    anim(scorch.firstElementChild, [
      { opacity: 0, transform: 'scale(.4)', offset: 0 },
      { opacity: 1, transform: 'scale(1)', offset: 0.35 },
      { opacity: 1, transform: 'scale(1)', offset: 0.75 },
      { opacity: 0, transform: 'scale(1)', offset: 1 },
    ], { duration: 920, delay: 300, easing: 'ease-out' });

    // 爆炸（App boom 1.0s：boom02 星爆 + 出局文字 + 烟雾）
    setTimeout(() => {
      flash('radial-gradient(circle at 50% 50%, rgba(255,255,255,.95), rgba(255,214,120,.85) 32%, rgba(255,130,30,.35) 64%, transparent 82%)', 430, 0.95);
      shakeStage();

      // 星形爆炸（boom02）
      const ex = box(bx, by, 264, 140, '<div class="fx-explosion-pic">' + fimg('fx-explosion.png') + '</div>');
      g.appendChild(ex);
      anim(ex.firstElementChild, [
        { transform: 'scale(.2) rotate(-20deg)', opacity: 0, offset: 0 },
        { transform: 'scale(1.12) rotate(0deg)', opacity: 1, offset: 0.24 },
        { transform: 'scale(1.52) rotate(9deg)', opacity: .92, offset: 0.6 },
        { transform: 'scale(1.8) rotate(14deg)', opacity: 0, offset: 1 },
      ], { duration: 560, easing: 'cubic-bezier(.2,.72,.3,1)' });

      // 放射爆裂（g_bg01）
      const burst = box(bx, by, 330, 330, '<div class="fx-burst-wrap">' + fimg('fx-burst.png') + '</div>');
      g.appendChild(burst);
      anim(burst.firstElementChild, [
        { transform: 'scale(.3) rotate(0deg)', opacity: 0, offset: 0 },
        { transform: 'scale(1.08) rotate(12deg)', opacity: .95, offset: 0.3 },
        { transform: 'scale(1.72) rotate(24deg)', opacity: 0, offset: 1 },
      ], { duration: 560, delay: 20, easing: 'cubic-bezier(.2,.7,.3,1)' });

      // 双层冲击环（jiant02）
      [0, 110].forEach((d, i) => {
        const rg = box(bx, by, 170 + i * 34, 172 + i * 34,
          '<div class="fx-boom-ring">' + fimg('fx-ring.png') + '</div>');
        g.appendChild(rg);
        anim(rg.firstElementChild, [
          { transform: 'scale(.35)', opacity: 0, offset: 0 },
          { transform: 'scale(1)', opacity: .95, offset: 0.25 },
          { transform: 'scale(1.85)', opacity: 0, offset: 1 },
        ], { duration: 580, delay: d, easing: 'cubic-bezier(.15,.65,.3,1)' });
      });

      // 火星碎片（bombfire 小星 ×12）
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
        const dist = 92 + Math.random() * 98;
        const dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist * 0.85;
        const sz = 16 + Math.random() * 14;
        const d = box(bx, by, sz, sz, '<div class="fx-frag-pic">' + fimg('fx-fuse.png') + '</div>');
        g.appendChild(d);
        const rot = (i % 2 ? 1 : -1) * (160 + Math.random() * 220);
        anim(d.firstElementChild, [
          { transform: 'translate(0,0) rotate(0deg) scale(.35)', opacity: 0, offset: 0 },
          { transform: 'translate(' + (dx * 0.5).toFixed(1) + 'px,' + (dy * 0.5).toFixed(1) + 'px) rotate(' + (rot * 0.5).toFixed(0) + 'deg) scale(1.1)', opacity: 1, offset: 0.35 },
          { transform: 'translate(' + dx.toFixed(1) + 'px,' + (dy + 34).toFixed(1) + 'px) rotate(' + rot.toFixed(0) + 'deg) scale(.55)', opacity: 0, offset: 1 },
        ], { duration: 580 + Math.random() * 130, delay: Math.random() * 20, easing: 'cubic-bezier(.12,.66,.3,1)' });
      }

      // 烟雾（App smoke）
      for (let i = 0; i < 6; i++) {
        const ang = Math.random() * Math.PI * 2;
        const rr = 20 + Math.random() * 52;
        const sz = 62 + Math.random() * 42;
        const sm = box(bx + Math.cos(ang) * rr, by + Math.sin(ang) * rr - 8, sz, sz * 1.12,
          '<div class="fx-smoke-pic">' + fimg('fx-smoke-big.png') + '</div>');
        g.appendChild(sm);
        anim(sm.firstElementChild, [
          { transform: 'scale(.3) rotate(0deg)', opacity: 0, offset: 0 },
          { transform: 'scale(1) rotate(' + ((i % 2 ? 1 : -1) * 14) + 'deg)', opacity: .85, offset: 0.35 },
          { transform: 'scale(1.72) rotate(' + ((i % 2 ? 1 : -1) * 30) + 'deg) translate(' + (Math.cos(ang) * 18).toFixed(0) + 'px,' + (-24 - Math.random() * 20).toFixed(0) + 'px)', opacity: 0, offset: 1 },
        ], { duration: 760 + Math.random() * 160, delay: 50 + i * 30, easing: 'ease-out' });
      }

      // 「出局了~」（App boom）：水平居中于头像并限制在屏幕内
      const outX = clamp(c.x, 104, Math.max(104, st.width - 104));
      const outY = clamp(c.y + 86, 160, Math.max(160, st.height - 110));
      const out = box(outX, outY, 190, 58, '<div class="fx-out-pic">' + fimg('fx-out.png') + '</div>');
      g.appendChild(out);
      anim(out.firstElementChild, [
        { transform: 'scale(.4) translateY(12px)', opacity: 0, offset: 0 },
        { transform: 'scale(1.12) translateY(0)', opacity: 1, offset: 0.24 },
        { transform: 'scale(1) translateY(0)', opacity: 1, offset: 0.38 },
        { transform: 'scale(1) translateY(0)', opacity: 1, offset: 0.76 },
        { transform: 'scale(.96) translateY(-18px)', opacity: 0, offset: 1 },
      ], { duration: 1180, delay: 170, easing: 'ease-out' });

      if (o.playerEl) setTimeout(() => shake(o.playerEl), 20);
    }, 320);

    setTimeout(() => { try { g.remove(); } catch (e) {} }, 1820);
  }

  /* ======================= 8. 放回牌堆（App MatePutBackBomb） ======================= */
  function fxPutBack(o) {
    o = o || {};
    const deckEl = document.querySelector('#deck-row .deck-stack');
    const to = elCenter(deckEl);
    if (!to) return;
    const from = elCenter(o.fromEl) || stageCenter(0.45);
    const g = group();
    flyCard({
      img: 'assets/fx/fx-bomb.png', bare: true,
      from: { x: from.x, y: from.y - 20 }, to: { x: to.x, y: to.y },
      w: 74, h: 80, scaleEnd: 0.55, arc: 80, rot0: -14, rot1: 24,
      dur: 520, trail: 2, cls: 'fx-glow', fadeIn: true, easing: 'cubic-bezier(.35,.1,.4,1)',
      onDone: () => {
        if (deckEl) {
          deckEl.classList.remove('fx-wiggle');
          void deckEl.offsetWidth;
          deckEl.classList.add('fx-wiggle');
          setTimeout(() => deckEl.classList.remove('fx-wiggle'), 470);
        }
        for (let i = 0; i < 3; i++) {
          const ang = (i / 3) * Math.PI * 2;
          const p = box(to.x, to.y, 54, 60, '<div class="fx-smoke-pic">' + fimg('fx-smoke-big.png') + '</div>');
          g.appendChild(p);
          anim(p.firstElementChild, [
            { transform: 'scale(.4) rotate(0deg)', opacity: 0, offset: 0 },
            { transform: 'scale(1.1) rotate(' + (i * 24 - 20) + 'deg) translate(' + (Math.cos(ang) * 14).toFixed(0) + 'px,' + (Math.sin(ang) * 10).toFixed(0) + 'px)', opacity: .8, offset: 0.4 },
            { transform: 'scale(1.8) rotate(' + (i * 36 - 30) + 'deg) translate(' + (Math.cos(ang) * 24).toFixed(0) + 'px,' + (Math.sin(ang) * 18).toFixed(0) + 'px)', opacity: 0, offset: 1 },
          ], { duration: 430, easing: 'ease-out' });
        }
      },
    });
    const label = box(to.x, to.y - 92, 0, 0,
      '<div class="fx-putback-text">炸弹已放回牌堆</div>');
    g.appendChild(label);
    anim(label.firstElementChild, [
      { transform: 'scale(.4) translateY(10px)', opacity: 0, offset: 0 },
      { transform: 'scale(1.1) translateY(0)', opacity: 1, offset: 0.32 },
      { transform: 'scale(1) translateY(0)', opacity: 1, offset: 0.45 },
      { transform: 'scale(1) translateY(-6px)', opacity: 0, offset: 1 },
    ], { duration: 920, delay: 260, easing: 'ease-out' });
    setTimeout(() => { try { g.remove(); } catch (e) {} }, 1320);
  }

  /* ======================= 9. 洗牌 =======================
     App clip "xp"（1.033s）：牌堆本体弹跳放大（scale 1→1.2、上跳后回落），
     顶牌 cards/CardMidle 快速翻牌 3 次（下移缩至 0.9 淡出 → 弹回可见）。 */
  function fxShuffle() {
    const deckEl = document.querySelector('#deck-row .deck-stack');
    const c = elCenter(deckEl);
    if (!c) return;
    const g = group();
    const DUR = 1033;

    // 1) 牌堆本体弹跳放大（App "xp" 的 DrawDeck 节点 scale/position 曲线）
    if (deckEl) {
      const rise = Math.max(12, c.h * 0.25);
      anim(deckEl, [
        { transform: 'translateY(0) scale(1)', offset: 0 },
        { transform: 'translateY(' + (-rise).toFixed(1) + 'px) scale(1.2)', offset: 0.08 },
        { transform: 'translateY(' + (-rise).toFixed(1) + 'px) scale(1.2)', offset: 0.92 },
        { transform: 'translateY(0) scale(1)', offset: 1 },
      ], { duration: DUR, easing: 'ease-out' });
    }

    // 2) 顶牌三连翻（App "xp" 的 cards/CardMidle：下移→淡出→弹回，重复 3 次）
    const card = cardEl('cards/back.png', 48, 66, 'fx-glow');
    card.style.left = (c.x - 24).toFixed(1) + 'px';
    card.style.top = (c.y - 33).toFixed(1) + 'px';
    g.appendChild(card);
    const DROP = 34; // Cocos -88 的下落，按牌高缩放
    const kf = [{ transform: 'translateY(0) scale(1)', opacity: 1, offset: 0 }];
    // 三次翻牌的下落/淡出/弹回时刻（App 原始帧 0.1667~0.9 → offset = 帧/1.0333）
    const P = [
      { down: 0.161, fade: 0.177, back: 0.371 },
      { down: 0.468, fade: 0.484, back: 0.677 },
      { down: 0.774, fade: 0.790, back: 0.871 },
    ];
    P.forEach((p, i) => {
      kf.push({ transform: 'translateY(' + DROP + 'px) scale(.9)', opacity: 1, offset: p.down });
      kf.push({ transform: 'translateY(' + DROP + 'px) scale(.9)', opacity: 0, offset: p.fade });
      kf.push({ transform: 'translateY(' + DROP + 'px) scale(.9)', opacity: 0, offset: p.back - 0.02 });
      kf.push({ transform: 'translateY(0) scale(1)', opacity: 1, offset: p.back });
      if (i < P.length - 1) {
        kf.push({ transform: 'translateY(0) scale(1)', opacity: 1, offset: P[i + 1].down });
      }
    });
    // 收尾：短暂可见后隐藏（App 将顶牌 active 置 false）
    kf.push({ transform: 'translateY(0) scale(1)', opacity: 1, offset: 0.97 });
    kf.push({ transform: 'translateY(0) scale(1)', opacity: 0, offset: 1 });
    anim(card, kf, { duration: DUR, easing: 'linear' });
    setTimeout(() => { try { g.remove(); } catch (e) {} }, DUR + 80);
  }

  /* ======================= 10. 摸牌 / 交牌飞行动画 ======================= */
  function fxDrawFly(o) {
    o = o || {};
    const deckEl = document.querySelector('#deck-row .deck-stack');
    const from = elCenter(o.fromEl || deckEl);
    if (!from) return;
    let to, target;
    if (o.toEl) {
      to = elCenter(o.toEl);
      if (!to) return;
      target = { x: to.x, y: to.y };
    } else if (o.to) {
      target = o.to;
      to = { x: o.to.x, y: o.to.y, w: 0, h: 0 };
    } else return;
    const self = !!o.self;
    flyCard({
      img: o.img || 'cards/back.png',
      from: { x: from.x, y: from.y - 4 }, to: target,
      w: 50, h: 68, scaleEnd: self ? 0.86 : 0.78, arc: -46, rot0: -12, rot1: 4,
      dur: 380, delay: 40, trail: 2, cls: 'fx-glow', fadeIn: true,
      easing: 'cubic-bezier(.25,.7,.35,1)',
      onDone: () => {
        if (self) {
          const hand = $('#hand');
          if (hand) {
            hand.classList.remove('fx-hand-bump');
            void hand.offsetWidth;
            hand.classList.add('fx-hand-bump');
            setTimeout(() => hand.classList.remove('fx-hand-bump'), 320);
          }
        } else if (o.toEl) {
          const pr = box(to.x, to.y, to.w + 46, to.h + 46,
            '<div class="fx-pair-ring">' + fimg('fx-ring.png') + '</div>');
          layer().appendChild(pr);
          anim(pr.firstElementChild, [
            { transform: 'scale(.7)', opacity: 0 },
            { transform: 'scale(1)', opacity: .9, offset: 0.4 },
            { transform: 'scale(1.4)', opacity: 0 },
          ], { duration: 420, easing: 'ease-out' });
          setTimeout(() => pr.remove(), 470);
          shake(o.toEl);
        }
        if (o.onDone) o.onDone();
      },
    });
  }

  function fxGiveCard(o) {
    o = o || {};
    const from = elCenter(o.fromEl), to = elCenter(o.toEl);
    if (!from || !to) return;
    flyCard({
      img: o.img || 'cards/back.png',
      from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y },
      w: 48, h: 66, scaleEnd: 0.8, arc: 52, rot0: 10, rot1: -8,
      dur: 480, trail: 2, cls: 'fx-glow', fadeIn: true,
      easing: 'cubic-bezier(.25,.7,.35,1)',
      onDone: () => {
        const pr = box(to.x, to.y, to.w + 46, to.h + 46,
          '<div class="fx-pair-ring">' + fimg('fx-ring.png') + '</div>');
        layer().appendChild(pr);
        anim(pr.firstElementChild, [
          { transform: 'scale(.7)', opacity: 0 },
          { transform: 'scale(1)', opacity: .9, offset: 0.4 },
          { transform: 'scale(1.4)', opacity: 0 },
        ], { duration: 420, easing: 'ease-out' });
        setTimeout(() => pr.remove(), 470);
        shake(o.toEl);
      },
    });
  }

  /* ======================= 11. 选择目标箭头（ChoosePlayerMask） ======================= */
  function clearTargetArrows() {
    const l = document.getElementById('fx-target-layer');
    if (l) l.remove();
    document.querySelectorAll('.fx-target-glow').forEach(el => el.classList.remove('fx-target-glow'));
  }
  function showTargetArrows(els) {
    clearTargetArrows();
    if (!els || !els.length) return;
    const l = document.createElement('div');
    l.id = 'fx-target-layer';
    l.setAttribute('aria-hidden', 'true');
    document.body.appendChild(l);
    els.forEach((el, i) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      const d = document.createElement('div');
      d.className = 'fx-tarrow';
      d.style.left = (r.left + r.width / 2 - 24).toFixed(1) + 'px';
      d.style.top = (r.top - 40).toFixed(1) + 'px';
      d.style.animationDelay = (i * 0.11) + 's';
      d.innerHTML = fimg('fx-arrow.png');
      l.appendChild(d);
      el.classList.add('fx-target-glow');
    });
  }

  /* ======================= 12. 透视 / 预言 全屏揭示面板 ======================= */
  function revealLayer() {
    let l = document.getElementById('fx-reveal-layer');
    if (!l) {
      l = document.createElement('div');
      l.id = 'fx-reveal-layer';
      l.className = 'fx-reveal-layer';
      document.body.appendChild(l);
    }
    return l;
  }
  function dismissReveal(root, onClose) {
    if (!root || root.dataset.closing) return;
    root.dataset.closing = '1';
    root.classList.add('leaving');
    setTimeout(() => {
      try { root.remove(); } catch (e) {}
      if (onClose) onClose();
    }, 190);
  }

  function showPeek(o) {
    o = o || {};
    const L = revealLayer();
    L.querySelectorAll('.fx-reveal').forEach(n => n.remove());
    const cards = o.cards || [];
    const meta = cards.map((c, i) => ({
      rot: [-8, 0, 8][i % 3] || 0,
      dy: [6, -4, 6][i % 3] || 0,
    }));
    const slotsHtml = cards.map((c, i) => (
      '<div class="fx-xcard-slot" style="--rot:' + meta[i].rot + 'deg;--dy:' + meta[i].dy + 'px;--bd:' + (i * 0.35).toFixed(2) + 's">' +
        '<div class="fx-xcard' + (c.name === '炸弹' ? ' bombcard' : '') + '">' +
          '<img src="' + (c.img || 'cards/back_no_shadow.png') + '" alt="" />' +
          '<div class="fx-xcard-name">' + esc(c.name) + '</div>' +
        '</div>' +
      '</div>'
    )).join('');

    const root = document.createElement('div');
    root.className = 'fx-reveal fx-peek';
    root.innerHTML =
      '<div class="fx-rv-mask"></div>' +
      '<div class="fx-rv-body">' +
        '<div class="fx-rv-head">' +
          '<div class="fx-rv-ico fx-xray-ico">' + fimg('fx-ico-xray.png') + '</div>' +
          '<div class="fx-rv-title-row">' +
            '<img class="fx-rv-label" src="' + FXI + 'fx-label-persp.png" alt="透视" draggable="false" />' +
            '<div class="fx-rv-sub">牌堆顶 ' + (cards.length || 3) + ' 张</div>' +
          '</div>' +
        '</div>' +
        '<div class="fx-rv-cards-wrap">' +
          (cards.length
            ? '<div class="fx-rv-cards">' + slotsHtml + '</div><div class="fx-rv-scan run"></div>'
            : '<div class="fx-rv-empty">牌堆不足 3 张</div>') +
        '</div>' +
        '<button class="fx-rv-btn fx-rv-btn-img" type="button"><img src="' + FXI + 'fx-btn-ok.png" alt="知道了" draggable="false" /></button>' +
      '</div>';
    L.appendChild(root);

    const mask = root.querySelector('.fx-rv-mask');
    anim(mask, [{ opacity: 0 }, { opacity: 1 }], { duration: 170, easing: 'ease-out' });

    const head = root.querySelector('.fx-rv-head');
    anim(head, [
      { transform: 'scale(.4) translateY(-18px)', opacity: 0, offset: 0 },
      { transform: 'scale(1.08) translateY(0)', opacity: 1, offset: 0.62 },
      { transform: 'scale(1) translateY(0)', opacity: 1, offset: 1 },
    ], { duration: 300, delay: 50, easing: 'cubic-bezier(.3,1.35,.5,1)' });

    const slots = root.querySelectorAll('.fx-xcard-slot');
    slots.forEach((slot, i) => {
      const m = meta[i] || { rot: 0, dy: 0 };
      anim(slot, [
        { opacity: 0, transform: 'translate(-70px,-46px) scale(.3) rotate(-18deg)' },
        { opacity: 1, transform: 'translate(0px,' + m.dy + 'px) scale(1) rotate(' + m.rot + 'deg)' },
      ], { duration: 380, delay: 210 + i * 85, easing: 'cubic-bezier(.24,1.25,.4,1)', fill: 'backwards' });
      setTimeout(() => slot.classList.add('bob'), 640 + i * 85);
    });

    const btn = root.querySelector('.fx-rv-btn');
    anim(btn, [
      { opacity: 0, transform: 'translateY(10px) scale(.92)' },
      { opacity: 1, transform: 'translateY(0) scale(1)' },
    ], { duration: 260, delay: 640, easing: 'cubic-bezier(.3,1.3,.5,1)' });

    const close = () => dismissReveal(root, o.onClose);
    btn.onclick = close;
    root.addEventListener('click', e => {
      if (e.target === root || (e.target.classList && e.target.classList.contains('fx-rv-mask'))) close();
    });
  }

  function showPredict(o) {
    o = o || {};
    const has = typeof o.distance === 'number' && isFinite(o.distance) && o.distance >= 1;
    const dist = has ? Math.round(o.distance) : null;
    const L = revealLayer();
    L.querySelectorAll('.fx-reveal').forEach(n => n.remove());

    const bigText = has ? ('第 ' + dist + ' 张') : '安全！';
    const subText = has ? ('炸弹在牌堆顶第 ' + dist + ' 张') : '牌堆里没有炸弹，放心摸';
    let rowHtml = '';
    if (has) {
      const show = Math.min(dist, 6);
      for (let i = 1; i <= show; i++) {
        rowHtml += '<div class="fx-pmini" data-i="' + i + '"><img src="cards/back.png" alt="" /></div>';
      }
      if (dist > show) rowHtml += '<span class="fx-pmini-dots" data-i="' + (show + 1) + '">…</span>';
      rowHtml += '<div class="fx-pmini bomb" data-i="' + (show + 2) + '"><img src="cards/bomb.png" alt="炸弹" /></div>';
    } else {
      rowHtml =
        '<div class="fx-pmini" data-i="1"><img src="cards/back.png" alt="" /></div>' +
        '<div class="fx-pmini" data-i="2"><img src="cards/back.png" alt="" /></div>' +
        '<div class="fx-pmini" data-i="3"><img src="cards/back.png" alt="" /></div>' +
        '<span class="fx-pmini-chip" data-i="4">没有炸弹</span>';
    }

    const root = document.createElement('div');
    root.className = 'fx-reveal fx-predict';
    root.innerHTML =
      '<div class="fx-rv-mask"></div>' +
      '<div class="fx-rv-body fx-predict-body">' +
        '<div class="fx-bulb-stage">' +
          '<img class="fx-bulb-light" src="' + FXI + 'fx-pred-light.png" alt="" draggable="false" />' +
          '<img class="fx-bulb-glow" src="' + FXI + 'fx-pred-bg.png" alt="" draggable="false" />' +
          '<div class="fx-bulb-ico fx-ico">' + fimg('fx-ico-predict.png') + '</div>' +
        '</div>' +
        '<img class="fx-predict-label" src="' + FXI + 'fx-label-predict.png" alt="预言" draggable="false" />' +
        '<div class="fx-predict-text">' + bigText + '</div>' +
        '<div class="fx-predict-sub">' + subText + '</div>' +
        '<div class="fx-predict-row">' + rowHtml + '</div>' +
        '<button class="fx-rv-btn fx-rv-btn-img" type="button"><img src="' + FXI + 'fx-btn-ok.png" alt="知道了" draggable="false" /></button>' +
      '</div>';
    L.appendChild(root);

    const mask = root.querySelector('.fx-rv-mask');
    anim(mask, [{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });

    // prediction01：灯泡从上空旋转落下（y -243→-106，angle 100→0）
    const bulb = root.querySelector('.fx-bulb-ico');
    anim(bulb, [
      { transform: 'translate(44px,-190px) rotate(100deg) scale(.4)', opacity: 0, offset: 0 },
      { transform: 'translate(0px,8px) rotate(-8deg) scale(1.1)', opacity: 1, offset: 0.68 },
      { transform: 'translate(0px,-2px) rotate(2deg) scale(1.02)', opacity: 1, offset: 0.84 },
      { transform: 'translate(0px,0px) rotate(0deg) scale(1)', opacity: 1, offset: 1 },
    ], { duration: 560, easing: 'cubic-bezier(.22,.85,.3,1)' });

    const txt = root.querySelector('.fx-predict-text');
    anim(txt, [
      { transform: 'scale(0) translateY(14px)', opacity: 0, offset: 0 },
      { transform: 'scale(1.08) translateY(0)', opacity: 1, offset: 0.65 },
      { transform: 'scale(.99)', opacity: 1, offset: 0.82 },
      { transform: 'scale(1)', opacity: 1, offset: 1 },
    ], { duration: 440, delay: 250, easing: 'cubic-bezier(.28,1.4,.45,1)' });

    const sub = root.querySelector('.fx-predict-sub');
    anim(sub, [
      { opacity: 0, transform: 'translateY(8px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 280, delay: 520, easing: 'ease-out' });

    root.querySelectorAll('.fx-predict-row [data-i]').forEach((el, idx) => {
      anim(el, [
        { opacity: 0, transform: 'translateY(12px) scale(.5)', offset: 0 },
        { opacity: 1, transform: 'translateY(0) scale(1.06)', offset: 0.6 },
        { opacity: 1, transform: 'translateY(0) scale(1)', offset: 1 },
      ], { duration: 300, delay: 420 + idx * 60, easing: 'cubic-bezier(.3,1.35,.5,1)' });
    });

    const btn = root.querySelector('.fx-rv-btn');
    anim(btn, [
      { opacity: 0, transform: 'translateY(10px) scale(.92)' },
      { opacity: 1, transform: 'translateY(0) scale(1)' },
    ], { duration: 260, delay: 760, easing: 'cubic-bezier(.3,1.3,.5,1)' });

    const close = () => dismissReveal(root, o.onClose);
    btn.onclick = close;
    root.addEventListener('click', e => {
      if (e.target === root || (e.target.classList && e.target.classList.contains('fx-rv-mask'))) close();
    });
  }

  /* ======================= 清理 ======================= */
  function reset() {
    const l = document.getElementById('fx-layer');
    if (l) l.innerHTML = '';
    const rl = document.getElementById('fx-reveal-layer');
    if (rl) rl.innerHTML = '';
    clearTargetArrows();
    document.querySelectorAll('.fx-shake,.fx-turn-pop,.fx-target-glow').forEach(el => {
      el.classList.remove('fx-shake', 'fx-turn-pop', 'fx-target-glow');
    });
    document.querySelectorAll('.fx-wiggle').forEach(el => el.classList.remove('fx-wiggle'));
    const hand = $('#hand');
    if (hand) hand.classList.remove('fx-hand-bump');
    const s = stageEl();
    if (s) s.classList.remove('fx-stage-shake');
  }

  window.FX = {
    blame: fxBlame,
    reverse: fxReverse,
    skip: fxSkip,
    favor: fxFavor,
    swap: fxSwap,
    defuse: fxDefuse,
    bombBoom: fxBombBoom,
    putBack: fxPutBack,
    shuffle: fxShuffle,
    drawFly: fxDrawFly,
    giveCard: fxGiveCard,
    shake: shake,
    turnPop: turnPop,
    showTargetArrows: showTargetArrows,
    clearTargetArrows: clearTargetArrows,
    showPeek: showPeek,
    showPredict: showPredict,
    reset: reset,
  };
})();
