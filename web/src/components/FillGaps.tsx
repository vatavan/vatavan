import { useState } from 'react';
import { useStore } from '../lib/store';
import { firstName, fullName } from '../lib/format';
import { gapKey, gapsNear, type Gap } from '../lib/gaps';
import { draft, relationToMe } from '../lib/wishes';
import { ADMIN, FAMILY, DOMAIN } from '../lib/site';
import { siteUrl } from '../lib/invite';
import { SITE } from './SiteAdmin';
import { go } from './common';
import { AddRelativeSheet } from './Sheets';

/**
 * Home: "Help fill in the tree." Up to three gaps near you (who a cousin married, whether a couple has children).
 * Stewards add the answer straight away; everyone else tells the family admin in one tap, or forwards the question
 * on WhatsApp to someone who'd know. Nothing about the answer is stored until a steward or admin adds it.
 */
const KEY = 'fam.gaps.skip';
const skipped = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };

export function FillGaps() {
  const { family, myId, amMinor, isSteward, fieldsOf } = useStore();
  const [skip, setSkip] = useState<string[]>(skipped);
  const [add, setAdd] = useState<Gap | null>(null);
  if (!myId || amMinor || !family.byId.has(myId)) return null;
  const single = (id: string) => ['single', 'widowed'].includes(String(fieldsOf(id).marital_status?.value || ''));
  const gaps = gapsNear(family, myId, { year: new Date().getFullYear(), single, limit: 20 }).filter((g) => !skip.includes(gapKey(g))).slice(0, 3);
  if (!gaps.length) return null;
  const name = (id?: string) => (id ? fullName(family.byId.get(id)) : '');
  const question = (g: Gap) => g.kind === 'spouse'
    ? `Is ${name(g.id)} married? Who to?`
    : `Do ${firstName(family.byId.get(g.id))} and ${firstName(family.byId.get(g.other || ''))} have children?`;
  const hide = (g: Gap) => { const next = [...skip, gapKey(g)]; setSkip(next); try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage off */ } };
  const tellAdmin = (g: Gap) => {
    const text = `For the family tree (${DOMAIN}): ${question(g)}\n\nAnswer: `;
    if (ADMIN.wa) { window.open(`https://wa.me/${ADMIN.wa}?text=${encodeURIComponent(text)}`, '_blank', 'noopener'); return; }
    draft.person = SITE; draft.text = text; go('chat/' + SITE);
  };
  const forward = (g: Gap) => `https://wa.me/?text=${encodeURIComponent(`🌳 Helping complete our family tree on ${FAMILY}: ${question(g)}\n\nIf you know, tell me, or see the tree here: ${siteUrl()}/#/p/${g.id}`)}`;

  return (
    <section className="section bring">
      <div className="gap-card">
        <h3 className="sec-title" style={{ fontSize: 28 }}>Help fill in the tree.</h3>
        <p>You may know what the tree doesn’t. Answer what you can, or ask someone who’d know.</p>
        <ul className="bring-list">
          {gaps.map((g) => {
            const rel = relationToMe(family, g.id, myId);
            return (
              <li key={gapKey(g)}>
                <a className="bring-who" href={`#/p/${g.id}`}><b>{question(g)}</b>{rel && <small>{rel.replace(/^your /, 'Your ')}</small>}</a>
                <span className="bring-acts">
                  {isSteward
                    ? <button className="pill small" onClick={() => setAdd(g)}>{g.kind === 'spouse' ? 'Add husband or wife' : 'Add a child'}</button>
                    : <button className="pill small" onClick={() => tellAdmin(g)}>I know</button>}
                  <a className="pill small ghost" href={forward(g)} target="_blank" rel="noopener noreferrer">Ask on WhatsApp</a>
                  <button className="tlink small nochev" onClick={() => hide(g)}>Not sure</button>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      {add && <AddRelativeSheet id={add.id} initialKind={add.kind === 'spouse' ? 'spouse' : 'child'} onClose={() => setAdd(null)} />}
    </section>
  );
}
