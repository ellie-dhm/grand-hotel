import type { Response } from 'express';

const toCamel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** Recursively converts snake_case keys (Postgres) to camelCase (API contract). */
export function camelize<T = any>(value: unknown): T {
  if (Array.isArray(value)) return value.map((v) => camelize(v)) as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [toCamel(k), camelize(v)]),
    ) as T;
  }
  return value as T;
}

export const send = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ data: camelize(data) });
