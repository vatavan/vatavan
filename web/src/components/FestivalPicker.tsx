import { FESTIVAL_GROUPS, FESTIVAL_SECTIONS, type FestivalGroup } from '../lib/community';

const LABEL = Object.fromEntries(FESTIVAL_GROUPS) as Record<FestivalGroup, string>;

/** "Which festivals does your family keep?": faiths, then regions, then national days. Several can be on at once,
 *  so a family with more than one faith sees all of its festivals. It decides only what the calendar, greetings and
 *  reminders show; nobody's faith is recorded. */
export function FestivalPicker({ value, onChange }: { value: readonly FestivalGroup[]; onChange: (v: FestivalGroup[]) => void }) {
  const toggle = (g: FestivalGroup) => onChange(value.includes(g) ? value.filter((x) => x !== g) : [...value, g]);
  return (
    <div className="festpicker">
      {FESTIVAL_SECTIONS.map((s) => (
        <fieldset key={s.title} className="festsec">
          <legend>{s.title}</legend>
          <div className="festchips">
            {s.groups.map((g) => (
              <label key={g} className={`festchip${value.includes(g) ? ' on' : ''}`}>
                <input type="checkbox" checked={value.includes(g)} onChange={() => toggle(g)} /> {LABEL[g]}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
