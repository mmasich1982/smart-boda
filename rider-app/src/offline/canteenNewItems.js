// rider-app/src/offline/canteenNewItems.js
// SMART BIZNA RELEASE 5.5 build 2 step 4d: a NEW canteen item is made like any other business's item: it is kept on the phone at once, with or without internet,
// shows in the lists, can be stocked and sold, and is sent when there is internet. The phone names the item (its id), so sending twice never makes two.
// No imports: the storage and the network are passed in (see canteenNewItemsFor.js).
const listeners = new Set();
export const onNewItemsChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
function changed() { listeners.forEach((fn) => fn()); }

export function newItemId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });
}

// refusals that trying again will not cure; anything else (no internet, signed out, server busy) is tried again later
const FINAL = [400, 403, 404, 409, 413, 415, 422];
const statusOf = (e) => (e && (e.status || (e.response && e.response.status))) || 0;
const audienceFits = (audience, level) => !level || !audience || audience === 'BOTH' || audience === level;

/** The bootstrap with the items made on this phone added. `entries` are what list() gives. The server's own copy of an item always wins. */
export function withNewItems(boot, entries, outlet) {
  if (!boot || !entries || !entries.length) return boot;
  const have = new Set((boot.items || []).map((i) => i.id));
  const extra = entries.filter((e) => !have.has(e.id) && audienceFits(e.body.audience, outlet && outlet.level)).map((e) => {
    const price = (e.body.prices || []).find((p) => outlet && p.outlet_id === outlet.id);
    const { prices, ...fields } = e.body;                                             // eslint-disable-line no-unused-vars
    return { ...fields, id: e.id, qty: 0, price: price ? price.selling_price : undefined, pending: e.state !== 'sent', refused: e.state === 'failed' ? e.error : null, new_prices: e.body.prices || [] };
  });
  return extra.length ? { ...boot, items: [...(boot.items || []), ...extra] } : boot;
}

export function createCanteenNewItems({ kv, businessId, post, who }) {
  const me = async () => { try { return who ? await who() : null; } catch { return null; } };     // the signed-in person's membership id
  const bid = String(businessId).toLowerCase();
  const KEY = `canteen_new_items_v1:${bid}`;
  const read = async () => { try { const v = await kv.get(KEY); return v ? (typeof v === 'string' ? JSON.parse(v) : v) : []; } catch { return []; } };
  const write = (v) => kv.set(KEY, JSON.stringify(v));
  let turn = Promise.resolve();
  const inTurn = (fn) => { const run = turn.then(fn, fn); turn = run.catch(() => {}); return run; };
  const stamp = () => `${Date.now()}-${Math.random()}`;

  /** Keep a new item, or the changes to one not yet sent (same id). */
  const save = (id, body) => inTurn(async () => {
    const list = await read();
    const i = list.findIndex((e) => e.id === id);
    const by = (i >= 0 && list[i].by) || await me();
    const made_at = (i >= 0 && list[i].made_at) || (by ? new Date().toISOString() : undefined);     // so that work made before a permission was removed is still accepted
    const entry = { id, body, state: 'waiting', error: null, stamp: stamp(), ...(by ? { by, made_at } : {}) };
    if (i < 0) list.push(entry); else list[i] = entry;
    await write(list);
    changed();
    return entry;
  });
  const list = () => read();
  /** Items the server does not have yet. Their pictures and sales wait for them. */
  const pendingIds = async () => (await read()).filter((e) => e.state !== 'sent').map((e) => e.id);
  /** The server's item list now has these: nothing more to remember. */
  const forget = (ids) => inTurn(async () => {
    const all = await read();
    const has = new Set(ids);
    const rest = all.filter((e) => !(e.state === 'sent' && has.has(e.id)));
    if (rest.length !== all.length) { await write(rest); changed(); }
  });

  let sending = null;
  /** Send what is waiting. Answers how many arrived. */
  function send() {
    if (sending) return sending;
    sending = (async () => {
      let sent = 0;
      for (const entry of await read()) {
        if (entry.state !== 'waiting') continue;
        if (entry.by && who && entry.by !== await me()) continue;                  // on a shared phone it waits for the person who made it
        let result = { state: 'sent', error: null };
        let name = null;
        try {
          const res = await post('/items', { ...entry.body, id: entry.id, ...(entry.made_at ? { made_at: entry.made_at } : {}) });
          name = res && res.name;
        } catch (e) {
          if (!FINAL.includes(statusOf(e))) break;                                   // try again later
          result = { state: 'failed', error: e.message || String(statusOf(e)) };
        }
        await inTurn(async () => {
          const all = await read();
          const i = all.findIndex((x) => x.id === entry.id);
          if (i < 0 || all[i].stamp !== entry.stamp) return;                          // changed meanwhile: it goes again
          all[i] = { ...all[i], ...result, body: name ? { ...all[i].body, name } : all[i].body };
          await write(all);
        });
        if (result.state === 'sent') sent += 1;
        changed();
      }
      return sent;
    })().finally(() => { sending = null; });
    return sending;
  }
  return { save, list, pendingIds, forget, send };
}
