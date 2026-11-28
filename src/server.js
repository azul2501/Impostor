const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Room, GameError } = require('./game');

const PORT = process.env.PORT || 3000;
const ROOM_IDLE_MS = 30 * 60 * 1000; // sala vacía o sin actividad 30 min -> se borra

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  pingInterval: 10000,
  pingTimeout: 20000,
});

app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

/** @type {Map<string, Room>} */
const rooms = new Map();

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sin I ni O para no confundir
function newCode() {
  let code;
  do {
    code = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function broadcast(room) {
  for (const p of room.players.values()) {
    if (p.online && p.socketId) io.to(p.socketId).emit('state', room.viewFor(p.id));
  }
}

function createRoom() {
  const code = newCode();
  const room = new Room(code, { onChange: broadcast });
  rooms.set(code, room);
  return room;
}

function findRoom(code) {
  const room = rooms.get(String(code || '').toUpperCase().trim());
  if (!room) throw new GameError('Esa sala no existe. Revisa el código.');
  return room;
}

io.on('connection', (socket) => {
  // helper: ejecuta una acción, responde por ack y avisa a todos
  const handle = (event, fn) => {
    socket.on(event, (payload = {}, ack = () => {}) => {
      if (typeof payload === 'function') {
        ack = payload;
        payload = {};
      }
      try {
        const result = fn(payload) || {};
        ack({ ok: true, ...result });
      } catch (err) {
        if (!(err instanceof GameError)) console.error(`[${event}]`, err);
        ack({ ok: false, error: err instanceof GameError ? err.message : 'Algo falló, intenta de nuevo' });
      }
    });
  };

  const current = () => {
    const { code, playerId } = socket.data;
    const room = code && rooms.get(code);
    if (!room || !room.players.has(playerId)) throw new GameError('No estás en una sala');
    return { room, playerId };
  };

  const act = (fn) => () => {
    const { room, playerId } = current();
    fn(room, playerId);
    broadcast(room);
  };

  handle('create', ({ name, game }) => {
    const room = createRoom();
    const playerId = room.addPlayer(name, socket.id);
    if (game) room.updateSettings(playerId, { game });
    socket.data = { code: room.code, playerId };
    broadcast(room);
    return { code: room.code, playerId };
  });

  handle('join', ({ code, name }) => {
    const room = findRoom(code);
    const playerId = room.addPlayer(name, socket.id);
    socket.data = { code: room.code, playerId };
    broadcast(room);
    return { code: room.code, playerId };
  });

  handle('rejoin', ({ code, playerId }) => {
    const room = findRoom(code);
    room.reconnect(playerId, socket.id);
    socket.data = { code: room.code, playerId };
    broadcast(room);
    return { code: room.code, playerId };
  });

  handle('leave', () => {
    const { room, playerId } = current();
    room.removePlayer(playerId);
    socket.data = {};
    if (room.players.size === 0) rooms.delete(room.code);
    else broadcast(room);
  });

  handle('kick', ({ targetId }) => {
    const { room, playerId } = current();
    const target = room.players.get(targetId);
    const targetSocket = target && target.socketId;
    room.kick(playerId, targetId);
    if (targetSocket) {
      io.to(targetSocket).emit('kicked');
      const s = io.sockets.sockets.get(targetSocket);
      if (s) s.data = {};
    }
    broadcast(room);
  });

  handle('makeHost', ({ targetId }) => act((room, id) => room.makeHost(id, targetId))());
  handle('settings', (s) => act((room, id) => room.updateSettings(id, s))());
  handle('start', act((room, id) => room.startRound(id)));
  handle('ready', act((room, id) => room.setReady(id)));
  handle('startClues', act((room, id) => room.startClues(id)));
  handle('startVoting', act((room, id) => room.startVoting(id)));
  handle('vote', ({ targetId }) => act((room, id) => room.vote(id, targetId))());
  handle('closeVoting', act((room, id) => room.closeVoting(id)));
  handle('nextTurn', act((room, id) => room.nextTurn(id)));
  handle('guess', ({ text }) => act((room, id) => room.submitGuess(id, text))());
  handle('skipGuess', act((room, id) => room.skipGuess(id)));
  handle('acceptGuess', act((room, id) => room.acceptGuess(id)));
  handle('lobby', act((room, id) => room.backToLobby(id)));
  handle('resetScores', act((room, id) => room.resetScores(id)));
  handle('party', ({ action, ...payload }) => act((room, id) => room.partyAction(id, action, payload))());
  handle('switchGame', ({ game }) => act((room, id) => room.switchGame(id, game))());
  handle('sober', ({ sober }) => act((room, id) => room.setSober(id, sober))());

  socket.on('disconnect', () => {
    const { code, playerId } = socket.data || {};
    const room = code && rooms.get(code);
    if (!room) return;
    const p = room.players.get(playerId);
    // si ya se reconectó con otro socket, no lo marques offline
    if (p && p.socketId === socket.id) {
      room.disconnect(playerId);
      broadcast(room);
    }
  });
});

// limpieza de salas abandonadas
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyOnline = [...room.players.values()].some((p) => p.online);
    if (room.players.size === 0 || (!anyOnline && now - room.lastActivity > ROOM_IDLE_MS)) {
      room.clearHostTimer();
      rooms.delete(code);
    }
  }
}, 60 * 1000);

server.listen(PORT, () => console.log(`El Impostor corriendo en http://localhost:${PORT}`));
