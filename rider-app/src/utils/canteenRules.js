// rider-app/src/utils/canteenRules.js
// SMART BIZNA RELEASE 5.5: stockState() (the same rule as the server's canteen_rules.stock_state), stockNote() for the item card, and tiles that carry picture_url / reorder_level / expiry_date.
// SMART BIZNA RELEASE 5.0 (School Canteen): pure rules for the phone (no React Native, no storage), so they can be tested without a phone.
//   * which Canteen Home tiles a person sees (from the saved profile and bootstrap.perm)
//   * the route guard for the canteen screens (Items and Suppliers are Owner only, never for a Sales/Service Person)
//   * the cart arithmetic (whole cents, the same rounding as the rest of Smart Bizna) and the offline copies of the grid and the search
//   * which payment methods can be used right now (Wallet needs the internet and a student)
//
// bootstrap.perm is read defensively. The names follow the API contract (docs/CANTEEN_API.md section 1): can_sell is assumed true when absent;
// can_manage_students, can_topup, can_receive_stock, can_writeoff, can_count, can_preorder. Reports are for the Owner only. The Owner always has every one of them.
import { cents, money } from '../offline/businessReportUtils';
import { hasItemList, mayDo } from './saleModes';

export const CANTEEN_TYPE_CODE = 'school_canteen';
export const isCanteenBusiness = (profile) => !!profile && profile.business_type_code === CANTEEN_TYPE_CODE;
export const isOwner = (profile) => !!profile && profile.role === 'OWNER';

export const PAY_METHODS = ['CASH', 'MPESA', 'CARD', 'LIPA_LATER', 'WALLET'];
export const PAY_LABEL_KEY = { CASH: 'pay.cash', MPESA: 'pay.mpesa', CARD: 'pay.card', LIPA_LATER: 'pay.lipa', WALLET: 'pay.wallet' };
/** These four can be sold with no internet (queued with a client_id). Wallet sales, top-ups and pre-orders are ONLINE ONLY. */
export const OFFLINE_METHODS = ['CASH', 'MPESA', 'CARD', 'LIPA_LATER'];

const can = (profile, perm, key, fallback = false) => isOwner(profile) || !!(perm && (perm[key] === undefined ? fallback : perm[key]));

/** The Canteen Home tiles. Each: { key, route, icon, labelKey }. Items and the Owner-only tiles never show for a Sales/Service Person. */
export function canteenTiles(profile, perm) {
  if (!profile || profile.active === false) return [];
  const owner = isOwner(profile);
  const stock = hasItemList(profile);                              // no stock screens for a Calculator-only canteen
  const t = [];
  const add = (key, route, icon, labelKey) => t.push({ key, route, icon, labelKey });
  if (can(profile, perm, 'can_sell', true)) add('sell', 'CanteenSale', '🍎', 'home.sell');
  add('preorders', 'CanteenPreorders', '🕒', 'home.preorders');
  add('students', 'CanteenStudents', '🧒', 'home.students');
  if (can(profile, perm, 'can_topup')) add('topup', 'CanteenTopup', '💰', 'home.topup');
  if (stock && can(profile, perm, 'can_receive_stock')) add('receive', 'CanteenReceiveStock', '📦', 'home.receive');
  if (stock && can(profile, perm, 'can_writeoff')) add('writeoff', 'CanteenWriteoff', '🗑️', 'home.writeoff');
  if (stock && can(profile, perm, 'can_count')) add('count', 'CanteenStockCount', '🔢', 'home.count');
  if (owner) {
    add('suppliers', 'CanteenSuppliers', '🚚', 'home.suppliers');
    add('approvals', 'CanteenApprovals', '✅', 'home.approvals');
    if (stock) add('po', 'CanteenSuggestedPO', '📝', 'home.po');
    add('perms', 'CanteenTeamPerms', '👥', 'home.perms');
  }
  if (stock && mayDo(profile, 'items_prices')) add('items', 'CanteenItemsHub', '🏷️', 'home.items');
  add('shift', 'CanteenShiftClose', '🔒', 'home.shift');
  if (owner) add('reports', 'Reports', '📊', 'home.reports');
  add('queries', 'CanteenQueries', '💬', 'home.queries');
  add('outlet', 'CanteenOutlet', '🏫', 'home.outlet');
  return t;
}

export const ITEMS_ROUTES = ['CanteenItemsHub', 'CanteenUnits', 'CanteenCategories', 'CanteenItems', 'CanteenItemForm', 'CanteenPriceList'];      // Owner, or "Items and prices"
const STOCK_ROUTES = [...ITEMS_ROUTES, 'CanteenReceiveStock', 'CanteenWriteoff', 'CanteenStockCount', 'CanteenSuggestedPO'];
export const OWNER_ONLY_ROUTES = ['CanteenSuppliers', 'CanteenSuggestedPO', 'CanteenApprovals', 'CanteenTeamPerms', 'Reports'];
const PERM_ROUTES = {
  CanteenSale: 'can_sell', CanteenSaleMore: 'can_sell', CanteenSalesToday: 'can_sell', CanteenReceipt: 'can_sell', CanteenTopup: 'can_topup', CanteenReceiveStock: 'can_receive_stock', CanteenWriteoff: 'can_writeoff',
  CanteenStockCount: 'can_count', CanteenPreorderNew: 'can_preorder',
};

/** Where a canteen route should really go: the same route when allowed, 'BusinessHome' when not. perm may be null (bootstrap not loaded yet): then only the Owner rules apply. */
export function guardCanteenRoute(routeName, profile, perm) {
  if (!profile || profile.active === false) return 'BusinessHome';
  if (!isCanteenBusiness(profile)) return 'BusinessHome';
  if (OWNER_ONLY_ROUTES.includes(routeName) && !isOwner(profile)) return 'BusinessHome';
  if (STOCK_ROUTES.includes(routeName) && !hasItemList(profile)) return 'BusinessHome';
  if (ITEMS_ROUTES.includes(routeName) && !mayDo(profile, 'items_prices')) return 'BusinessHome';
  const need = PERM_ROUTES[routeName];
  if (need && perm && !can(profile, perm, need, need === 'can_sell')) return 'BusinessHome';
  return routeName;
}

// ---------------------------------------------------------------------------------------------------------------- cart
/** Add one of an item to the cart (a new line, or +1). Never goes past the stock when the stock is known. */
export function cartAdd(lines, item, by = 1) {
  const list = (lines || []).slice();
  const i = list.findIndex((l) => l.item_id === item.item_id);
  const stock = item.qty == null ? Infinity : Number(item.qty);
  if (i < 0) { if (stock >= by) list.push({ item_id: item.item_id, name: item.name, price: Number(item.price) || 0, qty: by, stock, image: item.image || null, picture_url: item.picture_url || null }); return list; }
  const next = list[i].qty + by;
  if (next <= 0) { list.splice(i, 1); return list; }
  if (next <= (list[i].stock == null ? Infinity : list[i].stock)) list[i] = { ...list[i], qty: next };
  return list;
}
export const cartRemove = (lines, itemId) => (lines || []).filter((l) => l.item_id !== itemId);
export const cartCount = (lines) => (lines || []).reduce((n, l) => n + l.qty, 0);
/** The cart total in KSh (whole-cent arithmetic). The server price list is the truth; this is only what the screen shows. */
export const cartTotal = (lines) => money((lines || []).reduce((s, l) => s + cents(l.price) * l.qty, 0));
export const lineAmount = (l) => money(cents(l.price) * l.qty);
export const toSaleLines = (lines) => (lines || []).map((l) => ({ item_id: l.item_id, qty: l.qty }));

// ---------------------------------------------------------------------------------------------------------------- offline grid and search
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''));
const sellable = (it) => it && it.active !== false && it.price != null;
const toTile = (it, rank) => ({ kind: 'item', item_id: it.id, name: it.name, price: it.price, qty: it.qty, image: it.image || null, picture_url: it.picture_url || it.image_url || null, picture_version: it.picture_version || null,
  reorder_level: it.reorder_level != null ? it.reorder_level : 0, stock_state: it.stock_state || null, expiry_date: it.expiry_date || null, family: it.family || null, pinned: !!it.pinned, rank, category_id: it.category_id });

/** The 12-picture grid built from the saved bootstrap (used offline; online the server's /canteen/grid, which also ranks by 30-day best sellers, is used). */
export function localGrid(boot) {
  const items = ((boot && boot.items) || []).filter(sellable);
  const pinned = items.filter((i) => i.pinned).sort(byName), rest = items.filter((i) => !i.pinned).sort(byName);
  const tiles = pinned.concat(rest).slice(0, 11).map((it, i) => toTile(it, i + 1));
  return { tiles: tiles.concat([{ kind: 'more' }]) };
}

/** The secondary screen (11 items per page + Back) from the saved bootstrap. Same answer shape as /canteen/items/search. */
export function localSearch(boot, { q = '', category_id = null, page = 1, page_size = 11 } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  const all = ((boot && boot.items) || []).filter(sellable)
    .filter((i) => !category_id || i.category_id === category_id)
    .filter((i) => !needle || String(i.name || '').toLowerCase().includes(needle) || String(i.sku || '').toLowerCase().includes(needle))
    .sort(byName);
  const pages = Math.max(1, Math.ceil(all.length / page_size));
  const p = Math.min(Math.max(1, page), pages);
  return { items: all.slice((p - 1) * page_size, p * page_size).map((it, i) => toTile(it, i + 1)), page: p, pages, categories: (boot && boot.categories) || [] };
}

/** Pad the item tiles to 11 and put More Options at the 12th place, so the grid never moves. */
export function gridSlots(tiles) {
  const items = (tiles || []).filter((t) => t.kind === 'item').slice(0, 11);
  const out = items.slice();
  while (out.length < 11) out.push({ kind: 'empty', key: `empty-${out.length}` });
  out.push({ kind: 'more' });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- payment methods
/** { enabled, reasonKey }: Wallet only when online AND a student is chosen; everything else is always allowed (sold offline and queued). */
export function methodState(method, { online, hasStudent }) {
  if (method !== 'WALLET') return { enabled: true, reasonKey: null };
  if (!online) return { enabled: false, reasonKey: 'sale.wallet_offline' };
  if (!hasStudent) return { enabled: false, reasonKey: 'sale.wallet_needs_student' };
  return { enabled: true, reasonKey: null };
}

/** Item picture placeholder by category/family (the app shows this when there is no picture). */
export function placeholderIcon(item, categories) {
  const fam = String(item && item.family || '').toUpperCase();
  const cat = ((categories || []).find((c) => c.id === (item && item.category_id)) || {}).name || '';
  const s = `${fam} ${cat}`.toLowerCase();
  if (/drink|juice|water|beverage|milk|soda/.test(s)) return '🥤';
  if (/bread|bake|cake|bun|mandazi|samosa/.test(s)) return '🥐';
  if (/fruit|apple|banana/.test(s)) return '🍎';
  if (/snack|biscuit|crisp|chips|sweet|candy/.test(s)) return '🍪';
  if (/stationery|pen|book|pencil|exercise/.test(s)) return '✏️';
  if (/meal|lunch|rice|ugali/.test(s)) return '🍲';
  return '🛍️';
}

/** Kenyan East Africa Time today as YYYY-MM-DD (the "day" of every canteen report). */
export function todayEat(nowMs = Date.now()) { return new Date(nowMs + 3 * 3600 * 1000).toISOString().slice(0, 10); }

/** A positive money amount typed by a person: returns a number rounded to 2 decimals, or null when it is not a valid positive amount. */
export function parseAmount(v) {
  const s = String(v == null ? '' : v).replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = parseFloat(s);
  return n > 0 ? money(cents(n)) : null;
}
export function parseQty(v) {
  const s = String(v == null ? '' : v).replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,3})?$/.test(s)) return null;
  const n = parseFloat(s);
  return n > 0 ? n : null;
}

/** [from, to] (YYYY-MM-DD, East Africa Time) for a period key. */
export function periodDays(key, nowMs = Date.now()) {
  const today = todayEat(nowMs);
  const [y, m, d] = today.split('-').map(Number);
  const iso = (dt) => dt.toISOString().slice(0, 10);
  if (key === 'today') return [today, today];
  if (key === 'week') { const dt = new Date(Date.UTC(y, m - 1, d)); const wd = (dt.getUTCDay() + 6) % 7; return [iso(new Date(dt.getTime() - wd * 86400000)), today]; }
  if (key === 'lastMonth') return [iso(new Date(Date.UTC(y, m - 2, 1))), iso(new Date(Date.UTC(y, m - 1, 0)))];
  return [iso(new Date(Date.UTC(y, m - 1, 1))), today];
}

export default { canteenTiles, guardCanteenRoute, cartAdd, cartTotal, localGrid, localSearch, gridSlots, methodState };

/** The server sometimes answers a list as [..] and sometimes as {items:[..]} (or students / rows): always a plain array. */
export function asList(r) {
  if (Array.isArray(r)) return r;
  if (r && typeof r === 'object') { for (const k of ['items', 'students', 'rows', 'results', 'data']) if (Array.isArray(r[k])) return r[k]; }
  return [];
}

// ---------------------------------------------------------------------------------------------------------------- RELEASE 5.5: the item card's stock notice
/** OUT | CRITICAL | LOW | NEAR | OK | UNKNOWN. Same rule as the server (canteen_rules.stock_state): at or below the reorder level is LOW, CRITICAL when also half of it or 2 or fewer, NEAR within a quarter (or one unit) above it. */
export function stockState(qty, reorderLevel) {
  if (qty === null || qty === undefined || qty === '' || Number.isNaN(Number(qty))) return 'UNKNOWN';
  const q = Number(qty), l = Number(reorderLevel) || 0;
  if (q <= 0) return 'OUT';
  if (l <= 0) return 'OK';
  if (q <= l) return (q <= l / 2 || q <= 2) ? 'CRITICAL' : 'LOW';
  if (q <= Math.max(l * 1.25, l + 1)) return 'NEAR';
  return 'OK';
}

const EXPIRY_SOON_DAYS = 14;
/** { state, qty, expired, expiringSoon, tone, noteKey, hintKey } for one tile. `today` is 'YYYY-MM-DD' (given for tests; defaults to the phone's date). The tile's own stock_state is used when the phone has no quantity rule data. */
export function stockNote(tile, today) {
  const day = today || new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
  const hasQty = tile && tile.qty !== null && tile.qty !== undefined;
  const state = hasQty ? stockState(tile.qty, tile.reorder_level) : (tile && tile.stock_state) || 'UNKNOWN';
  const exp = tile && tile.expiry_date ? String(tile.expiry_date).slice(0, 10) : null;
  const expired = !!exp && day > exp;
  const soonLimit = new Date(Date.parse(`${day}T00:00:00Z`) + EXPIRY_SOON_DAYS * 86400000).toISOString().slice(0, 10);
  const expiringSoon = !!exp && !expired && exp <= soonLimit;
  const table = {
    OUT: ['red', 'card.out', null], CRITICAL: ['red', 'card.critical', 'card.critical_hint'], LOW: ['amber', 'card.low', 'card.low_hint'], NEAR: ['yellow', 'card.near', 'card.near_hint'],
    OK: [null, null, null], UNKNOWN: [null, 'card.unknown', null],
  };
  const [tone, noteKey, hintKey] = table[state] || table.UNKNOWN;
  return { state, qty: hasQty ? Number(tile.qty) : null, expired, expiringSoon, tone, noteKey, hintKey };
}
