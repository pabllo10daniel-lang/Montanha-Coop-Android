import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';

async function unusedPort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not allocate test port');
  await new Promise(resolve => server.close(resolve));
  return address.port;
}

async function waitForHealth(port, child) {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (child.exitCode !== null) throw new Error('Multiplayer server exited before becoming healthy');
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return response.json();
    } catch { /* Server is still starting. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Multiplayer server health check timed out');
}

function connect(port, room, name) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    socket.events = [];
    socket.on('message', raw => {
      try { socket.events.push(JSON.parse(raw.toString())); } catch { /* Ignore invalid test frame. */ }
    });
    socket.once('open', () => {
      socket.send(JSON.stringify({ type: 'join', room, name, id: name }));
      resolve(socket);
    });
    socket.once('error', reject);
  });
}

async function waitForMessage(socket, predicate) {
  const existing = socket.events.find(predicate);
  if (existing) return existing;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off('message', onMessage);
      reject(new Error('Timed out waiting for multiplayer message'));
    }, 2500);
    const onMessage = raw => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return; }
      if (!predicate(message)) return;
      clearTimeout(timeout);
      socket.off('message', onMessage);
      resolve(message);
    };
    socket.on('message', onMessage);
  });
}

test('multiplayer enforces four players per room and isolates room rosters', async () => {
  const port = await unusedPort();
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore'
  });
  const clients = [];
  try {
    const health = await waitForHealth(port, child);
    assert.equal(health.ok, true);
    const firstRoom = 'TEST-ROOM';
    for (let i = 1; i <= 4; i++) {
      const client = await connect(port, firstRoom, `Player${i}`);
      clients.push(client);
      const roster = await waitForMessage(client, message => message.type === 'roster');
      assert.equal(roster.players.length, i);
    }

    const rejected = await connect(port, firstRoom, 'Player5');
    clients.push(rejected);
    const full = await waitForMessage(rejected, message => message.type === 'full');
    assert.equal(full.type, 'full');

    clients[0].close();
    const departed = await waitForMessage(clients[1], message => message.type === 'leave' && message.id === 'Player1');
    assert.equal(departed.id, 'Player1');
    const replacement = await connect(port, firstRoom, 'Replacement');
    clients.push(replacement);
    const replacementRoster = await waitForMessage(replacement, message => message.type === 'roster');
    assert.equal(replacementRoster.players.length, 4);

    const isolated = await connect(port, 'OTHER-ROOM', 'Solo');
    clients.push(isolated);
    const isolatedRoster = await waitForMessage(isolated, message => message.type === 'roster');
    assert.equal(isolatedRoster.players.length, 1);
    assert.equal(isolatedRoster.players[0].name, 'Solo');
  } finally {
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) client.close();
    }
    child.kill('SIGTERM');
    await new Promise(resolve => {
      if (child.exitCode !== null) resolve();
      else { child.once('exit', resolve); setTimeout(resolve, 1500); }
    });
  }
});
