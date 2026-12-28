export type Role = 'admin' | 'manager' | 'member';
export interface User { id: string; email: string; displayName: string; role: Role; active: boolean }
export interface Session { token: string; expiresIn: number; user: User }
export interface Event {
  _id: string; action: string; entityId: string; actorId: string; actorName?: string;
  label: string; createdAt: string;
}

export const roles: Role[] = ['admin', 'manager', 'member'];
export const descriptions: Record<Role, string> = {
  admin: 'Manage users and roles, view audit logs, and manage boards and tasks.',
  manager: 'Create and archive boards, and manage and archive tasks.',
  member: 'View boards, create and edit tasks, and view activity and insights.',
};

export function filterUsers(users: User[], query: string, role: Role | '') {
  const search = query.trim().toLowerCase();
  return users.filter(user => (!role || user.role === role) &&
    `${user.displayName} ${user.email}`.toLowerCase().includes(search));
}
