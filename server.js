// Rana vs Murciélago — Dilema del Prisionero (Academia DECk / Gestión de Stakeholders y Manejo de Conflictos)
// Servidor: Express + Socket.io. Soporta hasta 3 salas simultáneas de 1v1 (6 jugadores a la vez).

const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const MAX_ROOMS = 3;          // 3 "equipos" jugando en simultáneo
const ROUNDS_PER_SET = 5;     // rondas por set
const CHOICE_TIMEOUT_MS = 30000; // 30s por ronda (0 = sin límite)

// Matriz de pagos (según el material de clase):
//                Otro: R      Otro: M
// Yo: R           2, 2         0, 3
// Yo: M           3, 0         1, 1
function payoff(choiceA, choiceB) {
  if (choiceA === 'R' && choiceB === 'R') return [2, 2];
  if (choiceA === 'R' && choiceB === 'M') return [0, 3];
  if (choiceA === 'M' && choiceB === 'R') return [3, 0];
  return [1, 1]; // M, M
}

app.use(express.static(path.join(__dirname, 'public')));

/**
 * Estructura de una sala:
 * {
 *   id, players: [{id, name, socketId, totalScore, choice}],
 *   round, set, history: [{round, choices:{A,B}, payoffs:{A,B}}],
 *   timer
 * }
 */
const rooms = new Map();
let roomCounter = 0;
let waitingPlayer = null; // { id, name, socketId } esperando pareja

function publicRoomState(room) {
  return {
    id: room.id,
    set: room.set,
    round: room.round,
    roundsPerSet: ROUNDS_PER_SET,
    players: room.players.map(p => ({
      name: p.name,
      totalScore: p.totalScore,
      hasChosen: !!p.choice,
    })),
    history: room.history,
    finished: room.finished,
  };
}

function broadcastDashboard() {
  const snapshot = Array.from(rooms.values()).map(publicRoomState);
  io.to('dashboard').emit('dashboard_update', {
    rooms: snapshot,
    waiting: waitingPlayer ? waitingPlayer.name : null,
    capacity: { used: rooms.size, max: MAX_ROOMS },
  });
}

function emitRoomState(room) {
  room.players.forEach((p, idx) => {
    const opponent = room.players[1 - idx];
    io.to(p.socketId).emit('room_state', {
      you: { name: p.name, totalScore: p.totalScore, hasChosen: !!p.choice },
      opponent: opponent
        ? { name: opponent.name, totalScore: opponent.totalScore, hasChosen: !!opponent.choice }
        : null,
      round: room.round,
      set: room.set,
      roundsPerSet: ROUNDS_PER_SET,
      history: room.history,
    });
  });
  broadcastDashboard();
}

function startRound(room) {
  room.players.forEach(p => (p.choice = null));
  room.finished = false;
  clearTimeout(room.timer);
  if (CHOICE_TIMEOUT_MS > 0) {
    room.timer = setTimeout(() => resolveRound(room, true), CHOICE_TIMEOUT_MS);
  }
  emitRoomState(room);
}

function resolveRound(room, timedOut) {
  clearTimeout(room.timer);
  const [pA, pB] = room.players;
  if (!pA || !pB) return;
  // Si alguien no eligió por timeout, se le asigna Murciélago (defección) por defecto.
  if (!pA.choice) pA.choice = 'M';
  if (!pB.choice) pB.choice = 'M';

  const [scoreA, scoreB] = payoff(pA.choice, pB.choice);
  pA.totalScore += scoreA;
  pB.totalScore += scoreB;

  room.history.push({
    round: room.round,
    choices: { [pA.name]: pA.choice, [pB.name]: pB.choice },
    payoffs: { [pA.name]: scoreA, [pB.name]: scoreB },
    timedOut: !!timedOut,
  });

  room.players.forEach(p => {
    io.to(p.socketId).emit('round_result', {
      round: room.round,
      you: { choice: p === pA ? pA.choice : pB.choice, gained: p === pA ? scoreA : scoreB, totalScore: p.totalScore },
      opponent: { choice: p === pA ? pB.choice : pA.choice, gained: p === pA ? scoreB : scoreA, totalScore: p === pA ? pB.totalScore : pA.totalScore },
    });
  });

  if (room.round >= ROUNDS_PER_SET) {
    room.finished = true;
    const [a, b] = room.players;
    let winner = null;
    if (a.totalScore > b.totalScore) winner = a.name;
    else if (b.totalScore > a.totalScore) winner = b.name;
    room.players.forEach(p => {
      io.to(p.socketId).emit('set_end', {
        set: room.set,
        finalScores: room.players.map(pl => ({ name: pl.name, totalScore: pl.totalScore })),
        winner,
        history: room.history,
      });
    });
    broadcastDashboard();
  } else {
    room.round += 1;
    setTimeout(() => startRound(room), 1200); // pequeña pausa antes de la próxima ronda
  }
}

function tryStartMatch(newPlayer) {
  if (waitingPlayer) {
    if (rooms.size >= MAX_ROOMS) {
      // No debería pasar si controlamos bien el ingreso, pero por seguridad:
      io.to(newPlayer.socketId).emit('lobby_full');
      return;
    }
    roomCounter += 1;
    const room = {
      id: `sala-${roomCounter}`,
      players: [
        { ...waitingPlayer, totalScore: 0, choice: null },
        { ...newPlayer, totalScore: 0, choice: null },
      ],
      round: 1,
      set: 1,
      history: [],
      finished: false,
      timer: null,
    };
    rooms.set(room.id, room);
    room.players.forEach(p => {
      const opponent = room.players.find(o => o.socketId !== p.socketId);
      io.to(p.socketId).emit('matched', { room: room.id, opponent: opponent.name });
      io.sockets.sockets.get(p.socketId)?.join(room.id);
    });
    waitingPlayer = null;
    startRound(room);
  } else {
    waitingPlayer = newPlayer;
    io.to(newPlayer.socketId).emit('waiting_for_opponent');
    broadcastDashboard();
  }
}

function findRoomBySocket(socketId) {
  for (const room of rooms.values()) {
    if (room.players.some(p => p.socketId === socketId)) return room;
  }
  return null;
}

function cleanupSocket(socketId) {
  if (waitingPlayer && waitingPlayer.socketId === socketId) {
    waitingPlayer = null;
    broadcastDashboard();
    return;
  }
  const room = findRoomBySocket(socketId);
  if (!room) return;
  clearTimeout(room.timer);
  const remaining = room.players.find(p => p.socketId !== socketId);
  if (remaining) {
    io.to(remaining.socketId).emit('opponent_left');
  }
  rooms.delete(room.id);
  broadcastDashboard();
}

io.on('connection', socket => {
  socket.on('join_lobby', ({ name }) => {
    const cleanName = (name || '').trim().slice(0, 24) || `Jugador-${socket.id.slice(0, 4)}`;
    if (rooms.size >= MAX_ROOMS && !waitingPlayer) {
      socket.emit('lobby_full', {
        message: `Las ${MAX_ROOMS} mesas ya están en juego. Esperá a que termine una partida.`,
      });
      return;
    }
    tryStartMatch({ id: socket.id, name: cleanName, socketId: socket.id });
  });

  socket.on('make_choice', ({ choice }) => {
    if (choice !== 'R' && choice !== 'M') return;
    const room = findRoomBySocket(socket.id);
    if (!room || room.finished) return;
    const player = room.players.find(p => p.socketId === socket.id);
    if (!player || player.choice) return; // ya eligió esta ronda
    player.choice = choice;
    emitRoomState(room);
    const bothChose = room.players.every(p => p.choice);
    if (bothChose) resolveRound(room, false);
  });

  socket.on('rematch', () => {
    const room = findRoomBySocket(socket.id);
    if (!room || !room.finished) return;
    room.set += 1;
    room.round = 1;
    room.history = [];
    room.players.forEach(p => (p.totalScore = 0));
    startRound(room);
  });

  socket.on('leave_room', () => cleanupSocket(socket.id));

  socket.on('subscribe_dashboard', () => {
    socket.join('dashboard');
    socket.emit('dashboard_update', {
      rooms: Array.from(rooms.values()).map(publicRoomState),
      waiting: waitingPlayer ? waitingPlayer.name : null,
      capacity: { used: rooms.size, max: MAX_ROOMS },
    });
  });

  socket.on('disconnect', () => cleanupSocket(socket.id));
});

server.listen(PORT, () => {
  console.log(`Rana vs Murciélago corriendo en http://localhost:${PORT}`);
  console.log(`Tablero del facilitador en http://localhost:${PORT}/tablero.html`);
});
