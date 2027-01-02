// rider-app/src/offline/stockEngine.js
// SMART BIZNA RELEASE 5.5 build 2: the phone's stock. Pure functions over one plain object {items:{id:item}, moves:[]}: no React Native, no storage, no clock
// (the caller says when and who). Every change is APPENDED to `moves` with who, when and why, and is never edited.
// Quantities are whole thousandths (qty_m) so 0.1 kg + 0.2 kg is exactly 0.3 kg. Money is worked in cents.
export const ITEM_KINDS = [{ key: 'GOODS', label: 'Goods (counted)' }, { key: 'BY_MEASURE', label: 'By weight or measure' }, { key: 'SERVICE', label: 'Service' }];
export const WRITEOFF_REASONS = [{ key: 'DAMAGED', label: 'Damaged' }, { key: 'EXPIRED', label: 'Expired' }];
export const emptyStock = () => ({ items: {}, moves: [] });

export class StockError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, message) => { throw new StockError(code, message); };

const cents = (n) => Math.round(Number(n) * 100);
const clean = (v, n) => String(v || '').trim().replace(/\s+/g, ' ').slice(0, n);
export const qtyOf = (item) => (item.qty_m || 0) / 1000;
export const qtyText = (qtyM) => String(qtyM / 1000);
export const isService = (item) => item.kind === 'SERVICE';
/** What can still be sold: what is on the shelf less what is held for accepted pre-orders (thousandths). */
export const availableM = (item) => item.qty_m - (item.reserved_m || 0);
export const isExpired = (item, today) => !isService(item) && !!item.expiry && item.expiry < today;      // sellable ON its expiry date, not after

/** A typed quantity as whole thousandths. Goods are whole units; measured goods take up to 3 decimals. */
export function toQtyM(item, qty, { allowZero = false } = {}) {
  const n = Number(qty);
  if (qty === '' || qty === null || !Number.isFinite(n) || n < 0 || (!allowZero && n === 0) || n > 1000000) fail('BAD_QTY', 'Enter a quantity.');
  const m = Math.round(n * 1000);
  if (Math.abs(n * 1000 - m) > 1e-6) fail('BAD_QTY', 'Use at most 3 decimal places.');
  if (item.kind === 'GOODS' && m % 1000 !== 0) fail('BAD_QTY', `${item.name} is counted in whole units.`);
  return m;
}
const money = (value, message, { allowZero = false } = {}) => {
  const n = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(n) || n < 0 || (!allowZero && cents(n) === 0)) fail('BAD_AMOUNT', message);
  return cents(n) / 100;
};
const dateOrNull = (v) => {
  const t = clean(v, 10);
  if (!t) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(Date.parse(t)) || new Date(t).toISOString().slice(0, 10) !== t) fail('BAD_DATE', 'Enter the expiry date as YYYY-MM-DD.');
  return t;
};

const itemOf = (stock, id) => stock.items[id] || fail('NO_ITEM', 'This item is not on the list on this phone.');
const log = (stock, meta, move) => {
  const line = { id: meta.newId(), at: meta.at, by: meta.by, ...move };
  stock.moves.push(line);
  if (stock.outbox) stock.outbox.push(line.id);                      // still to be sent to the server
  return line;
};
const touch = (stock, id, meta) => { stock.items[id].updated_at = meta.at; if (stock.dirty && !stock.dirty.includes(id)) stock.dirty.push(id); };

const FIELDS = ['name', 'category', 'kind', 'price', 'reorder', 'expiry', 'active', 'photo', 'supplier_id'];
function fieldsFrom(input, current) {
  const next = { ...current };
  if (input.name !== undefined) { next.name = clean(input.name, 60); if (next.name.length < 2) fail('NO_NAME', 'Enter the item name.'); }
  if (input.category !== undefined) next.category = clean(input.category, 40) || 'Other';
  if (input.kind !== undefined) { if (!ITEM_KINDS.some((k) => k.key === input.kind)) fail('BAD_KIND', 'Choose the kind of item.'); next.kind = input.kind; }
  if (input.price !== undefined) next.price = money(input.price, 'Enter a selling price above zero.');
  if (input.reorder !== undefined) next.reorder = input.reorder === '' || input.reorder === null ? null : Number(input.reorder);
  if (next.reorder !== null && !(Number.isFinite(next.reorder) && next.reorder >= 0)) fail('BAD_QTY', 'Enter the reorder level as a number.');
  if (input.expiry !== undefined) next.expiry = dateOrNull(input.expiry);
  if (input.active !== undefined) next.active = !!input.active;
  if (input.supplier_id !== undefined) next.supplier_id = input.supplier_id || null;      // optional
  if (input.photo !== undefined) next.photo = input.photo || null;              // the picture's fingerprint; the picture itself is stored apart
  return next;
}
const sameName = (stock, name, exceptId) => Object.values(stock.items).some((i) => i.id !== exceptId && i.active && i.name.toLowerCase() === name.toLowerCase());

export function addItem(stock, input, meta) {
  const base = { id: meta.newId(), name: '', category: 'Other', kind: 'GOODS', price: 0, reorder: null, expiry: null, active: true, photo: null, qty_m: 0, avg_cost: null };
  const item = fieldsFrom({ name: '', price: '', ...input }, base);
  if (sameName(stock, item.name)) fail('DUPLICATE', `${item.name} is already on the list.`);
  stock.items[item.id] = item;
  touch(stock, item.id, meta);
  log(stock, meta, { type: 'ITEM_ADDED', item_id: item.id, after: Object.fromEntries(FIELDS.map((f) => [f, item[f]])) });
  return item;
}

export function updateItem(stock, id, changes, meta) {
  const item = itemOf(stock, id);
  const next = fieldsFrom(changes, item);
  if (next.kind !== item.kind && (item.qty_m !== 0)) fail('HAS_STOCK', 'The kind cannot be changed while there is stock.');
  if (next.active && sameName(stock, next.name, id)) fail('DUPLICATE', `${next.name} is already on the list.`);
  const changed = FIELDS.filter((f) => next[f] !== item[f]);
  if (!changed.length) return item;
  log(stock, meta, { type: 'ITEM_CHANGED', item_id: id, before: Object.fromEntries(changed.map((f) => [f, item[f]])), after: Object.fromEntries(changed.map((f) => [f, next[f]])) });
  stock.items[id] = next;
  touch(stock, id, meta);
  return next;
}

/** Stock coming in: 'OPENING', 'RECEIVE' or 'PURCHASE'. The average buying cost is worked out again at every receipt that gives a cost. */
export function receive(stock, id, { qty, cost, expiry, type = 'RECEIVE', ref }, meta) {
  const item = itemOf(stock, id);
  if (isService(item)) fail('SERVICE', `${item.name} is a service: it has no stock.`);
  const q = toQtyM(item, qty);
  const unit = cost === undefined || cost === null || cost === '' ? null : money(cost, 'Enter the buying price.');
  const onHand = Math.max(item.qty_m, 0);
  const firstDelivery = onHand === 0 && (item.avg_cost === null || item.avg_cost === undefined);      // never bought before
  if (unit !== null) item.avg_cost = item.avg_cost === null || onHand === 0 ? unit : Math.round((onHand * cents(item.avg_cost) + q * cents(unit)) / (onHand + q)) / 100;
  // an expiry date typed when the item was added belongs to the first delivery, unless another date is given with it
  const date = dateOrNull(expiry) || (firstDelivery ? item.expiry || null : null);
  // one expiry date per item: while older stock is still on the shelf the EARLIER date stays, so old goods are never sold on the new date
  if (onHand === 0) item.expiry = date; else if (date && (!item.expiry || date < item.expiry)) item.expiry = date;
  item.qty_m += q;
  log(stock, meta, { type, item_id: id, qty_m: q, cost: unit, expiry: date, ref: ref || null });
  return item;
}

export function writeOff(stock, id, { qty, reason }, meta) {
  const item = itemOf(stock, id);
  if (isService(item)) fail('SERVICE', `${item.name} is a service: it has no stock.`);
  if (!WRITEOFF_REASONS.some((r) => r.key === reason)) fail('NO_REASON', 'Choose a reason.');
  const q = toQtyM(item, qty);
  if (q > item.qty_m) fail('NOT_ENOUGH', `Only ${qtyText(item.qty_m)} of ${item.name} in stock.`);
  item.qty_m -= q;
  log(stock, meta, { type: 'WRITEOFF', item_id: id, qty_m: -q, reason });
  return item;
}

/** A Sales/Service Person's write-off moves nothing until the Owner approves it. `counted_m` carries the quantity asked for. */
export function requestWriteOff(stock, id, { qty, reason }, meta) {
  const item = itemOf(stock, id);
  if (isService(item)) fail('SERVICE', `${item.name} is a service: it has no stock.`);
  if (!WRITEOFF_REASONS.some((r) => r.key === reason)) fail('NO_REASON', 'Choose a reason.');
  const q = toQtyM(item, qty);
  if (q > item.qty_m) fail('NOT_ENOUGH', `Only ${qtyText(item.qty_m)} of ${item.name} in stock.`);
  log(stock, meta, { type: 'WRITEOFF_REQUEST', item_id: id, counted_m: q, reason });
  return item;
}

/** A stock count sets the quantity at the time counted. */
export function count(stock, id, { qty }, meta) {
  const item = itemOf(stock, id);
  if (isService(item)) fail('SERVICE', `${item.name} is a service: it has no stock.`);
  const q = toQtyM(item, qty, { allowZero: true });
  log(stock, meta, { type: 'COUNT', item_id: id, qty_m: q - item.qty_m, counted_m: q });
  item.qty_m = q;
  item.counted_at = meta.at;
  return item;
}

/** A team member's count: it changes nothing until the Business Owner approves it. */
export function requestCount(stock, id, { qty }, meta) {
  const item = itemOf(stock, id);
  if (isService(item)) fail('SERVICE', `${item.name} is a service: it has no stock.`);
  log(stock, meta, { type: 'COUNT_REQUEST', item_id: id, counted_m: toQtyM(item, qty, { allowZero: true }) });
  return item;
}

const MOVING = ['OPENING', 'RECEIVE', 'PURCHASE', 'SALE', 'WRITEOFF', 'VOID'];
/** The Owner approves or refuses a team write-off. An approved one is dated when it was asked for. */
function decideWriteOff(stock, req, approve, meta) {
  const item = itemOf(stock, req.item_id);
  if (!approve) { log(stock, meta, { type: 'WRITEOFF_REJECTED', item_id: item.id, request_id: req.id }); return item; }
  if (item.counted_at && item.counted_at > req.at) fail('NO_COUNT', `${item.name} has been counted since, so the count already covers this. Refuse this write-off.`);
  if (req.counted_m > item.qty_m) fail('NOT_ENOUGH', `Only ${qtyText(Math.max(item.qty_m, 0))} of ${item.name} in stock. Refuse this write-off or count the item.`);
  log(stock, { ...meta, at: req.at }, { type: 'WRITEOFF', item_id: item.id, qty_m: -req.counted_m, reason: req.reason, request_id: req.id });
  item.qty_m -= req.counted_m;
  return item;
}

/** The Owner approves or refuses a team count. An approved count is the quantity at the TIME COUNTED: what happened after it still applies. */
export function decideCount(stock, requestId, approve, meta) {
  const req = stock.moves.find((m) => m.id === requestId && (m.type === 'COUNT_REQUEST' || m.type === 'WRITEOFF_REQUEST'));
  if (!req || stock.moves.some((m) => m.request_id === requestId)) fail('NO_COUNT', 'This request has already been dealt with.');
  if (req.type === 'WRITEOFF_REQUEST') return decideWriteOff(stock, req, approve, meta);
  const item = itemOf(stock, req.item_id);
  if (!approve) { log(stock, meta, { type: 'COUNT_REJECTED', item_id: item.id, request_id: requestId }); return item; }
  if (item.counted_at && item.counted_at > req.at) fail('NO_COUNT', `${item.name} has been counted again since. Refuse this older count.`);
  const since = stock.moves.filter((m) => m.item_id === item.id && MOVING.includes(m.type) && (m.of_at || m.at) > req.at).reduce((s, m) => s + m.qty_m, 0);
  const next = req.counted_m + since;
  log(stock, { ...meta, at: req.at }, { type: 'COUNT', item_id: item.id, qty_m: next - item.qty_m, counted_m: req.counted_m, request_id: requestId });
  item.qty_m = next;
  item.counted_at = req.at;
  return item;
}

/** Turns what is in the cart [{item_id, qty, price?}] into record lines and refuses anything that cannot be sold. Nothing is changed. */
export function saleLines(stock, cart, today, freed = {}) {          // freed: held quantities this sale itself collects
  if (!cart || !cart.length) fail('NO_AMOUNT', 'Add at least one item.');
  const wanted = new Map();
  const lines = cart.map((c) => {
    const item = itemOf(stock, c.item_id);
    if (!item.active) fail('NO_ITEM', `${item.name} has been removed from the list.`);
    const q = toQtyM(item, c.qty);
    if (!isService(item)) {
      if (isExpired(item, today)) fail('EXPIRED', `${item.name} has expired and cannot be sold.`);
      wanted.set(item.id, (wanted.get(item.id) || 0) + q);
      const free = availableM(item) + (freed[item.id] || 0);
      if (free <= 0) fail('OUT_OF_STOCK', item.qty_m > 0 ? `${item.name}: all that is left is reserved for pre-orders.` : `${item.name} is out of stock.`);
      if (wanted.get(item.id) > free) fail('NOT_ENOUGH', `Only ${qtyText(free)} of ${item.name} ${item.reserved_m ? 'free to sell' : 'in stock'}.`);
    }
    return line(item, q, item.price);
  });
  return lines;
}

/** Purchase lines [{item_id, qty, price (buying price per unit), expiry?}]. Services cannot be stocked. */
export function purchaseLines(stock, cart) {
  if (!cart || !cart.length) fail('NO_AMOUNT', 'Add at least one item.');
  return cart.map((c) => {
    const item = itemOf(stock, c.item_id);
    if (isService(item)) fail('SERVICE', `${item.name} is a service: it has no stock.`);
    const unit = money(c.price, `Enter the buying price of ${item.name}.`);
    return { ...line(item, toQtyM(item, c.qty), unit), expiry: dateOrNull(c.expiry) };
  });
}

export const lineCents = (price, qtyM) => Math.round((cents(price) * qtyM) / 1000);
function line(item, q, price) {
  const c = lineCents(price, q);
  if (c <= 0) fail('BAD_QTY', `The amount for ${item.name} is too small.`);
  return { label: `${qtyText(q)} x ${item.name}`.slice(0, 60), amount: c / 100, item_id: item.id, qty: q / 1000, price };
}

/** Takes the lines of a saved sale out of stock, or puts the lines of a saved purchase in. */
export function applyRecord(stock, ref, kind, lines, meta) {
  lines.forEach((l) => {
    const item = itemOf(stock, l.item_id);
    if (isService(item)) return;
    if (kind === 'PURCHASE') { receive(stock, item.id, { qty: l.qty, cost: l.price, expiry: l.expiry, type: 'PURCHASE', ref }, meta); return; }
    const q = Math.round(l.qty * 1000);
    item.qty_m -= q;
    log(stock, meta, { type: 'SALE', item_id: item.id, qty_m: -q, price: l.price, ref });
  });
}

/** The money of one purchase from a chosen supplier (kept beside the stock so it reaches the Owner and the daily record). */
export function supplierBuy(stock, supplierId, { ref, amount, method }, meta) {
  log(stock, meta, { type: 'SUPPLIER_BUY', item_id: `sup:${supplierId}`, supplier_id: supplierId, amount: Math.round(Number(amount) * 100) / 100, method, ref });
}
/** What the lines of one purchase still add up to (a correction or a void adds lines that change it). */
export const supplierBought = (stock, ref) => stock.moves.filter((m) => m.ref === ref && m.type === 'SUPPLIER_BUY').reduce((s, m) => s + cents(m.amount), 0) / 100;

/** A voided sale or purchase: what it did to the stock ON THIS PHONE is undone. A purchase whose goods are already gone cannot be voided.
 *  An item COUNTED after the record is left alone: the count is what was on the shelf, so there is nothing to put back or take out. */
export function reverseRecord(stock, ref, meta) {
  const bought = stock.moves.filter((m) => m.ref === ref && m.type === 'SUPPLIER_BUY');
  const left = supplierBought(stock, ref);
  if (bought.length && left) log(stock, meta, { type: 'SUPPLIER_BUY', item_id: bought[0].item_id, supplier_id: bought[0].supplier_id, amount: -left, method: bought[0].method, ref, of_at: bought[0].at });
  const done = stock.moves.filter((m) => m.ref === ref && (m.type === 'SALE' || m.type === 'PURCHASE'));
  done.forEach((m) => {
    const item = stock.items[m.item_id];
    if (!item) return;
    const at = stock.moves.indexOf(m);
    if (stock.moves.some((x, n) => x.type === 'COUNT' && x.item_id === m.item_id && (x.at > m.at || (x.at === m.at && n > at)))) return;
    if (item.counted_at && item.counted_at > m.at) return;
    if (m.type === 'PURCHASE') {
      if (item.qty_m < m.qty_m) fail('NOT_ENOUGH', `Some of this ${item.name} has already been sold, so the purchase cannot be voided. Count the stock instead.`);
      const rest = item.qty_m - m.qty_m;
      if (rest > 0 && m.cost !== null && item.avg_cost !== null) {
        const value = item.qty_m * cents(item.avg_cost) - m.qty_m * cents(m.cost);
        if (value > 0) item.avg_cost = Math.round(value / rest) / 100;
      }
    }
    item.qty_m -= m.qty_m;
    log(stock, meta, { type: 'VOID', item_id: m.item_id, qty_m: -m.qty_m, ref, of_at: m.at, ...(m.type === 'PURCHASE' && m.cost !== null && m.cost !== undefined ? { cost: m.cost } : {}), ...(m.type === 'SALE' && m.price !== undefined ? { price: m.price } : {}) });
  });
  return done.length + (bought.length && left ? 1 : 0);
}

/** Old history is dropped; the quantities are kept on the items themselves. Returns how many lines went. */
export function pruneMoves(stock, cutoffIso) {
  const before = stock.moves.length;
  const keep = new Set(stock.outbox || []);
  stock.moves = stock.moves.filter((m) => m.at >= cutoffIso || keep.has(m.id) || m.type === 'COUNT_REQUEST' || m.type === 'WRITEOFF_REQUEST');
  return before - stock.moves.length;
}

/** What the item card says, and its colour. */
export function stockLabel(item, today) {
  if (isService(item)) return { text: 'Service', tone: 'soft', sellable: true };
  if (isExpired(item, today)) return { text: 'Expired', tone: 'red', sellable: false };
  if (item.qty_m <= 0) return { text: 'Out of stock', tone: 'red', sellable: false };
  const free = availableM(item);
  if (free <= 0) return { text: 'All reserved', tone: 'amber', sellable: false };
  const held = item.reserved_m ? ` (${qtyText(item.reserved_m)} reserved)` : '';
  if (item.reorder !== null && item.reorder !== undefined && item.qty_m <= item.reorder * 1000) return { text: `Running down: ${qtyText(free)}${held}`, tone: 'amber', sellable: true };
  return { text: `${qtyText(free)} in stock${held}`, tone: 'green', sellable: true };
}

/** The item as a person may see it: buying prices are not handed to someone without a stock permission. */
export const itemView = (item, seesCosts) => { if (seesCosts) return { ...item }; const { avg_cost, ...rest } = item; return rest; };   // eslint-disable-line no-unused-vars

/** Low, expired and soon-to-expire items, worked out on the phone (the canteen's reorder and expiry notices). */
export function stockNotices(items, today, days = 14) {
  const limit = new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10);
  const live = items.filter((i) => i.active && !isService(i));
  return {
    low: live.filter((i) => i.reorder !== null && i.reorder !== undefined && i.qty_m <= i.reorder * 1000).map((i) => i.name),
    expired: live.filter((i) => i.qty_m > 0 && isExpired(i, today)).map((i) => i.name),
    expiring: live.filter((i) => i.qty_m > 0 && !!i.expiry && i.expiry >= today && i.expiry <= limit).map((i) => i.name),
  };
}
