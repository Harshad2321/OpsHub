import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, dueLabel, initials, stages } from './api';

afterEach(() => vi.unstubAllGlobals());

describe('dashboard API', () => {
  it('sends content type and bearer credentials for writes', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ status: 'review' }));
    vi.stubGlobal('fetch', fetch);
    expect(await api('/api/work/tasks/test', 'token', { method: 'PATCH', body: '{}' }))
      .toEqual({ status: 'review' });
    const options = fetch.mock.calls[0][1];
    expect(options.headers.get('authorization')).toBe('Bearer token');
    expect(options.headers.get('content-type')).toBe('application/json');
  });
  it('handles an empty archive response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    expect(await api('/api/work/tasks/test', 'token', { method: 'DELETE' })).toBeUndefined();
  });
  it('surfaces validation and auth errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ message: 'Missing title' }, { status: 400 })));
    await expect(api('/api/work/tasks/test')).rejects.toMatchObject({ status: 400, message: 'Missing title' });
  });
});

it('formats task dates in UTC and avatars consistently', () => {
  expect(dueLabel('2026-05-08')).toBe('May 8');
  expect(initials(' Avery   Brooks ')).toBe('AB');
  expect(stages).toEqual(['queued', 'in_progress', 'review', 'completed']);
});
