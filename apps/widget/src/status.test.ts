import { expect, it } from 'vitest';
import { embedSnippet, isStatus } from './status';

it('accepts a valid public response and rejects invalid counts or dates', () => {
  const payload = { completedToday: 0, updatedAt: '2026-05-08T12:00:00Z', day: '2026-05-08' };
  expect(isStatus(payload)).toBe(true);
  expect(isStatus({ ...payload, completedToday: -1 })).toBe(false);
  expect(isStatus({ ...payload, completedToday: 1.3 })).toBe(false);
  expect(isStatus({ ...payload, updatedAt: 'invalid' })).toBe(false);
  expect(isStatus(null)).toBe(false);
});
it('embeds the status-only view using the current origin', () => {
  expect(embedSnippet('https://ops.example')).toContain('src="https://ops.example/widget/?embed=1"');
});
