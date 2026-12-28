import { parseEnv } from 'node:util';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { io } from 'socket.io-client';

const defaults = await readFile(new URL('../../../.env', import.meta.url), 'utf8').then(parseEnv).catch(() => ({}));
const env = { ...defaults, ...process.env };
const origin = env.OPSHUB_URL ?? `http://localhost:${env.OPSHUB_PORT ?? 8090}`;
const socketOrigin = env.OPSHUB_SOCKET_URL ?? origin;
const count = Number(env.SOCKET_CLIENTS ?? 100);
if (!Number.isInteger(count) || count < 1 || count > 1000) {
  throw new Error('SOCKET_CLIENTS must be an integer between 1 and 1000');
}
if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD are required');

let token;
async function request(path, body, method = 'POST') {
  const response = await fetch(new URL(path, origin), {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} at ${path}`);
  return response.status === 204 ? null : response.json();
}

({ token } = await request('/api/auth/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD }));
const board = await request('/api/work/boards', { name: `Socket load test ${new Date().toISOString()}` });
const sockets = [];
const connectMs = [];
const eventMs = [];
const disconnects = [];
let started;
try {
  for (let offset = 0; offset < count; offset += 20) {
    await Promise.all(Array.from({ length: Math.min(20, count - offset) }, () => new Promise((resolve, reject) => {
      const begin = performance.now();
      const socket = io(socketOrigin, {
        forceNew: true, reconnection: false, timeout: 8000, transports: ['websocket'], auth: { token },
      });
      sockets.push(socket);
      socket.once('connect', () => { connectMs.push(performance.now() - begin); resolve(); });
      socket.once('connect_error', reject);
      socket.once('disconnect', () => disconnects.push(performance.now()));
    })));
  }
  const connected = sockets.filter(socket => socket.connected).length;
  if (connected !== count) throw new Error(`Only ${connected}/${count} simultaneous connections`);
  const received = sockets.map(socket => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Missed workspace event')), 8000);
    socket.on('workspace:changed', event => {
      if (!started || event.scope !== 'board' || event.boardId !== board._id) return;
      clearTimeout(timer);
      eventMs.push(performance.now() - started);
      resolve(event.id);
    });
  }));
  started = performance.now();
  const [, eventIds] = await Promise.all([
    request(`/api/work/boards/${board._id}/tasks`, { title: 'Broadcast probe' }),
    Promise.all(received),
  ]);
  if (new Set(eventIds).size !== 1 || disconnects.length) throw new Error('Clients received different events or disconnected');
  const p95 = values => Math.round([...values].sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1]);
  console.log(JSON.stringify({
    concurrentConnections: connected, delivered: eventIds.length,
    connectP95Ms: p95(connectMs), eventP95Ms: p95(eventMs), disconnects: disconnects.length,
  }, null, 2));
} finally {
  sockets.forEach(socket => socket.disconnect());
  await request(`/api/work/boards/${board._id}`, undefined, 'DELETE');
}
