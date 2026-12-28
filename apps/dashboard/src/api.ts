export type Role = 'admin' | 'manager' | 'member';
export type Stage = 'queued' | 'in_progress' | 'review' | 'completed';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export interface User { id: string; email: string; displayName: string; role: Role; active: boolean }
export interface Session { token: string; expiresIn: number; user: User }
export interface Board { _id: string; name: string; description: string }
export interface Task {
  _id: string; boardId: string; title: string; description: string;
  status: Stage; priority: Priority; owner: string; dueOn: string | null;
}
export interface Activity {
  _id: string; action: string; label: string; actorName?: string; createdAt: string;
}
export interface Overview {
  totalTasks: number; completedTasks: number; completionRate: number;
  averageCloseHours: number | null; velocity: number; activeUsers: number;
  daily: { date: string; completed: number }[]; asOf: string;
}
export const stageNames: Record<Stage, string> = {
  queued: 'Queued', in_progress: 'In progress', review: 'In review', completed: 'Completed',
};
export const stages = Object.keys(stageNames) as Stage[];
export const priorities: Priority[] = ['low', 'medium', 'high', 'urgent'];
export const sessionKey = 'opshub.session';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function loadSession(): Session | null {
  try {
    const session: Session = JSON.parse(sessionStorage.getItem(sessionKey) ?? 'null');
    return session?.token && session?.user ? session : null;
  } catch { return null; }
}

export async function api<T>(path: string, token?: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const response = await fetch(path, { ...options, headers });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const detail = typeof data.detail === 'string' ? data.detail : data.message;
    throw new ApiError(response.status, detail || (response.status === 401
      ? 'Your session has expired. Sign in again.' : 'Request failed. Try again.'));
  }
  return response.status === 204 ? undefined as T : response.json();
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join('');
}

export function dueLabel(date: string) {
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(date));
}

export function timestamp(date: string) {
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    .format(new Date(date));
}
