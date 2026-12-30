// rider-app/src/hooks/useCanteenStock.js
// SMART BIZNA RELEASE 5.5 build 2 step 4: the canteen screens show and sell from the stock on THIS phone (of the outlet being worked).
import { useCallback, useEffect, useRef, useState } from 'react';
import store from '../offline/businessRepository';
import { availableM } from '../offline/stockEngine';

/** { ready, items, info, stockId(itemId), withQty(tile), lines(cart), reload } */
export function useCanteenStock(c) {
  const outletId = c.outlet && c.outlet.id;
  const [state, setState] = useState({ ready: false, items: [], info: null });
  const alive = useRef(true);
  const read = useCallback(async () => {
    try {
      const items = await store.listItems({ includeRemoved: true });
      const info = await store.stockInfo();
      if (alive.current) setState({ ready: true, items, info });
    } catch { if (alive.current) setState((s) => ({ ...s, ready: true })); }
  }, []);
  const reload = useCallback(async () => {
    await read();                                   // what the phone already knows first, so selling never waits for the network
    if (!c.online || !c.businessId) return;
    try { await store.syncStock(require('../api/businessClient').stockApi); await read(); } catch { /* the sync cycle tries again */ }
  }, [read, c.online, c.businessId]);
  useEffect(() => { alive.current = true; reload(); return () => { alive.current = false; }; }, [reload, outletId]);

  const byItem = Object.fromEntries(state.items.filter((i) => i.outlet_id === outletId).map((i) => [i.catalogue_id, i]));
  const stockId = (itemId) => `${outletId}|${itemId}`;
  /** A grid or search tile with the quantity this phone can still sell (none known = none). */
  const withQty = (tile) => {
    if (!tile || !(tile.item_id || tile.id) || (tile.kind && tile.kind !== 'item')) return tile;
    const i = byItem[tile.item_id || tile.id];
    return { ...tile, qty: i ? Math.max(0, availableM(i)) / 1000 : 0, expiry_date: (i && i.expiry) || tile.expiry_date, stock_state: undefined };
  };
  const lines = (cart) => cart.map((l) => ({ item_id: stockId(l.item_id), qty: l.qty }));
  return { ...state, stockId, withQty, lines, reload };
}

export default useCanteenStock;
