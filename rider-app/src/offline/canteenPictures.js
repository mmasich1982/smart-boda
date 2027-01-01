// rider-app/src/offline/canteenPictures.js
// SMART BIZNA RELEASE 5.5 build 2: canteen item pictures behave like other item photos. A picture taken (or removed) is kept on the phone at once, with or without
// internet, and sent when there is internet. Pictures other people added are downloaded once and kept, so they show without internet too.
// No imports: the storage and the network are passed in (see canteenPicturesFor.js).
const listeners = new Set();
let current = null;
/** The keeper of the canteen on screen, used by the picture component. */
export const setCurrentPictures = (keeper) => { if (keeper !== current) { current = keeper; changed(); } };
export const currentPictures = () => current;
export const onPicturesChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
function changed() { listeners.forEach((fn) => fn()); }

/** The catalogue item id of an item card, a stock item ("outlet|item") or a catalogue item. */
export const pictureItemId = (item) => { const id = item && (item.catalogue_id || item.item_id || item.id); return id ? String(id).split('|').pop() : null; };
const KEPT = (data) => `data:image/jpeg;base64,${data}`;
// refusals that will never succeed by trying again; anything else (no internet, signed out, server busy) is tried again later
const FINAL = [400, 403, 404, 409, 413, 415, 422];
const statusOf = (e) => (e && (e.status || (e.response && e.response.status))) || 0;

export function createCanteenPictures({ kv, businessId, post, del, download, notYet }) {
  const bid = String(businessId).toLowerCase();
  const read = async (k, fallback) => { try { const v = await kv.get(k); return v ? (typeof v === 'string' ? JSON.parse(v) : v) : fallback; } catch { return fallback; } };
  const write = (k, v) => kv.set(k, JSON.stringify(v));
  const QUEUE = `canteen_pics_out_v1:${bid}`;
  const keyFor = (url) => `canteen_pic_v1:${bid}:${url}`;
  let turn = Promise.resolve();
  const inTurn = (fn) => { const run = turn.then(fn, fn); turn = run.catch(() => {}); return run; };

  /** Keep a new picture (base64 JPEG), or `null` to remove the item's picture. */
  const queue = (itemId, data) => inTurn(async () => {
    const q = await read(QUEUE, {});
    q[itemId] = { data: data || null, stamp: `${Date.now()}-${Math.random()}` };
    await write(QUEUE, q);
    changed();
  });
  /** What to show for an item without asking the server: a picture waiting to be sent, else the kept copy of `url`. null = nothing kept; '' = removed. */
  async function dataFor(itemId, url) {
    const waiting = itemId ? (await read(QUEUE, {}))[itemId] : null;
    if (waiting && !waiting.failed) return waiting.data ? KEPT(waiting.data) : '';
    const kept = url ? await read(keyFor(url), null) : null;
    return kept && kept.data ? KEPT(kept.data) : null;
  }
  /** Why the server refused the last picture of an item, if it did. */
  const refusal = async (itemId) => ((await read(QUEUE, {}))[itemId] || {}).failed || null;
  const waiting = async () => Object.values(await read(QUEUE, {})).filter((x) => !x.failed).length;

  let sending = null;
  function send() {
    if (sending) return sending;
    sending = (async () => {
      const unsent = new Set(notYet ? await notYet() : []);                                              // items the server does not have yet
      for (const [itemId, entry] of Object.entries(await read(QUEUE, {}))) {
        if (entry.failed || unsent.has(itemId)) continue;
        let failed = null;
        try {
          if (entry.data) {
            const res = await post(`/items/${itemId}/image`, { segment: 'DEFAULT', data_base64: entry.data, camera: true });
            if (res && res.picture_url) await write(keyFor(res.picture_url), { data: entry.data });      // shows at once, also offline
          } else await del(`/items/${itemId}/image`, { segment: 'DEFAULT' });
        } catch (e) {
          if (!FINAL.includes(statusOf(e))) break;                                                        // try again later
          failed = e.code || String(statusOf(e));
        }
        await inTurn(async () => {
          const q = await read(QUEUE, {});
          if (!q[itemId] || q[itemId].stamp !== entry.stamp) return;                                      // a newer picture was taken meanwhile
          if (failed) q[itemId] = { data: null, stamp: entry.stamp, failed };
          else delete q[itemId];
          await write(QUEUE, q);
        });
        changed();
      }
    })().finally(() => { sending = null; });
    return sending;
  }
  /** Download the pictures not kept yet. */
  async function keep(urls) {
    for (const url of new Set((urls || []).filter(Boolean))) {
      if (await read(keyFor(url), null)) continue;
      try { const data = await download(url); if (data) { await write(keyFor(url), { data }); changed(); } } catch { return; }          // no internet: next time
    }
  }
  return { queue, dataFor, refusal, waiting, send, keep };
}
