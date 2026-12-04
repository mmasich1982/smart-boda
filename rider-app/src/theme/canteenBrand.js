// rider-app/src/theme/canteenBrand.js
// SMART BIZNA RELEASE 5.0 (School Canteen / Tuck Shop): the two Lukenya brand presets, one per outlet level.
// Values are the tokens of the Lukenya requisition web app (web/src/brand.css): University green #2f7a35, Schools purple #4b3d8e, gold sun #d9a21b, ribbon red #d9434b.
// Logos are served from rider-app/public/brand/ (copied from web/public/brand/), so on the web PWA they are plain /brand/... paths.
// Staff screens keep the Smart Bizna palette (BizUI.C) and use the preset only for accents (header bar, tile edge, chips); the Parent and Student apps use it fully.

export const BRAND_PRESETS = {
  SCHOOL: {
    key: 'SCHOOL', name: 'Lukenya Schools', primary: '#4b3d8e', primaryInk: '#ffffff', secondary: '#2f7a35', accent: '#d9a21b', danger: '#d9434b',
    bg: '#f6f6fa', card: '#ffffff', ink: '#1b1a2b', muted: '#5a5b70', line: '#e0e0ea', soft: '#f0eff7', good: '#2f7a35', warn: '#8a5a00', bad: '#b3261e',
    chart: ['#4b3d8e', '#2f7a35', '#d9a21b', '#d9434b'],
    logo: { src: '/brand/lukenya-schools-logo.png', alt: 'Lukenya Schools' },
  },
  UNIVERSITY: {
    key: 'UNIVERSITY', name: 'Lukenya University', primary: '#2f7a35', primaryInk: '#ffffff', secondary: '#4b3d8e', accent: '#d9a21b', danger: '#d9434b',
    bg: '#f6f6fa', card: '#ffffff', ink: '#1b1a2b', muted: '#5a5b70', line: '#e0e0ea', soft: '#f0eff7', good: '#2f7a35', warn: '#8a5a00', bad: '#b3261e',
    chart: ['#2f7a35', '#4b3d8e', '#d9a21b', '#d9434b'],
    logo: { src: '/brand/lukenya-university-logo.png', alt: 'Lukenya University' },
  },
};

/** The preset for an outlet / student level. Anything that is not UNIVERSITY is a school (the default level). */
export function brandForLevel(level) {
  return String(level || '').toUpperCase() === 'UNIVERSITY' ? BRAND_PRESETS.UNIVERSITY : BRAND_PRESETS.SCHOOL;
}

export default { BRAND_PRESETS, brandForLevel };
