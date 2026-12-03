// Types for sheet.mjs, so the family site (TypeScript) can share the reader with the command line and the wizard.
export interface SheetPerson { id: string; given_name: string; surname: string; birth_surname: string; gender: string; birth_year: number | null; is_living: boolean; death_date: string | null; death_place: null; sort_key: string | null }
export interface SheetLink { child_id: string; parent_id: string; kind: string }
export interface SheetPartner { person_a: string; person_b: string; kind: string; is_current: boolean; start_date: string | null; place: null }
export interface SheetField { person_id: string; field: string; value: string; visibility: 'family' | 'close' | 'private' }
export interface SheetRecords { persons: SheetPerson[]; links: SheetLink[]; partners: SheetPartner[]; fields: SheetField[]; problems: string[]; notes: string[] }
export type SheetRow = Record<string, string | number | null>;
export const COLUMNS: Record<string, string[]>;
export function norm(s: unknown): string;
export function text(v: unknown): string;
export function parseDate(v: unknown): { value: string | null; bad?: boolean };
export function rowsToRecords(rows: SheetRow[], opts?: { firstRow?: number }): SheetRecords;
export function parseCsv(t: string): SheetRow[];
