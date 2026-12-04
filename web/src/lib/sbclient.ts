import { AuthClient, type GoTrueClientOptions } from '@supabase/auth-js';
import { PostgrestClient } from '@supabase/postgrest-js';
import { StorageClient } from '@supabase/storage-js';

/**
 * A slim Supabase client: sign-in, database and photo storage only. It is put together exactly as
 * supabase-js 2.119 does it (`SupabaseClient` constructor, `fetchWithAuth`), minus the realtime and
 * functions parts the website never uses. That keeps ~300 KB of library code out of the first
 * download (launch checklist, Dec 2026). The requests are identical, so the family's API address
 * (the helper's proxy) and the database's row-level security see no difference.
 */
type AuthOpts = Pick<GoTrueClientOptions, 'persistSession' | 'autoRefreshToken' | 'detectSessionInUrl' | 'flowType' | 'storageKey' | 'storage'>;

/** apikey on every request; Bearer = the signed-in session, else the key (as supabase-js does for data and storage) */
export function authFetch(key: string, token: () => Promise<string | null>, base: typeof fetch = (...a) => fetch(...a)): typeof fetch {
  return async (input, init) => {
    const t = await token();
    const headers = new Headers(init?.headers);
    if (!headers.has('apikey')) headers.set('apikey', key);
    if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${t ?? key}`);
    return base(input, { ...init, headers });
  };
}

export function makeClient(url: string, key: string, auth: AuthOpts) {
  const base = new URL(url.endsWith('/') ? url : url + '/');
  const headers = { 'X-Client-Info': 'supabase-js/2.119.0; fam-slim' };
  const authClient = new AuthClient({
    url: new URL('auth/v1', base).href,
    headers: { Authorization: `Bearer ${key}`, apikey: key, ...headers },
    ...auth,
  });
  const token = async () => (await authClient.getSession()).data.session?.access_token ?? null;
  const f = authFetch(key, token);
  const rest = new PostgrestClient(new URL('rest/v1', base).href, { headers, schema: 'public', fetch: f });
  const storage = new StorageClient(new URL('storage/v1', base).href, headers, f);
  return {
    auth: authClient,
    storage,
    from: (relation: string) => rest.from(relation),
    rpc: (fn: string, args?: Record<string, unknown>, options?: Parameters<typeof rest.rpc>[2]) => rest.rpc(fn, args, options),
  };
}
export type SlimClient = ReturnType<typeof makeClient>;
