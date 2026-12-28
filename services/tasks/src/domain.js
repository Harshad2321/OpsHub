import { z } from 'zod';

export const stages = ['queued', 'in_progress', 'review', 'completed'];
export const priorities = ['low', 'medium', 'high', 'urgent'];
export const boardFields = z.object({
  name: z.string().trim().min(1).max(70),
  description: z.string().trim().max(300),
}).strict();
export const taskFields = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(3000),
  status: z.enum(stages),
  priority: z.enum(priorities),
  owner: z.string().trim().max(80),
  dueOn: z.union([z.iso.date(), z.null()]),
}).strict();

export function nextTask(previous, changes, now) {
  const status = changes.status ?? previous?.status ?? 'queued';
  return {
    ...changes,
    status,
    completedAt: status === 'completed' ? previous?.completedAt ?? now : null,
    updatedAt: now,
  };
}

export function utcDay(now) {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  return { $gte: start, $lt: new Date(start.getTime() + 86_400_000) };
}

export function permission(role, command) {
  return role === 'admin' || (role === 'manager' && command !== 'audit') ||
    (role === 'member' && ['read', 'task.write'].includes(command));
}
