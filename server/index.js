import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.env.PORT || 2567);
const MAX_PLAYERS = 4;
const rooms = new Map();
const httpServer = createServer((request, response) => {
  if (request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: true, service: 'montanha-coop-ws', rooms: rooms.size }));
    return;
  }
  response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  response.end('Montanha Coop multiplayer server');
});
const wss = new WebSocketServer({ server: httpServer, perMessageDeflate: false, maxPayload: 16 * 1024 });

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}
function broadcast(room, message, except) {
  for (const client of room.clients) if (client !== except) send(client, message);
}
function snapshot(room) {
  return [...room.players.values()];
}

wss.on('connection', socket => {
  socket.id = randomUUID();
  socket.roomCode = '';
  socket.isAlive = true;
  socket.on('pong', () => socket.isAlive = true);

  socket.on('message', raw => {
    let message;
    try { message = JSON.parse(raw.toString()); } catch { return; }
    if (message.type === 'join') {
      // A socket may join only once; repeated join frames must not leave ghost players.
      if (socket.playerId) return;
      const code = String(message.room || 'PICO-01').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
      const name = String(message.name || 'Escalador').replace(/[<>]/g, '').slice(0, 16) || 'Escalador';
      let room = rooms.get(code);
      if (!room) { room = { clients: new Set(), players: new Map() }; rooms.set(code, room); }
      if (room.clients.size >= MAX_PLAYERS) { send(socket, { type: 'full' }); socket.close(1008, 'Sala cheia'); return; }
      socket.roomCode = code;
      socket.playerId = String(message.id || socket.id).slice(0, 64);
      socket.playerName = name;
      room.clients.add(socket);
      room.players.set(socket.playerId, { id: socket.playerId, name, x: 0, y: 1.7, z: 9, yaw: 0, pitch: 0, climbing: false, fallen: false });
      send(socket, { type: 'roster', players: snapshot(room) });
      broadcast(room, { type: 'state', player: room.players.get(socket.playerId) }, socket);
      return;
    }
    const room = rooms.get(socket.roomCode);
    if (!room || !socket.playerId) return;
    if (message.type === 'state' && message.player) {
      const p = message.player;
      const state = {
        id: socket.playerId, name: socket.playerName,
        x: clamp(p.x, -80, 80), y: clamp(p.y, -20, 80), z: clamp(p.z, -100, 100),
        yaw: clamp(p.yaw, -1000, 1000), pitch: clamp(p.pitch, -2, 2),
        climbing: Boolean(p.climbing), fallen: Boolean(p.fallen)
      };
      room.players.set(socket.playerId, state);
      broadcast(room, { type: 'state', player: state }, socket);
    } else if (message.type === 'leave') removePlayer(socket, room);
  });

  socket.on('close', () => {
    const room = rooms.get(socket.roomCode);
    if (room) removePlayer(socket, room);
  });
});

function clamp(value, min, max) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : 0;
}
function removePlayer(socket, room) {
  if (!socket.playerId) return;
  room.clients.delete(socket);
  room.players.delete(socket.playerId);
  broadcast(room, { type: 'leave', id: socket.playerId });
  socket.playerId = '';
  if (room.clients.size === 0) rooms.delete(socket.roomCode);
}
const heartbeat = setInterval(() => {
  for (const socket of wss.clients) {
    if (!socket.isAlive) { socket.terminate(); continue; }
    socket.isAlive = false;
    socket.ping();
  }
}, 30000);

httpServer.on('listening', () => console.log(`Montanha Coop HTTP/WebSocket listening on :${PORT}`));
wss.on('close', () => clearInterval(heartbeat));
function shutdown() {
  clearInterval(heartbeat);
  for (const socket of wss.clients) socket.close(1001, 'Servidor encerrando');
  wss.close(() => httpServer.close());
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
httpServer.listen(PORT, '0.0.0.0');