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
  const QUICK_CHATS = ['哈哈哈哈', '快抽快抽！', '别甩我 😱', '太绝了', 'GG～', '来一局？'];
  const DEFAULT_AVATAR = 'assets/avatar-cat.png';
  const cardMeta = id => CARD_META[id] || { name: id, img: 'cards/back_no_shadow.png', color: '#888' };
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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
      for (const name of sounds) {
        this.sfx(name, name === 'bomb' ? 1.0 : 0.85);
        if (name === 'defbomb') this.sfx('debomb', 0.7, 0.12);
      }
      // 角色语音：甩锅/索要时播放「被使用」，其余播放「使用」
      const main = sounds[0];
      if (main && main !== 'gameover' && main !== 'bomb') {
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
  function showView(name) {
    ['home', 'lobby', 'game'].forEach(v => { $('#view-' + v).hidden = v !== name; });
    document.body.classList.toggle('in-game', name === 'game');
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
    $('#modal-title').textContent = title;
    const mb = $('#modal-body');
    mb.innerHTML = '';
    mb.appendChild(body);
    $('#modal').hidden = false;
  }
  function closeModal() { $('#modal').hidden = true; }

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

  function renderGame(state) {
    const canAct = state.you.isTurn && state.you.alive && !state.blocked;
    if (!canAct) selectedIdx.clear();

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

    if (state.phase === 'ended') showResult(state);
    else $('#result-overlay').hidden = true;

    if (state.pending) showPending(state);
  }

  function renderTurnOrder(state) {
    $('#order-ring').classList.toggle('ccw', state.direction === -1);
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
    hand.innerHTML = '';
    const cards = state.you.hand;
    // 预选模式：有选中牌时展开间距
    hand.classList.toggle('select-mode', selectedIdx.size > 0);
    empty.hidden = cards.length > 0;
    cards.forEach((cardId, idx) => {
      const meta = cardMeta(cardId);
      const el = document.createElement('div');
      el.className = 'card';
      el.title = meta.name;
      el.innerHTML = '<img src="' + meta.img + '" alt="' + meta.name + '" />';
      const playable = canAct && cardId !== 'defuse' && cardId !== 'bomb';
      if (playable) el.onclick = () => onCardClick(idx, cardId, state);
      else el.classList.add('disabled');
      if (selectedIdx.has(idx)) el.classList.add('selected');
      el.style.zIndex = String(2 + idx);
      hand.appendChild(el);
    });
    const playBtn = $('#btn-play');
    const ready = canAct && selectedIdx.size > 0;
    playBtn.disabled = !ready;
    playBtn.classList.toggle('ready', ready);
    playBtn.textContent = selectedIdx.size > 1 ? ('出牌 ×' + selectedIdx.size) : '出牌';
    $('#btn-draw').disabled = !canAct;
  }

  function showResult(state) {
    $('#result-overlay').hidden = false;
    $('#result-title').textContent = state.isTie ? '平局！' : (state.winnerName + ' 获胜 🎉');
    $('#result-sub').textContent = state.isTie ? '牌堆抽空，未分胜负' : '恭喜活到最后！';
    $('#btn-rematch').hidden = !(self && self.isHost);
    $('#btn-back-lobby').hidden = !(self && self.isHost);
  }

  // ===== 出牌交互（预选多张 → 一次出牌）=====
  function onCardClick(idx, cardId, state) {
    Sound.sfx('button', 0.6);
    if (selectedIdx.has(idx)) selectedIdx.delete(idx);
    else selectedIdx.add(idx);
    renderHand(state, state.you.isTurn && state.you.alive && !state.blocked);
  }

  function confirmPlay(state) {
    const chosen = [...selectedIdx].sort((a, b) => a - b).map(i => state.you.hand[i]);
    if (!chosen.length) return;
    const targets = {};
    const needTarget = chosen.filter(c => TARGET_CARDS.includes(c));
    let step = 0;
    const next = () => {
      if (step >= needTarget.length) {
        selectedIdx.clear();
        if (demoMode) { demoPlayCards(chosen, state); return; }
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
    const targets = state.players.filter(p => p.id !== state.you.id && p.alive);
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
      b.onclick = () => { send({ type: 'place_bomb', position: pos }); closeModal(); };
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
      send({ type: 'place_bomb', position: v - 1 }); closeModal();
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

  function showReveal(msg) {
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
      body.innerHTML = '<p style="line-height:1.8;font-size:14px;">活到最后即获胜。抽到「炸弹」且无「拆除」就出局。<br>你的回合可连续打出任意张牌，然后「摸牌」结束。<br>「拆除」只在摸到炸弹时自动使用，并把炸弹秘密放回牌堆。<br>「跳过」不摸牌结束回合；「甩锅」让指定玩家替你摸牌。</p>';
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
      // 一次点击只摸一张：立即禁用，等服务器返回新的 game_state 再恢复
      $('#btn-draw').disabled = true;
      Sound.sfx('button', 0.5);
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

  // 仅用于 ?demo=1 / ?demo=play 预览游戏页面，不参与真实联机
  function showDemoGame(preselect) {
    demoMode = true;
    selectedIdx.clear();
    const bots = [
      { id: 'p1', name: '五味子', avatar: 'assets/bot-2.png', handCount: 5 },
      { id: 'p2', name: 'cen',    avatar: 'assets/bot-3.png', handCount: 4 },
      { id: 'p3', name: '小星.',  avatar: 'assets/bot-4.png', handCount: 6 },
      { id: 'p4', name: '忆昔',   avatar: 'assets/bot-5.png', handCount: 3 },
      { id: 'p5', name: '橘座',   avatar: 'assets/bot-1.png', handCount: 5 },
    ];
    const demoState = {
      phase: 'playing', blocked: false, direction: 1, draws: 0,
      turnId: 'me', deckCount: 28, bombCount: 4, lastPlayed: 'skip',
      you: { id: 'me', name: '我', avatar: DEFAULT_AVATAR, alive: true,
        hand: ['skip', 'exchange', 'predict', 'demand', 'defuse'], isTurn: true },
      players: [
        { id: 'me', name: '我', avatar: DEFAULT_AVATAR, alive: true, handCount: 5, isTurn: true },
        ...bots.map(b => ({ ...b, alive: true, isTurn: false })),
      ],
      log: [], pending: null,
    };
    gameState = demoState;
    if (preselect) { selectedIdx.add(0); selectedIdx.add(2); }
    showView('game');
    try { renderGame(demoState); } catch (e) { console.error('demo render error', e); }
  }

  // 演示模式下本地模拟一次出牌：移除手牌、更新出牌区、轮转到下一位
  function demoPlayCards(chosen, state) {
    const remove = chosen.slice();
    state.you.hand = state.you.hand.filter(c => {
      const i = remove.indexOf(c);
      if (i >= 0) { remove.splice(i, 1); return false; }
      return true;
    });
    state.lastPlayed = chosen[chosen.length - 1];
    Sound.playEvent(chosen.map(c => CARD_SFX[c]).filter(Boolean), 'female');
    // 轮转到下一位对手
    const me = state.players.find(p => p.id === state.you.id);
    if (me) { me.handCount = state.you.hand.length; me.isTurn = false; }
    const next = state.players.find(p => p.id !== state.you.id && p.alive);
    if (next) { next.isTurn = true; state.turnId = next.id; }
    state.you.isTurn = false;
    renderGame(state);
  }

  init();
})();
