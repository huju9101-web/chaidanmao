'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');
const { createGame, applyAction, publicState } = require('./game');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_PLAYERS = 6;

const rooms = new Map();       // code -> room
const connections = new Map(); // ws -> { roomCode, playerId }

function genCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 无 0/O/1/I
  let code;
  do {
    code = '';
    for (let i = 0; i < 5; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  } while (rooms.has(code));
  return code;
}
function genId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}
function send(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}
function broadcastRoom(room, obj) {
  for (const p of room.players) send(p.ws, obj);
}
function cleanName(name) {
  return (String(name || '').trim().slice(0, 20) || '玩家');
}
function cleanAvatar(avatar) {
  const s = String(avatar || '');
  // 仅接受压缩后的 data:image URL，限制 200KB 以内
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) return '';
  if (s.length > 200 * 1024) return '';
  return s;
}
function cleanGender(gender) {
  return gender === 'female' ? 'female' : 'male';
}
function pushChat(room, entry) {
  room.chat.push(entry);
  if (room.chat.length > 60) room.chat.splice(0, room.chat.length - 60);
  broadcastRoom(room, { type: 'chat', message: entry });
}

function broadcastRoomState(room) {
  broadcastRoom(room, {
    type: 'room_state',
    code: room.code,
    hostId: room.hostId,
    started: !!room.game && room.game.phase === 'playing',
    chat: room.chat,
    players: room.players.map(p => ({
      id: p.id, name: p.name, avatar: p.avatar || '', gender: p.gender || 'male',
      isHost: p.id === room.hostId,
    })),
  });
}

function broadcastGameState(room) {
  for (const p of room.players) {
    send(p.ws, { type: 'game_state', state: publicState(room.game, p.id) });
  }
}

// ---- 房间/大厅操作 ----
function handleCreate(ws, msg) {
  const code = genCode();
  const player = {
    id: genId(), secret: genId(), name: cleanName(msg.name),
    avatar: cleanAvatar(msg.avatar), gender: cleanGender(msg.gender), ws, isHost: true,
  };
  const room = { code, hostId: player.id, players: [player], game: null, chat: [] };
  rooms.set(code, room);
  connections.set(ws, { roomCode: code, playerId: player.id });
  send(ws, { type: 'joined', code, playerId: player.id, secret: player.secret, isHost: true });
  pushChat(room, { system: true, text: `${player.name} 创建了房间，欢迎来玩～`, time: Date.now() });
  broadcastRoomState(room);
}

function handleJoin(ws, msg) {
  const code = String(msg.code || '').trim().toUpperCase();
  const name = cleanName(msg.name);
  const room = rooms.get(code);
  if (!room) throw new Error('房间不存在');
  if (room.game && room.game.phase === 'playing') throw new Error('游戏已开始，无法加入');
  if (room.players.length >= MAX_PLAYERS) throw new Error('房间已满（最多 6 人）');
  if (room.players.some(p => p.name === name)) throw new Error('昵称已被占用，请换一个');
  const player = {
    id: genId(), secret: genId(), name,
    avatar: cleanAvatar(msg.avatar), gender: cleanGender(msg.gender), ws,
  };
  room.players.push(player);
  connections.set(ws, { roomCode: code, playerId: player.id });
  send(ws, { type: 'joined', code, playerId: player.id, secret: player.secret, isHost: false });
  pushChat(room, { system: true, text: `${player.name} 加入了房间`, time: Date.now() });
  broadcastRoomState(room);
}

function handleRejoin(ws, msg) {
  const code = String(msg.roomCode || '').trim().toUpperCase();
  const room = rooms.get(code);
  if (!room) throw new Error('房间不存在');
  const player = room.players.find(p => p.id === msg.playerId && p.secret === msg.secret);
  if (!player) throw new Error('身份校验失败，请重新加入');
  player.ws = ws;
  connections.set(ws, { roomCode: code, playerId: player.id });
  send(ws, { type: 'joined', code, playerId: player.id, secret: player.secret, isHost: player.id === room.hostId });
  send(ws, { type: 'chat_history', messages: room.chat || [] });
  if (room.game) broadcastGameState(room);
  else broadcastRoomState(room);
}

function handleStart(ws, msg) {
  const conn = connections.get(ws);
  const room = rooms.get(conn.roomCode);
  if (!room) throw new Error('房间不存在');
  if (room.hostId !== conn.playerId) throw new Error('只有房主能开始游戏');
  if (room.players.length < 2) throw new Error('至少需要 2 名玩家');
  if (room.game && room.game.phase === 'playing') throw new Error('游戏已开始');
  room.game = createGame(room.players.map(p => ({
    id: p.id, name: p.name, avatar: p.avatar, gender: p.gender,
  })));
  pushChat(room, { system: true, text: '游戏开始，祝好运！', time: Date.now() });
  broadcastGameState(room);
}

function handleBackToLobby(ws) {
  const conn = connections.get(ws);
  const room = rooms.get(conn.roomCode);
  if (!room) throw new Error('房间不存在');
  room.game = null;
  broadcastRoomState(room);
}

function handleChat(ws, msg) {
  const conn = connections.get(ws);
  if (!conn) throw new Error('未加入房间');
  const room = rooms.get(conn.roomCode);
  if (!room) throw new Error('房间不存在');
  const player = room.players.find(p => p.id === conn.playerId);
  if (!player) throw new Error('玩家不存在');
  const text = String(msg.text || '').trim().slice(0, 120);
  if (!text) return;
  pushChat(room, {
    senderId: player.id, name: player.name, avatar: player.avatar || '',
    text, time: Date.now(),
  });
}

function handleAvatar(ws, msg) {
  const conn = connections.get(ws);
  if (!conn) throw new Error('未加入房间');
  const room = rooms.get(conn.roomCode);
  if (!room) throw new Error('房间不存在');
  const player = room.players.find(p => p.id === conn.playerId);
  if (!player) throw new Error('玩家不存在');
  player.avatar = cleanAvatar(msg.avatar);
  player.gender = cleanGender(msg.gender);
  if (room.game) {
    const gp = room.game.players.find(p => p.id === player.id);
    if (gp) { gp.avatar = player.avatar; gp.gender = player.gender; }
  }
  room.chat.push({ system: true, text: `${player.name} 更新了头像`, time: Date.now() });
  if (room.chat.length > 60) room.chat.splice(0, room.chat.length - 60);
  broadcastRoomState(room);
  if (room.game) broadcastGameState(room);
}

// 根据本次操作新增的日志推断要播放的全局音效（胜负音效在 handleGameAction 里按玩家单独下发）
function soundsFromLogs(logs) {
  const sounds = [];
  for (const line of logs) {
    if (line.includes('摸到炸弹，用「拆除」化解')) { sounds.push('get_bomb', 'defbomb'); }
    else if (line.includes('摸到炸弹且无「拆除」')) sounds.push('get_bomb', 'bomb');
    else if (line.includes('打出「跳过」')) sounds.push('skip');
    else if (line.includes('打出「转向」')) sounds.push('reverse');
    else if (line.includes('打出「透视」')) sounds.push('perspect');
    else if (line.includes('打出「预言」')) sounds.push('prediction');
    else if (line.includes('洗了牌堆')) sounds.push('shuffle');
    else if (line.includes('打出「甩锅')) sounds.push('be_transfer');
    else if (line.includes('索要一张牌')) sounds.push('be_transfer');
    else if (line.includes('交给')) sounds.push('take_card');
    else if (line.includes('摸到「')) sounds.push('take_card', 'Prefab_FlipCard_open_normal');
    else if (line.includes('打出「')) sounds.push('take_card');
  }
  return [...new Set(sounds)];
}

function handleGameAction(ws, msg) {
  const conn = connections.get(ws);
  if (!conn) throw new Error('未加入房间');
  const room = rooms.get(conn.roomCode);
  if (!room || !room.game) throw new Error('游戏未开始');
  const beforeLen = room.game.log.length;
  const actor = room.game.players.find(p => p.id === conn.playerId);
  const result = applyAction(room.game, conn.playerId, msg);
  if (result && result.reveal) send(ws, { type: 'reveal', kind: result.reveal.kind, data: result.reveal.data });

  // 全局音效广播给所有人；胜负音效按玩家视角单独下发（胜者听胜利、出局者/平局听失败）
  const globalSounds = soundsFromLogs(room.game.log.slice(beforeLen));
  const ended = room.game.phase === 'ended';
  for (const p of room.players) {
    const sounds = globalSounds.slice();
    if (ended) {
      if (room.game.winner && room.game.winner.id === p.id) sounds.push('gameover');
      else sounds.push('fail');
    }
    if (sounds.length) {
      send(p.ws, { type: 'sfx', sounds: [...new Set(sounds)], actorGender: actor ? actor.gender : 'male' });
    }
  }
  broadcastGameState(room);
}

// ---- WebSocket ----
const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.join(PUBLIC_DIR, path.normalize(urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  const types = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json',
    '.mp3': 'audio/mpeg',
  };
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });

wss.on('connection', ws => {
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    try {
      switch (msg.type) {
        case 'create_room': return handleCreate(ws, msg);
        case 'join_room': return handleJoin(ws, msg);
        case 'rejoin': return handleRejoin(ws, msg);
        case 'start_game': return handleStart(ws, msg);
        case 'back_to_lobby': return handleBackToLobby(ws);
        case 'chat': return handleChat(ws, msg);
        case 'update_avatar': return handleAvatar(ws, msg);
        case 'play_card':
        case 'play_cards':
        case 'draw_card':
        case 'give_card':
        case 'place_bomb':
          return handleGameAction(ws, msg);
        default:
          throw new Error('未知消息类型');
      }
    } catch (e) {
      send(ws, { type: 'error', message: e.message });
    }
  });

  ws.on('close', () => {
    const conn = connections.get(ws);
    if (conn) {
      const room = rooms.get(conn.roomCode);
      if (room) {
        const p = room.players.find(x => x.id === conn.playerId);
        if (p) p.ws = null; // 保留玩家位置，等待重连
      }
      connections.delete(ws);
    }
  });
});

server.listen(PORT, () => {
  console.log(`拆弹猫已启动：http://localhost:${PORT}`);
});
