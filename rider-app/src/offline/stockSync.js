// rider-app/src/offline/stockSync.js
// SMART BIZNA RELEASE 5.5 build 2 step 3: how the phones of one business reach the same stock. Pure functions (no network, no storage).
// The server keeps: the item list, one copy of the quantities (written by the Owner's phone), the change lines not yet folded into that copy, and a record per day.
// Every phone works out what it shows as: the quantities copy, plus the lines the server holds, plus its own lines not yet sent.
import { eatDateString } from './businessReportUtils';

const cents = (n) => Math.round(Number(n) * 100);
const RECENT_MS = 7 * 86400000;
const IN = ['OPENING', 'RECEIVE', 'PURCHASE'];
const blank = () => ({ qty_m: 0, avg_cost: null, expiry: null, counted_at: null, recent: [] });
const ms = (t) => Date.parse(t);
/** When a line took effect: a void counts from the time of the record it undoes. */
const effOf = (l) => l.of_at || l.at;

/** Works change lines into the quantities copy {itemId: {qty_m, avg_cost, expiry, counted_at, recent}}. `base` is not changed.
 *  seen(line, qtyM, avgCost) is told what each line did and the average buying price at that moment (for the daily record). */
export function fold(base, lines, seen = () => {}) {
  const out = {};
  Object.entries(base || {}).forEach(([id, v]) => { out[id] = { ...blank(), ...v, recent: [...(v.recent || [])] }; });
  lines.map((l, i) => [l, i]).sort((a, b) => ms(a[0].at) - ms(b[0].at) || a[1] - b[1]).forEach(([l]) => {
    if (l.type === 'SUPPLIER_BUY') { seen(l, 0, null); return; }                  // money, not goods
    const q = out[l.item_id] || (out[l.item_id] = blank());
    if (l.type === 'ITEM_ADDED' || l.type === 'ITEM_CHANGED') { if (l.after && l.after.expiry !== undefined) q.expiry = l.after.expiry; return; }
    if (l.type === 'COUNT') {
      if (q.counted_at && ms(l.at) < ms(q.counted_at)) return;                      // a later count is already in
      const was = q.qty_m;
      q.qty_m = l.counted_m + q.recent.filter(([at]) => ms(at) > ms(l.at)).reduce((s, [, n]) => s + n, 0);
      q.counted_at = l.at;
      seen(l, q.qty_m - was, q.avg_cost);
      return;
    }
    if (!IN.includes(l.type) && !['SALE', 'WRITEOFF', 'VOID'].includes(l.type)) return;
    const eff = effOf(l);
    seen(l, l.qty_m, q.avg_cost);                                        // the day's record shows it even when a count already covers it
    // what happened before the count is already in the counted quantity
    if (q.counted_at && (ms(eff) < ms(q.counted_at) || (l.type === 'VOID' && ms(eff) === ms(q.counted_at)))) return;
    const onHand = Math.max(q.qty_m, 0);
    const cost = l.cost === undefined || l.cost === null ? null : l.cost;
    if (IN.includes(l.type)) {
      if (cost !== null) q.avg_cost = q.avg_cost === null || onHand === 0 ? cost : Math.round((onHand * cents(q.avg_cost) + l.qty_m * cents(cost)) / (onHand + l.qty_m)) / 100;
      if (onHand === 0) q.expiry = l.expiry || null; else if (l.expiry && (!q.expiry || l.expiry < q.expiry)) q.expiry = l.expiry;
    } else if (l.type === 'VOID' && cost !== null && q.avg_cost !== null) {        // a voided purchase: take its value out of the average
      const rest = q.qty_m + l.qty_m;
      const value = q.qty_m * cents(q.avg_cost) + l.qty_m * cents(cost);
      if (rest > 0 && value > 0) q.avg_cost = Math.round(value / rest) / 100;
    }
    q.qty_m += l.qty_m;
    q.recent.push([eff, l.qty_m]);
  });
  const newest = lines.reduce((m, l) => Math.max(m, ms(l.at)), 0);
  if (newest) Object.values(out).forEach((q) => { q.recent = q.recent.filter(([at]) => ms(at) >= newest - RECENT_MS); });
  return out;
}

/** Team counts and write-offs still waiting for the Owner. */
export function pendingCounts(moves) {
  const decided = new Set(moves.filter((m) => m.request_id).map((m) => m.request_id));
  return moves.filter((m) => (m.type === 'COUNT_REQUEST' || m.type === 'WRITEOFF_REQUEST') && !decided.has(m.id));
}

/** What the Owner's phone sends after folding the server's lines: the new copy, the lines it now holds, and the days they touched. */
export function foldForServer(server) {
  const waiting = new Set(pendingCounts(server.lines).map((l) => l.id));
  const lines = server.lines.filter((l) => !waiting.has(l.id)).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).slice(0, 5000);
  if (!lines.length) return null;
  return { version: server.quantities.version, data: fold(server.quantities.data, lines), folded: lines.map((l) => l.id), days: dayRows(server.quantities.data, lines, server.days) };
}

/** The daily record of every day the lines touch: one entry per item, added to what that day already holds. Quantities in thousandths, money in cents. */
export function dayRows(base, lines, known = {}) {
  const days = {};
  fold(base, lines, (l, qtyM, avg) => {
    if (l.type === 'SUPPLIER_BUY') {                              // what was bought from each supplier that day, in cents (a void is negative)
      const day = eatDateString(ms(effOf(l)));
      if (!days[day]) days[day] = JSON.parse(JSON.stringify(known[day] || {}));
      const row = days[day][`sup:${l.supplier_id}`] || (days[day][`sup:${l.supplier_id}`] = {});
      row.spend = (row.spend || 0) + cents(l.amount);
      row.count = (row.count || 0) + (l.amount < 0 ? -1 : 1);
      if (l.method === 'LIPA_LATER') row.owed = (row.owed || 0) + cents(l.amount);
      return;
    }
    const kind = IN.includes(l.type) ? 'in' : { SALE: 'sold', WRITEOFF: 'off', VOID: 'void', COUNT: 'count' }[l.type];
    if (!kind) return;
    const day = eatDateString(ms(effOf(l)));
    if (!days[day]) days[day] = JSON.parse(JSON.stringify(known[day] || {}));
    const row = days[day][l.item_id] || (days[day][l.item_id] = {});
    const add = (k, n) => { if (n) row[k] = (row[k] || 0) + n; };
    const value = (price, n) => Math.round((cents(price || 0) * n) / 1000);
    if (kind === 'count') { row.counted = l.counted_m; add('variance', qtyM); add('lost_cost', value(avg, -qtyM)); return; }
    if (kind === 'in') { add('in', qtyM); return; }
    if (kind === 'off') { add('off', -qtyM); add(l.reason === 'EXPIRED' ? 'expired' : 'damaged', -qtyM); add('lost_cost', value(avg, -qtyM)); return; }
    if (kind === 'void' && qtyM < 0) { add('in', qtyM); return; }                        // a voided purchase
    add('sold', -qtyM); add('sold_cost', value(avg, -qtyM)); add('sold_amt', value(l.price, -qtyM));        // a sale, or (negative) a voided one
  });
  return days;
}

/** Every day this phone knows about: the records it was sent, plus its own lines and the server's that are not in them yet. */
export function daysHere(st) {
  const lines = st.unfolded || [];
  const have = new Set(lines.map((l) => l.id));
  const unsent = new Set(st.outbox || []);
  const mine = (st.moves || []).filter((m) => unsent.has(m.id) && !have.has(m.id));
  return { ...(st.days || {}), ...dayRows(st.base || {}, [...lines, ...mine], st.days || {}) };
}

/** Sold, received and written off per item from `from` (YYYY-MM-DD) on: the daily records plus what is not in them yet. */
export function movement(days, unfolded, from) {
  const sum = {};
  const add = (id, k, n) => { const r = sum[id] || (sum[id] = { sold: 0, in: 0, off: 0 }); r[k] += n; };
  Object.entries(days || {}).forEach(([day, items]) => {
    if (day >= from) Object.entries(items).forEach(([id, r]) => ['sold', 'in', 'off'].forEach((k) => r[k] && add(id, k, r[k])));
  });
  unfolded.forEach((l) => {
    if (eatDateString(ms(effOf(l))) < from) return;
    if (IN.includes(l.type)) add(l.item_id, 'in', l.qty_m);
    else if (l.type === 'SALE') add(l.item_id, 'sold', -l.qty_m);
    else if (l.type === 'WRITEOFF') add(l.item_id, 'off', -l.qty_m);
    else if (l.type === 'VOID') add(l.item_id, l.qty_m > 0 ? 'sold' : 'in', -Math.abs(l.qty_m));
  });
  return sum;
}

const ITEM_FIELDS = ['id', 'name', 'category', 'kind', 'price', 'reorder', 'active', 'photo', 'supplier_id', 'updated_at'];
export const itemForServer = (i) => Object.fromEntries(ITEM_FIELDS.map((f) => [f, i[f]]));

/** Stock kept by step 2 (before sharing): everything on this phone still has to be sent. */
export function withSync(st) {
  if (!st.outbox) {
    st.outbox = st.moves.map((m) => m.id);
    st.dirty = Object.keys(st.items);
    const first = st.moves.length ? st.moves[0].at : new Date(0).toISOString();
    Object.values(st.items).forEach((i) => { if (!i.updated_at) i.updated_at = first; });
  }
  st.dirty = st.dirty || [];
  st.photoOutbox = st.photoOutbox || [];                // pictures taken here and not yet on the server
  st.suppliers = st.suppliers || {};
  st.supplierDirty = st.supplierDirty || [];
  return st;
}

/** The server writes times a little differently (more decimals). Times are compared as text on the phone, so they are all written the phone's way. */
const iso = (t) => (t ? new Date(Date.parse(t)).toISOString() : t);
const stamped = (o, keys) => keys.reduce((out, k) => (out[k] ? { ...out, [k]: iso(out[k]) } : out), o);
function sameClock(server) {
  return { ...server, items: server.items.map((i) => stamped(i, ['updated_at'])), lines: server.lines.map((l) => stamped(l, ['at', 'of_at'])),
    quantities: { ...server.quantities, data: Object.fromEntries(Object.entries(server.quantities.data || {}).map(([id, q]) => [id, stamped(q, ['counted_at'])])) } };
}

/** The stock this phone shows after hearing from the server. `st` is this phone's stock; its unsent changes stay on top. */
export function rebuild(st, raw) {
  const server = sameClock(raw);
  const dirty = new Set(st.dirty);
  const items = {};
  server.items.forEach((i) => { items[i.id] = { ...i }; });
  Object.values(st.items).forEach((mine) => { if (dirty.has(mine.id) && (!items[mine.id] || mine.updated_at >= items[mine.id].updated_at)) items[mine.id] = { ...mine }; });
  Object.values(st.items).forEach((mine) => { if (mine.pending && !items[mine.id]) items[mine.id] = { ...mine }; });     // a canteen item made here, not yet in the server's list
  const suppliers = {};
  (server.suppliers || []).forEach((x) => { suppliers[x.id] = { ...x }; });
  const unsentSuppliers = new Set(st.supplierDirty || []);
  Object.values(st.suppliers || {}).forEach((x) => { if (unsentSuppliers.has(x.id)) suppliers[x.id] = x; });
  const onServer = new Set(server.lines.map((l) => l.id));
  const unsent = new Set(st.outbox);
  const extra = st.moves.filter((m) => unsent.has(m.id) && !onServer.has(m.id));
  const q = fold(server.quantities.data, [...server.lines, ...extra]);
  Object.values(items).forEach((i) => {
    const n = q[i.id] || blank();
    Object.assign(i, { qty_m: n.qty_m, avg_cost: n.avg_cost, expiry: n.expiry || i.catalogue_expiry || null, counted_at: n.counted_at });
    if (server.reserved) i.reserved_m = server.reserved[i.id] || 0;          // held for accepted pre-orders
  });
  const known = new Set(st.moves.map((m) => m.id));
  const moves = [...st.moves, ...server.lines.filter((l) => !known.has(l.id))].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return { ...st, items, suppliers, moves, days: server.days || {}, base: server.quantities.data || {}, as_of: server.server_time, unfolded: server.lines };
}
