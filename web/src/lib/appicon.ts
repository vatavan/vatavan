// The app icon a family's phones show (Dec 2026). Plain data, shared with the Worker (reminders/src/index.ts picks the
// files per family) and the build (web/vite.config.ts for one-family sites). Every style is drawn by `npm run icon-art`
// into web/public/icons/<style>/ (components/AppIconArt.tsx); none carries a family's name or a person.
//
// A family's admin picks one in Set up your family → App icon (family_info.app_icon, 0076); until then the icon follows
// the family's traditions, the same way the faint floor art does (lib/motif.ts).
import { MOTIF } from './motif';

export const APP_ICONS = ['banyan', 'gopuram', 'kolam', 'rangoli', 'alpana', 'jali', 'vine', 'diya', 'lotus'] as const;
export type AppIcon = (typeof APP_ICONS)[number];

export const APP_ICON_NAME: Record<AppIcon, string> = {
  banyan: 'Banyan', gopuram: 'Gopuram', kolam: 'Kolam', rangoli: 'Rangoli', alpana: 'Alpana',
  jali: 'Jali', vine: 'Vine', diya: 'Diya', lotus: 'Lotus',
};
export const APP_ICON_LINE: Record<AppIcon, string> = {
  banyan: 'The tree that grows new trunks from its branches',
  gopuram: 'A temple tower, as in South India',
  kolam: 'The dot-and-loop drawing at the door',
  rangoli: 'A flower of colour on the floor',
  alpana: 'A lotus drawn in one white line',
  jali: 'A carved stone lattice',
  vine: 'A leafy vine, as on old doors and lace',
  diya: 'A small oil lamp',
  lotus: 'A lotus in bloom',
};

export const isAppIcon = (s: unknown): s is AppIcon => typeof s === 'string' && (APP_ICONS as readonly string[]).includes(s);

/** The icon a tradition gets by default: South Indian families the gopuram, others their floor art; no tradition, the banyan. */
export function traditionIcon(community: string | null | undefined): AppIcon {
  const m = community && community in MOTIF ? MOTIF[community] : null;
  return m === 'kolam' ? 'gopuram' : m || 'banyan';
}

/** The family's icon: its own choice, else its traditions'. */
export const appIconFor = (community: string | null | undefined, chosen?: string | null): AppIcon =>
  isAppIcon(chosen) ? chosen : traditionIcon(community);

/** The styles in the order a tradition sees them: its own first, the ones near it next, then the rest. */
export function iconsFor(community: string | null | undefined): AppIcon[] {
  const own = traditionIcon(community);
  const near: AppIcon[] = own === 'gopuram' ? ['gopuram', 'kolam', 'diya'] : own === 'banyan' ? ['banyan', 'lotus'] : [own, 'diya', 'lotus'];
  return [...new Set<AppIcon>([...near, 'banyan', ...APP_ICONS])];
}

/** The icon files every style has, with the standard addresses the site asks for them by. */
export const ICON_FILES: Record<string, string> = {
  '/icon-192.png': 'icon-192.png', '/icon-512.png': 'icon-512.png', '/icon-maskable-512.png': 'icon-maskable-512.png',
  '/apple-touch-icon.png': 'apple-touch-icon.png', '/icons/favicon-32.png': 'favicon-32.png', '/icons/favicon-64.png': 'favicon-64.png',
  '/icons/icon-192.png': 'icon-192.png', '/icons/icon-512.png': 'icon-512.png',
};
