//rider-app/src/utils/saleModes.js
// SMART BIZNA RELEASE 5.5 build 2: the sale mode (chosen by the Administrator) and the Team permission "Sell". Pure functions: no React Native, no storage.
// 'CALCULATOR' | 'ITEMS' (the Stock / Items grid and cart) | 'BOTH'. In 'BOTH' each tab saves its own separate sale or purchase. "Stock / Items" comes first.
export const TAB_ITEMS = { key: 'ITEMS', label: 'Stock / Items' };
export const TAB_CALC = { key: 'CALC', label: 'Calculator' };

const isCanteen = (p) => !!p && p.business_type_code === 'school_canteen';

/** A profile saved before the server sent sale_mode keeps what that business already had: the canteen its grid, everyone else the calculator. */
export const saleModeOf = (p) => (p && ['CALCULATOR', 'ITEMS', 'BOTH'].includes(p.sale_mode) ? p.sale_mode : isCanteen(p) ? 'ITEMS' : 'CALCULATOR');

export function saleTabs(profile) {
  const mode = saleModeOf(profile);
  return mode === 'BOTH' ? [TAB_ITEMS, TAB_CALC] : mode === 'ITEMS' ? [TAB_ITEMS] : [TAB_CALC];
}

/** The tab to open first. Until the item list of other business types arrives (step 2), a 'BOTH' business that is not a canteen opens on the Calculator. */
export const firstTab = (profile) => (saleModeOf(profile) === 'BOTH' && !isCanteen(profile) ? 'CALC' : saleTabs(profile)[0].key);

/** The Owner always may sell; a Sales/Service Person unless "Sell" was taken away on the Team screen. */
export const maySell = (p) => !p || p.role === 'OWNER' || !p.permissions || p.permissions.sell !== false;

/** Who may take stock in (the Stock / Items tab of Purchases). */
export const mayReceiveStock = (p) => !!p && (p.role === 'OWNER' || !!(p.permissions && p.permissions.receive_stock));

/** The Administrator's choices, in the words used everywhere. */
export const SALE_MODE_CHOICES = [{ key: 'CALCULATOR', label: 'Calculator' }, { key: 'ITEMS', label: 'Stock / Items' }, { key: 'BOTH', label: 'Both' }];

/** The six Team permissions, in the order the Team screens list them. */
export const TEAM_PERMISSIONS = [
  ['sell', 'Sell'], ['receive_stock', 'Receive stock'], ['writeoff', 'Write-off'], ['count_stock', 'Count stock'], ['view_reports', 'View reports'], ['items_prices', 'Items and prices'],
];
