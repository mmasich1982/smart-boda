// admin-console/src/brand/canteenBrand.js
// Lukenya presets per outlet level (docs/CANTEEN_API.md section 6): SCHOOL = purple, UNIVERSITY = green.
// Values are sampled from the Lukenya brand tokens (web/src/brand.css of the requisition app).
export const CANTEEN_BRAND = {
  SCHOOL: {
    level: 'SCHOOL',
    label: 'Lukenya Schools',
    primary: '#4b3d8e',
    ink: '#ffffff',
    soft: '#ece9f7',
    logo: { src: '/brand/lukenya-schools-logo.png', alt: 'Lukenya Schools' },
  },
  UNIVERSITY: {
    level: 'UNIVERSITY',
    label: 'Lukenya University',
    primary: '#2f7a35',
    ink: '#ffffff',
    soft: '#e4f1e5',
    logo: { src: '/brand/lukenya-university-logo.png', alt: 'Lukenya University' },
  },
};

export const GOLD = '#d9a21b';
export const RED = '#d9434b';

export function brandFor(level) {
  return CANTEEN_BRAND[level] || CANTEEN_BRAND.SCHOOL;
}
