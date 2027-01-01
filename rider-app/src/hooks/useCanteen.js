// rider-app/src/hooks/useCanteen.js
// SMART BIZNA RELEASE 5.0 hooks for the canteen staff screens.
//   useOnline()          true / false from the connection checker (an unknown state counts as online; the real request decides)
//   useCanteen()         { profile, businessId, client, store, outletId, outlets, outlet, setOutlet, boot, perm, loading, error, fromCache, savedAt, reload, online }
//                        The bootstrap is read from the server when online and saved; offline (or when the server cannot be reached) the saved copy is used.
//   useLoad(fn, deps)    run an async loader: { data, loading, error, reload }. error is a CanteenError.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { useBusinessProfile } from './useBusiness';
import { makeStaffClient, toCanteenError } from '../offline/canteenClient';
import { canteenStoreFor } from '../offline/canteenRepository';
import canteenPicturesFor from '../offline/canteenPicturesFor';
import { setCurrentPictures } from '../offline/canteenPictures';
import canteenNewItemsFor from '../offline/canteenNewItemsFor';
import { withNewItems, onNewItemsChanged } from '../offline/canteenNewItems';
import { isOnlineNow } from '../offline/chamaConnectivity';

const unknownOk = (s) => !(s && (s.isConnected === false || s.isInternetReachable === false));

export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    let on = true;
    isOnlineNow().then((v) => on && setOnline(v)).catch(() => {});
    let off = () => {};
    try { off = NetInfo.addEventListener((s) => on && setOnline(unknownOk(s))); } catch { /* keep the first answer */ }
    return () => { on = false; try { off(); } catch { /* nothing to remove */ } };
  }, []);
  return online;
}

export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const alive = useRef(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try { const data = await fnRef.current(); if (alive.current && mine === seq.current) setState({ data, loading: false, error: null }); }
    catch (e) { if (alive.current && mine === seq.current) setState((s) => ({ data: s.data, loading: false, error: toCanteenError(e) })); }
  }, []);
  useEffect(() => { alive.current = true; reload(); return () => { alive.current = false; }; }, deps);   // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload };
}

const memo = { key: null, at: 0, boot: null };
const MEMO_MS = 20000;
const listeners = new Set();
let outletOverride = {};

export function useCanteen() {
  const { profile, loaded } = useBusinessProfile();
  const online = useOnline();
  const businessId = profile && profile.business_id ? String(profile.business_id).toLowerCase() : null;
  const client = useMemo(() => (businessId ? makeStaffClient(businessId) : null), [businessId]);
  const store = useMemo(() => (businessId ? canteenStoreFor(businessId) : null), [businessId]);
  const [st, setSt] = useState({ boot: null, loading: true, error: null, fromCache: false, savedAt: null, outletId: null });
  const alive = useRef(true);

  // items made on this phone and not yet in the server's list
  const [newItems, setNewItems] = useState([]);
  useEffect(() => {
    if (!businessId) return undefined;
    let on = true;
    const read = () => canteenNewItemsFor(businessId).list().then((v) => { if (on) setNewItems((old) => (JSON.stringify(old) === JSON.stringify(v) ? old : v)); }).catch(() => {});
    read();
    const off = onNewItemsChanged(read);
    return () => { on = false; off(); };
  }, [businessId]);

  // new items, then pictures: send those waiting on this phone and keep a copy of everyone's, whenever the canteen is open with internet
  const bootItems = st.boot && st.boot.items;
  useEffect(() => {
    if (!businessId) return;
    const pictures = canteenPicturesFor(businessId);
    setCurrentPictures(pictures);
    if (!online) return;
    const items = canteenNewItemsFor(businessId);
    if (bootItems && !st.fromCache) items.forget(bootItems.map((i) => i.id)).catch(() => {});
    items.send().catch(() => 0).then(async (sent) => {
      if (sent) { memo.key = null; listeners.forEach((fn) => fn()); }        // fetch the list again, with the new items as the server has them
      await pictures.send();
      await pictures.keep((bootItems || []).map((i) => i.picture_url));
    }).catch(() => {});
  }, [businessId, online, bootItems]);

  const load = useCallback(async (force = false, wanted = undefined) => {
    if (!client || !store) return;
    let outletId = wanted !== undefined ? wanted : (outletOverride[businessId] !== undefined ? outletOverride[businessId] : await store.getOutlet());
    const k = `${businessId}:${outletId || ''}`;
    if (!force && memo.key === k && memo.boot && Date.now() - memo.at < MEMO_MS) { if (alive.current) setSt({ boot: memo.boot, loading: false, error: null, fromCache: false, savedAt: null, outletId }); return; }
    if (alive.current) setSt((s) => ({ ...s, loading: !s.boot }));
    try {
      const boot = await client.get('/bootstrap', outletId ? { outlet_id: outletId } : undefined);
      if (!outletId) { const first = (boot.outlets || []).find((o) => o.active !== false); outletId = first ? first.id : null; if (outletId) { await store.setOutlet(outletId); outletOverride[businessId] = outletId; } }
      await store.saveBootstrap(outletId, boot);
      memo.key = `${businessId}:${outletId || ''}`; memo.boot = boot; memo.at = Date.now();
      if (alive.current) setSt({ boot, loading: false, error: null, fromCache: false, savedAt: null, outletId });
    } catch (e) {
      const saved = await store.loadBootstrap(outletId).catch(() => null);
      if (saved && saved.data) { if (alive.current) setSt({ boot: saved.data, loading: false, error: null, fromCache: true, savedAt: saved.saved_at, outletId }); }
      else if (alive.current) setSt({ boot: null, loading: false, error: toCanteenError(e), fromCache: false, savedAt: null, outletId });
    }
  }, [client, store, businessId]);

  useEffect(() => { alive.current = true; load(false); const fn = () => load(true); listeners.add(fn); return () => { alive.current = false; listeners.delete(fn); }; }, [load]);
  useEffect(() => { if (online) load(false); }, [online]);   // eslint-disable-line react-hooks/exhaustive-deps

  const setOutlet = useCallback(async (id) => {
    if (!store) return;
    await store.setOutlet(id); outletOverride[businessId] = id; memo.key = null;
    listeners.forEach((fn) => fn());
  }, [store, businessId]);

  const outlets = (st.boot && st.boot.outlets) || [];
  const outlet = outlets.find((o) => o.id === st.outletId) || null;
  const boot = useMemo(() => withNewItems(st.boot, newItems, outlet), [st.boot, newItems, outlet]);
  return { profile, loaded, businessId, client, store, online, ...st, boot, perm: (boot && boot.perm) || null, unsentItems: newItems.filter((e) => e.state !== 'sent').length, outlets, outlet, setOutlet, reload: () => load(true) };
}

export default { useCanteen, useOnline, useLoad };
