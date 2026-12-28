import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { boardFields, permission, taskFields, utcDay } from './domain.js';
import { HttpError } from './store.js';

export function createApp({ store, authenticate, origins, internalKey, trustProxy = false }) {
  const app = express();
  app.set('trust proxy', trustProxy);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use('/api/work/public', cors());
  app.use('/api/work', cors({ origin: origins }));
  app.use(express.json({ limit: '24kb' }));

  app.get('/health', async (_req, res) => {
    await store.db.command({ ping: 1 });
    res.json({ status: 'ok' });
  });

  app.get('/api/work/public/status', async (_req, res) => {
    const now = new Date();
    const completedToday = await store.tasks.countDocuments({ archived: false, completedAt: utcDay(now) });
    res.set('Cache-Control', 'public, max-age=10').json({
      completedToday, day: now.toISOString().slice(0, 10), updatedAt: now,
    });
  });

  const auditFields = z.object({
    id: z.uuid(),
    createdAt: z.iso.datetime({ offset: true }),
    event: z.object({
      action: z.enum(['user.signed_up', 'user.updated', 'user.deactivated']),
      actorId: z.uuid(),
      entityId: z.uuid(),
      label: z.string().min(1).max(80),
    }),
  });
  app.post('/internal/audit', async (req, res) => {
    const presented = Buffer.from(req.get('X-Internal-Key') ?? '');
    const expected = Buffer.from(internalKey);
    if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) {
      throw new HttpError(401, 'Invalid internal credential');
    }
    const { id, event, createdAt } = auditFields.parse(req.body);
    await store.activity.updateOne({ _id: id }, {
      $setOnInsert: { ...event, createdAt: new Date(createdAt), pending: true },
    }, { upsert: true });
    res.status(204).end();
  });

  app.use('/api/work', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.use('/api/work', async (req, _res, next) => {
    const token = req.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    req.actor = await authenticate(token);
    next();
  });

  function allowed(command) {
    return (req, _res, next) => {
      if (!permission(req.actor.role, command)) throw new HttpError(403, 'Insufficient role permissions');
      next();
    };
  }

  function id(req) {
    return z.uuid().parse(req.params.id);
  }

  function changedFields(schema, body) {
    const changes = schema.partial().parse(body);
    if (!Object.keys(changes).length) throw new HttpError(400, 'Supply at least one field to update');
    return changes;
  }

  app.get('/api/work/boards', async (_req, res) => {
    res.json(await store.boards.find({ archived: false }).sort({ name: 1 }).toArray());
  });
  app.post('/api/work/boards', allowed('board.write'), async (req, res) => {
    const fields = boardFields.extend({ description: boardFields.shape.description.default('') }).parse(req.body);
    res.status(201).json(await store.createBoard(req.actor, fields));
  });
  app.patch('/api/work/boards/:id', allowed('board.write'), async (req, res) => {
    res.json(await store.updateBoard(req.actor, id(req), changedFields(boardFields, req.body)));
  });
  app.delete('/api/work/boards/:id', allowed('board.write'), async (req, res) => {
    await store.archiveBoard(req.actor, id(req));
    res.status(204).end();
  });
  app.get('/api/work/boards/:id/tasks', async (req, res) => {
    const boardId = id(req);
    await store.activeBoard(boardId);
    res.json(await store.tasks.find({ boardId, archived: false }).sort({ updatedAt: -1 }).toArray());
  });
  app.post('/api/work/boards/:id/tasks', allowed('task.write'), async (req, res) => {
    const fields = taskFields.extend({
      description: taskFields.shape.description.default(''),
      status: taskFields.shape.status.default('queued'),
      priority: taskFields.shape.priority.default('medium'),
      owner: taskFields.shape.owner.default(''),
      dueOn: taskFields.shape.dueOn.default(null),
    }).parse(req.body);
    res.status(201).json(await store.createTask(req.actor, id(req), fields));
  });
  app.patch('/api/work/tasks/:id', allowed('task.write'), async (req, res) => {
    res.json(await store.updateTask(req.actor, id(req), changedFields(taskFields, req.body)));
  });
  app.delete('/api/work/tasks/:id', allowed('task.archive'), async (req, res) => {
    await store.archiveTask(req.actor, id(req));
    res.status(204).end();
  });
  app.get('/api/work/activity', async (_req, res) => {
    res.json(await store.activity.find({ boardId: { $exists: true } }, {
      projection: { pending: 0 },
    }).sort({ createdAt: -1, _id: -1 }).limit(30).toArray());
  });
  app.get('/api/work/audit', allowed('audit'), async (_req, res) => {
    res.json(await store.activity.find({}, {
      projection: { pending: 0 },
    }).sort({ createdAt: -1, _id: -1 }).limit(100).toArray());
  });

  app.use((_req, res) => res.status(404).json({ message: 'Route not found' }));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: error.issues.map(issue =>
        [issue.path.join('.'), issue.message].filter(Boolean).join(': ')).join('; ') });
    }
    if (error instanceof HttpError) return res.status(error.status).json({ message: error.message });
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
      return res.status(error.status).json({ message: 'Invalid request body' });
    }
    console.error('Request failed:', error.name);
    return res.status(503).json({ message: 'Service temporarily unavailable' });
  });
  return app;
}
