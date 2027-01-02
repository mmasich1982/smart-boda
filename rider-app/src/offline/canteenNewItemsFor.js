// rider-app/src/offline/canteenNewItemsFor.js
// SMART BIZNA RELEASE 5.5 build 2 step 4d: the new-item keeper of one canteen, wired to this phone's storage and to the server.
import indexedDbAdapter from './adapters/indexedDbAdapter';
import { makeStaffClient } from './canteenClient';
import { createCanteenNewItems } from './canteenNewItems';

const made = new Map();
const kv = { get: (k) => indexedDbAdapter.kvGet(k), set: (k, v) => indexedDbAdapter.kvSet(k, v) };

export default function canteenNewItemsFor(businessId) {
  const id = String(businessId).toLowerCase();
  if (!made.has(id)) {
    const client = makeStaffClient(id);
    const post = async (p, b) => {
      if (b.supplier_id) {                         // a supplier added on this phone has to arrive before the item that names it
        try { await require('./businessRepository').default.syncStock(require('../api/businessClient').stockApi); } catch (e) { /* the item still goes */ }
      }
      return client.post(p, b);
    };
    const who = async () => { const p = await (await require('./businessRepository').registry.store(id)).getProfile(); return p ? p.business_user_id : null; };
    made.set(id, createCanteenNewItems({ kv, businessId: id, post, who }));
  }
  return made.get(id);
}
