import { parseEnv } from 'node:util';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const local = await readFile(new URL('../.env', import.meta.url), 'utf8').then(parseEnv).catch(() => ({}));
const env = { ...local, ...process.env };
const origin = env.OPSHUB_URL || `http://localhost:${env.OPSHUB_PORT || 8090}`;
const { ADMIN_EMAIL, ADMIN_PASSWORD } = env;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD before seeding.');

let token;
async function request(path, payload) {
  const headers = new Headers();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  if (payload) headers.set('Content-Type', 'application/json');
  const response = await fetch(new URL(path, origin), {
    headers, method: payload ? 'POST' : 'GET', body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(new Error(`Seed request ${path} failed with HTTP ${response.status}.`), {
      status: response.status,
    });
  }
  return response.json();
}

for (let attempt = 1; attempt <= 20; attempt += 1) {
  try {
    if (!token) {
      ({ token } = await request('/api/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }));
    }
    await request('/api/work/public/status');
    break;
  } catch (error) {
    const starting = !error.status || [502, 503, 504].includes(error.status) ||
      (error.status === 401 && attempt < 5);
    if (!starting || attempt === 20) throw error;
    if (attempt === 1) console.log('Waiting for the local OpsHub services to start…');
    await delay(1000);
  }
}
const boards = await request('/api/work/boards');
const samples = [
  {
    name: 'Fulfillment operations',
    description: 'Track dispatch exceptions, carrier handoffs, and readiness for the next outbound window.',
    tasks: [
      ['Triage overnight carrier exceptions', 'Reconcile late scans against the dispatch manifest.', 'queued', 'urgent', 'Riya Patel', 0],
      ['Review next-day capacity', 'Confirm overflow allocation for the evening shift.', 'queued', 'medium', 'Noah Chen', 2],
      ['Confirm dock 4 maintenance window', 'Coordinate downtime with the facilities lead.', 'queued', 'low', 'Ellis Moore', 4],
      ['Resolve mismatched pallet labels', 'Hold affected pallets pending the updated label batch.', 'in_progress', 'high', 'Avery Brooks', 0],
      ['Update handoff checklist', 'Add a contact and escalation path for each dispatch lane.', 'in_progress', 'medium', 'Riya Patel', 1],
      ['Audit priority orders', 'Check expedited orders for missing pickup references.', 'review', 'high', 'Noah Chen', 0],
      ['Send weekday dispatch report', 'Summarize delivery exceptions and next-shift actions.', 'completed', 'medium', 'Avery Brooks', 0],
      ['Clear inbound intake backlog', 'Confirm intake tickets have an assigned owner.', 'completed', 'low', 'Ellis Moore', -1],
    ],
  },
  {
    name: 'Site readiness',
    description: 'Coordinate facilities, staffing, and readiness checks across shifts.',
    tasks: [
      ['Verify backup scanner inventory', 'Count charging stations and record missing units.', 'in_progress', 'medium', 'Ellis Moore', 1],
      ['Publish shift coverage plan', 'Confirm ownership for weekend coverage.', 'queued', 'high', 'Riya Patel', 3],
    ],
  },
];

for (const { name, description, tasks } of samples) {
  const board = boards.find(item => item.name === name) ?? await request('/api/work/boards', { name, description });
  const route = `/api/work/boards/${board._id}/tasks`;
  const existing = await request(route);
  for (const [title, description, status, priority, owner, offset] of tasks) {
    if (existing.some(item => item.title === title)) continue;
    const dueOn = new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    await request(route, { title, description, status, priority, owner, dueOn });
  }
  console.log(`Seeded sample board: ${name}`);
}
