// rider-app/src/utils/userTypeRouting.js
// SMART BIZNA routing and guard rules, kept out of the screens so they can be tested without a phone.
//   * which Home a signed-in person lands on (rider -> Smart Boda Home, business -> Smart Bizna Home, ADMIN -> Admin Home)
//   * which tiles and list items the Business Home shows to the Owner and to a Sales/Service Person
//   * the route guard: an Owner-only, Purchases or Expenses screen can never be opened by tile, link or saved route without permission
// The server enforces the same rules with 403 (backend/app/routers/business_ops.py); this is the phone's half.
// ADMIN APP: 'admin' is chosen only when the saved status says user_type === 'admin' (set by Setup My Profile / the admin sign-in). Nothing else changes.
import { mayOpenItems, stockTiles, hasAccess } from './saleModes';
export const homeKindFor = (status) => (status && status.user_type === 'admin' ? 'admin' : status && status.user_type === 'chama' ? 'chama' : status && (status.user_type === 'business' || (!status.user_type && status.business_id)) ? 'business' : 'rider');      // SMART BIZNA FIX: a status that lost user_type but still names a business is a business user

export const OWNER_ROUTES = ['DailyTradeSummary', 'YesterdayNetProfit', 'BusinessFinancialPerformance', 'BusinessFinancialHistory', 'BusinessTransactions', 'StatementSetup', 'StatementPreview',
  'StatementList', 'Notifications', 'BusinessTeam'];
export const PURCHASE_ROUTES = ['BusinessPurchases', 'RecordPurchase', 'PurchaseHistory', 'SupplierLipaDetails', 'SupplierLipaReport', 'RecordSupplierPayment', 'SupplierLipaAgeing'];
export const EXPENSE_ROUTES = ['BusinessExpenses', 'RecordExpense', 'ExpenseHistory'];
export const ITEM_ROUTES = ['BusinessItems', 'ItemForm', 'StarterItems'];                      // RELEASE 5.5 build 2: Items & Stock
export const STOCK_TILE_ROUTES = { ShiftClose: ['shift'] };
export const MULTI_BUSINESS_ROUTES = ['BusinessSwitcher', 'AllBusinesses'];       // MULTIPLE BUSINESSES: the switcher is for anyone with several; All my businesses is the Owner's

const isOwner = (p) => !!p && p.role === 'OWNER';

/** What the Business Home shows. `profile` is the saved /business/me answer (also correct offline). */
export function businessHomeTiles(profile) {
  const owner = isOwner(profile);
  const on = !!profile && profile.active !== false;
  return {
    newSale: on, lipaLater: on, salesToday: on,
    purchases: on && (owner || !!profile.can_see_purchases),
    supplierLipa: on && (owner || !!profile.can_see_purchases),                // the Lipa Later Suppliers Report tile follows the Purchases permission
    expenses: on && (owner || !!profile.can_see_expenses),
    items: on && mayOpenItems(profile),
    ...Object.fromEntries(Object.entries(stockTiles(profile)).map(([k, v]) => [k, on && v])),
    performance: on && owner, dailySummary: on && owner, financialHistory: on && owner, yesterdayCard: on && owner,
    locked: !!profile && profile.active === false,
  };
}

/** Where a route should really go: the same route when allowed, 'BusinessHome' when not. */
export function guardBusinessRoute(routeName, profile) {
  if (!profile) return 'BusinessHome';
  if (profile.active === false) return 'BusinessHome';
  const t = businessHomeTiles(profile);
  if ((OWNER_ROUTES.includes(routeName) || routeName === 'AllBusinesses' || routeName === 'Reports') && !t.performance) return 'BusinessHome';
  const stockMenu = (k) => t.items && hasAccess(profile, k);                      // a Sales/Service Person: only what is switched on
  if (routeName === 'Suppliers' && !t.performance && !stockMenu('suppliers')) return 'BusinessHome';
  if (routeName === 'SuggestedOrder' && !t.performance && !stockMenu('suggested_order')) return 'BusinessHome';
  if (routeName === 'StarterItems' && !stockMenu('add_item')) return 'BusinessHome';
  if (routeName === 'ItemForm' && !stockMenu('items') && !stockMenu('add_item')) return 'BusinessHome';
  if (PURCHASE_ROUTES.includes(routeName) && !t.purchases) return 'BusinessHome';
  if (EXPENSE_ROUTES.includes(routeName) && !t.expenses) return 'BusinessHome';
  if (ITEM_ROUTES.includes(routeName) && !t.items) return 'BusinessHome';
  if (STOCK_TILE_ROUTES[routeName] && !STOCK_TILE_ROUTES[routeName].some((k) => t[k])) return 'BusinessHome';
  return routeName;
}
