/**
 * Checks the signed note from Vatavan's shared sign-in (project/api/src/broker.ts) on a hosted family site.
 * Only used when wrangler.toml sets AUTH_BROKER and BROKER_PUBLIC_KEY (the hosted build does). Self-hosted
 * sites keep their own Google/Microsoft/Yahoo apps and never use this.
 */
const enc = new TextEncoder();
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

export type BrokerNote = { iss: string; aud: string; email: string; p: string; st: string; iat: number; exp: number };

/**
 * The verified email in a note, or why it's refused. Accepted only if: signed by the broker's key, issued by the
 * broker, meant for one of this family's sites, answering the request this browser started (st), and not expired.
 */
export async function checkNote(note: string, o: { publicKeyX: string; issuer: string; sites: string[]; state: string | null; now?: number }):
  Promise<{ email: string; site: string } | { error: string }> {
  const [payload, sig] = (note || '').split('.');
  if (!payload || !sig || !o.publicKeyX) return { error: 'malformed' };
  let ok = false;
  try {
    const key = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x: o.publicKeyX }, { name: 'Ed25519' }, false, ['verify']);
    ok = await crypto.subtle.verify('Ed25519', key, unb64u(sig), enc.encode(payload));
  } catch { ok = false; }
  if (!ok) return { error: 'bad_signature' };
  let n: BrokerNote;
  try { n = JSON.parse(new TextDecoder().decode(unb64u(payload))); } catch { return { error: 'malformed' }; }
  const now = (o.now ?? Date.now()) / 1000;
  if (n.iss !== o.issuer) return { error: 'bad_issuer' };
  if (!o.sites.includes(n.aud)) return { error: 'bad_audience' };
  if (typeof n.exp !== 'number' || n.exp < now) return { error: 'expired' };
  if (!o.state || n.st !== o.state) return { error: 'bad_state' };
  const email = String(n.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'no_email' };
  return { email, site: n.aud };
}
