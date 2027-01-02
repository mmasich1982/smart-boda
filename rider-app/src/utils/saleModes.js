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
// A Sales/Service Person's roles are Sell (always on), Business Purchases and Business Expenses; Items and Stock has its own switches below. Reports are the Owner's.
export const mayDo = (p, permission) => !!p && p.active !== false && (p.role === 'OWNER' || permission === 'sell');

// ITEMS AND STOCK for a Sales/Service Person: each switch is off until the Owner or the Administrator turns it on, per business. The menus need the
// main switch too; "Add new supplier" and "See buying prices" stand on their own. The server sends what really applies; the Owner has everything.
export const STOCK_MENU_CHOICES = [['items', 'Item'], ['add_item', 'Add item'], ['stock_count', 'Stock count'], ['write_off', 'Write-off'], ['suggested_order', 'Suggested order'], ['suppliers', 'Suppliers']];
export const EXTRA_ACCESS_CHOICES = [['add_supplier', 'Add new supplier'], ['buying_prices', 'See buying prices']];
export const ACCESS_KEYS = ['items_stock', ...STOCK_MENU_CHOICES.map(([k]) => k), ...EXTRA_ACCESS_CHOICES.map(([k]) => k)];
export const hasAccess = (p, key) => !!p && p.active !== false && (p.role === 'OWNER' || !!(p.stock_access && p.stock_access[key]));

/** Buying prices are for the Owner and for a person the Owner has switched "See buying prices" on for. */
export const seesCosts = (p) => hasAccess(p, 'buying_prices');

/** The Owner may edit any item; a Sales/Service Person only an item they added themselves, while they may still add items. */
export const mayEditItem = (p, item) => !!p && !!item && p.active !== false && (p.role === 'OWNER' || (hasAccess(p, 'add_item') && item.created_by === p.business_user_id));

/** Who may see the supplier names (to pick one, or because Suppliers / Items is theirs). */
export const mayListSuppliers = (p) => !!p && p.active !== false && (p.role === 'OWNER' || !!p.can_see_purchases || ['items', 'add_item', 'suppliers', 'add_supplier'].some((k) => hasAccess(p, k)));

/** Stock on the phone: every business that sells by item, the school canteen included (its item list is its catalogue, per outlet). */
export const hasItemList = (p) => !!p && saleModeOf(p) !== 'CALCULATOR';
/** The Items & Stock tile: the Business Owner, and a Sales/Service Person it is switched on for. */
export const mayOpenItems = (p) => !!p && (p.role === 'OWNER' || hasAccess(p, 'items_stock')) && hasItemList(p);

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
