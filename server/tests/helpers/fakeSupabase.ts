/**
 * A tiny stand-in for the Supabase client so API tests run instantly and offline.
 *
 * You tell it what each table (or database function) should answer, run a request
 * through the real Express app, then check the status code and which writes happened.
 * The real database rules (the overlap constraint) are tested separately in
 * supabase/tests/overlap.test.sql; here we test that the API reacts correctly to them.
 */
type DbError = { code?: string; message: string } | null;
export interface Result {
  data?: unknown;
  error?: DbError;
  count?: number | null;
}

const MUTATIONS = new Set(['insert', 'update', 'delete', 'upsert']);

class FakeDb {
  private results = new Map<string, Result>();
  private rpcResults = new Map<string, Result>();
  calls: { table: string; op: string; args: unknown[] }[] = [];
  rpcCalls: { name: string; args: any }[] = [];

  reset() {
    this.results.clear();
    this.rpcResults.clear();
    this.calls = [];
    this.rpcCalls = [];
  }

  /** What `table` answers. `op` is the write being done (select is the default). */
  on(table: string, result: Result, op: 'select' | 'insert' | 'update' | 'delete' = 'select') {
    this.results.set(`${table}.${op}`, result);
  }

  /** What a database function (supabase.rpc) answers. */
  onRpc(name: string, result: Result) {
    this.rpcResults.set(name, result);
  }

  lookup(key: string, rpc = false) {
    const r = (rpc ? this.rpcResults : this.results).get(key) ?? {};
    return { data: r.data ?? null, error: r.error ?? null, count: r.count ?? null };
  }

  writesTo(table: string, op: string) {
    return this.calls.filter((c) => c.table === table && c.op === op);
  }
}

export const db = new FakeDb();

/** Any chain of .select().eq().order()... works; awaiting it returns the configured answer. */
function chain(resolve: () => ReturnType<FakeDb['lookup']>, onMutation?: (op: string, args: unknown[]) => void) {
  const proxy: any = new Proxy(function () {}, {
    get(_t, prop: string) {
      if (prop === 'then') {
        return (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) => Promise.resolve(resolve()).then(ok, fail);
      }
      return (...args: unknown[]) => {
        onMutation?.(prop, args);
        return proxy;
      };
    },
  });
  return proxy;
}

export const fake = {
  from(table: string) {
    let op = 'select';
    return chain(
      () => db.lookup(`${table}.${op}`),
      (method, args) => {
        if (MUTATIONS.has(method)) {
          op = method;
          db.calls.push({ table, op: method, args });
        }
      },
    );
  },
  rpc(name: string, args?: unknown) {
    db.rpcCalls.push({ name, args });
    return chain(() => db.lookup(name, true));
  },
  storage: {
    from: () => ({
      upload: async () => ({ error: null }),
      remove: async () => ({ error: null }),
      getPublicUrl: (p: string) => ({ data: { publicUrl: `http://localhost/storage/${p}` } }),
    }),
  },
};
