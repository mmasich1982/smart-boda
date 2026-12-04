// rider-app/src/offline/canteenRepository.js
// SMART BIZNA RELEASE 5.0 wiring: the pure canteen store (canteenStore.js) connected to IndexedDB, the existing Smart Bizna sync queue and the rider identity.
// Screens import THIS file. One store per business (every key carries the business id).
import indexedDbAdapter from './adapters/indexedDbAdapter';
import { addToSyncQueue, loadSyncQueue } from './syncQueue';
import { getLocalRiderId } from './db';
import { createCanteenStore, CanteenRuleError } from './canteenStore';

const kv = { get: (k) => indexedDbAdapter.kvGet(k), set: (k, v) => indexedDbAdapter.kvSet(k, v) };
const cache = new Map();

/** The canteen store of ONE named business. */
export function canteenStoreFor(businessId) {
  const id = String(businessId || '').toLowerCase();
  if (!id) throw new Error('No business was named for the canteen store.');
  if (!cache.has(id)) cache.set(id, createCanteenStore({ kv, enqueue: (item) => addToSyncQueue(item), identity: async () => ({ rider_id: await getLocalRiderId() }), businessId: id }));
  return cache.get(id);
}

/** This business's offline sales with their state (waiting / sent / failed), newest first. Never throws. */
export async function offlineSalesFor(businessId) {
  try { return await canteenStoreFor(businessId).reconcile(await loadSyncQueue()); } catch { return []; }
}

export { CanteenRuleError };
export default { canteenStoreFor, offlineSalesFor };
