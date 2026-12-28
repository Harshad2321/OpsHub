import { expect, it } from 'vitest';
import { filterUsers, roles } from './access';
import type { User } from './access';

const users: User[] = [
  { id: '1', displayName: 'Avery Brooks', email: 'avery@opshub.test', role: 'manager', active: true },
  { id: '2', displayName: 'Riya Patel', email: 'riya@opshub.test', role: 'member', active: false },
];
it('matches names and email without case or surrounding whitespace', () => {
  expect(filterUsers(users, '  AVERY ', '')).toEqual([users[0]]);
  expect(filterUsers(users, 'riya@', '')).toEqual([users[1]]);
});
it('combines text and role filters', () => {
  expect(filterUsers(users, 'opshub.test', 'member')).toEqual([users[1]]);
  expect(filterUsers(users, 'avery', 'admin')).toEqual([]);
  expect(roles).toEqual(['admin', 'manager', 'member']);
});
