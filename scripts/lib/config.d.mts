// Types for config.mjs (the website's tests read APP_ICONS from it).
export const COMMUNITIES: string[];
export const APP_ICONS: string[];
export function checkConfig(cfg: Record<string, unknown>, opts?: { communities?: string[] }): { ok: string[]; todo: string[]; free: boolean; blocking: string[] };
