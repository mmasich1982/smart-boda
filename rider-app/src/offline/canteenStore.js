// rider-app/src/offline/canteenStore.js
// SMART BIZNA RELEASE 5.0 (School Canteen) offline store. Pure (no React Native imports): the key-value map, the queue and the clock are injected, so it is
// tested in plain Jest. canteenRepository.js wires it to IndexedDB and the existing sync queue (the same one Smart Bizna uses).
//
// WHAT WORKS OFFLINE
//   * The last bootstrap of each outlet (items, prices, stock, categories, units, permissions) is kept, so the sales grid and the search work with no internet.
//   * A Cash, M-Pesa, Card or Lipa Later sale is saved here FIRST, queued as `canteen_sale` (POST /canteen/sales with its client_id, so a retry can never
//     apply it twice), and shown as "waiting to send" with a local reference until the server answers.
// WHAT NEVER WORKS OFFLINE (refused here, with a clear message): Wallet sales, wallet top-ups and pre-orders. They move a student's money, so they need the live balance.
//
// DATA ISOLATION: every key carries the business id, like businessStore.js.
import { KENYA_MSISDN, cleanMobile } from '../utils/setupProfileLogic';
import { cents, money } from './businessReportUtils';
import { OFFLINE_METHODS } from '../utils/canteenRules';

export const CANTEEN_QUEUE_TYPE = 'canteen_sale';
const BOOT_KEY = 'canteen_boot_v1';
const PENDING_KEY = 'canteen_pending_v1';
const OUTLET_KEY = 'canteen_outlet_v1';
const KEEP_DONE = 30;

export class CanteenRuleError extends Error {
  constructor(code, message) { super(message); this.name = 'CanteenRuleError'; this.code = code; }
}
const rule = (code, message) => { throw new CanteenRuleError(code, message); };
const rid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const eatDay = (ms) => new Date(ms + 3 * 3600 * 1000).toISOString().slice(0, 10);

export function createCanteenStore({ kv, enqueue, identity, businessId, now = () => Date.now() }) {
  if (!businessId) throw new Error('A canteen store needs a business id.');
  const bid = String(businessId).toLowerCase();
  const key = (k, extra) => `${k}:${bid}${extra ? `:${extra}` : ''}`;
  const read = async (k, fallback) => { const v = await kv.get(k); if (v == null) return fallback; try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return fallback; } };
  const write = (k, v) => kv.set(k, JSON.stringify(v));

  const saveBootstrap = (outletId, data) => write(key(BOOT_KEY, outletId || 'default'), { saved_at: new Date(now()).toISOString(), data });
  /** { saved_at, data } of the last bootstrap saved for this outlet, or null. */
  const loadBootstrap = (outletId) => read(key(BOOT_KEY, outletId || 'default'), null);
  const getOutlet = () => read(key(OUTLET_KEY), null);
  const setOutlet = (outletId) => write(key(OUTLET_KEY), outletId || null);

  const pendingList = () => read(key(PENDING_KEY), []);
  const savePending = (list) => write(key(PENDING_KEY), list);

  /**
   * Save a sale that cannot be sent right now, and queue it. input: { outletId, lines:[{item_id,qty,name,price}], paymentMethod, studentId?, redeemPoints?, lipa?:{name,phone,due} }
   * Returns the local record { client_id, local_ref, total, ... }. Throws CanteenRuleError for Wallet (online only), an empty cart or bad Lipa Later details.
   */
  async function queueSale(input) {
    const pm = String(input.paymentMethod || '').toUpperCase();
    if (pm === 'WALLET') rule('WALLET_ONLINE_ONLY', 'Wallet sales need the internet. Choose Cash, M-Pesa, Card or Lipa Later, or connect and try again.');
    if (!OFFLINE_METHODS.includes(pm)) rule('BAD_METHOD', 'Choose Cash, M-Pesa, Card or Lipa Later.');
    const lines = (input.lines || []).filter((l) => l && l.item_id && Number(l.qty) > 0);
    if (!lines.length) rule('EMPTY_CART', 'Add at least one item first.');
    if (!input.outletId) rule('NO_OUTLET', 'Choose an outlet first.');
    const body = { client_id: input.clientId || rid('csale'), business_id: bid, outlet_id: input.outletId, trading_at: new Date(now()).toISOString(), payment_method: pm, offline: true,
      lines: lines.map((l) => ({ item_id: l.item_id, qty: Number(l.qty) })) };
    if (input.studentId) body.student_id = input.studentId;
    if (pm === 'LIPA_LATER') {
      const l = input.lipa || {};
      const name = String(l.name || '').trim().replace(/\s+/g, ' ');
      const phone = cleanMobile(l.phone);
      if (name.length < 2) rule('NO_CUSTOMER', "Enter the customer's name.");
      if (!KENYA_MSISDN.test(phone)) rule('BAD_PHONE', 'Enter a valid Kenyan mobile number.');
      if (!l.due || l.due <= eatDay(now())) rule('BAD_DUE', 'Due date must be after today. Lipa Later is for future payment.');
      body.customer_name = name; body.customer_phone = phone; body.due_date = l.due;      // the contract names these three at the top of the body
    }
    const total = money(lines.reduce((s, l) => s + cents(l.price || 0) * Number(l.qty), 0));
    const rec = { client_id: body.client_id, local_ref: `OFFLINE-${body.client_id.slice(-6).toUpperCase()}`, payment_method: pm, total, at: body.trading_at, outlet_id: input.outletId,
      lines: lines.map((l) => ({ item_id: l.item_id, name: l.name || '', qty: Number(l.qty), price: Number(l.price) || 0 })), status: 'waiting', error: null };
    const list = await pendingList(); list.push(rec); await savePending(list);
    const id = await identity();
    const queued = await enqueue({ id: `${CANTEEN_QUEUE_TYPE}_${body.client_id}`, type: CANTEEN_QUEUE_TYPE, endpoint: '/canteen/sales', data: { rider_id: id.rider_id, ...body },
      riderId: id.rider_id, priority: 'high', timestamp: new Date(now()).toISOString() }).then(() => true, () => false);
    if (!queued) rec.status = 'unqueued';
    if (!queued) await savePending(list);
    return rec;
  }

  /** Match the saved offline sales against the sync queue: gone or synced -> done (kept briefly, shown as sent); failed -> the server's reason. Returns every record, newest first. */
  async function reconcile(queue) {
    const byId = new Map();
    (queue || []).forEach((q) => { if (q && q.type === CANTEEN_QUEUE_TYPE && q.data && q.data.client_id) byId.set(q.data.client_id, q); });
    const list = await pendingList();
    let changed = false;
    list.forEach((r) => {
      const q = byId.get(r.client_id);
      let status = r.status, error = r.error;
      if (!q && r.status === 'unqueued') { /* never reached the queue: stays visible so the sale is not forgotten */ }
      else if (!q || q.status === 'synced') { if (r.status !== 'sent') { status = 'sent'; error = null; } }
      else if (q.status === 'failed') { status = 'failed'; error = String(q.lastError || '') || 'Not accepted'; }
      else { status = 'waiting'; error = null; }
      if (status !== r.status || error !== r.error) { r.status = status; r.error = error; changed = true; }
    });
    const done = list.filter((r) => r.status === 'sent'), open = list.filter((r) => r.status !== 'sent');
    const kept = open.concat(done.slice(-KEEP_DONE));
    if (changed || kept.length !== list.length) await savePending(kept);
    return kept.slice().reverse();
  }

  return { businessId: bid, saveBootstrap, loadBootstrap, getOutlet, setOutlet, queueSale, reconcile, pendingList };
}

export default { createCanteenStore, CanteenRuleError, CANTEEN_QUEUE_TYPE };
