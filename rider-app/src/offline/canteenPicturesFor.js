// rider-app/src/offline/canteenPicturesFor.js
// SMART BIZNA RELEASE 5.5 build 2: the canteen picture keeper of one business, wired to this phone's storage and to the server.
import indexedDbAdapter from './adapters/indexedDbAdapter';
import { makeStaffClient, absoluteUrl } from './canteenClient';
import { createCanteenPictures } from './canteenPictures';
import canteenNewItemsFor from './canteenNewItemsFor';

const made = new Map();
const kv = { get: (k) => indexedDbAdapter.kvGet(k), set: (k, v) => indexedDbAdapter.kvSet(k, v) };

async function download(url) {
  const res = await fetch(absoluteUrl(url));
  if (!res.ok) return null;                              // gone or changed: nothing to keep
  const blob = await res.blob();
  return new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] || null); r.onerror = () => resolve(null); r.readAsDataURL(blob); });
}

export default function canteenPicturesFor(businessId) {
  const id = String(businessId).toLowerCase();
  if (!made.has(id)) {
    const client = makeStaffClient(id);
    made.set(id, createCanteenPictures({ kv, businessId: id, post: (p, b) => client.post(p, b), del: (p, b) => client.del(p, b), download, notYet: () => canteenNewItemsFor(id).pendingIds() }));
  }
  return made.get(id);
}
