import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from './api';

/** Puts field errors returned by the API onto the matching form fields. Returns true if any were set. */
export function applyServerErrors<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>): boolean {
  if (!(err instanceof ApiError) || !err.details) return false;
  let any = false;
  for (const [field, messages] of Object.entries(err.details)) {
    if (messages?.[0]) {
      setError(field as Path<T>, { type: 'server', message: messages[0] });
      any = true;
    }
  }
  return any;
}

/** One readable sentence for toasts and inline errors. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    const first = err.details && Object.values(err.details).find((m) => m?.[0])?.[0];
    return first ?? err.message;
  }
  return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
}

/** Flattens a zod error into { field: firstMessage } for plain (non react-hook-form) forms. */
export function fieldErrors(error: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } }) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(error.flatten().fieldErrors)) if (v?.[0]) out[k] = v[0];
  return out;
}
