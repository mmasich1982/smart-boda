// rider-app/src/offline/businessStore.js
// SMART BIZNA offline store: EVERY business record is saved here first, on the phone (offline first), shown at once, queued for the
// server, and sent by the sync orchestrator when there is a connection. Nothing a user types is lost to a bad network.
//
// This file is deliberately free of React Native imports: its four outside needs are injected (see createBusinessStore), so the whole
// store is tested in plain Jest with an in-memory key-value map. businessRepository.js wires it to IndexedDB, the sync queue and the clock.
//
// END-OF-DAY (architecture): every line (sale, purchase, expense, payment) is saved here and SENT to the server as it is recorded. At the end of the day the SERVER counts all
// users' lines of that day into ONE summary row for the business and deletes them. This phone then receives that row (snapshot / mine) and, once the row is here and its own lines
// have been sent, deletes its lines of that day (businessStore.closeDays). Open Lipa Later records and their payments are kept until settled. Reports read the daily rows plus the
// lines of days not yet consolidated (always today). A Sales/Service Person's phone receives only their own figures of each day.
//
// Local record shapes use the SERVER's snake_case names, so a record that comes back from the server merges in without translation:
//   sale     {client_id, kind:'SALE', items, total, payment_method, trading_at, status, version, recorded_by, customer_name,
//             customer_phone, due_date}
//   purchase {client_id, kind:'PURCHASE', items, total, payment_method (Cash, M-Pesa, Card, Lipa Later), ...; a Lipa Later purchase also has supplier_name,
//             supplier_phone, due_date. It is OWED, not a cost, until paid: each payment made to the supplier is the cost}
//   expense  {client_id, kind:'EXPENSE', details, total, ...}
//   payment  {client_id, sale_client_id, amount, pay_type, notes, received_by, trading_at}   (Lipa Later: the business's own server tables, the rider's rules)
//   supplierPayment {client_id, purchase_client_id, amount, pay_type, notes, received_by (= who paid the supplier), trading_at}
import { KENYA_MSISDN, cleanMobile } from '../utils/setupProfileLogic';
import { maySell, mayReceiveStock, mayDo, seesCosts, hasItemList, hasAccess, mayEditItem, mayListSuppliers, ACCESS_KEYS } from '../utils/saleModes';
import * as S from './stockEngine';
import * as SS from './stockSync';
import { sha256Hex } from './sha256';
import * as R from './businessReportUtils';
import * as D from './businessDaily';

// MULTIPLE BUSINESSES + DATA ISOLATION: a store belongs to ONE business. Every key it uses carries that business's id (`biz_data_v1:<business_id>`),
// so there is no shared "current data" anywhere on the phone to read or write by mistake. A store cannot even be created without a business id.
// The old single-business keys (no id) are only ever read by the one-time migration in businessRegistry.js.
const DATA_KEY = 'biz_data_v1';
const PROFILE_KEY = 'biz_profile_v1';
const STMT_KEY = 'biz_statements_v1';
const REQ_KEY = 'biz_statement_requests_v1';
const STOCK_KEY = 'biz_stock_v1';          // RELEASE 5.5 build 2: the items and their quantities, on this phone
const KINDS = { SALE: 'sales', PURCHASE: 'purchases', EXPENSE: 'expenses' };
export const VOID_REASONS = ['Entered by mistake', 'Wrong amount', 'Customer cancelled', 'Duplicate', 'Other'];   // prototype v46 list

export const LEGACY_KEYS = { data: DATA_KEY, profile: PROFILE_KEY, statements: STMT_KEY, requests: REQ_KEY };
export const scopedKey = (base, businessId) => `${base}:${businessId}`;
export const DRAFT_KEY = 'biz_draft_v1';          // + ':<business_id>:<name>'  (a half-entered sale / purchase / expense stays with its own business)

export class BusinessRuleError extends Error {
  constructor(code, message) { super(message); this.code = code; this.isBusinessRule = true; }
}
const rule = (code, message) => { throw new BusinessRuleError(code, message); };

// daily: the DAILY SUMMARIES pulled from the server, keyed by day (YYYY-MM-DD): ONE row per business per day for an Owner, the person's own figures for anyone else.
const emptyData = () => ({ sales: [], purchases: [], expenses: [], payments: [], supplierPayments: [], users: [], daily: {}, meta: { snapshotSince: null, mineSince: null } });
const rid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const clone = (o) => JSON.parse(JSON.stringify(o));
const buysStock = (r) => r.kind === 'PURCHASE' && (r.items || []).some((i) => i && i.item_id);        // bought on the Stock / Items tab
const PHOTO_KEY = 'biz_photo_v1';

/** An id the server can keep as it is (suppliers). */
const uuid4 = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });

/**
 * @param {{kv:{get:Function,set:Function}, enqueue:(item:object)=>Promise<any>, now?:()=>number,
 *          identity:()=>Promise<{rider_id:string}>, businessId:string, pendingClientIds?:()=>Promise<Set<string>>}} deps   businessId is REQUIRED: there is no default business.
 *          pendingClientIds: the client ids of lines still waiting in the sync queue (a day's lines are deleted here only after they have been sent).
 */
export function createBusinessStore({ kv, enqueue, now = () => Date.now(), identity, businessId, pendingClientIds = async () => new Set(), stockChanged = () => {} }) {
  if (typeof businessId !== 'string' || !businessId.trim()) rule('NO_BUSINESS', 'No business was chosen, so nothing was opened.');   // fail closed
  const BID = businessId.trim().toLowerCase();
  const K = (base) => scopedKey(base, BID);
  const read = async (key, fallback) => { const v = await kv.get(key); if (v == null) return fallback; return typeof v === 'string' ? JSON.parse(v) : v; };
  const write = (key, value) => kv.set(key, JSON.stringify(value));
  const getData = async () => { const d = { ...emptyData(), ...(await read(K(DATA_KEY), emptyData())) }; if (!d.daily) d.daily = {}; Object.keys(d.daily).forEach((k) => { if (k.includes('|')) delete d.daily[k]; }); delete d.restored; return d; };      // Release 4 kept per-person summaries (key user|day) and a restore baseline: both are gone, the server's single row per day replaces them
  const saveData = (d) => write(K(DATA_KEY), d);

  // ---------------------------------------------------------------------------------------------- profile (who am I, what may I see)
  const getProfile = async () => {
    const p = await read(K(PROFILE_KEY), null);
    if (p && p.business_id && String(p.business_id).toLowerCase() !== BID) rule('BUSINESS_MISMATCH', 'The saved profile belongs to a different business and was not used.');
    return p;
  };
  async function saveProfile(me) {
    if (!me || (me.business_id != null && String(me.business_id).trim().toLowerCase() !== BID)) rule('BUSINESS_MISMATCH', 'This profile is for a different business and was not saved.');   // never file B's profile under A (a partial update that names no business merges into this one)
    const old = await getProfile();
    const next = { ...(old || {}), ...me, business_id: (me.business_id != null ? String(me.business_id).trim().toLowerCase() : (old && old.business_id)) || undefined, fetchedAt: now() };
    const changed = !old || ['role', 'business_id', 'business_name', 'active', 'can_see_purchases', 'can_see_expenses', 'business_type_code', 'business_type_name', 'sale_mode', 'offering', 'permissions', 'stock_access', 'can_see_costs']
      .some((k) => JSON.stringify(old[k]) !== JSON.stringify(next[k]));
    await write(K(PROFILE_KEY), next);
    return { changed, profile: next };
  }
  const isOwner = (p) => !!p && p.role === 'OWNER';
  const canSee = (p, kind) => !!p && p.active !== false && (kind === 'SALE' || isOwner(p) || (kind === 'PURCHASE' ? !!p.can_see_purchases : !!p.can_see_expenses));

  async function ctx() {
    const p = await getProfile();
    if (!p || !p.business_id) rule('NO_PROFILE', 'Your business profile has not loaded yet. Connect to the internet once.');
    if (p.active === false) rule('ACCOUNT_INACTIVE', 'This account has been switched off by the Administrator.');
    const id = await identity();
    return { p, riderId: id.rider_id, me: { user_id: p.business_user_id, name: p.full_name, role: p.role } };
  }

  async function queue(type, endpoint, data, priority, idSuffix = '') {
    const { p, riderId } = await ctx();
    const id = `${type}_${data.client_id}${idSuffix}`;
    try {
      await enqueue({ id, type, endpoint, data: { rider_id: riderId, business_id: p.business_id, ...data }, riderId, priority, timestamp: new Date(now()).toISOString() });
      return true;
    } catch { return false; /* offline first: the record is already saved; the orchestrator re-checks the queue */ }
  }

  // ---------------------------------------------------------------------------------------------- daily rows (consolidated by the server) and today's lines
  const todayStr = () => R.eatDateString(now());

  /** The lines held on this phone as inputs for the money function (an Owner's phone also holds the team's lines of days not yet consolidated). */
  function inputsFrom(d, p) {
    const users = (d.users || []).map((u) => ({ id: u.id, full_name: u.full_name, role: u.role }));
    if (p && !users.some((u) => String(u.id) === String(p.business_user_id))) users.push({ id: p.business_user_id, full_name: p.full_name, role: p.role });
    const rec = (r) => ({ id: r.client_id, kind: r.kind, user_id: r.recorded_by && r.recorded_by.user_id, total: r.total, payment_method: r.payment_method || null, status: r.status, trading_at: r.trading_at, details: r.details || null, stock: buysStock(r) });
    const records = [...d.sales, ...d.purchases, ...d.expenses].map(rec);
    const pay = (x, key) => ({ record_id: x[key], amount: x.amount, received_by: x.received_by && x.received_by.user_id, trading_at: x.trading_at });
    return { records, payments: d.payments.map((x) => pay(x, 'sale_client_id')), supplierPayments: (d.supplierPayments || []).map((x) => pay(x, 'purchase_client_id')), users };
  }
  const onlyMineInputs = (o, me) => ({ ...o, records: o.records.filter((r) => String(r.user_id) === String(me)), payments: o.payments.filter((x) => String(x.received_by) === String(me)),
    supplierPayments: o.supplierPayments.filter((x) => String(x.received_by) === String(me)) });

  /** Every summary row inside [startMs, endMs): the server's row for each consolidated day, and rows worked out from the lines held here for the days it has not
   *  consolidated yet (today, and any past day whose row has not reached this phone). onlyMine = this person's own figures only. */
  async function summariesInRange(startMs, endMs, { onlyMine = false } = {}) {
    const [p, d] = [await getProfile(), await getData()];
    if (!p) return [];
    const me = p.business_user_id; const today = todayStr();
    let o = inputsFrom(d, p); if (onlyMine || !isOwner(p)) o = onlyMineInputs(o, me);
    const inRange = (day) => { const a = D.dayBounds(day)[0]; return a >= startMs && a < endMs; };
    const days = new Set(Object.keys(d.daily));
    o.records.forEach((r) => days.add(D.dayOf(r.trading_at)));
    o.payments.concat(o.supplierPayments).forEach((x) => days.add(D.dayOf(x.trading_at)));
    days.add(today);
    const out = [];
    [...days].sort().forEach((day) => {
      if (!inRange(day)) return;
      const row = d.daily[day];
      if (row && day !== today) { const v = onlyMine && !row.own ? D.ownView(row, me) : row; if (v) out.push(v); return; }
      out.push(...D.summarizeLines(day, o));
    });
    return out;
  }

  // ---------------------------------------------------------------------------------------------- stock (items, quantities, the blocking rule)
  const getStock = async () => SS.withSync({ ...S.emptyStock(), ...(await read(K(STOCK_KEY), S.emptyStock())) });
  const saveStock = async (st) => { await write(K(STOCK_KEY), st); if (st.outbox.length || st.dirty.length) stockChanged(); };
  // one stock change at a time, so two quick taps can never both sell the last item
  let turn = Promise.resolve();
  const oneAtATime = (fn) => { const run = turn.then(fn, fn); turn = run.then(() => {}, () => {}); return run; };
  const asRule = (fn) => { try { return fn(); } catch (e) { if (e instanceof S.StockError) rule(e.code, e.message); throw e; } };
  const metaFor = (me) => ({ at: new Date(now()).toISOString(), by: me, newId: () => rid('stk') });
  const may = (p, permission) => { if (!(ACCESS_KEYS.includes(permission) ? hasAccess(p, permission) : mayDo(p, permission))) rule('TILE_NOT_ALLOWED', 'The Business Owner has not allowed this for you.'); };

  /** The items this person may see. Buying prices are left out for a person with no stock permission. */
  async function listItems({ includeRemoved = false } = {}) {
    const p = await getProfile();
    if (!p || p.active === false) return [];
    const st = await getStock();
    // a school canteen works one outlet at a time: each holds its own quantities
    const outlet = p.business_type_code === 'school_canteen' ? await read(`canteen_outlet_v1:${BID}`, null) : null;
    return Object.values(st.items).filter((i) => (includeRemoved || i.active) && (!outlet || i.outlet_id === outlet)).map((i) => S.itemView(i, seesCosts(p))).sort((a, b) => a.name.localeCompare(b.name));
  }

  async function itemHistory(itemId) {
    const p = await getProfile();
    if (!p || !seesCosts(p)) return [];
    return (await getStock()).moves.filter((m) => m.item_id === itemId).reverse();
  }

  /** One change to the stock: `permission` is what the person needs, `fn` does it through the stock engine. Nothing is saved if it is refused. */
  const stockChange = (permission, fn) => oneAtATime(async () => {
    const { p, me } = await ctx();
    const st = await getStock();
    if (typeof permission === 'function') permission(p, st); else may(p, permission);
    const out = asRule(() => fn(st, metaFor(me), p));
    await saveStock(st);
    return S.itemView(out, seesCosts(p));
  });

  /** A new item. An opening quantity (and buying price) may be given by a person who may also receive stock. */
  const addItem = (input, opening) => stockChange('add_item', (st, meta, p) => {
    const item = S.addItem(st, input, meta);
    st.items[item.id].created_by = p.business_user_id;
    st.items[item.id].saved_by = p.business_user_id;                // unsent changes go out only while their author is signed in
    if (opening && opening.qty !== '' && opening.qty !== undefined && opening.qty !== null && Number(opening.qty) !== 0) {
      may(p, 'receive_stock');
      S.receive(st, item.id, { qty: opening.qty, cost: opening.cost, expiry: input.expiry, type: 'OPENING' }, meta);
    }
    return st.items[item.id];
  });
  // ---------------------------------------------------------------- suppliers (the Owner adds and changes them; anyone who buys may pick one)
  async function listSuppliers({ includeRemoved = false } = {}) {
    const p = await getProfile();
    if (!mayListSuppliers(p)) return [];
    return Object.values((await getStock()).suppliers).filter((x) => includeRemoved || x.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  }
  const saveSupplier = (input, id) => oneAtATime(async () => {
    const p = await getProfile();
    if (!isOwner(p) && (id || !hasAccess(p, 'add_supplier'))) rule('OWNER_ONLY', id ? 'Only the Business Owner changes suppliers.' : 'The Business Owner has not allowed you to add suppliers.');
    const st = await getStock();
    const old = id ? st.suppliers[id] : null;
    const name = String(input.name !== undefined ? input.name : (old && old.name) || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (name.length < 2) rule('NO_SUPPLIER', "Enter the supplier's name.");
    const rawPhone = String(input.phone !== undefined ? input.phone || '' : (old && old.phone) || '').trim();
    const phone = rawPhone ? cleanMobile(rawPhone) : '';
    if (phone && !KENYA_MSISDN.test(phone)) rule('BAD_PHONE', 'Enter a valid Kenyan mobile number.');
    const email = String(input.email !== undefined ? input.email || '' : (old && old.email) || '').trim().slice(0, 120);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) rule('BAD_EMAIL', 'Enter a valid email address.');
    if (Object.values(st.suppliers).some((x) => x.id !== id && x.active !== false && x.name.toLowerCase() === name.toLowerCase())) rule('DUPLICATE', `${name} is already on the list.`);
    const next = { id: id || uuid4(), name, phone: phone || null, email: email || null, active: input.active !== undefined ? !!input.active : (old ? old.active !== false : true), updated_at: new Date(now()).toISOString(), saved_by: p.business_user_id };
    st.suppliers[next.id] = next;
    if (!st.supplierDirty.includes(next.id)) st.supplierDirty.push(next.id);
    await saveStock(st);
    return next;
  });

  // ---------------------------------------------------------------- a canteen item made on this phone (its catalogue entry is sent separately)
  const putCanteenItem = (def, prices, opening) => stockChange('add_item', (st, meta, p) => {
    let last = null;
    (prices || []).forEach(({ outlet_id: outlet, selling_price: price }) => {
      const id = `${outlet}|${def.id}`;
      const old = st.items[id];
      if (old && !isOwner(p) && !old.pending && old.created_by !== p.business_user_id) rule('OWNER_ONLY', 'Only the Business Owner changes this item.');
      st.items[id] = { created_by: p.business_user_id, qty_m: 0, avg_cost: null, counted_at: null, photo: null, ...old, id, outlet_id: outlet, catalogue_id: def.id, name: def.name, category: def.category || 'Other',
        kind: def.kind || 'GOODS', price: Number(price), reorder: def.reorder === undefined || def.reorder === '' ? null : def.reorder, expiry: def.expiry || null, catalogue_expiry: def.expiry || null,
        supplier_id: def.supplier_id || null, active: def.active !== false, pending: true, updated_at: meta.at };
      last = st.items[id];
    });
    return last || { id: def.id };
  });

  // the names of a school canteen's outlets, from what this phone last loaded for the outlet in use (empty until then)
  const outletNames = async () => {
    const current = await read(`canteen_outlet_v1:${BID}`, null);
    const boot = await read(`canteen_boot_v1:${BID}:${current || 'default'}`, null);
    return new Map(((boot && boot.data && boot.data.outlets) || []).map((o) => [o.id, o.name]));
  };

  // ---------------------------------------------------------------- the bell: items that have reached their reorder level (worked out here, from the stock)
  const stockNotices = () => oneAtATime(async () => {
    const p = await getProfile();
    if (!isOwner(p)) return;
    const low = new Map(Object.values((await getStock()).items).filter((i) => i.active && !S.isService(i) && i.reorder !== null && i.reorder !== undefined && i.qty_m <= i.reorder * 1000)
      .map((i) => [`low-stock-${i.id}`, i]));
    const all = await read(K(NOTE_KEY), []);
    const before = JSON.stringify(all);                                                       // taken now: the notices are changed in place below
    const next = all.filter((n) => n.type !== 'low_stock' || low.has(n.id));                  // restocked: the notice goes, and can come again later
    const outlets = p.business_type_code === 'school_canteen' ? await outletNames() : new Map();
    low.forEach((i, id) => {
      const out = i.qty_m <= 0;
      const where = outlets.get(i.outlet_id);
      const title = `${out ? 'Out of stock:' : 'Reorder'} ${i.name}${where ? ` · ${where}` : ''}`;
      const message = `${S.qtyText(Math.max(i.qty_m, 0))} left (reorder level ${i.reorder}). Record a Business Purchase when it arrives.`;
      const have = next.find((n) => n.id === id);
      if (!have) { next.push({ id, type: 'low_stock', item_id: i.id, out, title, message, read: false, created_at: now() }); return; }
      if (out && !have.out) Object.assign(have, { read: false, created_at: now() });            // it has now run out: alert once more, at the top
      Object.assign(have, { out, message, title: where || !outlets.size ? title : have.title });
    });
    if (JSON.stringify(next) !== before) await write(K(NOTE_KEY), next);
  });

  // the Owner edits any item; a Sales/Service Person only one they added (and never takes it off the list)
  const updateItem = (id, changes) => stockChange((p, st) => {
    may(p, 'add_item');
    if (!mayEditItem(p, st.items[id]) || (!isOwner(p) && changes.active === false)) rule('OWNER_ONLY', 'Only the Business Owner changes this item.');
  }, (st, meta, p) => { const out = S.updateItem(st, id, changes, meta); st.items[id].saved_by = p.business_user_id; return out; });
  const receiveStock = (id, input) => stockChange('receive_stock', (st, meta) => S.receive(st, id, { ...input, type: 'RECEIVE', ref: null }, meta));
  const writeOffStock = (id, input) => stockChange('write_off', (st, meta, p) => (isOwner(p) ? S.writeOff(st, id, input, meta) : S.requestWriteOff(st, id, input, meta)));
  // counts and write-offs: the Owner's own apply at once; a team member's wait for the Owner's approval (decideCount decides both)
  const countStock = (id, input) => stockChange('stock_count', (st, meta, p) => (isOwner(p) ? S.count(st, id, input, meta) : S.requestCount(st, id, input, meta)));
  const decideCount = (requestId, approve) => stockChange('stock_count', (st, meta, p) => {
    if (!isOwner(p)) rule('OWNER_ONLY', 'Only the Business Owner approves stock counts and write-offs.');
    return S.decideCount(st, requestId, approve, meta);
  });

  // ---------------------------------------------------------------- the canteen sale (the sale itself is recorded by the canteen; only its stock is kept here)
  /** Refuses a cart that cannot be sold from what THIS phone knows. `collecting`: the cart is an accepted pre-order, so its own reservation does not count against it. */
  async function checkStockSale(lines, { collecting = false } = {}) {
    const freed = collecting ? Object.fromEntries(lines.map((l) => [l.item_id, Math.round(Number(l.qty) * 1000)])) : {};
    const st = await getStock();
    return asRule(() => S.saleLines(st, lines, todayStr(), freed));
  }
  /** Takes a sale that has been accepted (or saved to send) out of stock. */
  const takeStockSale = (ref, lines, { collecting = false } = {}) => oneAtATime(async () => {
    const { me } = await ctx();
    const st = await getStock();
    if (st.moves.some((m) => m.ref === ref && m.type === 'SALE')) return;           // already taken: a retry
    const known = lines.filter((l) => st.items[l.item_id]);
    S.applyRecord(st, ref, 'SALE', known.map((l) => ({ item_id: l.item_id, qty: Number(l.qty) })), metaFor(me));
    if (collecting) known.forEach((l) => { const i = st.items[l.item_id]; if (i.reserved_m) i.reserved_m = Math.max(0, i.reserved_m - Math.round(Number(l.qty) * 1000)); });
    await saveStock(st);
  });
  /** A voided canteen sale: its goods go back. */
  const returnStock = (ref) => oneAtATime(async () => {
    const { me } = await ctx();
    const st = await getStock();
    if (st.moves.some((m) => m.ref === ref && m.type === 'VOID')) return;
    if (asRule(() => S.reverseRecord(st, ref, metaFor(me)))) await saveStock(st);
  });

  /** What the screens need besides the items: how fresh the stock is, what is still to be sent, counts waiting, shortages. */
  async function stockInfo() {
    const p = await getProfile();
    const st = await getStock();
    return { as_of: st.as_of || null, unsent: st.outbox.length, refused: st.refused || 0,
      pending: isOwner(p) ? SS.pendingCounts(st.moves).filter((m) => st.items[m.item_id]).map((m) => ({ ...m, name: st.items[m.item_id].name })) : [],
      shortages: isOwner(p) ? Object.values(st.items).filter((i) => i.active && i.qty_m < 0).map((i) => ({ id: i.id, name: i.name, short: -i.qty_m / 1000 })) : [] };
  }

  /** Sold, received and written off per item since `from`, from the daily records and whatever is not in them yet. */
  async function stockMovement(from) {
    const p = await getProfile();
    if (!p || !(mayDo(p, 'receive_stock') || mayDo(p, 'items_prices'))) return {};
    const st = await getStock();
    const unsent = new Set(st.outbox);
    const seen = new Set((st.unfolded || []).map((l) => l.id));
    return SS.movement(st.days, [...(st.unfolded || []), ...st.moves.filter((m) => unsent.has(m.id) && !seen.has(m.id))], from);
  }

  // ---------------------------------------------------------------------------------------------- item pictures (kept on the phone, shared through the server)
  const photoKey = (id) => K(`${PHOTO_KEY}_${id}`);
  const readPhoto = async (id) => read(photoKey(id), null);
  /** Keeps a picture just taken (a small JPEG, base64) and returns its id, to be put on the item. */
  const savePhoto = (data) => oneAtATime(async () => {
    may(await getProfile(), 'add_item');
    const id = sha256Hex(data).slice(0, 32);
    await write(photoKey(id), { data });
    const st = await getStock();
    if (!st.photoOutbox.includes(id)) st.photoOutbox.push(id);
    await saveStock(st); stockChanged();
    return id;
  });
  /** {id: data address} of the pictures this phone holds. */
  async function getPhotos(ids) {
    const out = {};
    for (const id of new Set(ids.filter(Boolean))) { const v = await readPhoto(id); if (v && v.data) out[id] = `data:image/jpeg;base64,${v.data}`; }
    return out;
  }
  async function sendPhotos(api) {                                     // a picture that cannot go now stays for next time, and never holds up the stock
    if (!api.putPhoto) return;
    for (const id of (await getStock()).photoOutbox) {
      const v = await readPhoto(id);
      try { if (v) await api.putPhoto(businessId, { id, data: v.data }); } catch (e) { const code = e && e.response && e.response.status; if (code !== 422) continue; }
      await oneAtATime(async () => { const st = await getStock(); st.photoOutbox = st.photoOutbox.filter((x) => x !== id); await write(K(STOCK_KEY), st); });
    }
  }
  async function fetchPhotos(api) {
    if (!api.getPhotos) return;
    const missing = [];
    for (const id of new Set(Object.values((await getStock()).items).map((i) => i.photo).filter(Boolean))) if (!(await readPhoto(id))) missing.push(id);
    try {
      for (let n = 0; n < missing.length; n += 20) {
        const res = await api.getPhotos(businessId, missing.slice(n, n + 20));
        if (String(res.business_id).toLowerCase() !== BID) return;
        for (const [id, data] of Object.entries(res.photos || {})) await write(photoKey(id), { data });
      }
    } catch { /* offline again: they come with the next sync */ }
  }

  /** Totals for a period with the cost of the items in the profit (the Owner of a business that keeps items). */
  async function profit(startMs, endMs) {
    const t = await report(startMs, endMs);
    const p = await getProfile();
    if (!isOwner(p) || !hasItemList(p)) return t;
    const st = await getStock();
    const from = R.eatDateString(startMs), to = R.eatDateString(endMs - 1);
    let cogs = 0, lost = 0; const unpriced = new Set();
    Object.entries(SS.daysHere(st)).forEach(([day, rows]) => {
      if (day < from || day > to) return;
      Object.entries(rows).forEach(([id, row]) => {
        cogs += row.sold_cost || 0; lost += row.lost_cost || 0;
        const item = st.items[id];
        if (item && item.kind !== 'SERVICE' && row.sold > 0 && (item.avg_cost === null || item.avg_cost === undefined)) unpriced.add(item.name);
      });
    });
    return { ...R.adjustProfit(t, { cogs, lost }), unpriced: [...unpriced] };
  }

  /** Everything this phone holds that the reports are worked out from, for the days `from`..`to` (YYYY-MM-DD), never older than the phone keeps. The Owner only. */
  async function reportData(from, to) {
    const p = await getProfile();
    if (!isOwner(p)) rule('TILE_NOT_ALLOWED', 'Reports are for the Business Owner only.');
    const today = todayStr();
    const earliest = R.eatDateString(R.retentionCutoffMs(now()));
    const first = from < earliest ? earliest : from;
    const a = D.dayBounds(first)[0], z = D.dayBounds(to)[1];
    const byDay = new Map();
    (await summariesInRange(a, z)).forEach((s) => byDay.set(s.day, [...(byDay.get(s.day) || []), s]));
    const sums = [...byDay].map(([day, rows]) => ({ ...D.mergeSummaries(rows, []), day }));
    const d = await getData();
    const st = await getStock();
    return { from: first, to, today, earliest, sums, items: Object.values(st.items), days: SS.daysHere(st), moves: (st.moves || []).filter((m) => m.type !== 'SUPPLIER_BUY'), suppliers: Object.values(st.suppliers), users: inputsFrom(d, p).users.concat(d.users || []),
      debts: await lipaCustomers(), supplierDebts: await supplierLipaList(), profit: await profit(a, z), asOf: st.as_of || null, unsent: (st.outbox || []).length };
  }

  /** Send this phone's stock changes, fetch everyone else's, and (the Owner's phone) fold them into the server's copy. The network is never used while a sale waits. */
  let syncing = null;
  function syncStock(api) {
    if (syncing) return syncing;
    syncing = (async () => {
      const p = await getProfile();
      if (!p || p.active === false) return { skipped: true };
      await sendPhotos(api);
      for (;;) {                                                                      // send, at most 500 at a time
        const st = await oneAtATime(getStock);
        const unsent = new Set(st.outbox);
        // on a shared phone each person's changes are sent only while that person is signed in, so they are never credited to someone else
        const lines = st.moves.filter((m) => unsent.has(m.id) && (!m.by || !m.by.user_id || m.by.user_id === p.business_user_id)).slice(0, 500);
        const own = (x) => x && (!x.saved_by || x.saved_by === p.business_user_id);
        const items = st.dirty.map((id) => st.items[id]).filter(own).slice(0, 500);
        const suppliers = st.supplierDirty.map((id) => st.suppliers[id]).filter(own).slice(0, 500);
        if (!lines.length && !items.length && !suppliers.length) break;
        const res = await api.push(businessId, { items: items.map(SS.itemForServer), lines, ...(suppliers.length ? { suppliers } : {}) });
        const refused = new Set(res.rejected.map((r) => r.id));
        const done = new Set([...res.lines, ...res.items, ...(res.suppliers || []), ...refused]);
        await oneAtATime(async () => {
          const now2 = await getStock();
          now2.outbox = now2.outbox.filter((id) => !done.has(id));
          now2.dirty = now2.dirty.filter((id) => !done.has(id) || (now2.items[id] && items.some((i) => i.id === id && i.updated_at !== now2.items[id].updated_at)));
          now2.moves = now2.moves.filter((m) => !refused.has(m.id));
          now2.supplierDirty = now2.supplierDirty.filter((id) => !done.has(id) || suppliers.some((x) => x.id === id && x.updated_at !== now2.suppliers[id].updated_at));
          now2.refused = (now2.refused || 0) + refused.size;
          await write(K(STOCK_KEY), now2);
        });
        if (![...lines, ...items, ...suppliers].some((x) => done.has(x.id))) break;
      }
      let server = await api.get(businessId);
      if (server.business_id && String(server.business_id).toLowerCase() !== String(businessId).toLowerCase()) rule('WRONG_BUSINESS', 'That stock belongs to another business.');
      await oneAtATime(async () => write(K(STOCK_KEY), SS.rebuild(await getStock(), server)));
      const folded = isOwner(p) ? SS.foldForServer(server) : null;
      if (folded) {
        try {
          await api.putQuantities(businessId, folded);
          server = await api.get(businessId);
          await oneAtATime(async () => write(K(STOCK_KEY), SS.rebuild(await getStock(), server)));
        } catch (e) { if (!(e && e.response && e.response.status === 409)) throw e; }      // another phone got there first: the next sync sorts it out
      }
      await fetchPhotos(api);
      return { ok: true };
    })().finally(() => { syncing = null; });
    return syncing;
  }

  // ---------------------------------------------------------------------------------------------- recording
  const cleanItems = (items) => (items || []).map((i) => ({ label: String(i.label || '').slice(0, 60), amount: Math.round(Number(i.amount) * 100) / 100 }));
  const hasItemLines = (items) => (items || []).some((i) => i && i.item_id);

  /** `items` is either calculator lines [{label, amount}] or cart lines [{item_id, qty}], which are priced from the item list and taken out of stock. */
  const recordSale = (input) => (hasItemLines(input.items) ? oneAtATime(() => saveSale(input)) : saveSale(input));

  async function saveSale({ items, paymentMethod, customerName, customerPhone, dueDate, clientId }) {
    const { p, me } = await ctx();
    if (!maySell(p)) rule('TILE_NOT_ALLOWED', 'Selling has not been allowed for you.');
    const stock = hasItemLines(items) ? await getStock() : null;
    const its = stock ? asRule(() => S.saleLines(stock, items, todayStr())) : cleanItems(items);
    const total = R.money(its.reduce((s, i) => s + R.cents(i.amount), 0));
    if (!its.length || !(total > 0)) rule('NO_AMOUNT', 'Please enter the sale/service amount first.');
    const pm = String(paymentMethod || '').toUpperCase();
    if (!R.METHODS.includes(pm)) rule('BAD_METHOD', 'Choose Cash, M-Pesa, Card or Lipa Later.');
    const rec = { client_id: clientId || rid('sale'), kind: 'SALE', items: its, total, payment_method: pm, trading_at: new Date(now()).toISOString(), status: 'active',
      version: 1, recorded_by: me, local: true };
    if (pm === 'LIPA_LATER') {
      const name = String(customerName || '').trim().replace(/\s+/g, ' ');
      const phone = cleanMobile(customerPhone);
      if (name.length < 2) rule('NO_CUSTOMER', "Enter the customer's name.");
      if (!KENYA_MSISDN.test(phone)) rule('BAD_PHONE', 'Enter a valid Kenyan mobile number.');
      if (!dueDate || dueDate <= R.eatDateString(now())) rule('BAD_DUE', 'Due date must be after today. Lipa Later is for future payment.');
      Object.assign(rec, { customer_name: name, customer_phone: phone, due_date: dueDate });
    }
    const d = await getData(); d.sales.push(rec); await saveData(d);
    if (stock) { asRule(() => S.applyRecord(stock, rec.client_id, 'SALE', its, metaFor(me))); await saveStock(stock); }
    await queue('sale_service_entry', '/business/sales', { client_id: rec.client_id, items: rec.items, total, payment_method: pm, trading_at: rec.trading_at,
      customer_name: rec.customer_name, customer_phone: rec.customer_phone, due_date: rec.due_date }, 'high');
    return rec;
  }

  /** `items` is either calculator lines or cart lines [{item_id, qty, price (buying price each), expiry?}], which are added to stock. */
  const recordPurchase = (input) => (hasItemLines(input.items) || input.supplierId ? oneAtATime(() => savePurchase(input)) : savePurchase(input));

  async function savePurchase({ items, paymentMethod, supplierName, supplierPhone, dueDate, clientId, supplierId }) {
    const { p, me } = await ctx();
    if (!canSee(p, 'PURCHASE')) rule('TILE_NOT_ALLOWED', 'The Administrator has not allowed Business Purchases for you.');
    const stock = hasItemLines(items) || supplierId ? await getStock() : null;
    const supplier = supplierId ? stock.suppliers[supplierId] : null;           // optional: a purchase is fine with no supplier
    if (hasItemLines(items) && !mayReceiveStock(p)) rule('TILE_NOT_ALLOWED', 'Buying items into stock needs Business Purchases to be switched on for you.');
    const its = hasItemLines(items) ? asRule(() => S.purchaseLines(stock, items)) : cleanItems(items);
    const total = R.money(its.reduce((s, i) => s + R.cents(i.amount), 0));
    if (!its.length || its.some((i) => !(i.amount > 0)) || !(total > 0)) rule('NO_AMOUNT', 'Please enter the purchase amount first.');
    const pm = String(paymentMethod || 'CASH').toUpperCase();
    if (!R.METHODS.includes(pm)) rule('BAD_METHOD', 'Choose Cash, M-Pesa, Card or Lipa Later.');
    const rec = { client_id: clientId || rid('purch'), kind: 'PURCHASE', items: its, total, payment_method: pm, trading_at: new Date(now()).toISOString(), status: 'active',
      version: 1, recorded_by: me, local: true };
    if (pm === 'LIPA_LATER') {                                 // what the business owes a supplier: the supplier's details are needed (Lipa Later Details)
      const name = String(supplierName || '').trim().replace(/\s+/g, ' ');
      const phone = cleanMobile(supplierPhone);
      if (name.length < 2) rule('NO_SUPPLIER', "Enter the supplier's name.");
      if (!KENYA_MSISDN.test(phone)) rule('BAD_PHONE', 'Enter a valid Kenyan mobile number.');
      if (!dueDate || dueDate <= R.eatDateString(now())) rule('BAD_DUE', 'Due date must be after today. Lipa Later is for future payment.');
      Object.assign(rec, { supplier_name: name, supplier_phone: phone, due_date: dueDate });
    }
    if (supplier) Object.assign(rec, { supplier_id: supplier.id, supplier_name: rec.supplier_name || supplier.name });
    const d = await getData(); d.purchases.push(rec); await saveData(d);
    if (stock) {
      if (hasItemLines(items)) asRule(() => S.applyRecord(stock, rec.client_id, 'PURCHASE', its, metaFor(me)));
      if (supplier) {
        S.supplierBuy(stock, supplier.id, { ref: rec.client_id, amount: total, method: pm }, metaFor(me));
        if (isOwner(p)) its.forEach((l) => { const i = l.item_id && stock.items[l.item_id]; if (i && !i.supplier_id && !i.outlet_id) { i.supplier_id = supplier.id; i.saved_by = p.business_user_id; i.updated_at = new Date(now()).toISOString(); stock.dirty.push(i.id); } });
      }
      await saveStock(stock);
    }
    await queue('purchase_entry', '/business/purchases', { client_id: rec.client_id, items: its, total, payment_method: pm, trading_at: rec.trading_at,
      supplier_name: rec.supplier_name, supplier_phone: rec.supplier_phone, due_date: rec.due_date }, 'high');
    return rec;
  }

  async function recordExpense({ details, amount, clientId }) {
    const { p, me } = await ctx();
    if (!canSee(p, 'EXPENSE')) rule('TILE_NOT_ALLOWED', 'The Administrator has not allowed Business Expenses for you.');
    const det = String(details || '').trim().replace(/\s+/g, ' ');
    const amt = Math.round(Number(amount) * 100) / 100;
    if (!det || !(amt > 0)) rule('NO_AMOUNT', 'Please enter the expense details and amount.');
    const rec = { client_id: clientId || rid('exp'), kind: 'EXPENSE', details: det, total: amt, items: [{ label: det, amount: amt }], trading_at: new Date(now()).toISOString(),
      status: 'active', version: 1, recorded_by: me, local: true };
    const d = await getData(); d.expenses.push(rec); await saveData(d);
    await queue('expense_entry', '/business/expenses', { client_id: rec.client_id, details: det, amount: amt, trading_at: rec.trading_at }, 'normal');
    return rec;
  }

  // ---------------------------------------------------------------------------------------------- reading (always from the phone)
  const mineOnly = (p, r) => isOwner(p) || (r.recorded_by && r.recorded_by.user_id === p.business_user_id);

  /** Records the signed-in person may see, newest first. Owner: all (with who recorded). Others: their own, and only kinds they are allowed. */
  async function listRecords(kind, range) {
    const [p, d] = [await getProfile(), await getData()];
    if (!p || !canSee(p, kind)) return [];
    const [a, z] = range || [0, Infinity];
    return d[KINDS[kind]].filter((r) => mineOnly(p, r)).filter((r) => { const t = R.toMs(r.trading_at); return t >= a && t < z; })
      .sort((x, y) => R.toMs(y.trading_at) - R.toMs(x.trading_at));
  }

  const paymentsOf = (d, saleClientId) => d.payments.filter((x) => x.sale_client_id === saleClientId);

  /** Money inputs for the shared report functions. Owner: the whole business. Others never call this (reports are Owner-only). */
  async function reportInputs() {
    const [p, d] = [await getProfile(), await getData()];
    const saleIds = new Map();
    const records = [];
    ['sales', 'purchases', 'expenses'].forEach((k) => d[k].forEach((r) => {
      saleIds.set(r.client_id, r.client_id);
      records.push({ id: r.client_id, kind: r.kind, user_id: r.recorded_by && r.recorded_by.user_id, total: r.total, payment_method: r.payment_method || null,
        status: r.status, trading_at: r.trading_at, details: r.details || null, stock: buysStock(r) });
    }));
    const payments = d.payments.map((x) => ({ record_id: x.sale_client_id, amount: x.amount, received_by: x.received_by && x.received_by.user_id, trading_at: x.trading_at }));
    const supplierPayments = (d.supplierPayments || []).map((x) => ({ record_id: x.purchase_client_id, amount: x.amount, received_by: x.received_by && x.received_by.user_id, trading_at: x.trading_at }));
    const users = d.users.length ? d.users.map((u) => ({ id: u.user_id, full_name: u.name, role: u.role }))
      : (p ? [{ id: p.business_user_id, full_name: p.full_name, role: p.role }] : []);
    return { records, payments, supplierPayments, users, businessId: p && p.business_id };
  }

  /** Totals for any period: the daily summaries inside it (closed days) plus today's own lines. Same shape as before, so every report screen is unchanged. */
  const report = async (startMs, endMs) => { const i = await reportInputs(); return D.mergeSummaries(await summariesInRange(startMs, endMs), i.users); };

  /** The signed-in person's own totals for a period (Home shows a Sales/Service Person only their own). */
  async function myTotals(startMs, endMs) {
    const p = await getProfile();
    if (!p) return null;
    return D.mergeSummaries(await summariesInRange(startMs, endMs, { onlyMine: true }), []);
  }

  /** Home: today's Sales/Service total (Owner: whole business; others: own) and the number of sales. */
  async function homeToday() {
    const p = await getProfile();
    const [a, z] = R.periodBounds('today', now());
    const t = isOwner(p) ? await report(a, z) : await myTotals(a, z);
    return { income: t ? t.income : 0, sales: t ? t.sales_made : 0 };
  }

  // ---------------------------------------------------------------------------------------------- Lipa Later (the rider app's logic, on the phone)
  // RELEASE 4.4: every Lipa Later record carries its removal date (one year after the sale / purchase) and `expiring` (true in the 30 days before it); see runRetention.
  const lifeOf = (trading_at) => D.lipaLife(D.dayOf(trading_at), R.eatDateString(now()));
  async function lipaCustomers({ includeSettled = false } = {}) {
    const [p, d] = [await getProfile(), await getData()];
    return d.sales.filter((s) => s.payment_method === 'LIPA_LATER' && s.status !== 'voided' && mineOnly(p, s)).map((s) => {
      const pays = paymentsOf(d, s.client_id);
      const balance = R.lipaBalance(s.total, pays);
      return { sale: s, payments: pays, paid: R.money(R.cents(s.total) - R.cents(balance)), balance, bucket: R.ageingBucket(s.due_date, now()),
        days_overdue: R.daysOverdue(s.due_date, now()), expires_on: lifeOf(s.trading_at).expiresOn, expiring: lifeOf(s.trading_at).warning && R.cents(balance) > 0 };
    }).filter((x) => includeSettled || x.balance > 0).sort((a, b) => (a.sale.due_date < b.sale.due_date ? -1 : a.sale.due_date > b.sale.due_date ? 1 : 0));
  }

  async function recordLipaPayment({ saleClientId, type, amount, notes, clientId }) {
    const { p, me } = await ctx();
    const d = await getData();
    const sale = d.sales.find((s) => s.client_id === saleClientId && s.payment_method === 'LIPA_LATER');
    if (!sale || sale.status === 'voided') rule('NOT_FOUND', 'This Lipa Later sale was not found.');
    if (!mineOnly(p, sale)) rule('NOT_YOURS', 'You can only take payments on your own Lipa Later sales.');
    const balance = R.lipaBalance(sale.total, paymentsOf(d, saleClientId));
    if (balance <= 0) rule('SETTLED', 'This sale is already settled.');
    const err = R.paymentError(type, amount, balance);
    if (err) rule('BAD_PAYMENT', err);
    const pay = { client_id: clientId || rid('pay'), sale_client_id: saleClientId, amount: Math.round(Number(amount) * 100) / 100,
      pay_type: type, notes: String(notes || '').trim(), received_by: me, trading_at: new Date(now()).toISOString(), local: true };
    d.payments.push(pay); await saveData(d);
    // The business's own server route. The payment names its sale by the sale's client id, so it does not matter which of the two reaches the
    // server first: if the payment arrives before its sale, the server answers "not found" and the queue simply tries again.
    await queue('business_lipa_payment', '/business/lipa-later/payments',
      { client_id: pay.client_id, sale_client_id: saleClientId, pay_type: type, amount: pay.amount, notes: pay.notes, paid_at: pay.trading_at }, 'high');
    return { payment: pay, balance: R.lipaBalance(sale.total, paymentsOf(await getData(), saleClientId)) };
  }

  // ---------------------------------------------------------------------------------------------- Lipa Later for SUPPLIERS (what the business owes)
  // The same rules as customers, the other way round. A Lipa Later purchase is OWED, not a cost, until the supplier is paid; each payment is the cost.
  const supplierPaymentsOf = (d, purchaseClientId) => (d.supplierPayments || []).filter((x) => x.purchase_client_id === purchaseClientId);

  async function supplierLipaList({ includeSettled = false } = {}) {
    const [p, d] = [await getProfile(), await getData()];
    if (!p || !canSee(p, 'PURCHASE')) return [];
    return d.purchases.filter((r) => r.payment_method === 'LIPA_LATER' && r.status !== 'voided' && mineOnly(p, r)).map((r) => {
      const pays = supplierPaymentsOf(d, r.client_id);
      const balance = R.lipaBalance(r.total, pays);
      return { purchase: r, payments: pays, paid: R.money(R.cents(r.total) - R.cents(balance)), balance, bucket: R.ageingBucket(r.due_date, now()),
        days_overdue: R.daysOverdue(r.due_date, now()), expires_on: lifeOf(r.trading_at).expiresOn, expiring: lifeOf(r.trading_at).warning && R.cents(balance) > 0 };
    }).filter((x) => includeSettled || x.balance > 0).sort((a, b) => (a.purchase.due_date < b.purchase.due_date ? -1 : a.purchase.due_date > b.purchase.due_date ? 1 : 0));
  }

  async function recordSupplierPayment({ purchaseClientId, type, amount, notes, clientId }) {
    const { p, me } = await ctx();
    if (!canSee(p, 'PURCHASE')) rule('TILE_NOT_ALLOWED', 'The Administrator has not allowed Business Purchases for you.');
    const d = await getData();
    const purchase = d.purchases.find((r) => r.client_id === purchaseClientId && r.payment_method === 'LIPA_LATER');
    if (!purchase || purchase.status === 'voided') rule('NOT_FOUND', 'This Lipa Later purchase was not found.');
    if (!mineOnly(p, purchase)) rule('NOT_YOURS', 'You can only record payments on your own Lipa Later purchases.');
    const balance = R.lipaBalance(purchase.total, supplierPaymentsOf(d, purchaseClientId));
    if (balance <= 0) rule('SETTLED', 'This supplier is already fully paid.');
    const err = R.paymentError(type, amount, balance);
    if (err) rule('BAD_PAYMENT', err);
    const pay = { client_id: clientId || rid('spay'), purchase_client_id: purchaseClientId, amount: Math.round(Number(amount) * 100) / 100, pay_type: type,
      notes: String(notes || '').trim(), received_by: me, trading_at: new Date(now()).toISOString(), local: true };
    d.supplierPayments = (d.supplierPayments || []).concat([pay]); await saveData(d);
    await queue('supplier_lipa_payment', '/business/lipa-later/supplier-payments',
      { client_id: pay.client_id, purchase_client_id: purchaseClientId, pay_type: type, amount: pay.amount, notes: pay.notes, paid_at: pay.trading_at }, 'high');
    return { payment: pay, balance: R.lipaBalance(purchase.total, supplierPaymentsOf(await getData(), purchaseClientId)) };
  }

  /** Purchase History's "Total Spent (paid)": cash/M-Pesa/Card purchases plus the supplier payments made in the range (from the daily summaries and today's lines). */
  async function purchaseSpent(range) {
    const p = await getProfile();
    if (!p || !canSee(p, 'PURCHASE')) return { total: 0, count: 0 };
    const [a, z] = range || [0, Infinity];
    const t = isOwner(p) ? await report(a, z) : await myTotals(a, z);
    return { total: t ? t.purchases : 0, count: t ? t.purchases_count : 0 };
  }

  // ---------------------------------------------------------------------------------------------- correct / void (ONLY on the day it was recorded, before the end-of-day close)
  async function findRecord(d, clientId) {
    for (const k of Object.keys(KINDS)) { const r = d[KINDS[k]].find((x) => x.client_id === clientId); if (r) return r; }
    return null;
  }

  async function canChange(rec) {
    const p = await getProfile();
    if (!p || !rec || rec.status === 'voided' || p.active === false) return false;
    if (!canSee(p, rec.kind) || !mineOnly(p, rec)) return false;
    return R.withinCorrectionWindow(rec.trading_at, now());
  }

  async function change(clientId, kindOfChange, apply) {
    const { me } = await ctx();
    const d = await getData();
    const rec = await findRecord(d, clientId);
    if (!rec) rule('NOT_FOUND', 'Record not found.');
    if (rec.status === 'voided') rule('ALREADY_VOIDED', 'A voided record cannot be changed again.');
    if (!(await canChange(rec))) rule('NOT_ALLOWED', 'This record can only be changed on the day it was recorded, and only by the person who recorded it (or the Owner).');
    const sale = (rec.kind === 'SALE' || rec.kind === 'PURCHASE') && rec.payment_method === 'LIPA_LATER';        // owed to / by the business
    const paid = !sale ? 0 : (rec.kind === 'SALE' ? paymentsOf(d, rec.client_id) : supplierPaymentsOf(d, rec.client_id)).reduce((s, x) => s + R.cents(x.amount), 0);
    const actedAt = new Date(now()).toISOString(), changeId = rid(kindOfChange === 'CORRECTED' ? 'corr' : 'void');
    const queued = apply(rec, { sale, paid });
    rec.version = (rec.version || 1) + 1;
    await saveData(d);
    return { rec, queued, changeId, actedAt };
  }

  async function correctRecord(clientId, c) {
    const out = await change(clientId, 'CORRECTED', (rec, { sale, paid }) => {
      const q = {};
      if (rec.kind === 'EXPENSE') {
        const det = c.details !== undefined ? String(c.details).trim().replace(/\s+/g, ' ') : rec.details;
        const amt = c.amount !== undefined ? Math.round(Number(c.amount) * 100) / 100 : rec.total;
        if (!det) rule('NO_AMOUNT', 'Enter the expense details.');
        if (!(amt > 0)) rule('NO_AMOUNT', 'Enter an amount above zero.');
        rec.details = det; rec.total = amt; rec.items = [{ label: det, amount: amt }]; Object.assign(q, { details: det, amount: amt });
      } else {
        if (c.amount !== undefined && !(hasItemLines(rec.items) && R.cents(c.amount) === R.cents(rec.total))) {
          const amt = Math.round(Number(c.amount) * 100) / 100;
          if (!(amt > 0)) rule('NO_AMOUNT', 'Enter an amount above zero.');
          if (hasItemLines(rec.items)) rule('ITEM_RECORD', 'The amount of an item sale or purchase cannot be changed. Void it and record it again.');
          rec.items = [{ label: rec.items && rec.items[0] ? rec.items[0].label : '', amount: amt }]; rec.total = amt; q.items = rec.items;
        }
        if (c.paymentMethod !== undefined) {
          const pm = String(c.paymentMethod).toUpperCase();
          if (!R.METHODS.includes(pm)) rule('BAD_METHOD', 'That payment method is not allowed here.');
          // a purchase needs the supplier's details to go on Lipa Later, so neither a sale nor a purchase can be switched to or from it
          if ((pm === 'LIPA_LATER') !== sale) rule('BAD_METHOD', 'A record cannot be switched to or from Lipa Later. Void it and record it again.');
          rec.payment_method = pm; q.payment_method = pm;
        }
        if (sale && R.cents(rec.total) < paid) rule('BAD_AMOUNT', 'The amount cannot be lower than what has already been paid.');
      }
      rec.status = 'corrected'; rec.corrected_at = new Date(now()).toISOString();
      return q;
    });
    if (out.rec.supplier_id) {                                                   // the supplier's figure follows the corrected amount
      const { me } = await ctx();
      await oneAtATime(async () => {
        const st = await getStock();
        const diff = Math.round((out.rec.total - S.supplierBought(st, out.rec.client_id)) * 100) / 100;
        if (diff) { S.supplierBuy(st, out.rec.supplier_id, { ref: out.rec.client_id, amount: diff, method: out.rec.payment_method }, metaFor(me)); await saveStock(st); }
      });
    }
    await queue('record_correction', `/business/records/${encodeURIComponent(clientId)}/correct`,
      { client_id: out.changeId, record_client_id: clientId, acted_at: out.actedAt, ...out.queued }, 'high');
    return out.rec;
  }

  const voidRecord = (clientId, reason) => oneAtATime(async () => {
    const why = String(reason || '').trim();
    if (!why) rule('NO_REASON', 'Choose a reason.');
    const { me } = await ctx();
    const stock = await getStock(); let restored = 0;
    const out = await change(clientId, 'VOIDED', (rec, { sale, paid }) => {
      if (sale && paid > 0) rule('HAS_PAYMENTS', 'A Lipa Later record that already has a payment cannot be voided.');
      restored = asRule(() => S.reverseRecord(stock, rec.client_id, metaFor(me)));
      rec.status = 'voided'; rec.void_reason = why; rec.voided_at = new Date(now()).toISOString(); return {};
    });
    if (restored) await saveStock(stock);
    await queue('record_void', `/business/records/${encodeURIComponent(clientId)}/void`, { client_id: out.changeId, record_client_id: clientId, reason: why, acted_at: out.actedAt }, 'high');
    return out.rec;
  });

  /** Every line of the business in a range (sales +, purchases −, expenses −, Lipa Later "on credit" 0, each customer payment its own + line). */
  async function transactions(startMs, endMs, filter = 'all') {
    const d = await getData();
    const inR = (t) => { const x = R.toMs(t); return x >= startMs && x < endMs; };
    const rows = [];
    d.sales.filter((s) => inR(s.trading_at)).forEach((s) => rows.push({ type: 'SALE', sign: s.payment_method === 'LIPA_LATER' ? 0 : 1, amount: s.total, when: s.trading_at, client_id: s.client_id,
      payment_method: s.payment_method, status: s.status, details: (s.items || []).map((i) => i.label).filter(Boolean).join(', '), recorded_by: s.recorded_by, record: s }));
    d.purchases.filter((s) => inR(s.trading_at)).forEach((s) => rows.push({ type: 'PURCHASE', sign: s.payment_method === 'LIPA_LATER' ? 0 : -1, amount: s.total, when: s.trading_at, client_id: s.client_id,
      payment_method: s.payment_method, status: s.status, details: (s.items || []).map((i) => i.label).filter(Boolean).join(', '), recorded_by: s.recorded_by, record: s }));
    d.expenses.filter((s) => inR(s.trading_at)).forEach((s) => rows.push({ type: 'EXPENSE', sign: -1, amount: s.total, when: s.trading_at, client_id: s.client_id,
      status: s.status, details: s.details, recorded_by: s.recorded_by, record: s }));
    d.payments.filter((x) => inR(x.trading_at)).forEach((x) => {
      const s = d.sales.find((y) => y.client_id === x.sale_client_id);
      rows.push({ type: 'LIPA_PAYMENT', sign: 1, amount: x.amount, when: x.trading_at, client_id: x.client_id, payment_method: 'LIPA_LATER', status: s ? s.status : 'active',
        details: s ? s.customer_name : '', recorded_by: x.received_by, record: null });
    });
    (d.supplierPayments || []).filter((x) => inR(x.trading_at)).forEach((x) => {          // what the business paid a supplier: the cost, on the day it is paid
      const pu = d.purchases.find((y) => y.client_id === x.purchase_client_id);
      rows.push({ type: 'SUPPLIER_PAYMENT', sign: -1, amount: x.amount, when: x.trading_at, client_id: x.client_id, payment_method: 'LIPA_LATER', status: pu ? pu.status : 'active',
        details: pu ? pu.supplier_name : '', recorded_by: x.received_by, record: null });
    });
    rows.sort((a, b) => R.toMs(b.when) - R.toMs(a.when));
    return rows.filter((r) => filter === 'all' || (filter === 'SALE' && (r.type === 'SALE' || r.type === 'LIPA_PAYMENT')) || (filter === 'PURCHASE' && (r.type === 'PURCHASE' || r.type === 'SUPPLIER_PAYMENT')) || r.type === filter);
  }

  // ---------------------------------------------------------------------------------------------- statements (built on the phone only)
  /** A statement from the daily summaries (and today's lines). type 'summary': Month | Sales | Purchases | Expenses | Net Income. type 'detailed': one row per DAY for each
   *  month, with the month's total. Only the periods on the phone (this month and the 3 before) can be built here; older ones are requested from the Administrator. */
  async function buildStatement({ type, fromMs, toMs: toM, from, to }) {
    const p = await getProfile();
    const [a, z] = [fromMs, toM];
    if (a < R.retentionCutoffMs(now())) rule('TOO_OLD', 'This period is older than the 3 months kept on your phone. Request it from the Smart Bizna Administrator.');
    const i = await reportInputs();
    const sums = await summariesInRange(a, z);
    const totals = D.mergeSummaries(sums, i.users);
    const df = from || R.eatDateString(a), dt = to || R.eatDateString(z - 1);
    const tables = D.buildStatementTables({ type, fromDay: df, toDay: dt, summaries: sums, lastDay: todayStr() });
    return { type, business_id: p.business_id, business_name: p.business_name, business_type: p.business_type_name, date_from: df, date_to: dt,
      generated_at: new Date(now()).toISOString(), source: 'phone', totals, tables, verification_code: R.statementCode(p.business_id, df, dt, totals) };
  }
  const listStatements = async () => (await read(K(STMT_KEY), [])).sort((a, b) => b.saved_at - a.saved_at);
  async function saveStatement(st) {
    const all = await read(K(STMT_KEY), []);
    const entry = { id: rid('stmt'), saved_at: now(), type: st.type, date_from: st.date_from, date_to: st.date_to, verification_code: st.verification_code, statement: st };
    all.push(entry); await write(K(STMT_KEY), all); return entry;
  }

  const listRequests = async () => (await read(K(REQ_KEY), [])).sort((a, b) => b.requested_at - a.requested_at);
  async function requestStatement({ type, from, to, purpose, fees }) {
    const { p } = await ctx();
    if (!isOwner(p)) rule('OWNER_ONLY', 'Only the Business Owner can request a statement.');
    if (!from || !to || to < from) rule('BAD_RANGE', 'Choose a valid From and To date.');
    if (to > R.eatDateString(now())) rule('FUTURE', 'The period cannot be in the future.');
    const cutoff = R.eatDateString(R.retentionCutoffMs(now()));
    // RELEASE 4.2: only the FROM date must be older than the 3 months on the phone; To may be any day up to today (the server holds the last 3 months and the Administrator includes them).
    if (from >= cutoff) rule('WITHIN_WINDOW', `The From date must be before ${cutoff}. A period that starts inside the last 3 months is made on your phone: choose This Month, Last Month, Last 2 Months or Last 3 Months and generate it yourself.`);
    if (from < D.olderDateBounds(now()).min) rule('NOT_AVAILABLE', 'Statements are kept for one year. The From date cannot be more than one year ago.');
    const fee = D.statementFee(from, now(), fees);
    if (!fee.available) rule('NOT_AVAILABLE', 'Statements are kept for one year only. This period is older than that.');
    const dup = (await read(K(REQ_KEY), [])).find((q) => q.statement_type === type && q.period_from === from && q.period_to === to && now() - (q.requested_at || 0) < 48 * 3600000);
    if (dup) rule('DUPLICATE_REQUEST', 'Your previous request for this statement is already being processed. Please connect to the internet from time to time so it can finish syncing in both directions. The same request can be submitted again after 48 hours.');
    const req = { client_id: rid('stmtreq'), statement_type: type, period_from: from, period_to: to, purpose: purpose || null, status: 'queued', requested_at: now(), statement: null, fee: fee.fee };
    const all = await read(K(REQ_KEY), []); all.push(req); await write(K(REQ_KEY), all);
    await queue('business_statement_request', '/business/statement-requests', { client_id: req.client_id, statement_type: type, period_from: from, period_to: to, purpose: purpose || null, fee_ksh: req.fee }, 'normal');
    return req;
  }

  // ---------------------------------------------------------------------------------------------- merging what the server sends
  const upsert = (list, rec, keep) => {
    const i = list.findIndex((x) => x.client_id === rec.client_id);
    if (i < 0) list.push(rec);
    else if (!keep.has(rec.client_id)) list[i] = rec;                    // the server is the authority, except where this phone has a change still waiting
  };

  /** bundle = response of GET /business/snapshot (Owner) or /business/mine. `keepLocal` = client ids with a queued change. */
  async function mergeBundle(bundle, { owner, keepLocal = new Set() } = {}) {
    if (bundle && bundle.business_id && String(bundle.business_id).toLowerCase() !== BID) rule('BUSINESS_MISMATCH', 'These records belong to a different business and were not saved.');
    const d = await getData();
    (bundle.records || []).forEach((r) => {
      const list = d[KINDS[r.kind]];
      if (!list) return;
      upsert(list, { ...r, local: false }, keepLocal);
    });
    // payments: the server's copy replaces ours, but a payment still waiting in the queue is kept
    (bundle.payments || []).forEach((x) => {
      const mine = d.payments.findIndex((y) => y.client_id === x.client_id);
      if (mine < 0) d.payments.push({ ...x, local: false }); else if (!keepLocal.has(x.client_id)) d.payments[mine] = { ...x, local: false };
    });
    (bundle.supplier_payments || []).forEach((x) => {
      const list = d.supplierPayments || (d.supplierPayments = []);
      const mine = list.findIndex((y) => y.client_id === x.client_id);
      if (mine < 0) list.push({ ...x, local: false }); else if (!keepLocal.has(x.client_id)) list[mine] = { ...x, local: false };
    });
    (bundle.daily_summaries || []).forEach((r) => { d.daily[r.day] = r; });      // the server's single row for each consolidated day (an Owner: the whole business; anyone else: their own figures)
    if (bundle.users) d.users = bundle.users;
    if (bundle.server_time) {                                              // 60 seconds of overlap: merging is idempotent, so nothing is ever missed
      const since = new Date(Date.parse(bundle.server_time) - 60000).toISOString();
      if (owner) d.meta.snapshotSince = since; else d.meta.mineSince = since;
    }
    d.meta.lastPullAt = now();
    await saveData(d);
    return d;
  }

  // ---------------------------------------------------------------------------------------------- the bell (release 4.4): notices for the Owner, kept on this phone only
  // A notice is made when a statement request older than 3 months is FULFILLED (the Administrator prepared it: status 'ready') for the first time on this phone. At most 50 are kept;
  // read ones older than 30 days are dropped. Nothing is stored on the server for this.
  const NOTE_KEY = 'notifications';
  const listNotifications = async () => { await stockNotices().catch(() => {}); return (await read(K(NOTE_KEY), [])).sort((a, b) => b.created_at - a.created_at); };
  const unreadNotificationCount = async () => { await stockNotices().catch(() => {}); return (await read(K(NOTE_KEY), [])).filter((n) => !n.read).length; };
  async function markNotificationsRead(ids = null) {
    const all = await read(K(NOTE_KEY), []); let changed = 0;
    all.forEach((n) => { if (!n.read && (!ids || ids.includes(n.id))) { n.read = true; changed += 1; } });
    if (changed) await write(K(NOTE_KEY), all);
    return changed;
  }
  async function addNotification(n) {
    const all = await read(K(NOTE_KEY), []);
    if (all.some((x) => x.id === n.id)) return false;
    const cut = now() - 30 * 86400000;
    const rest = all.filter((x) => x.type !== 'low_stock');
    const kept = [...[{ ...n, read: false, created_at: now() }, ...rest.filter((x) => !(x.read && x.created_at < cut))].sort((a, b) => b.created_at - a.created_at).slice(0, 50), ...all.filter((x) => x.type === 'low_stock')];
    await write(K(NOTE_KEY), kept);
    return true;
  }
  async function applyRequests(list, readyKeep = []) {
    const local = await read(K(REQ_KEY), []);
    for (const r of (list || [])) {                                                       // the bell: a request that has just become ready
      const mine = local.find((x) => x.client_id === r.client_id);
      if (r.status === 'ready' && !(mine && mine.status === 'ready')) {
        await addNotification({ id: `statement-ready-${r.client_id}`, type: 'statement_ready', client_id: r.client_id, title: 'Your statement is ready',
          message: `${r.statement_type === 'summary' ? 'Business Summary' : 'Detailed Business'} Statement for ${r.period_from} to ${r.period_to} has been prepared by Smart Bizna Admin. Tap to download it.` });
      }
    }
    const merged = (list || []).map((r) => {
      const mine = local.find((x) => x.client_id === r.client_id);
      return { client_id: r.client_id, statement_type: r.statement_type, period_from: r.period_from, period_to: r.period_to, purpose: r.purpose, status: r.status,
        requested_at: mine ? mine.requested_at : Date.parse(r.requested_at), ready_at: r.ready_at ? Date.parse(r.ready_at) : null, statement: r.statement || null };
    });
    local.filter((x) => x.status === 'queued' && !merged.some((m) => m.client_id === x.client_id)).forEach((x) => merged.push(x));
    await write(K(REQ_KEY), merged);
    return merged;
  }

  /** The Total + Entries Logged cards of the History screens, for a period, from the daily summaries (Owner: whole business; others: their own). */
  async function periodTotals(kind, range) {
    const p = await getProfile();
    if (!p || !canSee(p, kind)) return { total: 0, count: 0 };
    const [a, z] = range || [0, Infinity];
    const t = isOwner(p) ? await report(a, z) : await myTotals(a, z);
    if (!t) return { total: 0, count: 0 };
    return kind === 'SALE' ? { total: t.income, count: t.sales_made } : kind === 'PURCHASE' ? { total: t.purchases, count: t.purchases_count } : { total: t.expenses, count: t.expenses_count };
  }

  /** View Transactions: today's lines (this person's own) and one row per earlier day (Sales, Purchases, Expenses, Net). The Owner's day rows cover the whole business. */
  async function transactionsView(range, filter = 'all') {
    const p = await getProfile();
    if (!p) return { today: [], days: [] };
    const [a, z] = range || [0, Infinity]; const today = todayStr(); const [ts, te] = D.dayBounds(today);
    const me = p.business_user_id;
    const lines = (a < te && z > ts) ? await transactions(Math.max(a, ts), Math.min(z, te), filter) : [];     // today's lines: everyone's for an Owner (the team's lines arrive by sync), own for anyone else
    const sums = (await summariesInRange(a, z, { onlyMine: !isOwner(p) })).filter((s) => s.day < today);
    const byDay = new Map(); sums.forEach((s) => { if (!byDay.has(s.day)) byDay.set(s.day, []); byDay.get(s.day).push(s); });
    const days = [...byDay.keys()].sort().reverse().map((day) => {
      const t = D.mergeSummaries(byDay.get(day), []);
      return { day, sales: t.income, purchases: t.purchases, expenses: t.expenses, net: t.net_profit, sales_made: t.sales_made };
    }).filter((r) => (filter === 'all' ? (r.sales || r.purchases || r.expenses || r.sales_made) : filter === 'SALE' ? (r.sales || r.sales_made) : filter === 'PURCHASE' ? r.purchases : r.expenses));
    return { today: lines, days };
  }

  // ---------------------------------------------------------------------------------------------- THE END-OF-DAY CLEAN-UP OF LINES ON THIS PHONE
  /**
   * For every PAST day: when the server's single summary row for that day has reached this phone, AND this phone's lines of that day have been sent, delete those lines (the row
   * now carries them). A day whose row has not arrived yet, or with a line still waiting to be sent, keeps its lines, so nothing is ever lost and reports stay right. Run when the
   * app opens, at every sync and at midnight (EAT). Kept in full: open Lipa Later records and their payments (until settled), and a record settled today (until tomorrow).
   */
  async function closeDays({ nowMs = now() } = {}) {
    const p = await getProfile();
    if (!p || !p.business_user_id) return { closed: [], deleted: 0 };
    const d = await getData(); const today = R.eatDateString(nowMs);
    const pending = await pendingClientIds();
    if (pending.has('__unknown__')) return { closed: [], deleted: 0 };                  // the queue could not be read: delete nothing
    const sent = (id) => !pending.has(id);
    const before = d.sales.length + d.purchases.length + d.expenses.length + d.payments.length + (d.supplierPayments || []).length;
    const closed = new Set();
    const ready = (t) => { const day = D.dayOf(t); return day < today && !!d.daily[day]; };            // a past day whose single row is here
    const past = (t) => D.dayOf(t) < today;
    const openSale = new Set(d.sales.filter((s) => s.payment_method === 'LIPA_LATER' && s.status !== 'voided' && R.lipaBalance(s.total, paymentsOf(d, s.client_id)) > 0).map((s) => s.client_id));
    const openPur = new Set(d.purchases.filter((r) => r.payment_method === 'LIPA_LATER' && r.status !== 'voided' && R.lipaBalance(r.total, supplierPaymentsOf(d, r.client_id)) > 0).map((r) => r.client_id));
    const payToday = (list, key, id) => list.some((x) => x[key] === id && !past(x.trading_at));
    const keepRec = (r, open, list, key) => {
      if (!ready(r.trading_at) || !sent(r.client_id)) return true;
      if (r.payment_method === 'LIPA_LATER' && r.status !== 'voided' && (open.has(r.client_id) || payToday(list, key, r.client_id))) return true;
      closed.add(D.dayOf(r.trading_at)); return false;
    };
    d.sales = d.sales.filter((r) => keepRec(r, openSale, d.payments, 'sale_client_id'));
    d.purchases = d.purchases.filter((r) => keepRec(r, openPur, d.supplierPayments || [], 'purchase_client_id'));
    d.expenses = d.expenses.filter((e) => keepRec(e, new Set(), [], ''));
    const saleIds = new Set(d.sales.map((s) => s.client_id)); const purIds = new Set(d.purchases.map((r) => r.client_id));
    d.payments = d.payments.filter((x) => !(ready(x.trading_at) && sent(x.client_id)) || saleIds.has(x.sale_client_id));
    d.supplierPayments = (d.supplierPayments || []).filter((x) => !(ready(x.trading_at) && sent(x.client_id)) || purIds.has(x.purchase_client_id));
    const deleted = before - (d.sales.length + d.purchases.length + d.expenses.length + d.payments.length + d.supplierPayments.length);
    if (deleted) await saveData(d);
    return { closed: [...closed].sort(), deleted };
  }

  /**
   * The History lists (Sales/Service, Purchases, Expenses): the individual records of TODAY only, then ONE daily total per earlier day (from the daily summaries).
   * An Owner's daily totals cover the whole business; others' only their own. kind: 'SALE' | 'PURCHASE' | 'EXPENSE'. range = [startMs, endMs).
   */
  async function historyView(kind, range) {
    const p = await getProfile();
    if (!p || !canSee(p, kind)) return { today: [], days: [], totals: null };
    const [a, z] = range || [0, Infinity]; const today = todayStr();
    const todayRows = (await listRecords(kind, [Math.max(a, D.dayBounds(today)[0]), Math.min(z, D.dayBounds(today)[1])]));
    const sums = (await summariesInRange(a, z, { onlyMine: !isOwner(p) })).filter((s) => s.day < today);
    const byDay = new Map(); sums.forEach((s) => { if (!byDay.has(s.day)) byDay.set(s.day, []); byDay.get(s.day).push(s); });
    const days = [...byDay.keys()].sort().reverse().map((day) => {
      const t = D.mergeSummaries(byDay.get(day), []);
      const row = kind === 'SALE' ? { count: t.sales_made, total: t.income, label: 'Sales/Services' } : kind === 'PURCHASE' ? { count: t.purchases_count, total: t.purchases, label: 'Purchases' } : { count: t.expenses_count, total: t.expenses, label: 'Expenses' };
      return { day, ...row };
    }).filter((r) => r.count || r.total);
    return { today: todayRows, days };
  }

  // ---------------------------------------------------------------------------------------------- 3-month clean-up
  /** Removes daily rows older than the 3 months kept on the phone (1 Aug on 22 Nov), and old saved statements and requests. Lines are cleared by closeDays. */
  async function runRetention({ nowMs = now() } = {}) {
    await closeDays({ nowMs });
    const cutoff = R.retentionCutoffMs(nowMs); const cutDay = R.eatDateString(cutoff);
    const d = await getData();
    const removed = { summaries: 0, statements: 0, requests: 0, lipa: 0 };
    Object.keys(d.daily).forEach((day) => { if (day < cutDay) { delete d.daily[day]; removed.summaries += 1; } });
    // RELEASE 4.4: an unpaid Lipa Later record is removed on its sale / purchase date plus one year (like the server), together with its payments; the Owner was warned 30 days before.
    const todayDay = R.eatDateString(nowMs); const gone = (r) => D.lipaLife(D.dayOf(r.trading_at), todayDay).expired;
    const dropSales = d.sales.filter((r) => r.payment_method === 'LIPA_LATER' && gone(r)).map((r) => r.client_id);
    const dropPurchases = d.purchases.filter((r) => r.payment_method === 'LIPA_LATER' && gone(r)).map((r) => r.client_id);
    if (dropSales.length || dropPurchases.length) {
      d.sales = d.sales.filter((r) => !dropSales.includes(r.client_id)); d.purchases = d.purchases.filter((r) => !dropPurchases.includes(r.client_id));
      d.payments = d.payments.filter((x) => !dropSales.includes(x.sale_client_id)); d.supplierPayments = (d.supplierPayments || []).filter((x) => !dropPurchases.includes(x.purchase_client_id));
      removed.lipa = dropSales.length + dropPurchases.length;
    }
    if (removed.summaries || removed.lipa) await saveData(d);
    await oneAtATime(async () => { const st = await getStock(); if (S.pruneMoves(st, new Date(cutoff).toISOString())) await saveStock(st); });      // stock history: the same 3 months
    const stm = await read(K(STMT_KEY), []); const keepStm = stm.filter((s) => s.saved_at >= cutoff);
    removed.statements = stm.length - keepStm.length; if (removed.statements) await write(K(STMT_KEY), keepStm);
    const rq = await read(K(REQ_KEY), []); const keepRq = rq.filter((r) => r.status === 'queued' || r.status === 'requested' || (r.requested_at || 0) >= cutoff);
    removed.requests = rq.length - keepRq.length; if (removed.requests) await write(K(REQ_KEY), keepRq);
    return removed;
  }

  async function clearAll() { await kv.set(K(DATA_KEY), null); await kv.set(K(PROFILE_KEY), null); await kv.set(K(STMT_KEY), null); await kv.set(K(REQ_KEY), null); await kv.set(K(NOTE_KEY), null); await kv.set(K(STOCK_KEY), null); }

  // ---------------------------------------------------------------------------------------------- drafts (half-entered forms stay with their business)
  const draftKey = (name) => `${DRAFT_KEY}:${BID}:${String(name).replace(/[^a-z0-9_-]/gi, '')}`;
  const getDraft = (name) => read(draftKey(name), null);
  const saveDraft = (name, value) => write(draftKey(name), { value, saved_at: now() });
  const clearDraft = (name) => kv.set(draftKey(name), null);

  return { businessId: BID, getDraft, saveDraft, clearDraft, getData, getProfile, saveProfile, isOwner, canSee, recordSale, recordPurchase, recordExpense, listRecords,
    reportInputs, report, myTotals, homeToday, lipaCustomers, recordLipaPayment, supplierLipaList, recordSupplierPayment, purchaseSpent, canChange, correctRecord, voidRecord, transactions, buildStatement, closeDays, historyView, periodTotals, transactionsView, summariesInRange,
    listStatements, saveStatement, listRequests, requestStatement, mergeBundle, applyRequests, runRetention, clearAll,
    listNotifications, unreadNotificationCount, markNotificationsRead,
    listItems, itemHistory, savePhoto, getPhotos, profit, reportData, checkStockSale, takeStockSale, returnStock, stockInfo, stockMovement, syncStock, decideCount, addItem, updateItem, receiveStock, writeOffStock, countStock, listSuppliers, saveSupplier, putCanteenItem };
}
