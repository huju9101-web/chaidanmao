'use strict';

// ===== 卡牌定义（微信小程序版卡表）=====
const CARDS = {
  bomb:    '炸弹',
  defuse:  '拆除',
  skip:    '跳过',
  blame1:  '甩锅×1',
  blame2:  '甩锅×2',
  reverse: '转向',
  peek:    '透视',
  predict: '预言',
  shuffle: '洗牌',
  bottom:  '抽底',
  swap:    '交换',
  favor:   '索要',
};

// 需要指定目标的牌
const TARGET_CARDS = new Set(['blame1', 'blame2', 'swap', 'favor']);

// 牌池数量表：索引 = 人数 - 2（2~6 人）
const DECK_TABLE = {
  favor:   [2, 3, 4, 4, 5],
  blame1:  [2, 3, 5, 6, 7],
  bottom:  [2, 3, 4, 5, 6],
  blame2:  [1, 2, 2, 3, 4],
  swap:    [0, 1, 1, 2, 2],
  skip:    [2, 3, 4, 5, 6],
  predict: [2, 3, 3, 4, 5],
  reverse: [2, 3, 4, 5, 6],
  peek:    [2, 3, 3, 4, 5],
  shuffle: [2, 3, 3, 3, 4],
  defuse:  [1, 2, 2, 2, 3],
};

function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

function buildPool(playerCount) {
  const idx = playerCount - 2;
  const pool = [];
  for (const [card, table] of Object.entries(DECK_TABLE)) {
    for (let i = 0; i < table[idx]; i++) pool.push(card);
  }
  return pool;
}

// ===== 对局创建 =====
function createGame(playerList) {
  const n = playerList.length;
  const game = {
    phase: 'playing',
    players: playerList.map(p => ({ id: p.id, name: p.name, avatar: p.avatar || '', gender: p.gender || 'male', hand: [], alive: true })),
    deck: [],
    discard: [],
    direction: 1,   // 1 = 顺时针（索引递增），-1 = 逆时针
    turn: 0,        // 当前玩家在 players 数组中的索引
    draws: 0,       // 当前玩家剩余的甩锅摸牌义务（0 = 普通单张摸牌）
    log: [],
    winner: null,   // {id,name} 或 null（平局）
    lastPlayed: null, // 桌面上最新打出的牌（出牌区显示）
    pendingPrompt: null, // { playerId, type, fromPlayerId? }
  };

  const pool = buildPool(n);
  const defuses = pool.filter(c => c === 'defuse');
  const others = shuffleArray(pool.filter(c => c !== 'defuse'));

  // 每人 1 张拆除 + 4 张随机
  let idx = 0;
  for (const p of game.players) {
    p.hand.push('defuse');
    for (let i = 0; i < 4; i++) p.hand.push(others[idx++]);
  }

  // 牌堆 = 剩余牌 + 剩余拆除 + (n-1) 张炸弹
  const deck = others.slice(idx).concat(defuses);
  for (let i = 0; i < n - 1; i++) deck.push('bomb');
  game.deck = shuffleArray(deck);

  game.turn = Math.floor(Math.random() * n);
  game.log.push(`游戏开始，共 ${n} 名玩家，每人 5 张手牌。`);
  game.log.push(`轮到 ${game.players[game.turn].name}。`);
  return game;
}

// ===== 辅助 =====
function findPlayer(game, id) {
  return game.players.find(p => p.id === id);
}
function currentPlayer(game) {
  return game.players[game.turn];
}
function alivePlayers(game) {
  return game.players.filter(p => p.alive);
}
function nextAliveIndex(game, from, direction) {
  const n = game.players.length;
  let i = from;
  for (let step = 0; step < n; step++) {
    i = (i + direction + n) % n;
    if (game.players[i].alive) return i;
  }
  return from;
}
function advanceTurn(game) {
  game.draws = 0;
  game.turn = nextAliveIndex(game, game.turn, game.direction);
  game.log.push(`轮到 ${game.players[game.turn].name}。`);
}

// 摸牌后的流转：扣减甩锅义务，决定下家还是继续
function afterDraw(game, player) {
  if (game.draws > 0) {
    game.draws -= 1;
    if (game.draws > 0) {
      game.log.push(`${player.name} 还需再摸 ${game.draws} 张。`);
    } else {
      advanceTurn(game);
    }
  } else {
    advanceTurn(game);
  }
}

// 摸一张牌（source: 'top' | 'bottom'）
function drawCard(game, player, source) {
  const card = source === 'bottom' ? game.deck.pop() : game.deck.shift();

  if (card === undefined) {
    game.phase = 'ended';
    game.winner = null;
    game.log.push('牌堆抽空，游戏平局！');
    return;
  }

  if (card === 'bomb') {
    const di = player.hand.indexOf('defuse');
    if (di >= 0) {
      player.hand.splice(di, 1);
      game.log.push(`${player.name} 摸到炸弹，用「拆除」化解，请选择把炸弹放回牌堆的位置。`);
      game.pendingPrompt = { playerId: player.id, type: 'place_bomb' };
      return; // 等玩家放置炸弹后再流转回合
    }
    // 无拆除 → 出局
    player.alive = false;
    game.discard.push(...player.hand);
    player.hand = [];
    game.log.push(`${player.name} 摸到炸弹且无「拆除」，出局！`);
    const alive = alivePlayers(game);
    if (alive.length === 1) {
      game.phase = 'ended';
      game.winner = alive[0];
      game.log.push(`${alive[0].name} 获胜！`);
      return;
    }
    advanceTurn(game);
    return;
  }

  player.hand.push(card);
  game.log.push(`${player.name} 摸到「${CARDS[card]}」。`);
  afterDraw(game, player);
}

function placeBomb(game, player, position) {
  game.pendingPrompt = null;
  let pos;
  if (position === 'random') pos = Math.floor(Math.random() * (game.deck.length + 1));
  else if (position === 'bottom') pos = game.deck.length;
  else pos = Math.max(0, Math.min(game.deck.length, Number(position) || 0));
  game.deck.splice(pos, 0, 'bomb');
  game.log.push(`${player.name} 把炸弹秘密放回了牌堆。`);
  afterDraw(game, player);
}

function giveCard(game, giver, cardId) {
  const prompt = game.pendingPrompt;
  const receiver = findPlayer(game, prompt.fromPlayerId);
  const idx = giver.hand.indexOf(cardId);
  if (idx < 0) throw new Error('手牌中没有这张牌');
  giver.hand.splice(idx, 1);
  receiver.hand.push(cardId);
  game.pendingPrompt = null;
  game.log.push(`${giver.name} 交给 ${receiver.name} 一张「${CARDS[cardId]}」。`);
}

function playCard(game, player, cardId, targetId) {
  const idx = player.hand.indexOf(cardId);
  if (idx < 0) throw new Error('手牌中没有这张牌');
  if (cardId === 'defuse' || cardId === 'bomb') throw new Error('这张牌不能主动打出');
  player.hand.splice(idx, 1);
  game.discard.push(cardId);
  game.lastPlayed = cardId;

  // 需要目标的牌
  if (TARGET_CARDS.has(cardId)) {
    const target = findPlayer(game, targetId);
    if (!target || !target.alive) throw new Error('目标玩家无效');
    // 甩锅可以甩给自己；交换/索要不能选自己
    if (target.id === player.id && cardId !== 'blame1' && cardId !== 'blame2') throw new Error('不能选择自己');
    if (cardId === 'blame1' || cardId === 'blame2') {
      const n = cardId === 'blame1' ? 1 : 2;
      game.draws += n; // 链式叠加：在现有义务上累加
      // 被甩锅的人立即成为当前回合玩家：从 TA 开始出牌或摸牌（甩给自己则自己继续，需摸 n 张）
      game.turn = game.players.indexOf(target);
      const who = target.id === player.id ? '自己' : target.name;
      game.log.push(`${player.name} 打出「${CARDS[cardId]}」，甩锅给 ${who}（${n} 张）。`);
      game.log.push(`轮到 ${target.name}。`);
      return {};
    }
    if (cardId === 'swap') {
      const tmp = player.hand; player.hand = target.hand; target.hand = tmp;
      game.log.push(`${player.name} 与 ${target.name} 交换了手牌。`);
      return {};
    }
    if (cardId === 'favor') {
      if (target.hand.length === 0) {
        game.log.push(`${target.name} 没有牌可给。`);
        return {};
      }
      game.pendingPrompt = { playerId: target.id, type: 'give_card', fromPlayerId: player.id };
      game.log.push(`${player.name} 向 ${target.name} 索要一张牌。`);
      return {};
    }
  }

  switch (cardId) {
    case 'skip':
      game.log.push(`${player.name} 打出「跳过」。`);
      afterDraw(game, player);
      break;
    case 'reverse':
      game.direction = -game.direction;
      game.log.push(`${player.name} 打出「转向」，出牌方向反转。`);
      // 出了「转向」立刻交给新方向上的下一位玩家，自己不再操作
      advanceTurn(game);
      break;
    case 'peek': {
      const top = game.deck.slice(0, 3).map(c => CARDS[c]);
      game.log.push(`${player.name} 打出「透视」。`);
      return { reveal: { kind: 'peek', data: top } };
    }
    case 'predict': {
      const i = game.deck.indexOf('bomb');
      const result = i >= 0 ? i + 1 : null;
      game.log.push(`${player.name} 打出「预言」。`);
      return { reveal: { kind: 'predict', data: result } };
    }
    case 'shuffle':
      shuffleArray(game.deck);
      game.log.push(`${player.name} 洗了牌堆。`);
      break;
    case 'bottom':
      game.log.push(`${player.name} 打出「抽底」。`);
      drawCard(game, player, 'bottom');
      break;
    default:
      throw new Error('未知卡牌');
  }
  return {};
}

// ===== 权威操作入口 =====
function applyAction(game, playerId, msg) {
  const player = findPlayer(game, playerId);
  if (!player) throw new Error('玩家不存在');

  // 处理挂起的提示（放置炸弹 / 交牌）
  if (game.pendingPrompt) {
    if (game.pendingPrompt.playerId !== playerId) throw new Error('正在等待其他玩家操作');
    if (game.pendingPrompt.type === 'place_bomb' && msg.type === 'place_bomb') {
      placeBomb(game, player, msg.position);
      return {};
    }
    if (game.pendingPrompt.type === 'give_card' && msg.type === 'give_card') {
      giveCard(game, player, msg.cardId);
      return {};
    }
    throw new Error('请先完成当前操作');
  }

  if (game.phase !== 'playing') throw new Error('游戏已结束');
  if (!player.alive) throw new Error('你已出局');
  if (game.players[game.turn].id !== playerId) throw new Error('还没轮到你');

  switch (msg.type) {
    case 'draw_card':
      drawCard(game, player, 'top');
      return {};
    case 'play_card':
      return playCard(game, player, msg.cardId, msg.targetId);
    case 'play_cards': {
      // 一次只能出一张手牌：即使客户端传来多张，也只结算第一张。
      const ids = Array.isArray(msg.cardIds) ? msg.cardIds.slice(0, 1) : [];
      const targets = msg.targets || {};
      const prep = [], blame = [], enders = [];
      for (const id of ids) {
        if (id === 'blame1' || id === 'blame2') blame.push(id);
        else if (id === 'skip' || id === 'bottom') enders.push(id);
        else prep.push(id);
      }
      let reveal = null;
      for (const cardId of prep.concat(blame, enders)) {
        if (game.pendingPrompt || game.phase !== 'playing') break;
        if (game.players[game.turn].id !== playerId) break;
        if (player.hand.indexOf(cardId) < 0) continue;
        const r = playCard(game, player, cardId, targets[cardId]);
        if (r && r.reveal) reveal = r.reveal;
      }
      return reveal ? { reveal } : {};
    }
    default:
      throw new Error('未知操作');
  }
}

// ===== 每个玩家的个性化公开状态 =====
function publicState(game, playerId) {
  const you = findPlayer(game, playerId);
  const youIdx = game.players.indexOf(you);
  return {
    phase: game.phase,
    blocked: !!game.pendingPrompt,
    direction: game.direction,
    draws: game.draws,
    turnId: currentPlayer(game) ? currentPlayer(game).id : null,
    deckCount: game.deck.length,
    bombCount: game.deck.filter(c => c === 'bomb').length,
    lastPlayed: game.lastPlayed,
    discardTop: game.discard.length ? game.discard[game.discard.length - 1] : null,
    log: game.log.slice(-40),
    winnerName: game.winner ? game.winner.name : null,
    isTie: game.phase === 'ended' && game.winner === null,
    you: {
      id: you.id,
      name: you.name,
      avatar: you.avatar || '',
      gender: you.gender || 'male',
      alive: you.alive,
      hand: you.hand.slice(),
      isTurn: game.phase === 'playing' && you.alive && game.turn === youIdx,
    },
    players: game.players.map((p, i) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar || '',
      gender: p.gender || 'male',
      alive: p.alive,
      handCount: p.hand.length,
      isTurn: game.phase === 'playing' && p.alive && game.turn === i,
    })),
    pending: game.pendingPrompt && game.pendingPrompt.playerId === playerId
      ? { type: game.pendingPrompt.type }
      : null,
  };
}

module.exports = { CARDS, TARGET_CARDS, createGame, applyAction, publicState };
