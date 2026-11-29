// rider-app/src/utils/businessShortcuts.js
// SMART BIZNA shortcut icons: from New Sale/Service, Record Purchase and Record Expense the person can jump straight to the other two without going
// back Home first. A shortcut opens the RECORD screen (not the hub), because that is where the person is going to key an amount.
//   Sales screen     -> Purchases, Expenses
//   Purchases screen -> Sale/Service, Expenses
//   Expenses screen  -> Sale/Service, Purchases
// A shortcut only shows when the person may open that screen: the same permissions as the Home tiles (businessHomeTiles), so a Sales/Service Person
// the Administrator has not allowed Purchases never sees the Purchases icon (the route guard and the server still enforce it).
export const SHORTCUTS = {
  sale: { key: 'sale', icon: '💰', label: 'Sale/Service', route: 'NewSale' },
  purchase: { key: 'purchase', icon: '🛒', label: 'Purchases', route: 'RecordPurchase' },
  expense: { key: 'expense', icon: '🧾', label: 'Expenses', route: 'RecordExpense' },
};
const ORDER = ['sale', 'purchase', 'expense'];
const ALLOWED = { sale: (t) => !!t.newSale, purchase: (t) => !!t.purchases, expense: (t) => !!t.expenses };

/** The shortcuts to draw on screen `current` ('sale' | 'purchase' | 'expense'), given businessHomeTiles(profile). Never includes the screen itself. */
export function shortcutsFor(current, tiles) {
  if (!tiles || tiles.locked) return [];
  return ORDER.filter((k) => k !== current && ALLOWED[k](tiles)).map((k) => SHORTCUTS[k]);
}

// ---------------------------------------------------------------------------------------------------------- Lipa Later report tiles
// RELEASE 4.2: so a customer who comes back to repay (or a supplier who is to be paid) can be served WITHOUT going back Home, the Lipa Later report is also
// reachable from the record screen as one full-width tile, placed directly above the shortcut icons at the bottom of the screen.
//   New Sale/Service -> Lipa Later Customers Report   (back target 'NewSale')
//   Record Purchase  -> Lipa Later Suppliers Report   (back target 'RecordPurchase')
// Who sees a tile is the same as on Home (businessHomeTiles): the customers tile follows `lipaLater` (every active user); the suppliers tile follows
// `supplierLipa` (the Purchases permission). A switched-off account sees neither. The route guard and the server still enforce the permission.
export const REPORT_TILES = {
  sale: { key: 'lipaCustomers', icon: '🤝', label: 'Lipa Later Customers Report', route: 'LipaLaterCustomers', params: { back: 'NewSale' } },
  purchase: { key: 'lipaSuppliers', icon: '🏦', label: 'Lipa Later Suppliers Report', route: 'SupplierLipaReport', params: { back: 'RecordPurchase' } },
};
const REPORT_ALLOWED = { sale: (t) => !!t.lipaLater, purchase: (t) => !!t.supplierLipa };

/** The Lipa Later report tile to draw on screen `current` ('sale' | 'purchase'), as a one-item list ([] when there is none or the person may not open it). */
export function reportTilesFor(current, tiles) {
  if (!tiles || tiles.locked || !REPORT_TILES[current] || !REPORT_ALLOWED[current](tiles)) return [];
  return [REPORT_TILES[current]];
}
