// The guides on vatavan.com, for the footers of the app and the front page (plain data, no Node).
// Pages themselves are written at build time by src/seo/guides.mjs; tests/seo.test.mjs checks every link here has a page.
export const GUIDE_LINKS = [
  { label: 'Family tree maker', href: '/family-tree-maker' },
  { label: 'Private family website', href: '/private-family-website' },
  { label: 'Family tree template (Excel)', href: '/family-tree-template' },
  { label: 'Relationship names', href: '/relationship-names/' },
  { label: 'All guides', href: '/guides' },
];

// Vatavan's own page elsewhere: in every footer and in the Organization details search engines read (sameAs).
export const INSTAGRAM = { label: 'Instagram', href: 'https://www.instagram.com/vatavan.tree/', handle: '@vatavan.tree' };
