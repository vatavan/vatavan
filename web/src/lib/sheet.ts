// Reads the family sheet (Excel or CSV) inside the browser for Set up your family. The file itself is never uploaded:
// only the people, parents, couples and details it describes are sent, and never phone numbers, emails or addresses.
import { COLUMNS, norm, parseCsv, rowsToRecords, text, type SheetRecords, type SheetRow } from '../../../scripts/lib/sheet.mjs';

export type { SheetRecords } from '../../../scripts/lib/sheet.mjs';

export async function readSheetFile(file: File): Promise<SheetRow[]> {
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text());
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Please choose an Excel file (.xlsx) or a CSV file. In Google Sheets: File → Download → Microsoft Excel (.xlsx).');
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  for (const ws of wb.worksheets) {
    const head: string[] = [];
    ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => { head[i] = text(c.value); });
    if (!head.some((h) => COLUMNS.given_name.includes(norm(h)))) continue;
    const rows: SheetRow[] = [];
    ws.eachRow({ includeEmpty: true }, (row, i) => {
      if (i === 1) return;
      const o: SheetRow = {};
      head.forEach((h, j) => { if (h) o[h] = text(row.getCell(j).value); });
      rows.push(o);
    });
    while (rows.length && Object.values(rows[rows.length - 1]).every((v) => v === '')) rows.pop();
    return rows;
  }
  throw new Error('No sheet with a "First name" column was found. Use the Family sheet from the template.');
}

/** The sheet as tree records, with plain-language problems (to fix) and notes (good to know). */
export async function checkSheet(file: File): Promise<SheetRecords> {
  return rowsToRecords(await readSheetFile(file));
}

/** What import_family receives: tree records only (the database refuses contact fields anyway). */
export const importPayload = (r: SheetRecords) => ({
  persons: r.persons.map(({ death_place: _d, ...p }) => p),
  links: r.links,
  partners: r.partners.map(({ place: _p, ...p }) => p),
  fields: r.fields.filter((f) => !['phone', 'email', 'address'].includes(f.field)),
});
