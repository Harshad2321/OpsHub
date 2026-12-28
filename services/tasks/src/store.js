import { randomUUID } from 'node:crypto';
import { nextTask } from './domain.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function createStore(client, name) {
  const db = client.db(name);
  const boards = db.collection('boards');
  const tasks = db.collection('tasks');
  const activity = db.collection('activity');

  await Promise.all([
    boards.createIndex({ archived: 1, name: 1 }),
    tasks.createIndex({ boardId: 1, archived: 1, updatedAt: -1 }),
    tasks.createIndex({ archived: 1, completedAt: 1 }),
    activity.createIndex({ createdAt: -1, _id: -1 }),
    activity.createIndex({ pending: 1, createdAt: 1 }),
  ]);

  async function write(actor, action, operation) {
    return client.withSession(session => session.withTransaction(async () => {
      const entity = await operation(session);
      await activity.insertOne({
        _id: randomUUID(),
        actorId: actor.id,
        actorName: actor.displayName,
        entityId: entity._id,
        boardId: entity.boardId ?? entity._id,
        label: entity.title ?? entity.name,
        createdAt: new Date(),
        action,
        pending: true,
      }, { session });
      return entity;
    }));
  }

  async function activeBoard(id, session, touch = false) {
    const filter = { _id: id, archived: false };
    // Take a write lock for task creation so it serializes with board archival.
    const board = touch
      ? await boards.findOneAndUpdate(filter, { $inc: { taskRevision: 1 } }, { session, returnDocument: 'after' })
      : await boards.findOne(filter, { session });
    if (!board) throw new HttpError(404, 'Board not found');
    return board;
  }

  async function update(collection, filter, changes, session) {
    const entity = await collection.findOneAndUpdate(filter, { $set: changes }, {
      session, returnDocument: 'after',
    });
    if (!entity) throw new HttpError(404, 'Item not found');
    return entity;
  }

  return {
    db,
    boards,
    tasks,
    activity,
    activeBoard,
    createBoard: (actor, fields) => write(actor, 'board.created', async session => {
      const board = { ...fields, _id: randomUUID(), archived: false, createdAt: new Date(), taskRevision: 0 };
      await boards.insertOne(board, { session });
      return board;
    }),
    updateBoard: (actor, id, fields) => write(actor, 'board.updated', session =>
      update(boards, { _id: id, archived: false }, fields, session)),
    archiveBoard: (actor, id) => write(actor, 'board.archived', async session => {
      const board = await update(boards, { _id: id, archived: false }, { archived: true }, session);
      await tasks.updateMany({ boardId: id, archived: false }, {
        $set: { archived: true, updatedAt: new Date() },
      }, { session });
      return board;
    }),
    createTask: (actor, boardId, fields) => write(actor, 'task.created', async session => {
      await activeBoard(boardId, session, true);
      const now = new Date();
      const task = {
        ...nextTask(null, fields, now), _id: randomUUID(), boardId, archived: false, createdAt: now,
      };
      await tasks.insertOne(task, { session });
      return task;
    }),
    updateTask: (actor, id, fields) => write(actor, 'task.updated', async session => {
      const filter = { _id: id, archived: false };
      const previous = await tasks.findOne(filter, { session });
      if (!previous) throw new HttpError(404, 'Task not found');
      return update(tasks, filter, nextTask(previous, fields, new Date()), session);
    }),
    archiveTask: (actor, id) => write(actor, 'task.archived', session =>
      update(tasks, { _id: id, archived: false }, { archived: true, updatedAt: new Date() }, session)),
  };
}
