import { createServer } from 'node:http';
import { jwtVerify } from 'jose';
import { MongoClient } from 'mongodb';
import { createClient } from 'redis';
import { createApp } from './app.js';
import { attachSockets, channel, startDelivery } from './realtime.js';
import { createStore, HttpError } from './store.js';

const required = name => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
};
const secret = Buffer.from(required('JWT_SECRET'));
const internalKey = required('INTERNAL_KEY');
if (secret.length < 32 || Buffer.byteLength(internalKey) < 32) {
  throw new Error('JWT_SECRET and INTERNAL_KEY must contain at least 32 bytes');
}
const origins = required('WEB_ORIGINS').split(',').map(origin => origin.trim());
const authOrigin = required('AUTH_INTERNAL_ORIGIN');

async function authenticate(token) {
  if (!token || typeof token !== 'string') throw new HttpError(401, 'Sign in to continue');
  let claims;
  try {
    ({ payload: claims } = await jwtVerify(token, secret, {
      algorithms: ['HS256'], issuer: 'opshub-auth', audience: 'opshub', requiredClaims: ['sub', 'exp'],
    }));
  } catch {
    throw new HttpError(401, 'Session invalid or expired');
  }
  const response = await fetch(new URL('/api/auth/me', authOrigin), {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(4000),
  });
  if (response.status === 401 || response.status === 403) throw new HttpError(401, 'Account is inactive');
  if (!response.ok) throw new HttpError(503, 'Account verification temporarily unavailable');
  return { ...(await response.json()), exp: claims.exp };
}

const mongo = await new MongoClient(required('MONGO_URL'), { serverSelectionTimeoutMS: 10_000 }).connect();
const store = await createStore(mongo, process.env.MONGO_DB ?? 'opshub');
const trustProxy = Number(process.env.TRUST_PROXY_HOPS ?? 0) || false;
const app = createApp({ store, authenticate, origins, internalKey, trustProxy });
const server = createServer(app);
const io = attachSockets(server, { origins, authenticate });

const publisher = createClient({ url: required('REDIS_URL'), disableOfflineQueue: true });
const subscriber = publisher.duplicate();
for (const client of [publisher, subscriber]) {
  client.on('error', error => console.error('Redis connection:', error.name));
}
void publisher.connect().catch(error => console.error('Redis publisher:', error.name));
void subscriber.connect().then(() => subscriber.subscribe(channel, raw => {
  try {
    const { id, action, boardId } = JSON.parse(raw);
    const scope = action.startsWith('user.') ? 'audit' : 'board';
    io.emit('workspace:changed', { id, scope, boardId });
  } catch {
    console.warn('Ignored malformed workspace event');
  }
})).catch(error => console.error('Redis subscriber:', error.name));

const delivery = startDelivery(store.activity, publisher);
const port = Number(process.env.PORT ?? 3000);
server.listen(port, '0.0.0.0', () => console.log(`Task service listening on ${port}`));

async function shutdown() {
  clearInterval(delivery);
  await io.close();
  for (const client of [publisher, subscriber]) {
    if (client.isOpen) client.destroy();
  }
  await mongo.close();
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
