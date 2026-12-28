import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

function required(name: 'ADMIN_EMAIL' | 'ADMIN_PASSWORD') {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in .env before running browser tests. See .env.example.`);
  return value;
}

const adminEmail = required('ADMIN_EMAIL');
const adminPassword = required('ADMIN_PASSWORD');
const inviteCode = process.env.SIGNUP_CODE ?? '';
const loginBody = { email: adminEmail, password: adminPassword };

async function token(request: APIRequestContext) {
  const response = await request.post('/api/auth/login', { data: loginBody });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).token as string;
}

async function signIn(page: Page, path = '/app/', email = adminEmail, password = adminPassword) {
  await page.goto(path);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function navigate(page: Page, name: string) {
  const menu = page.getByRole('button', { name: 'Open navigation' });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('button', { name, exact: true }).click();
}

test('creates a board and task, syncs completion across sessions, and updates analytics', async ({ page, context, request }) => {
  const name = `Dispatch ${randomUUID().slice(0, 8)}`;
  const title = 'Resolve overnight carrier exception';
  await signIn(page);
  await expect(page.getByText('Live sync')).toBeVisible();
  await page.getByRole('button', { name: 'New board', exact: true }).click();
  await page.getByLabel('Board name').fill(name);
  await page.getByRole('button', { name: 'Save board' }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  const board = await page.getByLabel('Select board').inputValue();
  let archived = false;

  try {
    const observer = await context.newPage();
    await signIn(observer);
    await expect(observer.getByText('Live sync')).toBeVisible();
    await observer.getByLabel('Select board').selectOption(board);
    await expect(observer.getByRole('heading', { name, exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'New task', exact: true }).click();
    await page.getByLabel('Task title').fill(title);
    await page.getByLabel('Owner').fill('Avery Brooks');
    await page.getByLabel('Priority', { exact: true }).selectOption('high');
    await page.getByRole('button', { name: 'Save task' }).click();
    await expect(observer.getByRole('button', { name: new RegExp(title) })).toBeVisible();
    await page.getByRole('button', { name: new RegExp(title) }).click();
    await page.getByLabel('Stage').selectOption('completed');
    await page.getByRole('button', { name: 'Save task' }).click();
    const lane = observer.locator('.lane').filter({ has: observer.getByRole('heading', { name: 'Completed', exact: true }) });
    await expect(lane.getByRole('button', { name: /Resolve overnight/ })).toBeVisible();
    await expect(observer.locator('.feed').getByText(title).first()).toBeVisible();
    await navigate(page, 'Insights');
    await expect(page.getByRole('heading', { name: 'Team velocity' })).toBeVisible();
    await expect(page.getByText('Average time to close')).toBeVisible();
    await navigate(page, 'Task boards');
    await page.getByRole('button', { name: new RegExp(title) }).click();
    await page.getByRole('button', { name: 'Archive task', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm archive' }).click();
    await expect(observer.getByRole('button', { name: new RegExp(title) })).toHaveCount(0);
    await page.getByRole('button', { name: 'Edit board' }).click();
    await page.getByLabel('Board name').fill(name + ' updated');
    await page.getByRole('button', { name: 'Save board' }).click();
    await expect(observer.getByRole('heading', { name: name + ' updated', exact: true })).toBeVisible();
    await observer.close();
    await page.getByRole('button', { name: 'Edit board' }).click();
    await page.getByRole('button', { name: 'Archive board', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm archive' }).click();
    await expect(page.getByRole('heading', { name: name + ' updated', exact: true })).toHaveCount(0);
    archived = true;
  } finally {
    if (!archived) {
      const jwt = await token(request);
      await request.delete(`/api/work/boards/${board}`, { headers: { Authorization: `Bearer ${jwt}` } });
    }
  }
});

test('creates a member, blocks admin access, then promotes the member and records the change', async ({ page, request }) => {
  const label = `Shift Lead ${randomUUID().slice(0, 8)}`;
  const email = `${label.replaceAll(' ', '-')}@opshub.test`;
  const password = 'test-only-member-password';
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Display name').fill(label);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel(/Invite code/).fill(inviteCode);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Live sync')).toBeVisible();

  await page.goto('/admin/');
  await expect(page.getByRole('heading', { name: 'Administrator access required' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, '/admin/');
  await expect(page.getByRole('heading', { name: 'Workspace administration' })).toBeVisible();
  await page.getByRole('button', { name: 'Role permissions' }).click();
  await expect(page.getByText('View boards, create and edit tasks', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Users', exact: true }).click();
  await page.getByLabel('Search users').fill(label);
  const row = page.getByRole('row').filter({ hasText: label });
  await expect(row.getByText('member')).toBeVisible();
  await row.getByRole('button', { name: `Edit ${label}` }).click();
  await page.getByLabel('Role', { exact: true }).selectOption('manager');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(row.getByText('manager')).toBeVisible();

  await page.getByRole('button', { name: 'Audit log' }).click();
  await expect(async () => {
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(page.getByRole('row').filter({ hasText: label }).filter({ hasText: 'user.updated' })).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 10_000 });

  const jwt = await token(request);
  const list = await request.get('/api/auth/users', { headers: { Authorization: `Bearer ${jwt}` } });
  const user = (await list.json()).find((item: { email: string }) => item.email.toLowerCase() === email.toLowerCase());
  if (user) {
    await request.delete(`/api/auth/users/${user.id}`, { headers: { Authorization: `Bearer ${jwt}` } });
  }
});

test('renders the anonymous widget and embeds its badge on another origin', async ({ page, request }) => {
  const response = await request.get('/api/work/public/status');
  expect(response.ok()).toBeTruthy();
  expect((await response.json()).completedToday).toEqual(expect.any(Number));
  await page.goto('/widget/');
  await expect(page.getByRole('heading', { name: 'Team status widget' })).toBeVisible();
  await expect(page.getByText(/\d+ tasks? completed today/)).toBeVisible();
  const snippet = page.getByLabel('HTML snippet');
  await expect(snippet).toHaveValue(/<iframe.*widget\/\?embed=1/);
  const html = await snippet.inputValue();
  const embedHost = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(html);
  });
  try {
    embedHost.listen(0, '127.0.0.1');
    await once(embedHost, 'listening');
    const address = embedHost.address();
    if (!address || typeof address === 'string') throw new Error('Could not open the local widget host.');
    await page.goto(`http://localhost:${address.port}/`);
    const frame = page.frameLocator('iframe[title="OpsHub team status"]');
    await expect(frame.getByText(/\d+ tasks? completed today/)).toBeVisible();
    await expect(frame.getByRole('heading')).toHaveCount(0);
  } finally {
    await new Promise<void>(resolve => embedHost.close(() => resolve()));
  }
});
