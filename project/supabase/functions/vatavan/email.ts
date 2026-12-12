// The one look for every email Vatavan itself sends (codes, warnings, records): the woven border and mango-leaf
// thoranam on top, the Vatavan logo, a clear headline, a big code or button when there is one, and a calm footer.
// Pictures are served from vatavan.com/email/ (no family data in them). Plain HTML tables so every inbox shows it.
const ART = 'https://vatavan.com/email';
const C = { page: '#fbf6ec', card: '#fffdf8', ink: '#15130e', ink2: '#5b554b', ink3: '#7a7266', line: '#eadfca', accent: '#b2401c', forest: '#0e1a10', soft: '#f2a93b' };
const FONT = `-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif`;
const MONO = `ui-monospace,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace`;
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export type Email = { headline: string; paras: string[]; preheader?: string; code?: string; codeNote?: string; button?: { label: string; href: string };
  /** label/value rows (a receipt), shown after the greeting; values are escaped here; a row whose label starts with '=' is the total */
  rows?: [string, string][];
  /** a one-click "stop these emails" link, shown small under the signature (reminders only) */
  optOut?: string };

/** paragraphs may hold simple trusted HTML (<b>, <i>, <a>) written by us; anything from people is escaped by the caller */
export function emailHtml(e: Email): string {
  const p = (html: string) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${C.ink2}">${html.replace(/<a /g, `<a style="color:${C.accent};text-decoration:underline" `)}</p>`;
  const code = e.code ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:6px 0 20px"><tr><td align="center" style="background:${C.forest};border-radius:18px;padding:22px 12px">
<div style="font-family:${MONO};font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:${C.soft};margin:0 0 8px">Your code</div>
<div style="font-family:${MONO};font-size:38px;line-height:1;font-weight:700;letter-spacing:10px;color:#ffffff">${esc(e.code)}</div>
${e.codeNote ? `<div style="font-family:${FONT};font-size:13px;color:#cfc4ae;margin:10px 0 0">${esc(e.codeNote)}</div>` : ''}</td></tr></table>` : '';
  const btn = e.button ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 22px"><tr><td style="background:${C.accent};border-radius:99px">
<a href="${esc(e.button.href)}" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:99px">${esc(e.button.label)} &rarr;</a></td></tr></table>` : '';
  const rows = e.rows?.length ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:4px 0 22px;border:1px solid ${C.line};border-radius:16px;border-collapse:separate">${e.rows.map(([k, v], i) => {
    const total = k.startsWith('='), label = total ? k.slice(1) : k, top = i ? `border-top:1px solid ${C.line};` : '';
    return `<tr><td style="${top}padding:11px 16px;font-family:${FONT};font-size:14px;color:${C.ink3}">${esc(label)}</td><td align="right" style="${top}padding:11px 16px;font-family:${FONT};font-size:${total ? 20 : 14}px;font-weight:${total ? 700 : 500};color:${C.ink}">${esc(v)}</td></tr>`;
  }).join('')}</table>` : '';
  const [hello, ...rest] = e.paras;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>Vatavan</title></head>
<body style="margin:0;padding:0;background:${C.page};-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(e.preheader || e.headline)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${C.page}"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:580px;background:${C.card};border-radius:24px;border:1px solid ${C.line}">
<tr><td style="padding:0;font-size:0;line-height:0"><img src="${ART}/border.png" width="580" alt="" style="display:block;width:100%;max-width:580px;height:auto;border:0;border-radius:24px 24px 0 0"></td></tr>
<tr><td style="padding:0;font-size:0;line-height:0"><img src="${ART}/thoranam.png" width="580" alt="" style="display:block;width:100%;max-width:580px;height:auto;border:0"></td></tr>
<tr><td style="padding:8px 32px 34px;font-family:${FONT}">
<img src="${ART}/logo.png" width="120" alt="Vatavan" style="display:block;width:120px;height:auto;border:0;margin:0 0 18px">
<h1 style="margin:0 0 18px;font-size:30px;line-height:1.15;font-weight:400;letter-spacing:-.02em;color:${C.ink}">${e.headline}</h1>
${hello ? p(hello) : ''}${rows}${code}${rest.map(p).join('')}${btn}
<p style="margin:26px 0 0;padding:18px 0 0;border-top:1px solid ${C.line};font-size:15px;line-height:1.55;color:${C.ink}">Warmly,<br><b>Vatavan</b><br><a href="mailto:hello@vatavan.com" style="color:${C.ink3};text-decoration:none">hello@vatavan.com</a></p>
${e.optOut ? `<p style="margin:14px 0 0;font-size:13px;line-height:1.5;color:${C.ink3}">Don’t want these reminders? <a href="${esc(e.optOut)}" style="color:${C.ink3};text-decoration:underline">Stop them</a>.</p>` : ''}
</td></tr></table>
<p style="max-width:540px;margin:18px auto 0;font-family:${FONT};font-size:12px;line-height:1.5;color:${C.ink3};text-align:center">
Vatavan builds and hosts a private website for one family. <a href="https://vatavan.com" style="color:${C.ink3}">vatavan.com</a><br>
We never ask for passwords, bank details or card numbers by email, and our links only ever go to vatavan.com.</p>
</td></tr></table></body></html>`;
}

export function emailText(e: Email): string {
  const plain = (s: string) => s.replace(/<br\s*\/?>/g, '\n').replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g, '$2 ($1)').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
  const [hello, ...rest] = e.paras;
  return [plain(e.headline), hello ? plain(hello) : null, e.rows?.length ? e.rows.map(([k, v]) => `${k.replace(/^=/, '')}: ${v}`).join('\n') : null, e.code ? `Your code: ${e.code}${e.codeNote ? ` (${e.codeNote})` : ''}` : null,
    ...rest.map(plain), e.button ? `${e.button.label}: ${e.button.href}` : null,
    'Warmly,\nVatavan · hello@vatavan.com', e.optOut ? `Don’t want these reminders? Stop them: ${e.optOut}` : null, '--\nVatavan builds and hosts a private website for one family. We never ask for passwords, bank details or card numbers by email.']
    .filter(Boolean).join('\n\n');
}
