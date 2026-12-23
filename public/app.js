(() => {
  'use strict';

  const $ = sel => document.querySelector(sel);

  const CARD_META = {
    bomb:    { name: '炸弹',   img: 'cards/bomb.png',       color: '#d85a30' },
    defuse:  { name: '拆除',   img: 'cards/defbomb.png',    color: '#12a887' },
    skip:    { name: '跳过',   img: 'cards/skip.png',       color: '#1d76d8' },
    blame1:  { name: '甩锅×1', img: 'cards/flge.png',       color: '#f06a1f' },
    blame2:  { name: '甩锅×2', img: 'cards/doubleflge.png', color: '#f06a1f' },
    reverse: { name: '转向',   img: 'cards/reverse.png',    color: '#7b5ce6' },
    peek:    { name: '透视',   img: 'cards/persp.png',      color: '#12a887' },
    predict: { name: '预言',   img: 'cards/prediction.png', color: '#9a4fd6' },
    shuffle: { name: '洗牌',   img: 'cards/shuffle.png',    color: '#12a887' },
    bottom:  { name: '抽底',   img: 'cards/bottomcard.png', color: '#12a887' },
    swap:    { name: '交换',   img: 'cards/exchange.png',   color: '#12a887' },
    favor:   { name: '索要',   img: 'cards/demand.png',     color: '#f06a1f' },
  };
  const CARD_SFX = {
    skip: 'skip', reverse: 'reverse', peek: 'perspect', predict: 'prediction',
    shuffle: 'shuffle', bottom: 'take_card', blame1: 'be_transfer', blame2: 'be_transfer',
    swap: 'be_transfer', favor: 'be_transfer', defuse: 'defbomb', bomb: 'bomb',
  };
  const TARGET_CARDS = ['blame1', 'blame2', 'swap', 'favor'];
  const NAME_TO_ID = {};
  Object.keys(CARD_META).forEach(id => { NAME_TO_ID[CARD_META[id].name] = id; });
  const QUICK_CHATS = ['哈哈哈哈', '快抽快抽！', '别甩我 😱', '太绝了', 'GG～', '来一局？'];
  const DEFAULT_AVATAR = 'assets/avatar-cat.png';
  const cardMeta = id => CARD_META[id] || { name: id, img: 'cards/back_no_shadow.png', color: '#888' };
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let lastReverseSfxAt = 0;     // 最近一次播放「转向」音效的时间，避免反转箭头时重复播

  // ===== 音效引擎 =====
  // 微信/iOS 内置浏览器会阻止异步回调里的 audio.play()，必须在用户手势的同步调用栈里
  // 反复尝试播放，直到真正成功；因此这里不设 once，失败后保留监听等下一次点击。
  const Sound = {
    enabled: localStorage.getItem('bc_sound') !== '0',
    bgmOn: localStorage.getItem('bc_bgm') !== '0',
    bgm: null,
    bgmSrc: '',
    unlocked: false,
    listenersBound: false,
    _onGesture: null,
    shouldPlayBgm() {
      return this.enabled && this.bgmOn && !!this.bgmSrc;
    },
    init() {
      this._onGesture = () => this.unlock();
      this.bgm = $('#bgm-audio');
      this.bgm.loop = true;
      this.bgm.volume = 0.5;
      this.bgm.preload = 'auto';
      this.bindUnlock();
      // 微信内置浏览器：JSBridge 就绪时尝试启动（仍可能因自动播放策略被拒，靠手势兜底）
      document.addEventListener('WeixinJSBridgeReady', () => this.unlock(), false);
      if (window.WeixinJSBridge) this.unlock();
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.shouldPlayBgm() && this.bgm.paused) this.tryPlayBgm();
      });
      this.syncButtons();
    },
    bindUnlock() {
      if (this.listenersBound) return;
      this.listenersBound = true;
      ['touchstart', 'touchend', 'pointerdown', 'mousedown', 'click', 'keydown'].forEach(ev => {
        document.addEventListener(ev, this._onGesture, { passive: true });
      });
    },
    unbindUnlock() {
      if (!this.listenersBound) return;
      this.listenersBound = false;
      ['touchstart', 'touchend', 'pointerdown', 'mousedown', 'click', 'keydown'].forEach(ev => {
        document.removeEventListener(ev, this._onGesture);
      });
    },
    unlock() {
      if (!this.shouldPlayBgm()) return;
      // 已经确认在播放就不用重复触发
      if (this.unlocked && !this.bgm.paused) return;
      this.tryPlayBgm();
    },
    tryPlayBgm() {
      const el = this.bgm;
      if (!el || !this.bgmSrc) return;
      const want = new URL(this.bgmSrc, location.href).href;
      // 只改 src，不主动 load()：iOS/微信里 load() 后再 play() 容易因媒体未就绪被拒
      if (el.src !== want) el.src = this.bgmSrc;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          this.unlocked = true;
          this.unbindUnlock();
          this.syncButtons();
        }).catch(() => {
          // 被浏览器拒绝：可能不在手势栈内，重新绑定监听等待下一次交互
          this.bindUnlock();
          this.syncButtons();
        });
      } else {
        this.unlocked = true;
        this.unbindUnlock();
        this.syncButtons();
      }
    },
    playBgm(src) {
      this.bgmSrc = src;
      if (!this.shouldPlayBgm()) return;
      if (this.unlocked && !this.bgm.paused && this.bgm.src.endsWith(src)) return;
      this.tryPlayBgm();
    },
    stopBgm() { if (this.bgm) this.bgm.pause(); this.syncButtons(); },
    sfx(name, volume = 0.85, delay = 0) {
      if (!this.enabled) return;
      const play = () => {
        const a = new Audio('audio/' + name + '.mp3');
        a.setAttribute('playsinline', '');
        a.volume = volume;
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      };
      if (delay > 0) setTimeout(play, delay * 1000);
      else play();
    },
    voice(gender, beUsed = false, delay = 0.25) {
      const prefix = (gender === 'female' ? 'female' : 'male') + (beUsed ? '_be_use_' : '_use_');
      const i = Math.floor(Math.random() * 3);
      this.sfx(prefix + i, 0.75, delay);
    },
    playEvent(sounds, gender) {
      if (sounds.indexOf('reverse') >= 0) lastReverseSfxAt = Date.now();
      // 「摸到炸弹」先用 get_bomb 长音做揭示，拆解/爆炸/出局音效随后错开播放
      const reveal = sounds.indexOf('get_bomb') >= 0;
      for (const name of sounds) {
        if (name === 'get_bomb') { this.sfx('get_bomb', 1.0, 0); continue; }
        let d = 0;
        if (reveal) {
          if (name === 'defbomb') d = 0.9;
          else if (name === 'bomb') d = 1.4;
          else if (name === 'fail') d = 2.2;
        }
        this.sfx(name, name === 'bomb' ? 1.0 : 0.85, d);
        if (name === 'defbomb') this.sfx('debomb', 0.7, d + 0.12);
      }
      // 角色语音：甩锅/索要时播放「被使用」，其余播放「使用」；揭示/爆炸/胜负不播语音
      const main = sounds[0];
      if (main && main !== 'gameover' && main !== 'bomb' && main !== 'get_bomb' && main !== 'fail') {
        this.voice(gender, main === 'be_transfer', 0.2);
      }
    },
    toggleSound() {
      this.enabled = !this.enabled;
      localStorage.setItem('bc_sound', this.enabled ? '1' : '0');
      if (!this.enabled) this.stopBgm();
      else if (this.bgmSrc) this.playBgm(this.bgmSrc);
      this.syncButtons();
      if (this.enabled) this.sfx('button');
    },
    toggleBgm() {
      // 开关本来就开着但还没解锁成功时，点它直接解锁播放，而不是关掉
      if (this.bgmOn && this.enabled && !this.unlocked) {
        this.tryPlayBgm();
        return;
      }
      this.bgmOn = !this.bgmOn;
      localStorage.setItem('bc_bgm', this.bgmOn ? '1' : '0');
      if (this.bgmOn) this.playBgm(this.bgmSrc || 'bg.mp3');
      else this.stopBgm();
      this.syncButtons();
    },
    syncButtons() {
      const playing = this.unlocked && this.bgm && !this.bgm.paused;
      $('#btn-sound').textContent = this.enabled ? '🔊' : '🔇';
      $('#btn-sound-game').textContent = this.enabled ? '🔊' : '🔇';
      const bgmBtn = $('#btn-bgm-game');
      if (bgmBtn) bgmBtn.textContent = this.bgmOn && this.enabled && playing ? '🎵' : '🔇';
      const pill = $('#bgm-toggle');
      pill.textContent = !this.bgmOn ? '🔇 BGM'
        : !this.enabled ? '🔇 BGM'
        : playing ? '🎵 BGM'
        : '🎵 点我开音乐';
      pill.classList.toggle('on', this.bgmOn && this.enabled);
    },
  };

  let ws = null;
  let self = null;
  let roomState = null;
  let gameState = null;
  let afterOpen = null;
  let toastTimer = null;
  let profile = {
    nickname: localStorage.getItem('bc_nick') || '',
    avatar: localStorage.getItem('bc_avatar') || '',
    gender: localStorage.getItem('bc_gender') || 'male',
  };

  // ===== 基础 UI =====
  let currentView = 'home';
  function showView(name) {
    const changed = currentView !== name;
    ['home', 'lobby', 'game'].forEach(v => { $('#view-' + v).hidden = v !== name; });
    document.body.classList.toggle('in-game', name === 'game');
    if (changed && name !== 'game' && window.FX) window.FX.reset();
    currentView = name;
    if (name === 'game') Sound.playBgm('bgm.mp3');
    else Sound.playBgm('bg.mp3');
  }
  function toast(text, isErr) {
    const t = $('#toast');
    t.textContent = text;
    t.className = 'show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = ''; }, 2600);
  }
  function openModal(title, body) {
    if (window.FX) window.FX.clearTargetArrows();
    $('#modal').classList.remove('target-mode');
    $('#modal-title').textContent = title;
    const mb = $('#modal-body');
    mb.innerHTML = '';
    mb.appendChild(body);
    $('#modal').hidden = false;
  }
  function closeModal() {
    $('#modal').hidden = true;
    $('#modal').classList.remove('target-mode');
    pendingModalOpen = false;
    if (window.FX) window.FX.clearTargetArrows();
  }

  function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
  function getNick() {
    const n = ($('#nickname').value || '').trim().slice(0, 20);
    return n || ('玩家' + Math.floor(Math.random() * 90 + 10));
  }

  function applyProfileToForm() {
    $('#nickname').value = profile.nickname;
    $('#avatar-preview').src = profile.avatar || DEFAULT_AVATAR;
    document.querySelectorAll('.gender-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.gender === profile.gender);
    });
  }
  function saveProfile() {
    profile.nickname = $('#nickname').value.trim().slice(0, 20);
    localStorage.setItem('bc_nick', profile.nickname);
    localStorage.setItem('bc_avatar', profile.avatar || '');
    localStorage.setItem('bc_gender', profile.gender);
  }

  // 头像压缩
  function handleAvatarFile(file) {
    if (!file || !file.type.startsWith('image/')) { toast('请选择图片文件', true); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        const min = Math.min(img.width, img.height);
        const sx = (img.width - min) / 2, sy = (img.height - min) / 2;
        ctx.drawImage(img, sx, sy, min, min, 0, 0, size, size);
        const data = canvas.toDataURL('image/jpeg', 0.78);
        if (data.length > 190 * 1024) { toast('图片太大，请换一张', true); return; }
        profile.avatar = data;
        $('#avatar-preview').src = data;
        saveProfile();
        Sound.sfx('Prefab_FlipCard_fresh_card');
        if (self) send({ type: 'update_avatar', avatar: profile.avatar, gender: profile.gender });
        toast('头像已设置 ✓');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  // ===== 网络 =====
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(proto + location.host);
    ws.onopen = () => { if (afterOpen) { const f = afterOpen; afterOpen = null; f(); } };
    ws.onmessage = e => { try { onMessage(JSON.parse(e.data)); } catch (err) { /* ignore */ } };
    ws.onclose = () => { toast('连接已断开，正在重连…', true); setTimeout(connect, 1500); };
    ws.onerror = () => {};
  }

  function onMessage(msg) {
    switch (msg.type) {
      case 'joined':
        self = { code: msg.code, playerId: msg.playerId, secret: msg.secret, isHost: msg.isHost };
        localStorage.setItem('chaidanmao_session', JSON.stringify({ roomCode: msg.code, playerId: msg.playerId, secret: msg.secret }));
        break;
      case 'room_state':
        roomState = msg; gameState = null;
        renderLobby(msg);
        renderChat(msg.chat || []);
        showView('lobby');
        break;
      case 'chat_history':
        renderChat(msg.messages || []);
        break;
      case 'chat':
        pushChat(msg.message);
        Sound.sfx('Prefab_FlipCard_open_other', 0.5);
        break;
      case 'game_state':
        gameState = msg.state;
        renderGame(msg.state);
        showView('game');
        break;
      case 'sfx':
        Sound.playEvent(msg.sounds, msg.actorGender);
        break;
      case 'reveal':
        showReveal(msg);
        break;
      case 'error':
        if (msg.message.includes('身份校验') || msg.message.includes('房间不存在')) {
          localStorage.removeItem('chaidanmao_session');
          self = null;
          showView('home');
        }
        toast(msg.message, true);
        break;
    }
  }

  // ===== 聊天 =====
  let chatMessages = [];
  function renderChat(messages) {
    chatMessages = messages.slice();
    ['lobby-chat', 'game-chat'].forEach(id => renderChatBox($('#' + id)));
  }
  function pushChat(message) {
    if (!message) return;
    const dup = chatMessages.some(m => m.time === message.time && m.text === message.text && m.senderId === message.senderId);
    if (dup) return;
    chatMessages.push(message);
    if (chatMessages.length > 60) chatMessages.shift();
    ['lobby-chat', 'game-chat'].forEach(id => renderChatBox($('#' + id)));
  }
  function renderChatBox(box) {
    if (!box) return;
    box.innerHTML = '';
    for (const m of chatMessages) {
      const row = document.createElement('div');
      row.className = 'chat-item' + (m.system ? ' system' : '');
      if (m.system) {
        row.innerHTML = '<div class="c-text">' + escapeHtml(m.text) + '</div>';
      } else {
        const av = m.avatar || DEFAULT_AVATAR;
        row.innerHTML =
          '<img class="c-avatar" src="' + av + '" alt="" />' +
          '<div class="c-body"><div class="c-name">' + escapeHtml(m.name) + '</div>' +
          '<div class="c-text">' + escapeHtml(m.text) + '</div></div>';
      }
      box.appendChild(row);
    }
    box.scrollTop = box.scrollHeight;
  }
  function sendChat(input) {
    const text = input.value.trim();
    if (!text) return;
    send({ type: 'chat', text });
    input.value = '';
    Sound.sfx('button', 0.5);
  }
  function initQuickChats() {
    ['lobby-quick', 'game-quick'].forEach(id => {
      const box = $('#' + id);
      QUICK_CHATS.forEach(q => {
        const b = document.createElement('button');
        b.className = 'quick-btn';
        b.textContent = q;
        b.onclick = () => { send({ type: 'chat', text: q }); Sound.sfx('button', 0.5); };
        box.appendChild(b);
      });
    });
  }

  // ===== 渲染 =====
  function renderLobby(room) {
    $('#lobby-code').textContent = room.code;
    const ul = $('#lobby-players');
    ul.innerHTML = '';
    for (const p of room.players) {
      const li = document.createElement('li');
      li.innerHTML =
        '<img class="p-avatar" src="' + (p.avatar || DEFAULT_AVATAR) + '" alt="" />' +
        '<span class="p-name">' + escapeHtml(p.name) + '</span>' +
        '<span class="host-badge">' + (p.isHost ? '房主' : '') + '</span>';
      ul.appendChild(li);
    }
    $('#btn-start').hidden = !(self && self.isHost);
    $('#btn-start').disabled = room.players.length < 2;
  }

  let selectedIdx = new Set();   // 预选的手牌下标
  let turnTimer = null;
  let turnTimerKey = '';
  let demoMode = false;          // ?demo=1 静态预览模式（本地模拟出牌，不依赖联机）
  // 出牌动画状态：记录上一帧的出牌/归属/回合，用于识别变化并驱动动画
  let animShownLastPlayed;       // undefined = 还没渲染过
  let animShownOwner = null;     // 出牌区那张牌是谁打的
  let animShownLogTail;          // 上次渲染时的最后一条日志
  let animShownTurnId = null;
  let animToken = 0;
  let pendingFly = null;         // 自己确认出牌时记录手牌落点 { cards:[{cardId,rect}], at }
  let bannerTimer = null;
  let deckSweepTimer = null;
  let ringShownDir = null;       // 上次渲染时的出牌方向（用于识别箭头反转）
  let ringShownPhase = null;
  let fxHoldUntil = 0;           // 炸弹拆除/爆炸动画播放期间，延后挂起弹层与结算弹层
  let pendingTimer = null;
  let pendingModalOpen = false;
  let resultHoldTimer = null;
  let suppressTurnFx = false;    // 演示模式回到自己回合时，不再弹「轮到你了」/金圈

  // ---- 出牌动画辅助 ----
  function rectInStage(el) {
    const stage = $('#game-stage');
    if (!stage || !el) return null;
    const s = stage.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height };
  }
  // 找到某玩家的头像元素（自己用左下头像，对手用弧形席位）
  function avatarElOf(playerId, state) {
    if (!playerId) return null;
    if (playerId === state.you.id) return $('#me-avatar');
    const li = document.querySelector('.arc-player[data-id="' + playerId + '"]');
    return li ? li.querySelector('.seat-avatar') : null;
  }
  // 从新增日志里找最近一次出牌的人
  function findPlayActor(lines, players) {
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = /^(.+?) (?:打出「|洗了牌堆|向 .+ 索要一张牌|与 .+ 交换了手牌)/.exec(lines[i]);
      if (m) {
        const p = (players || []).find(x => x.name === m[1]);
        if (p) return p.id;
      }
    }
    return null;
  }

  // ---- 仿 App 牌效果动画：日志 → 事件 → FX ----
  function splitActorLine(line, players) {
    let best = null;
    for (const p of players) {
      const pre = p.name + ' ';
      if (line.startsWith(pre)) {
        if (!best || p.name.length > best.p.name.length) best = { p, rest: line.slice(pre.length) };
      }
    }
    return best;
  }
  function nextAliveAfter(state, actorId, direction) {
    const n = state.players.length;
    let i = state.players.findIndex(p => p.id === actorId);
    if (i < 0) return null;
    for (let s = 0; s < n; s++) {
      i = (i + direction + n) % n;
      if (state.players[i].alive) return state.players[i];
    }
    return null;
  }
  function cardImgByName(name) {
    const id = NAME_TO_ID[name];
    return id ? CARD_META[id].img : 'cards/back.png';
  }
  // 把新增日志行解析成效果事件（与真实对局/演示模式共用）
  function parseFxEvents(lines, state) {
    const out = [];
    if (!lines || !lines.length) return out;
    const players = state.players || [];
    const findP = name => players.find(p => p.name === name) || null;
    for (const line of lines) {
      const sa = splitActorLine(line, players);
      if (!sa) continue;
      const p = sa.p, rest = sa.rest;

      if (rest.startsWith('打出「')) {
        const m = /^打出「(.+?)」/.exec(rest);
        const cardName = m ? m[1] : '';
        const id = NAME_TO_ID[cardName] || null;
        if (id === 'blame1' || id === 'blame2') {
          const tm = /甩锅给 (.+?)（(\d+) 张）/.exec(rest);
          let target = null;
          if (tm) target = tm[1] === '自己' ? p : findP(tm[1]);
          if (!target) target = players.find(x => x.id === state.turnId) || p;
          out.push({
            type: 'blame', actorId: p.id, targetId: target.id,
            count: tm ? parseInt(tm[2], 10) : (id === 'blame2' ? 2 : 1),
          });
        } else if (id === 'reverse') {
          out.push({ type: 'reverse', actorId: p.id });
        } else if (id === 'skip') {
          out.push({ type: 'skip', actorId: p.id });
        }
        // 透视/预言由 reveal 面板呈现；抽底由随后的「摸到」飞牌呈现
        continue;
      }
      if (rest.startsWith('与 ')) {
        const m = /^与 (.+?) 交换了手牌。/.exec(rest);
        const t = m ? findP(m[1]) : null;
        if (t) out.push({ type: 'swap', actorId: p.id, targetId: t.id });
        continue;
      }
      if (rest.startsWith('向 ')) {
        const m = /^向 (.+?) 索要一张牌。/.exec(rest);
        const t = m ? findP(m[1]) : null;
        if (t) out.push({ type: 'favor', actorId: p.id, targetId: t.id });
        continue;
      }
      if (rest.startsWith('交给 ')) {
        const m = /^交给 (.+?) 一张「(.+?)」。/.exec(rest);
        const t = m ? findP(m[1]) : null;
        if (t) out.push({ type: 'give', actorId: p.id, targetId: t.id, cardName: m[2] });
        continue;
      }
      if (rest.startsWith('洗了牌堆')) {
        out.push({ type: 'shuffle', actorId: p.id });
        continue;
      }
      if (rest.startsWith('摸到炸弹，用「拆除」化解')) {
        out.push({ type: 'defuse', actorId: p.id });
        continue;
      }
      if (rest.startsWith('摸到炸弹且无「拆除」')) {
        out.push({ type: 'bombDeath', actorId: p.id });
        continue;
      }
      if (rest.startsWith('把炸弹秘密放回了牌堆')) {
        out.push({ type: 'putBack', actorId: p.id });
        continue;
      }
      if (rest.startsWith('摸到「')) {
        const m = /^摸到「(.+?)」。/.exec(rest);
        if (m) out.push({ type: 'draw', actorId: p.id, cardName: m[1] });
        continue;
      }
    }
    return out;
  }
  function runFxEvents(events, state, baseDelay) {
    if (!events.length || !window.FX) return;
    const FX = window.FX;
    const av = id => avatarElOf(id, state);
    const meId = state.you.id;
    const base = baseDelay || 160;
    for (const ev of events) {
      switch (ev.type) {
        case 'blame':
          setTimeout(() => FX.blame({ fromEl: av(ev.actorId), toEl: av(ev.targetId), count: ev.count }), base);
          break;
        case 'reverse':
          setTimeout(() => FX.reverse({ dir: state.direction === -1 ? -1 : 1 }), base);
          break;
        case 'skip':
          setTimeout(() => FX.skip({ skippedEl: av(ev.actorId) }), base);
          break;
        case 'favor':
          // 被索要方先看到猫爪抽牌动画，再弹出交牌选择
          fxHoldUntil = Math.max(fxHoldUntil, Date.now() + base + 920);
          setTimeout(() => FX.favor({ fromEl: av(ev.actorId), toEl: av(ev.targetId) }), base);
          break;
        case 'swap':
          setTimeout(() => FX.swap({ aEl: av(ev.actorId), bEl: av(ev.targetId) }), base);
          break;
        case 'shuffle':
          setTimeout(() => FX.shuffle(), base);
          break;
        case 'defuse':
          fxHoldUntil = Math.max(fxHoldUntil, Date.now() + base + 1000);
          setTimeout(() => FX.defuse({ playerEl: av(ev.actorId) }), base);
          break;
        case 'bombDeath':
          fxHoldUntil = Math.max(fxHoldUntil, Date.now() + base + 1580);
          setTimeout(() => FX.bombBoom({ playerEl: av(ev.actorId) }), base);
          break;
        case 'putBack':
          setTimeout(() => FX.putBack({ fromEl: av(ev.actorId) }), base);
          break;
        case 'draw': {
          const self = ev.actorId === meId;
          setTimeout(() => FX.drawFly({
            img: cardImgByName(ev.cardName),
            toEl: self ? $('#hand') : av(ev.actorId),
            self,
          }), 160);
          break;
        }
        case 'give': {
          const toEl = av(ev.targetId);
          setTimeout(() => FX.giveCard({
            fromEl: av(ev.actorId), toEl, img: cardImgByName(ev.cardName),
          }), base + 60);
          break;
        }
      }
    }
  }
  // 生成一张飞行的卡牌并做弧线缩放动画
  function spawnFly(imgSrc, from, to, opts) {
    opts = opts || {};
    const layer = $('#fly-layer');
    if (!layer || !from || !to) return null;
    // MotionStreak 拖尾：在主体后面生成几张半透明残影，沿同一轨迹稍晚到达
    if (opts.trail && !opts._ghost) {
      for (let i = opts.trail; i >= 1; i--) {
        spawnFly(imgSrc, from, to, Object.assign({}, opts, {
          _ghost: true,
          trail: 0,
          cls: 'fly-ghost',
          delay: (opts.delay || 0) + i * 26,
          onDone: null,
          fadeOut: true,
        }));
      }
    }
    const isGhost = !!opts._ghost;
    const peak = isGhost ? (opts.ghostOpacity || 0.26) : 1;
    const el = document.createElement('div');
    el.className = 'fly-card' + (opts.cls ? ' ' + opts.cls : '') + (isGhost ? ' fly-ghost' : '');
    el.style.width = from.w + 'px';
    el.style.height = from.h + 'px';
    el.innerHTML = '<img src="' + imgSrc + '" alt="" />';
    layer.appendChild(el);

    const sx = to.w / from.w, sy = to.h / from.h;
    const dx = (to.x + to.w / 2) - (from.x + from.w / 2);
    const dy = (to.y + to.h / 2) - (from.y + from.h / 2);
    const arc = opts.arc || 0;
    const rot0 = opts.rot0 == null ? -12 : opts.rot0;
    const rot1 = opts.rot1 == null ? 0 : opts.rot1;
    const midScale = ((1 + sx) / 2) * 1.04;

    const kf = [
      { transform: 'translate(' + from.x + 'px,' + from.y + 'px) scale(1) rotate(' + rot0 + 'deg)', opacity: isGhost ? peak * 0.7 : peak, offset: 0 },
      { transform: 'translate(' + (from.x + dx * 0.55).toFixed(1) + 'px,' + (from.y + dy * 0.55 - arc).toFixed(1) + 'px) scale(' + midScale.toFixed(3) + ') rotate(' + ((rot0 + rot1) / 2) + 'deg)', opacity: peak, offset: 0.55 },
      { transform: 'translate(' + (from.x + dx).toFixed(1) + 'px,' + (from.y + dy).toFixed(1) + 'px) scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ') rotate(' + rot1 + 'deg)', opacity: opts.fadeOut ? 0 : peak, offset: 1 },
    ];
    const anim = el.animate(kf, {
      duration: opts.duration || 330,
      delay: opts.delay || 0,
      easing: opts.easing || 'cubic-bezier(.22,.85,.3,1)',
      fill: 'both',
    });
    const done = () => { try { el.remove(); } catch (e) {} if (!isGhost && opts.onDone) opts.onDone(); };
    anim.onfinish = done;
    anim.oncancel = () => { try { el.remove(); } catch (e) {} };
    return el;
  }
  // 播放一次出牌动画：新牌飞向出牌区、旧牌变猫背飞回出牌者头像、落定弹跳
  function animatePlay(state, info) {
    const playedEl = $('#played-card');
    const zone = $('#play-zone');
    if (!playedEl || !zone) return;
    const target = rectInStage(playedEl);
    if (!target) { playedEl.classList.remove('incoming'); return; }
    const token = ++animToken;

    // 旧牌：翻成橙色猫背，缩小飞回打出它的人的头像
    if (info.prevPlayed && info.prevOwner) {
      const av = rectInStage(avatarElOf(info.prevOwner, state));
      if (av) {
        const backTo = { x: av.x + av.w / 2 - 27, y: av.y + av.h / 2 - 37, w: 54, h: 74 };
        spawnFly('cards/back.png', { x: target.x, y: target.y, w: target.w, h: target.h }, backTo, {
          delay: 30, duration: 330, arc: 24, rot0: 0, rot1: 18, fadeOut: true,
          easing: 'cubic-bezier(.4,0,.65,.65)',
        });
      }
    }

    // 新牌：隐藏原生牌，用飞行牌从起点飞到出牌区
    playedEl.classList.add('incoming');
    if (info.from) {
      spawnFly(cardMeta(state.lastPlayed).img, info.from, target, {
        duration: info.isMe ? 360 : 310,
        arc: info.isMe ? 48 : 34,
        rot0: info.isMe ? -16 : -10,
        rot1: 0,
        cls: 'play-fly',
        trail: info.isMe ? 3 : 2,
        onDone() {
          if (token !== animToken) return;
          playedEl.classList.remove('incoming');
          playedEl.classList.remove('landed');
          zone.classList.remove('landed');
          void playedEl.offsetWidth;
          playedEl.classList.add('landed');
          zone.classList.add('landed');
          setTimeout(() => {
            if (token !== animToken) return;
            playedEl.classList.remove('landed');
            zone.classList.remove('landed');
          }, 540);
        },
      });
    } else {
      playedEl.classList.remove('incoming');
    }
  }
  // 环绕左右两堆牌的白色箭头环：亮起并加速扫过一圈（与视频一致）
  function sweepDeckRing() {
    const ring = $('#deck-arrows');
    if (!ring) return;
    ring.classList.remove('sweep');
    void ring.offsetWidth;
    ring.classList.add('sweep');
    clearTimeout(deckSweepTimer);
    deckSweepTimer = setTimeout(() => ring.classList.remove('sweep'), 1040);
  }
  // 回合切换：头像金圈脉冲；轮到自己弹出“轮到你了”
  function pulseTurn(state) {
    if (suppressTurnFx) return;
    const el = avatarElOf(state.turnId, state);
    if (el) {
      el.classList.remove('turn-pulse');
      void el.offsetWidth;
      el.classList.add('turn-pulse');
      setTimeout(() => el.classList.remove('turn-pulse'), 850);
    }
    if (state.turnId === state.you.id && state.phase === 'playing' && state.you.alive) {
      const b = $('#turn-banner');
      if (b) {
        b.classList.remove('show');
        void b.offsetWidth;
        b.classList.add('show');
        clearTimeout(bannerTimer);
        bannerTimer = setTimeout(() => b.classList.remove('show'), 1500);
      }
      sweepDeckRing();
    }
  }

  function renderGame(state) {
    const canAct = state.you.isTurn && state.you.alive && !state.blocked;
    if (!canAct) selectedIdx.clear();

    // ---- 先识别本帧的出牌 / 回合变化，DOM 更新后再触发动画 ----
    const logs = state.log || [];
    const logTail = logs.length ? logs[logs.length - 1] : '';
    const firstRender = animShownLastPlayed === undefined;
    const prevPlayed = animShownLastPlayed;
    const prevOwner = animShownOwner;
    const prevTurn = animShownTurnId;
    const isNewGame = !firstRender && prevPlayed && !state.lastPlayed;
    // 新增日志行（用于识别出牌事件，哪怕出的牌和桌面上的相同）
    let newLines = [];
    if (!firstRender && animShownLogTail !== undefined) {
      let idx = -1;
      for (let i = logs.length - 1; i >= 0; i--) {
        if (logs[i] === animShownLogTail) { idx = i; break; }
      }
      if (idx >= 0) newLines = logs.slice(idx + 1);
      else if (!animShownLogTail) newLines = logs; // 之前日志为空，全部视为新增
    }
    let playChanged = false, actorId = null;
    if (!firstRender && !isNewGame && state.lastPlayed) {
      const logActor = findPlayActor(newLines, state.players);
      if (state.lastPlayed !== prevPlayed || logActor) {
        playChanged = true;
        actorId = logActor || (pendingFly ? state.you.id : null);
      }
    }
    const fxEvents = parseFxEvents(newLines, state);

    // 弧形对手头像
    const ul = $('#opponents');
    ul.innerHTML = '';
    const others = state.players.filter(p => p.id !== state.you.id);
    const n = others.length;
    others.forEach((p, i) => {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const x = 16 + 68 * t;                    // 横向 16% ~ 84%
      const y = 22 + 8 * Math.pow(2 * t - 1, 2); // 两端略低、中间略高
      const li = document.createElement('li');
      li.className = 'arc-player' + (p.alive ? '' : ' dead') + (p.isTurn ? ' turn' : '');
      li.dataset.id = p.id;
      li.style.left = x + '%';
      li.style.top = y + '%';
      li.innerHTML =
        '<img class="seat-avatar" src="' + (p.avatar || DEFAULT_AVATAR) + '" alt="" />' +
        '<span class="seat-name">' + escapeHtml(p.name) + '</span>' +
        '<span class="seat-count">' + (p.alive ? p.handCount : '离开') + '</span>';
      ul.appendChild(li);
    });

    // 炸弹概率仪表：指针随概率在绿→黄→红弧上转动
    const pct = state.deckCount > 0 ? Math.round((state.bombCount || 0) / state.deckCount * 100) : 0;
    $('#bomb-pct').textContent = pct + '%';
    $('#bomb-needle').setAttribute('transform', 'rotate(' + (pct * 2.7).toFixed(1) + ' 50 50)');

    // 牌堆与出牌区
    $('#deck-left').textContent = '剩 ' + state.deckCount + ' 张';
    const playZone = $('#play-zone');
    const playedCard = $('#played-card');
    if (state.lastPlayed) {
      const meta = cardMeta(state.lastPlayed);
      playedCard.src = meta.img;
      playedCard.alt = meta.name;
      playedCard.hidden = false;
      playZone.querySelector('.play-zone-ph').hidden = true;
    } else {
      playedCard.hidden = true;
      playZone.querySelector('.play-zone-ph').hidden = false;
    }

    // 自己头像与倒计时环
    const av = state.you.avatar || profile.avatar || DEFAULT_AVATAR;
    $('#me-avatar').src = av;
    $('#me-name').textContent = state.you.name;
    $('#me-seat').classList.toggle('dead', !state.you.alive);
    startTurnTimer(state, canAct);

    // 底部淡淡的出牌顺序
    renderTurnOrder(state);

    // 手牌与操作按钮
    renderHand(state, canAct);
    $('#game-actions').hidden = !canAct;

    // ---- 出牌动画 ----
    if (playChanged) {
      const isMe = actorId === state.you.id;
      let from = null;
      if (isMe && pendingFly && Date.now() - pendingFly.at < 4000) {
        const hit = pendingFly.cards.find(c => c.cardId === state.lastPlayed && c.rect);
        if (hit) from = hit.rect;
      }
      if (!from) {
        const avRect = rectInStage(avatarElOf(actorId, state));
        if (avRect) from = { x: avRect.x + avRect.w / 2 - 30, y: avRect.y + avRect.h / 2 - 42, w: 60, h: 84 };
      }
      animatePlay(state, { prevPlayed, prevOwner, from, isMe });
      animShownOwner = actorId || null;
    } else if (!state.lastPlayed && animShownLastPlayed) {
      animShownOwner = null;
    } else if (firstRender && state.lastPlayed) {
      // 首帧就已有牌（如演示入口）：归属先记给当前回合玩家
      animShownOwner = findPlayActor(logs, state.players) || state.turnId || null;
    }
    animShownLastPlayed = state.lastPlayed || null;
    animShownLogTail = logTail;
    pendingFly = null;

    // ---- 仿 App 牌效果动画 ----
    if (fxEvents.length) runFxEvents(fxEvents, state, playChanged ? 310 : 160);

    // ---- 回合变化提示 ----
    if (firstRender || isNewGame) {
      if (state.phase === 'playing' && state.turnId === state.you.id) pulseTurn(state);
    } else if (state.phase === 'playing' && state.turnId !== prevTurn) {
      pulseTurn(state);
    }
    animShownTurnId = state.turnId;

    // 结算/挂起弹层：若此刻有炸弹拆除、爆炸动画在播，等演出结束再弹
    if (state.phase === 'ended') {
      const wait = fxHoldUntil - Date.now();
      if (wait > 0) {
        clearTimeout(resultHoldTimer);
        resultHoldTimer = setTimeout(() => {
          resultHoldTimer = null;
          if (gameState && gameState.phase === 'ended' && currentView === 'game') showResult(gameState);
        }, wait + 30);
      } else {
        clearTimeout(resultHoldTimer);
        resultHoldTimer = null;
        showResult(state);
      }
    } else {
      clearTimeout(resultHoldTimer);
      resultHoldTimer = null;
      $('#result-overlay').hidden = true;
    }

    if (state.pending) {
      if (!pendingModalOpen) {
        const wait = fxHoldUntil - Date.now();
        if (wait > 0) {
          clearTimeout(pendingTimer);
          pendingTimer = setTimeout(() => {
            pendingTimer = null;
            if (gameState && gameState.pending && !pendingModalOpen && currentView === 'game') {
              pendingModalOpen = true;
              showPending(gameState);
            }
          }, wait + 30);
        } else {
          pendingModalOpen = true;
          showPending(state);
        }
      }
    } else {
      clearTimeout(pendingTimer);
      pendingTimer = null;
      if (pendingModalOpen) closeModal();
    }
  }

  function renderTurnOrder(state) {
    const ring = $('#deck-arrows');
    const dir = state.direction === -1 ? -1 : 1;
    if (ring) {
      ring.classList.toggle('ccw', dir === -1);
      // 出牌方向反转（打出「转向」）：箭头反向旋转并响提示音
      if (ringShownDir !== null && ringShownPhase === 'playing' && state.phase === 'playing' && ringShownDir !== dir) {
        ring.classList.remove('sweep');
        sweepDeckRing();
        // 服务端刚广播过 reverse 音效则不重复播放（联机出牌时由 sfx 消息触发）
        if (Date.now() - lastReverseSfxAt > 600) {
          Sound.sfx('reverse', 0.9);
          if (demoMode) Sound.voice('female', false, 0.2);
        }
      }
    }
    ringShownDir = dir;
    ringShownPhase = state.phase || null;
    const box = $('#turn-order');
    box.innerHTML = '';
    const alive = state.players.filter(p => p.alive);
    const startIdx = alive.findIndex(p => p.id === state.turnId);
    if (startIdx < 0 || !alive.length) return;
    const seq = [];
    for (let k = 0; k < alive.length; k++) {
      const idx = (startIdx + k * state.direction + alive.length * 4) % alive.length;
      seq.push(alive[idx]);
    }
    seq.forEach((p, i) => {
      if (i > 0) {
        const a = document.createElement('span');
        a.className = 'to-arrow';
        a.textContent = state.direction === 1 ? '➜' : '⬅';
        box.appendChild(a);
      }
      const s = document.createElement('span');
      s.textContent = p.name;
      if (p.id === state.you.id) s.className = 'to-me';
      box.appendChild(s);
    });
  }

  // 有拆除牌时出牌时间 20 秒，没有拆除牌时 5 秒
  function startTurnTimer(state, canAct) {
    const key = state.turnId + '|' + state.draws + '|' + state.deckCount + '|' + state.you.hand.length + '|' + canAct;
    const ring = $('#timer-ring');
    const seconds = state.you.hand.includes('defuse') ? 20 : 5;
    const CIRC = 283;
    if (!canAct) {
      clearInterval(turnTimer); turnTimer = null; turnTimerKey = '';
      ring.style.strokeDashoffset = CIRC;
      return;
    }
    if (key === turnTimerKey) return;
    clearInterval(turnTimer);
    turnTimerKey = key;
    const start = Date.now();
    const total = seconds * 1000;
    const tick = () => {
      const left = Math.max(0, 1 - (Date.now() - start) / total);
      ring.style.strokeDashoffset = (CIRC * (1 - left)).toFixed(1);
      if (left <= 0) clearInterval(turnTimer);
    };
    tick();
    turnTimer = setInterval(tick, 100);
  }

  function renderHand(state, canAct) {
    const hand = $('#hand');
    const empty = $('#hand-empty');
    // 记录旧手牌位置，重建后让剩余手牌平滑滑到新位置（出牌后补位）
    const prevRects = new Map();
    Array.from(hand.children).forEach(el => {
      if (el.dataset.cardKey) prevRects.set(el.dataset.cardKey, el.getBoundingClientRect());
    });
    hand.innerHTML = '';
    const cards = state.you.hand;
    // 预选模式：有选中牌时展开间距
    hand.classList.toggle('select-mode', selectedIdx.size > 0);
    empty.hidden = cards.length > 0;
    const occ = {};
    cards.forEach((cardId, idx) => {
      const meta = cardMeta(cardId);
      const el = document.createElement('div');
      el.className = 'card';
      el.title = meta.name;
      el.innerHTML = '<img src="' + meta.img + '" alt="' + meta.name + '" />';
      const k = occ[cardId] = (occ[cardId] || 0);
      occ[cardId]++;
      el.dataset.cardKey = cardId + '#' + k;
      const playable = canAct && cardId !== 'defuse' && cardId !== 'bomb';
      if (playable) el.onclick = () => onCardClick(idx, cardId, state, el);
      else el.classList.add('disabled');
      if (selectedIdx.has(idx)) el.classList.add('selected');
      el.style.zIndex = String(2 + idx);
      hand.appendChild(el);
    });
    // 剩余手牌补位滑动
    if (prevRects.size) {
      Array.from(hand.children).forEach(el => {
        const old = prevRects.get(el.dataset.cardKey);
        if (!old) return;
        const now = el.getBoundingClientRect();
        const dx = old.left - now.left, dy = old.top - now.top;
        if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
        if (el.classList.contains('selected')) return;
        el.animate(
          [{ transform: 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)' }, { transform: 'translate(0px, 0px)' }],
          { duration: 240, easing: 'cubic-bezier(.25,.8,.35,1)' }
        );
      });
    }
    const playBtn = $('#btn-play');
    const ready = canAct && selectedIdx.size > 0;
    playBtn.disabled = !ready;
    playBtn.classList.toggle('ready', ready);
    playBtn.textContent = '出牌';
    $('#btn-draw').disabled = !canAct;
  }

  function showResult(state) {
    $('#result-overlay').hidden = false;
    $('#result-title').textContent = state.isTie ? '平局！' : (state.winnerName + ' 获胜 🎉');
    $('#result-sub').textContent = state.isTie ? '牌堆抽空，未分胜负' : '恭喜活到最后！';
    $('#btn-rematch').hidden = !(self && self.isHost);
    $('#btn-back-lobby').hidden = !(self && self.isHost);
  }

  // ===== 出牌交互（一次只选一张牌 → 出牌）=====
  function onCardClick(idx, cardId, state, el) {
    Sound.sfx('button', 0.6);
    const hand = $('#hand');
    // 一次只能选一张手牌：点新牌时自动取消之前的选中
    if (selectedIdx.has(idx)) {
      selectedIdx.clear();
      if (el) el.classList.remove('selected', 'pop');
    } else {
      selectedIdx.clear();
      Array.from(hand.children).forEach(c => c.classList.remove('selected', 'pop'));
      selectedIdx.add(idx);
      if (el) {
        el.classList.remove('pop');
        void el.offsetWidth;
        el.classList.add('selected', 'pop');
        setTimeout(() => { if (!el.classList.contains('selected')) el.classList.remove('pop'); }, 320);
      }
    }
    hand.classList.toggle('select-mode', selectedIdx.size > 0);
    const canAct = state.you.isTurn && state.you.alive && !state.blocked;
    const playBtn = $('#btn-play');
    const ready = canAct && selectedIdx.size > 0;
    playBtn.disabled = !ready;
    playBtn.classList.toggle('ready', ready);
    playBtn.textContent = '出牌';
  }

  function confirmPlay(state) {
    const chosen = [...selectedIdx].sort((a, b) => a - b).map(i => state.you.hand[i]);
    if (!chosen.length) return;
    // 记录所选卡牌在舞台里的位置，作为出牌飞行起点
    const handEls = $('#hand').children;
    const flyCards = [];
    [...selectedIdx].sort((a, b) => a - b).forEach(i => {
      const cardId = state.you.hand[i];
      const el = handEls[i];
      const rect = el ? rectInStage(el) : null;
      if (rect) flyCards.push({ cardId, rect });
    });
    const targets = {};
    const needTarget = chosen.filter(c => TARGET_CARDS.includes(c));
    let step = 0;
    const next = () => {
      if (step >= needTarget.length) {
        selectedIdx.clear();
        pendingFly = flyCards.length ? { cards: flyCards, at: Date.now() } : null;
        if (pendingFly) setTimeout(() => { if (pendingFly && Date.now() - pendingFly.at >= 3900) pendingFly = null; }, 4200);
        if (demoMode) { demoPlayCards(chosen, state, targets); return; }
        send({ type: 'play_cards', cardIds: chosen, targets });
        return;
      }
      const cardId = needTarget[step++];
      openTargetModal(cardId, state, targetId => { targets[cardId] = targetId; next(); });
    };
    next();
  }

  function openTargetModal(cardId, state, onPick) {
    const meta = cardMeta(cardId);
    const body = document.createElement('div');
    body.className = 'choice-list';
    // 甩锅可以甩给自己；交换/索要仍需选择其他玩家
    const canSelf = cardId === 'blame1' || cardId === 'blame2';
    const targets = state.players.filter(p => p.alive && (p.id !== state.you.id || canSelf));
    if (!targets.length) {
      const p = document.createElement('p'); p.textContent = '没有可选目标'; body.appendChild(p);
    }
    for (const t of targets) {
      const b = document.createElement('button');
      b.className = 'choice';
      b.innerHTML = '<img class="p-avatar" style="display:inline-block;vertical-align:middle;width:28px;height:28px;margin-right:8px;" src="' + (t.avatar || DEFAULT_AVATAR) + '" alt="" />' + escapeHtml(t.name);
      b.onclick = () => { closeModal(); onPick(t.id); };
      body.appendChild(b);
    }
    openModal('选择「' + meta.name + '」的目标', body);
    $('#modal').classList.add('target-mode');
    if (window.FX) window.FX.showTargetArrows(targets.map(t => avatarElOf(t.id, state)));
  }

  // ===== 挂起提示 =====
  function showPending(state) {
    const pending = state.pending;
    if (pending.type === 'place_bomb') openPlaceBombModal(state);
    else if (pending.type === 'give_card') openGiveCardModal(state);
  }

  function openPlaceBombModal(state) {
    const body = document.createElement('div');
    body.className = 'choice-list';
    const mk = (label, pos) => {
      const b = document.createElement('button');
      b.className = 'choice'; b.textContent = label;
      b.onclick = () => {
        closeModal();
        if (demoMode) { demoPlaceBomb(state, pos); return; }
        send({ type: 'place_bomb', position: pos });
      };
      return b;
    };
    body.appendChild(mk('放到最顶', 0));
    body.appendChild(mk('放到最底', 'bottom'));
    body.appendChild(mk('随机', 'random'));
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;';
    const inp = document.createElement('input');
    inp.type = 'number'; inp.min = 1; inp.max = state.deckCount + 1; inp.inputMode = 'numeric';
    inp.placeholder = '第 1~' + (state.deckCount + 1) + ' 张（从顶数）';
    const ok = document.createElement('button');
    ok.className = 'btn btn-primary'; ok.textContent = '指定';
    ok.onclick = () => {
      const v = parseInt(inp.value, 10);
      if (!v || v < 1 || v > state.deckCount + 1) { toast('请输入有效位置', true); return; }
      closeModal();
      if (demoMode) { demoPlaceBomb(state, v - 1); return; }
      send({ type: 'place_bomb', position: v - 1 });
    };
    row.appendChild(inp); row.appendChild(ok);
    body.appendChild(row);
    openModal('把炸弹放回牌堆哪里？', body);
  }

  function openGiveCardModal(state) {
    const body = document.createElement('div');
    body.className = 'choice-list';
    for (const cardId of state.you.hand) {
      const meta = cardMeta(cardId);
      const b = document.createElement('button');
      b.className = 'choice';
      b.innerHTML = '<img src="' + meta.img + '" style="width:26px;height:36px;object-fit:cover;border-radius:4px;vertical-align:middle;margin-right:8px;" alt="" />' + meta.name;
      b.onclick = () => { send({ type: 'give_card', cardId }); closeModal(); };
      body.appendChild(b);
    }
    openModal('有人向你索要一张牌，请选择交出的牌', body);
  }

  // 旧版文字弹层：仅在特效引擎不可用时兜底
  function showRevealFallback(msg) {
    const body = document.createElement('div');
    body.className = 'choice-list';
    const p = document.createElement('p');
    if (msg.kind === 'peek') {
      p.textContent = '牌堆顶 3 张：' + (msg.data.length ? msg.data.join('、') : '（牌堆不足 3 张）');
    } else {
      p.textContent = msg.data ? ('最近的炸弹在牌堆顶第 ' + msg.data + ' 张') : '牌堆中没有炸弹';
    }
    body.appendChild(p);
    const ok = document.createElement('button');
    ok.className = 'btn btn-primary'; ok.textContent = '知道了';
    ok.onclick = closeModal;
    body.appendChild(ok);
    openModal(msg.kind === 'peek' ? '透视结果' : '预言结果', body);
  }

  // 透视 / 预言：仿 App 的 XRay、Prediction 预制体全屏揭示动画
  function showReveal(msg) {
    // 等出牌飞行动画落定后再弹出
    setTimeout(() => {
      if (msg.kind === 'peek') {
        const cards = (msg.data || []).map(name => {
          const id = NAME_TO_ID[name];
          return { name, img: id ? CARD_META[id].img : 'cards/back_no_shadow.png' };
        });
        if (window.FX && window.FX.showPeek) window.FX.showPeek({ cards });
        else showRevealFallback(msg);
      } else {
        if (window.FX && window.FX.showPredict) window.FX.showPredict({ distance: msg.data });
        else showRevealFallback(msg);
      }
    }, 360);
  }

  function copyLink() {
    const url = location.origin + '/?code=' + (roomState ? roomState.code : (self ? self.code : ''));
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => toast('已复制链接，发给好友即可'), () => fallbackCopy(url));
    } else fallbackCopy(url);
  }
  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('已复制链接，发给好友即可'); }
    catch (e) { toast('复制失败，请长按手动复制', true); }
    document.body.removeChild(ta);
  }

  // ===== 绑定 =====
  function bindButtons() {
    $('#btn-sound').onclick = () => Sound.toggleSound();
    $('#btn-sound-game').onclick = () => Sound.toggleSound();
    $('#btn-bgm-game').onclick = () => Sound.toggleBgm();
    $('#bgm-toggle').onclick = () => Sound.toggleBgm();
    $('#btn-rules').onclick = () => {
      const body = document.createElement('div');
      body.innerHTML = '<p style="line-height:1.8;font-size:14px;">活到最后即获胜。抽到「炸弹」且无「拆除」就出局。<br>你的回合可连续打出任意张牌，然后「摸牌」结束。<br>「拆除」只在摸到炸弹时自动使用，并把炸弹秘密放回牌堆。<br>「跳过」不摸牌结束回合；「甩锅」把回合交给指定玩家，从 TA 开始出牌或摸牌（甩锅张数可叠加）。</p>';
      const ok = document.createElement('button');
      ok.className = 'btn btn-primary'; ok.textContent = '知道了'; ok.onclick = closeModal;
      body.appendChild(ok);
      openModal('玩法速览', body);
    };
    $('#avatar-file').onchange = e => { handleAvatarFile(e.target.files[0]); e.target.value = ''; };
    document.querySelectorAll('.gender-btn').forEach(b => {
      b.onclick = () => {
        profile.gender = b.dataset.gender;
        document.querySelectorAll('.gender-btn').forEach(x => x.classList.toggle('active', x === b));
        saveProfile();
        if (self) send({ type: 'update_avatar', avatar: profile.avatar, gender: profile.gender });
        Sound.sfx('button', 0.6);
      };
    });
    $('#btn-create').onclick = () => {
      saveProfile();
      Sound.sfx('button');
      send({ type: 'create_room', name: getNick(), avatar: profile.avatar, gender: profile.gender });
    };
    $('#btn-join').onclick = () => {
      const code = $('#join-code').value.trim().toUpperCase();
      if (code.length !== 5) { toast('请输入 5 位房间码', true); return; }
      saveProfile();
      Sound.sfx('button');
      send({ type: 'join_room', code, name: getNick(), avatar: profile.avatar, gender: profile.gender });
    };
    $('#btn-start').onclick = () => { Sound.sfx('button'); send({ type: 'start_game' }); };
    $('#btn-draw').onclick = () => {
      Sound.sfx('button', 0.5);
      if (demoMode) { demoDraw(gameState); return; }
      // 一次点击只摸一张：立即禁用，等服务器返回新的 game_state 再恢复
      $('#btn-draw').disabled = true;
      send({ type: 'draw_card' });
    };
    $('#btn-play').onclick = () => { if (gameState) confirmPlay(gameState); };
    $('#btn-game-back').onclick = () => { if (self) send({ type: 'back_to_lobby' }); else showView('home'); };
    $('#btn-copy').onclick = copyLink;
    $('#btn-leave').onclick = () => { localStorage.removeItem('chaidanmao_session'); location.reload(); };
    $('#btn-rematch').onclick = () => { $('#result-overlay').hidden = true; send({ type: 'start_game' }); };
    $('#btn-back-lobby').onclick = () => { $('#result-overlay').hidden = true; send({ type: 'back_to_lobby' }); };
    $('#join-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btn-join').click(); });
    $('#nickname').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btn-create').click(); });
    $('#lobby-chat-send').onclick = () => sendChat($('#lobby-chat-input'));
    $('#lobby-chat-input').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(e.target); });
    $('#game-chat-send').onclick = () => sendChat($('#game-chat-input'));
    $('#game-chat-input').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(e.target); });
    $('#btn-game-chat').onclick = () => { $('#game-chat-drawer').hidden = false; Sound.sfx('button', 0.5); };
    $('#btn-game-chat-close').onclick = () => { $('#game-chat-drawer').hidden = true; };
  }

  function init() {
    Sound.init();
    applyProfileToForm();
    initQuickChats();
    bindButtons();
    const params = new URLSearchParams(location.search);
    const code = (params.get('code') || '').toUpperCase();
    const session = JSON.parse(localStorage.getItem('chaidanmao_session') || 'null');
    if (session) {
      afterOpen = () => send({ type: 'rejoin', roomCode: session.roomCode, playerId: session.playerId, secret: session.secret });
    } else if (code) {
      $('#join-code').value = code;
      $('#nickname').focus();
    }
    if (params.get('demo') === '1' || params.get('demo') === 'play') {
      showDemoGame(params.get('demo') === 'play');
      return;
    }
    showView('home');
    connect();
  }

  // ============================================================
  // 仅用于 ?demo=1 / ?demo=play 预览与体验：本地模拟整局，不依赖联机
  // 手牌会自动补充，摸牌按钮交替演示「拆除炸弹」与普通摸牌
  // ============================================================
  const DEMO_HAND_SEQ = [
    'blame1', 'reverse', 'predict', 'favor', 'skip',
    'peek', 'swap', 'shuffle', 'bottom', 'blame2',
    'favor', 'blame1', 'reverse', 'skip', 'peek', 'swap', 'predict', 'shuffle', 'bottom',
  ];
  let demoSeqIdx = 0;
  let demoTurnTimer = null;
  let demoDrawCount = 0;

  function nextDemoCard() {
    const c = DEMO_HAND_SEQ[demoSeqIdx % DEMO_HAND_SEQ.length];
    demoSeqIdx++;
    return c;
  }
  function demoBots() {
    return Array.from(document.querySelectorAll('.arc-player:not(.dead) .seat-avatar'));
  }
  function demoStopTimers() {
    clearTimeout(demoTurnTimer); demoTurnTimer = null;
    clearTimeout(pendingTimer); pendingTimer = null;
    clearTimeout(resultHoldTimer); resultHoldTimer = null;
  }
  // 演示完一张牌后，等特效播完把回合还给自己，方便连续体验
  function demoScheduleTurnBack(state, delay) {
    clearTimeout(demoTurnTimer);
    demoTurnTimer = setTimeout(() => {
      demoTurnTimer = null;
      if (!demoMode || !state || state.phase !== 'playing' || state.pending) return;
      state.turnId = state.you.id;
      state.you.isTurn = true;
      state.players.forEach(p => { p.isTurn = p.id === state.you.id; });
      suppressTurnFx = true;
      try { renderGame(state); } finally { suppressTurnFx = false; }
    }, delay);
  }

  function initDemoFxBar() {
    if ($('#demo-fx-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'demo-fx-bar';
    bar.className = 'demo-fx-bar';
    const items = [
      ['甩锅', 'blame'], ['转向', 'reverse'], ['透视', 'peek'], ['预言', 'predict'],
      ['索要', 'favor'], ['交换', 'swap'], ['跳过', 'skip'], ['拆除', 'defuse'],
      ['爆炸', 'bomb'], ['放回', 'putback'], ['洗牌', 'shuffle'], ['摸牌', 'draw'],
    ];
    items.forEach(([label, key]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.onclick = () => { Sound.sfx('button', 0.5); previewFx(key); };
      bar.appendChild(b);
    });
    const stage = $('#game-stage');
    if (stage) stage.appendChild(bar);
  }
  // 演示条快捷按钮：直接播放对应牌效果动画
  function previewFx(key) {
    if (!window.FX) return;
    const FX = window.FX;
    const meEl = $('#me-avatar');
    const bots = demoBots();
    switch (key) {
      case 'blame': FX.blame({ fromEl: meEl, toEl: bots[1] || bots[0], count: 2 }); break;
      case 'reverse': FX.reverse({ dir: 1 }); break;
      case 'peek':
        FX.showPeek({ cards: [
          { name: '转向', img: CARD_META.reverse.img },
          { name: '炸弹', img: CARD_META.bomb.img },
          { name: '跳过', img: CARD_META.skip.img },
        ] });
        break;
      case 'predict': FX.showPredict({ distance: 3 }); break;
      case 'favor': FX.favor({ fromEl: meEl, toEl: bots[0] }); break;
      case 'swap': FX.swap({ aEl: bots[0], bEl: bots[2] || bots[1] }); break;
      case 'skip': FX.skip({ skippedEl: meEl }); break;
      case 'defuse': FX.defuse({ playerEl: meEl }); break;
      case 'bomb': FX.bombBoom({ playerEl: bots[0] }); break;
      case 'putback': FX.putBack({ fromEl: meEl }); break;
      case 'shuffle': FX.shuffle(); break;
      case 'draw': FX.drawFly({ img: 'cards/back.png', toEl: $('#hand'), self: true }); break;
    }
  }

  function showDemoGame(preselect) {
    demoMode = true;
    selectedIdx.clear();
    ringShownDir = null;
    ringShownPhase = null;
    animShownLastPlayed = undefined;
    animShownOwner = null;
    animShownLogTail = undefined;
    animShownTurnId = null;
    animToken++;
    fxHoldUntil = 0;
    pendingModalOpen = false;
    demoSeqIdx = 0;
    demoDrawCount = 0;
    demoStopTimers();
    if (window.FX) window.FX.reset();
    const bots = [
      { id: 'p1', name: '五味子', avatar: 'assets/bot-2.png', handCount: 5 },
      { id: 'p2', name: 'cen',    avatar: 'assets/bot-3.png', handCount: 4 },
      { id: 'p3', name: '小星.',  avatar: 'assets/bot-4.png', handCount: 6 },
      { id: 'p4', name: '忆昔',   avatar: 'assets/bot-5.png', handCount: 3 },
      { id: 'p5', name: '橘座',   avatar: 'assets/bot-1.png', handCount: 5 },
    ];
    const startHand = Array.from({ length: 5 }, () => nextDemoCard());
    const demoState = {
      phase: 'playing', blocked: false, direction: 1, draws: 0,
      turnId: 'me', deckCount: 28, bombCount: 4, lastPlayed: 'skip',
      you: { id: 'me', name: '我', avatar: DEFAULT_AVATAR, alive: true,
        hand: startHand, isTurn: true },
      players: [
        { id: 'me', name: '我', avatar: DEFAULT_AVATAR, alive: true, handCount: startHand.length, isTurn: true },
        ...bots.map(b => ({ ...b, alive: true, isTurn: false })),
      ],
      log: [], pending: null,
    };
    gameState = demoState;
    if (preselect) { selectedIdx.add(0); }
    initDemoFxBar();
    showView('game');
    try { renderGame(demoState); } catch (e) { console.error('demo render error', e); }
  }

  // 演示模式本地模拟一次出牌：写日志 → 走真实的事件识别/特效调度管线
  function demoPlayCards(chosen, state, targets) {
    targets = targets || {};
    clearTimeout(demoTurnTimer);
    const cardId = chosen[chosen.length - 1];
    const meta = cardMeta(cardId);
    const hand = state.you.hand;
    const idx = hand.indexOf(cardId);
    if (idx >= 0) hand.splice(idx, 1);
    // 自动补牌，方便连续体验全部效果
    while (hand.length < 5) hand.push(nextDemoCard());

    state.lastPlayed = cardId;
    state.log = state.log || [];
    const me = state.players.find(p => p.id === state.you.id);
    const meName = state.you.name;
    const aliveBots = state.players.filter(p => p.alive && p.id !== state.you.id);
    let extraDelay = 1400;

    if (cardId === 'reverse') {
      state.direction = -(state.direction || 1);
      state.log.push(meName + ' 打出「转向」，出牌方向反转。');
    } else if (cardId === 'skip') {
      state.log.push(meName + ' 打出「跳过」。');
    } else if (cardId === 'shuffle') {
      state.log.push(meName + ' 洗了牌堆。');
    } else if (cardId === 'bottom') {
      state.log.push(meName + ' 打出「抽底」。');
      state.deckCount = Math.max(1, state.deckCount - 1);
      const drawn = nextDemoCard();
      if (hand.length < 7) hand.push(drawn);
      state.log.push(meName + ' 摸到「' + cardMeta(drawn).name + '」。');
      extraDelay = 1500;
    } else if (cardId === 'blame1' || cardId === 'blame2') {
      const n = cardId === 'blame2' ? 2 : 1;
      const tid = targets[cardId] || (aliveBots[0] && aliveBots[0].id) || state.you.id;
      const t = state.players.find(p => p.id === tid) || me;
      const who = t.id === state.you.id ? '自己' : t.name;
      state.log.push(meName + ' 打出「' + meta.name + '」，甩锅给 ' + who + '（' + n + ' 张）。');
      state.turnId = t.id;
      state.you.isTurn = t.id === state.you.id;
      state.players.forEach(p => { p.isTurn = p.id === t.id; });
      state.log.push('轮到 ' + t.name + '。');
      extraDelay = 1550;
    } else if (cardId === 'swap') {
      const tid = targets.swap || (aliveBots[0] && aliveBots[0].id);
      const t = state.players.find(p => p.id === tid) || aliveBots[0] || me;
      state.log.push(meName + ' 与 ' + t.name + ' 交换了手牌。');
      extraDelay = 1550;
    } else if (cardId === 'favor') {
      const tid = targets.favor || (aliveBots[0] && aliveBots[0].id);
      const t = state.players.find(p => p.id === tid) || aliveBots[0] || me;
      state.log.push(meName + ' 向 ' + t.name + ' 索要一张牌。');
      extraDelay = 1850;
      setTimeout(() => {
        if (!demoMode || state.phase !== 'playing') return;
        const given = nextDemoCard();
        state.log.push(t.name + ' 交给 ' + meName + ' 一张「' + cardMeta(given).name + '」。');
        if (hand.length < 6) hand.push(given);
        state.you.hand = hand;
        if (me) me.handCount = hand.length;
        Sound.sfx('take_card', 0.6);
        suppressTurnFx = true;
        try { renderGame(state); } finally { suppressTurnFx = false; }
      }, 940);
    } else if (cardId === 'peek') {
      state.log.push(meName + ' 打出「透视」。');
      const pool = ['炸弹', '跳过', '转向', '拆除', '预言', '甩锅×1', '交换', '索要'];
      const top = [];
      while (top.length < 3) {
        const c = pool[Math.floor(Math.random() * pool.length)];
        if (!top.includes(c)) top.push(c);
      }
      setTimeout(() => showReveal({ kind: 'peek', data: top }), 60);
      extraDelay = 1750;
    } else if (cardId === 'predict') {
      state.log.push(meName + ' 打出「预言」。');
      const dist = Math.random() < 0.18 ? null : (1 + Math.floor(Math.random() * 6));
      setTimeout(() => showReveal({ kind: 'predict', data: dist }), 60);
      extraDelay = 1750;
    } else {
      state.log.push(meName + ' 打出「' + meta.name + '」。');
    }

    if (me) me.handCount = hand.length;
    // 默认把回合先显示给下一位对手（甩锅已由上面指定目标）
    if (cardId !== 'blame1' && cardId !== 'blame2') {
      const dir = state.direction === -1 ? -1 : 1;
      const nxt = nextAliveAfter(state, state.you.id, dir) || aliveBots[0];
      if (nxt) {
        state.turnId = nxt.id;
        state.you.isTurn = false;
        state.players.forEach(p => { p.isTurn = p.id === nxt.id; });
      }
    }
    Sound.playEvent(chosen.map(c => CARD_SFX[c]).filter(Boolean), 'female');
    suppressTurnFx = true;
    try { renderGame(state); } finally { suppressTurnFx = false; }
    demoScheduleTurnBack(state, extraDelay);
  }

  // 演示模式摸牌：奇数次数摸到炸弹并用拆除化解，偶数次数摸普通牌
  function demoDraw(state) {
    if (!state || state.phase !== 'playing' || state.pending || state.turnId !== state.you.id) return;
    clearTimeout(demoTurnTimer);
    const me = state.players.find(p => p.id === state.you.id);
    const hand = state.you.hand;
    demoDrawCount++;
    const isBomb = demoDrawCount % 2 === 1;
    if (isBomb) {
      if (!hand.includes('defuse')) hand.push('defuse');
      const di = hand.indexOf('defuse');
      if (di >= 0) hand.splice(di, 1);
      state.deckCount = Math.max(0, state.deckCount - 1);
      state.bombCount = Math.max(0, (state.bombCount || 0) - 1);
      state.pending = { type: 'place_bomb' };
      state.log.push(state.you.name + ' 摸到炸弹，用「拆除」化解，请选择把炸弹放回牌堆的位置。');
    } else {
      const card = nextDemoCard();
      state.deckCount = Math.max(1, state.deckCount - 1);
      hand.push(card);
      state.log.push(state.you.name + ' 摸到「' + cardMeta(card).name + '」。');
    }
    if (me) me.handCount = hand.length;
    Sound.playEvent(isBomb ? ['get_bomb', 'defbomb'] : ['take_card'], 'female');
    suppressTurnFx = true;
    try { renderGame(state); } finally { suppressTurnFx = false; }
  }

  // 演示模式把炸弹放回牌堆：走 putBack 特效后回到自己回合
  function demoPlaceBomb(state, pos) {
    if (!state || !state.pending) return;
    state.pending = null;
    state.deckCount = Math.max(1, state.deckCount) + 1;
    state.bombCount = (state.bombCount || 0) + 1;
    state.log.push(state.you.name + ' 把炸弹秘密放回了牌堆。');
    suppressTurnFx = true;
    try { renderGame(state); } finally { suppressTurnFx = false; }
    demoScheduleTurnBack(state, 1300);
  }

  init();
})();
