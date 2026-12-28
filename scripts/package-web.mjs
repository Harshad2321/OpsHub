import { cp, mkdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
for (const [surface, source] of [
  ['app', 'apps/dashboard/dist'], ['admin', 'apps/admin/dist/browser'], ['widget', 'apps/widget/dist'],
]) {
  const target = new URL(`dist/web/${surface}/`, root);
  await mkdir(target, { recursive: true });
  await cp(new URL(source + '/', root), target, { recursive: true });
}
