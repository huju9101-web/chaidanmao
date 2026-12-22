(() => {
  'use strict';

  const $ = sel => document.querySelector(sel);

  const CARD_META = {
    bomb:    { name: '炸弹',   emoji: '💣', color: '#ff5b5b' },
    defuse:  { name: '拆除',   emoji: '🛠️', color: '#3ecf8e' },
    skip:    { name: '跳过',   emoji: '⏭️', color: '#4f8cff' },
    blame1:  { name: '甩锅×1', emoji: '🎯', color: '#ff9f43' },
    blame2:  { name: '甩锅×2', emoji: '💥', color: '#ff7b3f' },
    reverse: { name: '转向',   emoji: '🔄', color: '#a06bff' },
    peek:    { name: '透视',   emoji: '👁️', color: '#4fd1ff' },
    predict: { name: '预言',   emoji: '🔮', color: '#ff6bd6' },
    shuffle: { name: '洗牌',   emoji: '🔀', color: '#6bb0ff' },
    bottom:  { name: '抽底',   emoji: '⬇️', color: '#8a93a6' },
    swap:    { name: '交换',   emoji: '🔁', color: '#3dd9c5' },
    favor:   { name: '索要',   emoji: '🤲', color: '#f7c948' },
  };
  const TARGET_CARDS = ['blame1', 'blame2', 'swap', 'favor'];
  const cardMeta = id => CARD_META[id] || { name: id, emoji: '🂠', color: '#ccc' };
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let ws = null;
  let self = null;      // { code, playerId, secret, isHost }
  let roomState = null;
  let gameState = null;
  let afterOpen = null;
  let toastTimer = null;

  // ---- 基础 UI ----
  function showView(name) {
    ['home', 'lobby', 'game'].forEach(v => { $('#view-' + v).hidden = v !== name; });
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
    const n = $('#nickname').value.trim().slice(0, 20);
    return n || ('玩家' + Math.floor(Math.random() * 90 + 10));
  }

  // ---- 网络 ----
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
        showView('lobby');
        break;
      case 'game_state':
        gameState = msg.state;
        renderGame(msg.state);
        showView('game');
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

  // ---- 渲染 ----
  function renderLobby(room) {
    $('#lobby-code').textContent = room.code;
    const ul = $('#lobby-players');
    ul.innerHTML = '';
    for (const p of room.players) {
      const li = document.createElement('li');
      li.innerHTML = '<span>' + escapeHtml(p.name) + '</span><span class="host-badge">' + (p.isHost ? '房主' : '') + '</span>';
      ul.appendChild(li);
    }
    $('#btn-start').hidden = !(self && self.isHost);
    $('#btn-start').disabled = room.players.length < 2;
  }

  function renderGame(state) {
    const turnName = state.players.find(p => p.id === state.turnId);
    $('#turn-name').textContent = turnName ? turnName.name : '—';
    $('#turn-draws').textContent = state.draws > 0 ? ('还需摸 ' + state.draws + ' 张') : '';
    $('#turn-direction').textContent = state.direction === 1 ? '顺时针' : '逆时针';
    $('#deck-count').textContent = state.deckCount;
    const dt = state.discardTop ? cardMeta(state.discardTop) : null;
    $('#discard-top').textContent = dt ? (dt.emoji + dt.name) : '空';

    renderOpponents(state);
    renderLog(state);
    renderHand(state);

    if (state.phase === 'ended') showResult(state);
    else $('#result-overlay').hidden = true;

    if (state.pending) showPending(state);
  }

  function renderOpponents(state) {
    const ul = $('#opponents');
    ul.innerHTML = '';
    for (const p of state.players) {
      if (p.id === state.you.id) continue;
      const li = document.createElement('li');
      li.className = (p.alive ? '' : 'dead ') + (p.isTurn ? 'turn' : '');
      li.innerHTML = '<span>' + escapeHtml(p.name) + '</span><span class="count">' + p.handCount + ' 张</span>';
      ul.appendChild(li);
    }
  }

  function renderLog(state) {
    const log = $('#log');
    log.innerHTML = '';
    for (const line of state.log) {
      const d = document.createElement('div');
      d.textContent = line;
      log.appendChild(d);
    }
    log.scrollTop = log.scrollHeight;
  }

  function renderHand(state) {
    const canAct = state.you.isTurn && state.you.alive && !state.blocked;
    const hand = $('#hand');
    hand.innerHTML = '';
    for (const cardId of state.you.hand) {
      const meta = cardMeta(cardId);
      const el = document.createElement('div');
      el.className = 'card';
      el.style.background = meta.color;
      el.innerHTML = '<span class="emoji">' + meta.emoji + '</span><span>' + meta.name + '</span>';
      const playable = canAct && cardId !== 'defuse' && cardId !== 'bomb';
      if (playable) el.onclick = () => onCardClick(cardId, state);
      else el.classList.add('disabled');
      hand.appendChild(el);
    }

    $('#my-tag').innerHTML = escapeHtml(state.you.name) + '<span class="me">（我）</span>' + (state.you.alive ? '' : '<span class="me">已出局</span>');
    $('#my-tag').classList.toggle('dead', !state.you.alive);
    $('#btn-draw').disabled = !(state.you.isTurn && state.you.alive && !state.blocked);
  }

  function showResult(state) {
    $('#result-overlay').hidden = false;
    $('#result-title').textContent = state.isTie ? '平局！' : (state.winnerName + ' 获胜 🎉');
    $('#result-sub').textContent = state.isTie ? '牌堆抽空，未分胜负' : '恭喜活到最后！';
    $('#btn-rematch').hidden = !(self && self.isHost);
    $('#btn-back-lobby').hidden = !(self && self.isHost);
  }

  // ---- 出牌交互 ----
  function onCardClick(cardId, state) {
    if (TARGET_CARDS.includes(cardId)) openTargetModal(cardId, state);
    else send({ type: 'play_card', cardId });
  }

  function openTargetModal(cardId, state) {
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
      b.textContent = t.name;
      b.onclick = () => { send({ type: 'play_card', cardId, targetId: t.id }); closeModal(); };
      body.appendChild(b);
    }
    openModal('选择「' + meta.name + '」的目标', body);
  }

  // ---- 挂起提示 ----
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
    ok.className = 'primary'; ok.textContent = '指定';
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
      b.textContent = meta.emoji + ' ' + meta.name;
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
    ok.className = 'primary'; ok.textContent = '知道了';
    ok.onclick = closeModal;
    body.appendChild(ok);
    openModal(msg.kind === 'peek' ? '透视结果' : '预言结果', body);
  }

  // ---- 复制链接 ----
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

  // ---- 初始化 ----
  function bindButtons() {
    $('#btn-create').onclick = () => send({ type: 'create_room', name: getNick() });
    $('#btn-join').onclick = () => {
      const code = $('#join-code').value.trim().toUpperCase();
      if (code.length !== 5) { toast('请输入 5 位房间码', true); return; }
      send({ type: 'join_room', code, name: getNick() });
    };
    $('#btn-start').onclick = () => send({ type: 'start_game' });
    $('#btn-draw').onclick = () => send({ type: 'draw_card' });
    $('#btn-copy').onclick = copyLink;
    $('#btn-leave').onclick = () => { localStorage.removeItem('chaidanmao_session'); location.reload(); };
    $('#btn-rematch').onclick = () => { $('#result-overlay').hidden = true; send({ type: 'start_game' }); };
    $('#btn-back-lobby').onclick = () => { $('#result-overlay').hidden = true; send({ type: 'back_to_lobby' }); };
    $('#join-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btn-join').click(); });
    $('#nickname').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btn-create').click(); });
  }

  function init() {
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
    showView('home');
    connect();
  }

  init();
})();
