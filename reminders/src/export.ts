import type { R2Like } from './photos';
// Hosted sites (Vatavan): when a site closes because no plan was chosen after the trial, Vatavan's backend asks this
// helper (POST /export/run, with the site's own STANDING_KEY) to copy the family's records out before the site is deleted:
// the family tree file (GEDCOM), a printable family tree (HTML) and every shared photograph with its caption.
// Each piece goes into Vatavan's private closing-exports bucket through one-off upload addresses the backend gives out,
// only long enough to be emailed to the admin; the backend deletes it as soon as the last email is sent. Called again and again with a cursor until everything is copied.
// The same rules as Print or save: never contact details or horoscope notes; living people only by name, and
// "Private" for anyone whose consent says no to family books and backups.
import { toGedcom } from '../../web/src/lib/gedcom';
import type { ParentLink, Partnership, Person, ProfileField } from '../../web/src/lib/types';
import { S } from './site';
import { serverHeaders } from './keys';

export interface ExportEnv { AUTH_BROKER?: string; STANDING_KEY?: string; SUPABASE_URL?: string; SUPABASE_SERVICE_KEY?: string; PHOTOS?: R2Like }
export interface Photo { path: string; caption: string | null; taken_year: number | null }
const PER_CALL = 25;   // photographs copied per call (each one streams; the backend calls again)
const SKIP_FIELDS = new Set(['phone', 'email', 'address', 'horoscope', 'whatsapp', 'mobile']);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const nameOf = (p: Person) => [p.given_name, p.surname].filter(Boolean).join(' ').trim() || 'Unnamed';

/** A printable family tree: everyone under the family's founders, partners beside them; living people by name only. */
export function treeHtml(persons: Person[], links: ParentLink[], partners: Partnership[], leftOut: Set<string>, family: string, today = new Date()): string {
  const byId = new Map(persons.map((p) => [p.id, p]));
  const parents = new Map<string, string[]>(), kids = new Map<string, string[]>(), mates = new Map<string, string[]>();
  for (const l of links) { (parents.get(l.child_id) || parents.set(l.child_id, []).get(l.child_id)!).push(l.parent_id); (kids.get(l.parent_id) || kids.set(l.parent_id, []).get(l.parent_id)!).push(l.child_id); }
  for (const pt of partners) for (const [a, b] of [[pt.person_a, pt.person_b], [pt.person_b, pt.person_a]]) (mates.get(a) || mates.set(a, []).get(a)!).push(b);
  const label = (id: string) => {
    const p = byId.get(id); if (!p) return '';
    if (p.is_living && leftOut.has(id)) return 'Private';
    const years = p.is_living ? '' : [p.birth_year || '', p.death_date && /^\d{4}/.test(p.death_date) ? p.death_date.slice(0, 4) : ''].filter(Boolean).join('–');
    return esc(nameOf(p)) + (years ? ` <small>(${years}${p.birth_year && !p.death_date ? '–' : ''})</small>` : '');
  };
  const seen = new Set<string>();
  const sortKey = (id: string) => byId.get(id)?.sort_key || '9999';
  const node = (id: string): string => {
    if (seen.has(id)) return ''; seen.add(id);
    const ms = (mates.get(id) || []).filter((m) => byId.has(m));
    ms.forEach((m) => seen.add(m));
    const children = [...new Set([id, ...ms].flatMap((x) => kids.get(x) || []))].filter((c) => !seen.has(c)).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    return `<li><span class="p">${label(id)}</span>${ms.map((m) => ` <span class="m">&amp; ${label(m)}</span>`).join('')}${children.length ? `<ul>${children.map(node).join('')}</ul>` : ''}</li>`;
  };
  // founders: no parents in the tree, and not someone who married into a family that has parents here
  const roots = persons.filter((p) => !(parents.get(p.id) || []).length && !(mates.get(p.id) || []).some((m) => (parents.get(m) || []).length))
    .sort((a, b) => (a.sort_key || '9999').localeCompare(b.sort_key || '9999')).map((p) => p.id);
  const body = roots.map(node).join('') + persons.filter((p) => !seen.has(p.id)).map((p) => node(p.id)).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(family)} · family tree</title><style>body{font:16px/1.5 Georgia,serif;color:#3b1e0e;background:#fff8ee;max-width:900px;margin:auto;padding:24px}
h1{font-weight:400}ul{list-style:none;padding-left:22px;border-left:2px solid #f2a33a;margin:4px 0}li{margin:4px 0}.p{font-weight:600}.m{color:#6e4b35}small{color:#7e5f4a}
@media print{body{background:#fff}}</style></head><body><h1>${esc(family)}</h1>
<p>The family tree, as it was on ${today.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}. ${persons.length} people. Living relatives are shown by name only.</p>
<ul>${body}</ul><p><small>Made by Vatavan. Open the .ged file in any family-tree app to keep building it.</small></p></body></html>`;
}

async function rest<T>(env: ExportEnv, path: string): Promise<T> {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { headers: serverHeaders(env.SUPABASE_SERVICE_KEY!), signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${path.split('?')[0]}: ${r.status}`);
  return (await r.json()) as T;
}

/** One-off upload addresses from Vatavan's backend, for these file names inside this closing's folder. */
async function uploadUrls(env: ExportEnv, slug: string, exportId: string, paths: string[], fetcher: typeof fetch): Promise<Record<string, string>> {
  const r = await fetcher(`${env.AUTH_BROKER!.replace(/\/$/, '')}/closing/upload-urls`, { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-standing-key': env.STANDING_KEY! },
    body: JSON.stringify({ slug, export_id: exportId, paths }), signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`upload addresses: ${r.status}`);
  return ((await r.json()) as { urls: Record<string, string> }).urls;
}
async function put(url: string, body: BodyInit, type: string, fetcher: typeof fetch) {
  const r = await fetcher(url, { method: 'PUT', headers: { 'content-type': type, 'x-upsert': 'true' }, body, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`upload: ${r.status}`);
}

export const photoName = (i: number, p: Photo) => `photos/${String(i + 1).padStart(4, '0')}${(p.path.match(/\.[a-z0-9]{2,5}$/i)?.[0] || '.jpg').toLowerCase()}`;

/** POST /export/run {export_id, cursor}: copies the next batch; answers what it copied and where to carry on. */
export async function exportRun(req: Request, env: ExportEnv, fetcher: typeof fetch = fetch, today = new Date()): Promise<Response> {
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (!env.AUTH_BROKER || !env.STANDING_KEY || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return json({ error: 'Not found' }, 404);
  const got = req.headers.get('x-standing-key') || '';
  if (got.length !== env.STANDING_KEY.length || !timingSafe(got, env.STANDING_KEY)) return json({ error: 'Not allowed' }, 403);
  const b = (await req.json().catch(() => ({}))) as { export_id?: string; cursor?: number };
  const exportId = String(b.export_id || '');
  if (!/^[0-9a-f-]{36}$/.test(exportId)) return json({ error: 'No export id' }, 400);
  const cursor = Math.max(0, Number(b.cursor) || 0);
  const slug = new URL(S.SITE_URL).hostname.split('.')[0];
  const files: { path: string; caption?: string | null; year?: number | null; kind: string; size?: number }[] = [];
  // every photograph the family shared, then the home page's family photos
  const album = await rest<Photo[]>(env, 'photos?select=path,caption,taken_year&order=created_at.asc');
  const info = await rest<{ hero_photos: { path: string; caption?: string }[] | null }[]>(env, 'family_info?select=hero_photos&limit=1').catch(() => []);
  const photos: Photo[] = [...album, ...((info[0]?.hero_photos || []).map((h) => ({ path: h.path, caption: h.caption || null, taken_year: null })))];
  if (cursor === 0) {
    const [persons, links, partners, fields, left] = await Promise.all([
      rest<Person[]>(env, 'persons?select=*'), rest<ParentLink[]>(env, 'parent_links?select=child_id,parent_id,kind'),
      rest<Partnership[]>(env, 'partnerships?select=*'), rest<ProfileField[]>(env, 'profile_fields?select=person_id,field,value,visibility&visibility=neq.private'),
      fetch(`${env.SUPABASE_URL}/rest/v1/rpc/export_left_out`, { method: 'POST', headers: serverHeaders(env.SUPABASE_SERVICE_KEY, true), body: '{}' }).then((r) => r.ok ? r.json() as Promise<string[]> : []),
    ]);
    const living = new Set(persons.filter((p) => p.is_living).map((p) => p.id));
    const leftOut = new Set<string>(left as string[]);
    const safeFields = fields.filter((f) => !SKIP_FIELDS.has(String(f.field)) && !living.has(f.person_id));
    const ged = toGedcom({ persons, links, partners, fields: safeFields, leftOut, livingDetails: false, canShowCouple: () => false, by: S.FAMILY, today });
    const html = treeHtml(persons, links, partners, leftOut, S.FAMILY, today);
    const urls = await uploadUrls(env, slug, exportId, ['family-tree.ged', 'family-tree.html'], fetcher);
    await put(urls['family-tree.ged'], ged, 'text/plain; charset=utf-8', fetcher);
    await put(urls['family-tree.html'], html, 'text/html; charset=utf-8', fetcher);
    files.push({ path: 'family-tree.ged', kind: 'gedcom' }, { path: 'family-tree.html', kind: 'tree' });
  }
  const batch = photos.slice(cursor, cursor + PER_CALL);
  if (batch.length) {
    const names = batch.map((p, k) => photoName(cursor + k, p));
    const urls = await uploadUrls(env, slug, exportId, names, fetcher);
    for (let k = 0; k < batch.length; k++) {
      // shared Worker: the family's R2 folder; a family's own helper: Supabase Storage
      let bytes: ArrayBuffer, type = 'image/jpeg';
      if (env.PHOTOS && S.ID) {
        const o = await env.PHOTOS.get(`${S.ID}/${batch[k].path}`);
        if (!o) continue;   // a missing file is skipped, never stops the copy
        bytes = await new Response(o.body).arrayBuffer(); type = o.httpMetadata?.contentType || type;
      } else {
        const src = await fetch(`${env.SUPABASE_URL}/storage/v1/object/photos/${batch[k].path.split('/').map(encodeURIComponent).join('/')}`, { headers: serverHeaders(env.SUPABASE_SERVICE_KEY), signal: AbortSignal.timeout(60_000) });
        if (!src.ok) continue;
        bytes = await src.arrayBuffer(); type = src.headers.get('content-type') || type;
      }
      await put(urls[names[k]], bytes, type, fetcher);
      files.push({ path: names[k], caption: batch[k].caption, year: batch[k].taken_year, kind: 'photo', size: bytes.byteLength });
    }
  }
  const next = cursor + batch.length;
  return json({ files, next, done: next >= photos.length, total: photos.length });
}

function timingSafe(a: string, b: string) { let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
