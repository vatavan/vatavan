import { useEffect, useState } from 'react';
import type { Api } from '../lib/api';
import { useT } from '../lib/menulang';
import { SHARED } from '../lib/site';

/**
 * One account, many family trees (shared database, 0059): the other families this login belongs to, each at its own
 * address, and a way to start another. Only on sites Vatavan hosts on the shared database.
 */
export function YourFamilies({ api }: { api: Api }) {
  const t = useT();
  const [list, setList] = useState<{ slug: string; name: string | null; current: boolean }[]>([]);
  useEffect(() => {
    if (!SHARED || !api.myFamilies) return;
    let alive = true;
    api.myFamilies().then((l) => { if (alive) setList(l); }).catch(() => {});
    return () => { alive = false; };
  }, [api]);
  if (!SHARED) return null;
  const base = location.hostname.split('.').slice(1).join('.');
  const others = list.filter((f) => !f.current);
  return (
    <>
      <p className="navgroup">{t('Your families')}</p>
      {others.map((f) => (
        <a key={f.slug} className="navrow" href={`https://${f.slug}.${base}/`}>
          <span className="navtext">{f.name || f.slug}<small>{f.slug}.{base}</small></span>
        </a>
      ))}
      <a className="navrow" href={`https://${base}/#start`} rel="noopener">
        <span className="navtext">{t('Start another family tree')}</span>
      </a>
    </>
  );
}
