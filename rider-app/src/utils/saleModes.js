// rider-app/src/utils/saleModes.js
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

/** The tab to open first. A 'BOTH' business that is not a canteen opens on the Calculator until this phone has items; after that Stock / Items opens first. */
export const firstTab = (profile, hasItems = false) => (saleModeOf(profile) === 'BOTH' && !isCanteen(profile) && !hasItems ? 'CALC' : saleTabs(profile)[0].key);

/** The Owner always may sell; a Sales/Service Person unless "Sell" was taken away on the Team screen. */
export const maySell = (p) => !p || p.role === 'OWNER' || !p.permissions || p.permissions.sell !== false;

/** One Team permission: the Owner holds them all. */
// step 4d: a Sales/Service Person has three roles only (Sell, Business Purchases, Business Expenses). Sell is always on; items, stock and reports are the Owner's.
export const mayDo = (p, permission) => !!p && p.active !== false && (p.role === 'OWNER' || permission === 'sell');

/** Buying prices are for the Owner and for people with a stock permission. */
export const STOCK_PERMISSIONS = ['receive_stock', 'writeoff', 'count_stock', 'items_prices'];
export const seesCosts = (p) => STOCK_PERMISSIONS.some((x) => mayDo(p, x));

/** Stock on the phone: every business that sells by item, the school canteen included (its item list is its catalogue, per outlet). */
export const hasItemList = (p) => !!p && saleModeOf(p) !== 'CALCULATOR';
/** The Items & Stock tile: the Business Owner only. */
export const mayOpenItems = (p) => !!p && p.role === 'OWNER' && hasItemList(p);

/** The other tiles on Home. Shift Close is always there for everyone. With an item list, Suppliers and Reports live inside Items & Stock. */
export const stockTiles = (p) => {
  const loose = !!p && p.role === 'OWNER' && !hasItemList(p);
  return { suppliers: loose, shift: !!p, reports: loose };
};

/** Stock comes in only through Business Purchases. */
export const mayReceiveStock = (p) => !!p && (p.role === 'OWNER' || !!p.can_see_purchases);

/** The Administrator's choices, in the words used everywhere. */
export const SALE_MODE_CHOICES = [{ key: 'CALCULATOR', label: 'Calculator' }, { key: 'ITEMS', label: 'Stock / Items' }, { key: 'BOTH', label: 'Both' }];

/** The three roles, in the order the Team screens list them. Sell cannot be switched off. */
export const TEAM_ROLES = [['sell', 'Sell'], ['purchases', 'Business Purchases'], ['expenses', 'Business Expenses']];
