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

function broadcastRoomState(room) {
  broadcastRoom(room, {
    type: 'room_state',
    code: room.code,
    hostId: room.hostId,
    started: !!room.game && room.game.phase === 'playing',
    players: room.players.map(p => ({ id: p.id, name: p.name, isHost: p.id === room.hostId })),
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
  const player = { id: genId(), secret: genId(), name: cleanName(msg.name), ws, isHost: true };
  const room = { code, hostId: player.id, players: [player], game: null };
  rooms.set(code, room);
  connections.set(ws, { roomCode: code, playerId: player.id });
  send(ws, { type: 'joined', code, playerId: player.id, secret: player.secret, isHost: true });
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
  const player = { id: genId(), secret: genId(), name, ws };
  room.players.push(player);
  connections.set(ws, { roomCode: code, playerId: player.id });
  send(ws, { type: 'joined', code, playerId: player.id, secret: player.secret, isHost: false });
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
  room.game = createGame(room.players.map(p => ({ id: p.id, name: p.name })));
  broadcastGameState(room);
}

function handleBackToLobby(ws) {
  const conn = connections.get(ws);
  const room = rooms.get(conn.roomCode);
  if (!room) throw new Error('房间不存在');
  if (room.hostId !== conn.playerId) throw new Error('只有房主能操作');
  room.game = null;
  broadcastRoomState(room);
}

function handleGameAction(ws, msg) {
  const conn = connections.get(ws);
  if (!conn) throw new Error('未加入房间');
  const room = rooms.get(conn.roomCode);
  if (!room || !room.game) throw new Error('游戏未开始');
  const result = applyAction(room.game, conn.playerId, msg);
  if (result && result.reveal) send(ws, { type: 'reveal', kind: result.reveal.kind, data: result.reveal.data });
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
    '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json',
  };
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(filePath)] || 'application/octet-stream' });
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
        case 'play_card':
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
