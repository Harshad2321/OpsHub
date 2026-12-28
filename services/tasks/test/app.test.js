import { describe, expect, jest, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { nextTask, permission, utcDay } from '../src/domain.js';
import { HttpError } from '../src/store.js';

const board = randomUUID();
const task = randomUUID();
const internalKey = 'test-audit-key-at-least-32-bytes';

function setup() {
  const store = {
    db: { command: jest.fn().mockResolvedValue({ ok: 1 }) },
    tasks: { countDocuments: jest.fn().mockResolvedValue(3) },
    activity: { updateOne: jest.fn().mockResolvedValue({}) },
    createBoard: jest.fn().mockResolvedValue({ _id: board }),
    createTask: jest.fn().mockResolvedValue({ _id: task }),
    updateTask: jest.fn().mockResolvedValue({ _id: task, status: 'review' }),
  };
  const authenticate = async role => {
    if (!role) throw new HttpError(401, 'Sign in to continue');
    return { id: randomUUID(), displayName: 'Test User', role };
  };
  return { agent: request(createApp({ store, authenticate, origins: [], internalKey })), store };
}

describe('workflow dates and role permissions', () => {
  test('completion preserves the original timestamp while editing a closed task', () => {
    const now = new Date('2026-05-08T12:00:00Z');
    const completedAt = new Date('2026-05-07T12:00:00Z');
    expect(nextTask({ status: 'completed', completedAt }, { title: 'Edit' }, now))
      .toEqual({ status: 'completed', completedAt, title: 'Edit', updatedAt: now });
  });
  test('reopening clears completedAt', () => {
    expect(nextTask({ status: 'completed' }, { status: 'queued' }, new Date()).completedAt).toBeNull();
  });
  test('the public count uses a full UTC day', () => {
    expect(utcDay(new Date('2026-05-08T23:59:00Z'))).toEqual({
      $gte: new Date('2026-05-08T00:00:00Z'), $lt: new Date('2026-05-09T00:00:00Z'),
    });
  });
  test.each([
    ['admin', 'audit', true], ['manager', 'audit', false], ['manager', 'board.write', true],
    ['member', 'task.write', true], ['member', 'task.archive', false], ['other', 'read', false],
  ])('%s permission for %s is %s', (role, action, allowed) => {
    expect(permission(role, action)).toBe(allowed);
  });
});

describe('task HTTP boundaries', () => {
  test('health and aggregated status endpoints are public', async () => {
    const { agent } = setup();
    await agent.get('/health').expect(200, { status: 'ok' });
    const result = await agent.get('/api/work/public/status').expect(200);
    expect(result.body).toEqual({
      completedToday: 3, day: expect.any(String), updatedAt: expect.any(String),
    });
  });
  test('board creation requires manager permissions', async () => {
    const { agent, store } = setup();
    await agent.post('/api/work/boards').send({ name: 'Dispatch' }).expect(401);
    await agent.post('/api/work/boards').set('Authorization', 'Bearer member').send({ name: 'Dispatch' }).expect(403);
    await agent.post('/api/work/boards').set('Authorization', 'Bearer manager').send({ name: 'Dispatch' }).expect(201);
    expect(store.createBoard).toHaveBeenCalledTimes(1);
  });
  test('task creation supplies defaults and rejects unknown properties', async () => {
    const { agent, store } = setup();
    const path = `/api/work/boards/${board}/tasks`;
    await agent.post(path).set('Authorization', 'Bearer member').send({ title: 'Scan labels' }).expect(201);
    expect(store.createTask).toHaveBeenCalledWith(expect.any(Object), board, {
      title: 'Scan labels', description: '', status: 'queued', priority: 'medium', owner: '', dueOn: null,
    });
    await agent.post(path).set('Authorization', 'Bearer member').send({ title: 'Scan', archived: true }).expect(400);
  });
  test('partial updates preserve omitted fields and reject an empty patch', async () => {
    const { agent, store } = setup();
    const path = `/api/work/tasks/${task}`;
    await agent.patch(path).set('Authorization', 'Bearer member').send({ status: 'review' }).expect(200);
    expect(store.updateTask).toHaveBeenCalledWith(expect.any(Object), task, { status: 'review' });
    await agent.patch(path).set('Authorization', 'Bearer member').send({}).expect(400);
  });
  test('the internal audit endpoint verifies the credential and upserts by event ID', async () => {
    const { agent, store } = setup();
    const id = randomUUID();
    const event = { actorId: randomUUID(), entityId: randomUUID(), action: 'user.updated', label: 'Test User' };
    const payload = { id, createdAt: '2026-05-08T23:59:00Z', event };
    await agent.post('/internal/audit').send(payload).expect(401);
    await agent.post('/internal/audit').set('X-Internal-Key', internalKey).send(payload).expect(204);
    expect(store.activity.updateOne).toHaveBeenCalledWith({ _id: id }, {
      $setOnInsert: { ...event, createdAt: new Date(payload.createdAt), pending: true },
    }, { upsert: true });
  });
});
