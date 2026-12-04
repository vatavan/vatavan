#!/usr/bin/env node
// vatavan.com itself (not the family sites): serve it from Cloudflare Pages (project vatavan-site) and harden the zone.
// Idempotent; run by .github/workflows/site-dns.yml with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Prints no secrets.
// Steps: Pages custom domain vatavan.com → apex CNAME to vatavan-site.pages.dev (proxied, replacing GitHub's A records)
// → www to the same → CAA (only the certificate authorities Cloudflare and GitHub use, reports to security@)
// → root SPF -all → DMARC quarantine → TLS 1.2+ and HTTPS only → DNSSEC on.
const { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT } = process.env;
const ZONE_NAME = 'vatavan.com', PROJECT = 'vatavan-site', TARGET = `${PROJECT}.pages.dev`;
const DRY = process.argv.includes('--dry');
async function cf(method, path, body) {
  const r = await fetch('https://api.cloudflare.com/client/v4' + path, { method, headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!j.success) throw new Error(`${method} ${path.replace(/\/[0-9a-f]{32}/g, '/…')}: ${(j.errors || []).map((e) => e.code + ' ' + e.message).join('; ') || r.status}`);
  return j.result;
}
const say = (s) => console.log((DRY ? '[dry] ' : '') + s);
const zone = (await cf('GET', `/zones?name=${ZONE_NAME}`))[0];
if (!zone) throw new Error('zone not found');
const Z = `/zones/${zone.id}`;
const records = await cf('GET', `${Z}/dns_records?per_page=200`);
const find = (type, name) => records.filter((r) => r.type === type && r.name === name);

// 1. the Pages project answers for vatavan.com
const domains = await cf('GET', `/accounts/${ACCOUNT}/pages/projects/${PROJECT}/domains`);
if (!domains.some((d) => d.name === ZONE_NAME)) { say('Adding vatavan.com to the Pages project'); if (!DRY) await cf('POST', `/accounts/${ACCOUNT}/pages/projects/${PROJECT}/domains`, { name: ZONE_NAME }); }
else say('vatavan.com is already on the Pages project');
// 2. apex: GitHub's A records out, a proxied CNAME to Pages in (Cloudflare flattens it)
const apexA = find('A', ZONE_NAME).concat(find('AAAA', ZONE_NAME));
const apexC = find('CNAME', ZONE_NAME)[0];
if (!apexC) {
  for (const r of apexA) { say(`Removing ${r.type} ${r.content}`); if (!DRY) await cf('DELETE', `${Z}/dns_records/${r.id}`); }
  say(`Pointing vatavan.com at ${TARGET}`); if (!DRY) await cf('POST', `${Z}/dns_records`, { type: 'CNAME', name: ZONE_NAME, content: TARGET, proxied: true, comment: 'vatavan.com on Cloudflare Pages (site-dns.mjs)' });
} else if (apexC.content !== TARGET) { say(`Repointing vatavan.com at ${TARGET}`); if (!DRY) await cf('PATCH', `${Z}/dns_records/${apexC.id}`, { content: TARGET, proxied: true }); }
else say('vatavan.com already points at Pages');
// 3. www: to Pages as well (the Redirect Rule still sends it to vatavan.com)
const www = find('CNAME', 'www.' + ZONE_NAME)[0];
if (www && www.content !== TARGET) { say('Repointing www at Pages'); if (!DRY) await cf('PATCH', `${Z}/dns_records/${www.id}`, { content: TARGET, proxied: true }); }
// 4. CAA: only these authorities may issue certificates for vatavan.com and its subdomains
const CAA = [['issue', 'letsencrypt.org'], ['issue', 'pki.goog'], ['issue', 'ssl.com'], ['issue', 'sectigo.com'], ['issue', 'digicert.com'],
  ['issuewild', 'letsencrypt.org'], ['issuewild', 'pki.goog'], ['issuewild', 'ssl.com'], ['issuewild', 'sectigo.com'], ['issuewild', 'digicert.com'],
  ['iodef', 'mailto:security@vatavan.com']];
const haveCaa = find('CAA', ZONE_NAME);
for (const [tag, value] of CAA) {
  if (haveCaa.some((r) => r.data?.tag === tag && r.data?.value === value)) continue;
  say(`CAA ${tag} ${value}`); if (!DRY) await cf('POST', `${Z}/dns_records`, { type: 'CAA', name: ZONE_NAME, data: { flags: 0, tag, value } });
}
// 5. SPF: the root domain sends no mail of its own (Resend sends from mail.vatavan.com)
const spf = find('TXT', ZONE_NAME).find((r) => /v=spf1/.test(r.content));
if (spf && /~all/.test(spf.content)) { say('SPF ~all → -all'); if (!DRY) await cf('PATCH', `${Z}/dns_records/${spf.id}`, { content: spf.content.replace('~all', '-all') }); }
// 6. DMARC: quarantine mail that pretends to be from vatavan.com (Resend's mail from mail.vatavan.com is DKIM-aligned);
//    keeps Cloudflare's report address (DMARC Management)
const dmarc = find('TXT', '_dmarc.' + ZONE_NAME)[0];
// after a clean week of reports, --dmarc-reject takes it the last step (p=quarantine → p=reject)
const DMARC_TO = process.argv.includes('--dmarc-reject') ? 'reject' : 'quarantine';
const dmarcNow = dmarc && (dmarc.content.match(/p=(none|quarantine|reject)/) || [])[1];
if (dmarc && dmarcNow && dmarcNow !== 'reject' && dmarcNow !== DMARC_TO) {
  const v = dmarc.content.replace(/^"|"$/g, '').replace('p=' + dmarcNow, 'p=' + DMARC_TO);
  say(`DMARC p=${dmarcNow} → p=${DMARC_TO}`); if (!DRY) await cf('PATCH', `${Z}/dns_records/${dmarc.id}`, { content: v });
}
// 7. TLS: 1.2 or newer only, 1.3 on, every http request sent to https
for (const [id, value] of [['min_tls_version', '1.2'], ['tls_1_3', 'on'], ['always_use_https', 'on'], ['automatic_https_rewrites', 'on']]) {
  try {
    const cur = await cf('GET', `${Z}/settings/${id}`);
    if (cur.value !== value) { say(`${id}: ${cur.value} → ${value}`); if (!DRY) await cf('PATCH', `${Z}/settings/${id}`, { value }); }
  } catch (e) { console.log(`${id}: ${e.message} (set it in the dashboard: SSL/TLS → Edge Certificates)`); }
}
// 8. DNSSEC
try {
  const d = await cf('GET', `${Z}/dnssec`);
  if (d.status !== 'active' && d.status !== 'pending') { say('Turning DNSSEC on'); if (!DRY) await cf('PATCH', `${Z}/dnssec`, { status: 'active' }); }
  else say(`DNSSEC is ${d.status}`);
} catch (e) { console.log('DNSSEC: ' + e.message + ' (turn it on in the dashboard: DNS → Settings)'); }
say('Done.');
