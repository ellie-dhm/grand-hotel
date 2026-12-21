const BASE = ((import.meta.env.VITE_API_URL as string | undefined) || '/api').replace(/\/$/, '');
const TOKEN_KEY = 'grand-hotel.token';

// The JWT lives in localStorage so a refresh keeps the session. Every read/write is guarded:
// storage can be blocked (private windows, strict settings).
export const tokenStore = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (t: string) => {
    try {
      localStorage.setItem(TOKEN_KEY, t);
    } catch {
      /* ignore */
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: Record<string, string[]>,
  ) {
    super(message);
  }
}

interface Opts {
  params?: Record<string, unknown>;
  body?: unknown;
  form?: FormData;
}

async function send(method: string, path: string, opts: Opts = {}): Promise<Response> {
  const url = new URL(BASE + path, window.location.origin);
  for (const [k, v] of Object.entries(opts.params ?? {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }

  const headers: Record<string, string> = {};
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;

  let body: BodyInit | undefined;
  if (opts.form) {
    body = opts.form; // the browser sets the multipart boundary
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }

  let res: Response;
  try {
    res = await fetch(url, { method, headers, body });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }

  if (!res.ok) {
    let message = 'Something went wrong. Please try again.';
    let details: Record<string, string[]> | undefined;
    try {
      const j = await res.json();
      message = j.error?.message ?? message;
      details = j.error?.details;
    } catch {
      /* non-JSON error body */
    }
    if (res.status === 401 && token && !path.startsWith('/auth/')) {
      tokenStore.clear();
      window.dispatchEvent(new Event('auth:expired'));
    }
    throw new ApiError(res.status, message, details);
  }
  return res;
}

async function json<T>(method: string, path: string, opts?: Opts): Promise<T> {
  const res = await send(method, path, opts);
  if (res.status === 204) return undefined as T;
  return (await res.json()).data as T;
}

export const api = {
  get: <T>(path: string, params?: Record<string, unknown>) => json<T>('GET', path, { params }),
  post: <T>(path: string, body?: unknown) => json<T>('POST', path, { body }),
  patch: <T>(path: string, body?: unknown) => json<T>('PATCH', path, { body }),
  delete: <T = void>(path: string, body?: unknown) => json<T>('DELETE', path, { body }),
  upload: <T>(path: string, form: FormData) => json<T>('POST', path, { form }),
  blob: async (path: string) => (await send('GET', path)).blob(),
};
