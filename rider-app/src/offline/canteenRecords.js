// rider-app/src/offline/canteenRecords.js
// SMART BIZNA RELEASE 5.5 build 2: the school canteen records (students, sales, wallet ...) that the Owner's phone keeps so that it can work out the canteen reports
// itself, also without internet. The server only hands over plain records. Only what changed is fetched again, and dated records older than the phone keeps are dropped.
import { retentionCutoffMs } from './businessReportUtils';

// name -> the date that decides how long it is kept (null = a current list, replaced whole each time)
export const KINDS = { outlets: null, students: null, suppliers: null, sales: 'trading_at', wallet: 'created_at', preorders: 'pickup_day', queries: 'created_at', shifts: 'day', notices: 'created_at', orders: 'created_at', audit: 'created_at' };
const OVERLAP_MS = 10 * 60000;

export function createCanteenRecords({ kv, client, businessId, now = () => Date.now() }) {
  const bid = String(businessId).toLowerCase();
  const key = (k) => `canteen_records_v1_${k}:${bid}`;
  const read = async (k, fallback) => { try { const v = await kv.get(key(k)); return v ? (typeof v === 'string' ? JSON.parse(v) : v) : fallback; } catch { return fallback; } };
  const write = (k, v) => kv.set(key(k), JSON.stringify(v));

  /** What the phone holds now: {students:[...], sales:[...], ..., low_balance_alert, fetched_at}. */
  async function load() {
    const meta = await read('meta', {});
    const out = { low_balance_alert: meta.low_balance_alert || 0, fetched_at: meta.fetched_at || null };
    for (const k of Object.keys(KINDS)) out[k] = await read(k, []);
    return out;
  }

  /** Fetch what is new or changed. Throws when the server cannot be reached; what was already held stays. */
  async function refresh() {
    const meta = await read('meta', {});
    const cutoff = retentionCutoffMs(now());
    const marks = meta.marks || {};
    for (const [kind, dated] of Object.entries(KINDS)) {
      const since = dated ? new Date(Math.max(marks[kind] ? Date.parse(marks[kind]) - OVERLAP_MS : cutoff, cutoff)).toISOString() : null;
      const got = [];
      let serverTime = null;
      for (let offset = 0; ;) {
        const res = await client.get(`/records/${kind}`, since ? { since, offset } : { offset });
        if (String(res.business_id).toLowerCase() !== bid) return load();                     // never keep another business's records
        got.push(...res.rows);
        serverTime = serverTime || res.server_time;
        if (res.low_balance_alert !== undefined) meta.low_balance_alert = res.low_balance_alert;
        offset += res.rows.length;
        if (!res.more || !res.rows.length) break;
      }
      let rows = got;
      if (dated) {
        const byId = new Map((await read(kind, [])).map((r) => [r.id, r]));
        got.forEach((r) => byId.set(r.id, r));
        rows = [...byId.values()].filter((r) => !r[dated] || Date.parse(r[dated]) >= cutoff);
        marks[kind] = serverTime;
      }
      await write(kind, rows);
    }
    await write('meta', { ...meta, marks, fetched_at: new Date(now()).toISOString() });
    return load();
  }
  return { load, refresh };
}
