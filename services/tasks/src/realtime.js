import { Server } from 'socket.io';

export const channel = 'opshub.activity.v1';

export function attachSockets(server, { origins, authenticate }) {
  const io = new Server(server, {
    cors: { origin: origins },
    allowRequest: (req, callback) => callback(null, !req.headers.origin || origins.includes(req.headers.origin)),
  });
  io.use(async (socket, next) => {
    try {
      socket.data.actor = await authenticate(socket.handshake.auth.token);
      next();
    } catch {
      next(new Error('Authentication required'));
    }
  });
  io.on('connection', socket => {
    const remaining = socket.data.actor.exp * 1000 - Date.now();
    const timeout = setTimeout(() => socket.disconnect(true), Math.max(0, remaining));
    socket.once('disconnect', () => clearTimeout(timeout));
  });
  return io;
}

export function startDelivery(activity, publisher) {
  let running = false;
  return setInterval(async () => {
    if (running || !publisher.isReady) return;
    running = true;
    try {
      const events = await activity.find({ pending: true }).sort({ createdAt: 1 }).limit(100).toArray();
      for (const event of events) {
        await publisher.publish(channel, JSON.stringify({
          id: event._id, action: event.action, boardId: event.boardId,
        }));
        await activity.updateOne({ _id: event._id }, { $set: { pending: false } });
      }
    } catch (error) {
      console.error('Event delivery will retry:', error.name);
    } finally {
      running = false;
    }
  }, 500);
}
