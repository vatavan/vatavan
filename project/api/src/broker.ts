/**
 * The shared sign-in for hosted family sites (Dec 2026). Google, Microsoft and Yahoo know only one address,
 * api.vatavan.com, so a new family site needs no registration with them. After the person signs in with the
 * provider here, this helper hands the family's own helper (<slug>-api.vatavan.com) a short signed note:
 * "this email was verified by <provider>, for <site>, answering your request <st>, valid for 2 minutes".
 * The family's helper checks the signature with our public key (reminders/src/broker.ts) and signs the person
 * in on its own database. The note grants nothing by itself: invitations still decide what anyone sees.
 *
 * Signed with Ed25519. The private key is derived from SIGNUP_KEY (no extra secret to manage); the public key
 * is published at GET /oauth/broker-key and copied into each family's helper when it is built.
 */
const enc = new TextEncoder();
export const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const BROKER_ISSUER = 'https://api.vatavan.com';
export const HOSTED_DOMAIN = 'vatavan.com';
// 2–30 characters: two-letter addresses are given by Vatavan (project 0035)
export const SLUG = /^[a-z](?:[a-z0-9]|-(?!-)){0,28}[a-z0-9]$/;
// PKCS#8 wrapping of a raw 32-byte Ed25519 seed (RFC 8410)
const PKCS8_PREFIX = Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]);

async function seed(secret: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode('vatavan-broker-ed25519-v1')));
}
async function privateKey(secret: string) {
  const s = await seed(secret), der = new Uint8Array(PKCS8_PREFIX.length + 32);
  der.set(PKCS8_PREFIX); der.set(s, PKCS8_PREFIX.length);
  return crypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, true, ['sign']);
}
/** The public half, as published at /oauth/broker-key: { kty: 'OKP', crv: 'Ed25519', x } */
export async function publicJwk(secret: string): Promise<{ kty: string; crv: string; x: string }> {
  const jwk = await crypto.subtle.exportKey('jwk', await privateKey(secret)) as JsonWebKey;
  return { kty: 'OKP', crv: 'Ed25519', x: String(jwk.x) };
}

export type Assertion = { iss: string; aud: string; email: string; p: string; st: string; iat: number; exp: number };
/** "<payload>.<signature>", both base64url */
export async function signAssertion(secret: string, a: Omit<Assertion, 'iss' | 'iat' | 'exp'>, now = Date.now()): Promise<string> {
  const body: Assertion = { iss: BROKER_ISSUER, ...a, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 120 };
  const payload = b64u(enc.encode(JSON.stringify(body)));
  return `${payload}.${b64u(await crypto.subtle.sign('Ed25519', await privateKey(secret), enc.encode(payload)))}`;
}
export const familySite = (slug: string) => `https://${slug}.${HOSTED_DOMAIN}`;
export const familyHelper = (slug: string) => `https://${slug}-api.${HOSTED_DOMAIN}`;
