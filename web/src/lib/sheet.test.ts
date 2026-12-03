import { describe, expect, it } from 'vitest';
import { parseCsv, rowsToRecords } from '../../../scripts/lib/sheet.mjs';
import { importPayload } from './sheet';

// Made-up people only.
const CSV = `ID,First name,Surname,Gender,Father,Mother,Spouse,Birth date,Living,City,Phone
P1,Ravi,Kumar,M,,,P2,1950,No,Pune,+91 90000 00000
P2,Lata,Kumar,F,,,,1955,Yes,Pune,
P3,Anu,Kumar,F,P1,P2,,12-03-1980,Yes,Delhi,+91 90000 00001`;

describe('Set up your family: the sheet', () => {
  const rec = rowsToRecords(parseCsv(CSV));
  it('reads people, parents and couples with no problems', () => {
    expect(rec.problems).toEqual([]);
    expect(rec.persons.map((p) => p.id)).toEqual(['P1', 'P2', 'P3']);
    expect(rec.links).toHaveLength(2);
    expect(rec.partners).toHaveLength(1);
  });
  it('never sends phone numbers, emails or addresses, and keeps full birth dates out of the tree', () => {
    const p = importPayload(rec);
    expect(JSON.stringify(p)).not.toContain('90000');
    expect(p.persons.every((x) => !x.sort_key || /^\d{4}\.\d{3}$/.test(x.sort_key))).toBe(true);
    expect(p.fields.some((f) => f.field === 'birth_date' && f.visibility === 'close')).toBe(true);   // living: close family only
  });
});
