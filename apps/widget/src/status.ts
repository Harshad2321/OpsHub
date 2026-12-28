export interface Status {
  completedToday: number;
  day: string;
  updatedAt: string;
}

export function isStatus(value: unknown): value is Status {
  if (typeof value !== 'object' || value === null) return false;
  const { completedToday, day, updatedAt } = value as Partial<Status>;
  return typeof completedToday === 'number' && Number.isSafeInteger(completedToday) &&
    completedToday >= 0 && typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    typeof updatedAt === 'string' && Number.isFinite(Date.parse(updatedAt));
}

export function embedSnippet(origin: string) {
  const url = new URL('/widget/?embed=1', origin);
  return `<iframe src="${url.href}" title="OpsHub team status" width="320" height="94" style="border:0;max-width:100%"></iframe>`;
}
