// rider-app/src/screens/canteen/CanteenSaleScreen.js
// SMART BIZNA RELEASE 5.0 (School Canteen): SELL. The 12-picture grid (11 products + More Options), the cart, the student picker, the payment method and Charge.
//   * RELEASE 5.5 build 2: quantities are this phone's stock; a sale is checked against it and then taken out of it.
//   * Online: POST /canteen/sales (prices come from the server price list). Cash, M-Pesa, Card and Lipa Later that cannot reach the server are SAVED on the phone and
//     queued (same client_id, so a retry can never apply twice); the receipt then shows a local reference until the server gives the receipt number.
//   * Wallet is ONLINE ONLY: it is greyed with the reason when the phone is offline or no student is chosen, and never queued.
// The half-built cart is kept with its business (useBizDraft), so leaving the screen does not lose it.
import React, { useRef, useState, useEffect } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Btn, Banner, Hint, Card, Field, s } from '../business/BizUI';
import BizDateField from '../business/BizDateField';
import { useBizDraft } from '../../hooks/useBusiness';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { BrandBar, LoadState, OfflineNote } from '../../components/canteen/CanteenUI';
import ProductGrid from '../../components/canteen/ProductGrid';
import CartPanel from '../../components/canteen/CartPanel';
import StudentPicker from '../../components/canteen/StudentPicker';
import PaymentPicker from '../../components/canteen/PaymentPicker';
import LoyaltyPanel from '../../components/canteen/LoyaltyPanel';
import { brandForLevel } from '../../theme/canteenBrand';
import { cartAdd, cartRemove, cartTotal, toSaleLines, localGrid, gridSlots, methodState } from '../../utils/canteenRules';
import { defaultDueDate } from '../../utils/businessFormat';
import { CanteenRuleError } from '../../offline/canteenStore';
import { offlineSalesFor } from '../../offline/canteenRepository';
import store, { BusinessRuleError } from '../../offline/businessRepository';
import { useCanteenStock } from '../../hooks/useCanteenStock';
import StockAsOf from '../business/stock/StockAsOf';

const EMPTY = { lines: [], pm: 'CASH', student: null, lipaName: '', lipaPhone: '', lipaDue: '' };

export default function CanteenSaleScreen({ navigation, tabs = null }) {
  const { t } = useCT();
  const c = useCanteen();
  const draft = useBizDraft('canteen_cart', EMPTY);
  const d = { ...EMPTY, ...(draft.value || {}) };
  const upd = (patch) => draft.setValue((v) => ({ ...EMPTY, ...(v || {}), ...patch }));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const attempt = useRef(null);
  const brand = brandForLevel(c.outlet && c.outlet.level);
  const outletId = c.outlet && c.outlet.id;
  const stock = useCanteenStock(c);

  const grid = useLoad(async () => {
    if (!c.boot) return null;
    if (c.online && outletId && !c.unsentItems) { try { return await c.client.get('/grid', { outlet_id: outletId }); } catch { /* the saved copy below */ } }
    return localGrid(c.boot);
  }, [c.boot, c.online, outletId]);
  const waiting = useLoad(async () => (c.businessId ? (await offlineSalesFor(c.businessId)).filter((r) => r.status !== 'sent') : []), [c.businessId, busy]);

  useEffect(() => { if (d.pm === 'WALLET' && !methodState('WALLET', { online: c.online, hasStudent: !!d.student }).enabled) upd({ pm: 'CASH' }); }, [c.online, d.student]);   // eslint-disable-line react-hooks/exhaustive-deps

  const inCart = Object.fromEntries(d.lines.map((l) => [l.item_id, l.qty]));
  const add = (tile) => upd({ lines: cartAdd(d.lines, tile) });
  const total = cartTotal(d.lines);

  const charge = async () => {
    if (busy) return;
    setMsg(null);
    if (!d.lines.length) { setMsg({ tone: 'red', text: t('sale.cart_empty') }); return; }
    if (d.pm === 'WALLET' && !d.student) { setMsg({ tone: 'red', text: t('err.STUDENT_REQUIRED') }); return; }
    setBusy(true);
    if (!attempt.current) attempt.current = `csale-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const clientId = attempt.current;
    const lipa = { name: d.lipaName, phone: d.lipaPhone, due: d.lipaDue || defaultDueDate() };
    const sold = stock.lines(d.lines);
    const finish = async (rec) => {
      try { await store.takeStockSale(clientId, sold); } catch { /* the sale stands; a count corrects the stock */ }
      attempt.current = null; draft.clear(); navigation.navigate('CanteenReceipt', { receipt: { ...rec, lines: d.lines, payment_method: d.pm, student_name: d.student && d.student.full_name, at: rec.at || new Date().toISOString() } });
    };
    try {
      await store.checkStockSale(sold);              // nothing is sent or saved when this phone knows there is not enough
      let sent = false;
      let itemsThere = true;                        // an item made without internet must reach the server before its sale does
      if (c.unsentItems) {
        const newItems = require('../../offline/canteenNewItemsFor').default(c.businessId);
        if (c.online) await newItems.send().catch(() => {});
        const unsent = new Set(await newItems.pendingIds());
        itemsThere = !d.lines.some((l) => unsent.has(l.item_id));
        if (!itemsThere && d.pm === 'WALLET') { setMsg({ tone: 'red', text: t('sale.wallet_new_item') }); return; }
      }
      if (c.online && itemsThere) {
        if (d.pm === 'LIPA_LATER') validateLipa(lipa);
        const body = { client_id: clientId, business_id: c.businessId, outlet_id: outletId, trading_at: new Date().toISOString(), payment_method: d.pm, lines: toSaleLines(d.lines) };
        if (d.student) body.student_id = d.student.id;
        if (d.pm === 'LIPA_LATER') { body.customer_name = lipa.name.trim(); body.customer_phone = lipa.phone.replace(/[\s-]/g, ''); body.due_date = lipa.due; }
        try { const r = await c.client.post('/sales', body); sent = true; await finish({ ...r, total: r.total != null ? r.total : total }); }
        catch (e) { if (!e.network) throw e; }
      }
      if (!sent) {
        if (d.pm === 'WALLET') { setMsg({ tone: 'red', text: t('sale.wallet_offline') }); return; }
        const rec = await c.store.queueSale({ outletId, lines: d.lines, paymentMethod: d.pm, studentId: d.student && d.student.id, lipa, clientId });
        await finish({ client_id: rec.client_id, local_ref: rec.local_ref, total: rec.total, offline: true, at: rec.at });
      }
    } catch (e) {
      attempt.current = null;
      setMsg({ tone: 'red', text: e instanceof CanteenRuleError ? ruleText(t, e) : e instanceof BusinessRuleError ? e.message : errMsg(t, e) });
      stock.reload();
    } finally { setBusy(false); }
  };

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <BrandBar level={c.outlet && c.outlet.level} title={t('sale.title')} sub={c.outlet ? c.outlet.name : ''} />
      {tabs}
      <OfflineNote online={c.online} t={t} />
      <StockAsOf info={stock.info} />
      <LoadState loading={c.loading || grid.loading} error={c.error || grid.error} t={t} onRetry={c.reload} hasData={!!(grid.data && c.boot)}>
        {grid.data ? (
          <ProductGrid slots={gridSlots(grid.data.tiles.map(stock.withQty))} categories={c.boot && c.boot.categories} client={c.client} inCart={inCart} onAdd={add} t={t} accent={brand.primary}
            onMore={() => navigation.navigate('CanteenSaleMore')} />
        ) : null}
      </LoadState>
      <CartPanel lines={d.lines} t={t} onInc={(l) => upd({ lines: cartAdd(d.lines, l) })} onDec={(l) => upd({ lines: cartAdd(d.lines, l, -1) })} onRemove={(l) => upd({ lines: cartRemove(d.lines, l.item_id) })} />
      <StudentPicker client={c.client} value={d.student} onChange={(st) => upd({ student: st })} online={c.online} t={t} optional />
      {d.student ? <LoyaltyPanel client={c.client} student={d.student} online={c.online} t={t} pointValue={c.boot && c.boot.settings ? c.boot.settings.loyalty_point_value : null} /> : null}
      <PaymentPicker value={d.pm} onChange={(pm) => upd({ pm })} online={c.online} hasStudent={!!d.student} t={t} />
      {d.pm === 'LIPA_LATER' ? (
        <Card>
          <Text style={s.label}>{t('sale.lipa_customer')}</Text>
          <Field label={t('sale.cust_name')} value={d.lipaName} onChangeText={(v) => upd({ lipaName: v })} maxLength={80} />
          <Field label={t('sale.cust_phone')} value={d.lipaPhone} onChangeText={(v) => upd({ lipaPhone: v })} keyboardType="phone-pad" placeholder="0712 345 678" />
          <BizDateField label={t('sale.due')} value={d.lipaDue || defaultDueDate()} onChange={(v) => upd({ lipaDue: v })} />
        </Card>
      ) : null}
      {msg ? <Banner tone={msg.tone} text={msg.text} /> : null}
      <Btn label={busy ? t('common.wait') : `${t('sale.charge')} ${total > 0 ? `KSh ${total}` : ''}`} onPress={charge} disabled={busy || !d.lines.length} />
      {!c.online && d.pm !== 'WALLET' ? <Hint>{t('sale.offline_saved')}</Hint> : null}
      <Btn label={t('sale.today')} kind="ghost" onPress={() => navigation.navigate('CanteenSalesToday')} />
      {waiting.data && waiting.data.length ? <Banner tone="amber" text={`${waiting.data.length} ${t('sale.waiting')}`} onPress={() => navigation.navigate('CanteenReceipt', { list: true })} /> : null}
    </Screen>
  );
}

/** Lipa Later details checked before a live sale (the same rules as the offline queue and New Sale/Service). */
function validateLipa(l) {
  const phone = String(l.phone || '').replace(/[\s-]/g, '');
  if (String(l.name || '').trim().length < 2) throw new CanteenRuleError('NO_CUSTOMER', '');
  if (!/^(\+254|254|0)(7|1)\d{8}$/.test(phone)) throw new CanteenRuleError('BAD_PHONE', '');
  const today = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
  if (!l.due || l.due <= today) throw new CanteenRuleError('BAD_DUE', '');
}
export const ruleText = (t, e) => (t(`rule.${e.code}`) !== `rule.${e.code}` ? t(`rule.${e.code}`) : e.message);
