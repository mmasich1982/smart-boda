// rider-app/src/screens/business/stock/ItemSale.js
// SMART BIZNA RELEASE 5.5 build 2: the Stock / Items tab of New Sale/Service: tap items into the cart, choose how it is paid, save. Nothing can be sold that is not
// in stock (as far as THIS phone knows); the store checks everything again when saving. A half-filled cart stays with its business, also when changing tabs.
import React, { useState } from 'react';
import { Alert, Text, View, TextInput } from 'react-native';
import { Screen, BackLink, Title, Card, Row, Tabs, Field, Btn, Hint, Banner, Empty, ShortcutBar, s, C } from '../BizUI';
import BizDateField from '../BizDateField';
import ItemGrid from './ItemGrid';
import TodayHero from '../TodayHero';
import StockAsOf from './StockAsOf';
import store, { BusinessRuleError } from '../../../offline/businessRepository';
import { lineCents, isService } from '../../../offline/stockEngine';
import { eatDateString } from '../../../offline/businessReportUtils';
import { useBizDraft, useBizData } from '../../../hooks/useBusiness';
import useShortcuts, { useReportTiles } from '../../../hooks/useShortcuts';
import { useTimedMessage, SAVED_MESSAGE_MS } from '../../../hooks/useTimedMessage';
import { mayOpenItems, hasAccess } from '../../../utils/saleModes';
import { kes, defaultDueDate } from '../../../utils/businessFormat';
import { SAVED_TEXT } from '../savedText';

const METHODS = [{ key: 'CASH', label: 'Cash' }, { key: 'MPESA', label: 'M-Pesa' }, { key: 'CARD', label: 'Card' }, { key: 'LIPA_LATER', label: 'Lipa Later' }];
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
/** One more of an item: never past what is in stock. */
export function addToCart(cart, item) {
  const have = cart.find((l) => l.item_id === item.id);
  const next = num(have && have.qty) + 1;
  const max = isService(item) ? Infinity : item.qty_m / 1000;
  const qty = String(Math.min(next, max));
  return have ? cart.map((l) => (l === have ? { ...l, qty } : l)) : [...cart, { item_id: item.id, qty }];
}
export const cartTotalOf = (cart, byId) => cart.reduce((sum, l) => sum + (byId[l.item_id] ? lineCents(byId[l.item_id].price, Math.round(num(l.qty) * 1000)) : 0), 0) / 100;

export default function ItemSale({ navigation, tabs, profile, items, reloadItems }) {
  const [busy, setBusy] = useState(false);
  const draft = useBizDraft('sale_items', { cart: [], pm: 'CASH', name: '', phone: '', due: defaultDueDate() });
  const { cart, pm, name, phone, due } = draft.value;
  const upd = (patch) => draft.setValue((d) => ({ ...d, ...patch }));
  const setCart = (fn) => draft.setValue((d) => ({ ...d, cart: fn(d.cart) }));
  const saved = useTimedMessage(SAVED_MESSAGE_MS);
  const { data: today, reload } = useBizData(() => store.homeToday(), [profile && profile.role]);
  const { data: info } = useBizData(() => store.stockInfo(), [profile && profile.business_id]);
  const shortcuts = useShortcuts('sale');
  const reportTile = useReportTiles('sale');
  const owner = !!profile && profile.role === 'OWNER';
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const lines = cart.filter((l) => byId[l.item_id]);
  const total = cartTotalOf(lines, byId);
  const over = lines.filter((l) => !isService(byId[l.item_id]) && Math.round(num(l.qty) * 1000) > byId[l.item_id].qty_m);
  const ready = lines.length > 0 && lines.every((l) => num(l.qty) > 0) && !over.length;

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await store.recordSale({ items: lines.map((l) => ({ item_id: l.item_id, qty: l.qty })), paymentMethod: pm, customerName: name, customerPhone: phone, dueDate: due });
      draft.clear();
      saved.show(SAVED_TEXT);
      reload(); reloadItems();
    } catch (e) { Alert.alert('New Sale/Service', e instanceof BusinessRuleError ? e.message : 'We could not save this sale. Please try again.'); reloadItems(); } finally { setBusy(false); }
  };
  const step = (l, by) => setCart((c) => (by > 0 ? addToCart(c, byId[l.item_id]) : c.map((x) => (x.item_id === l.item_id ? { ...x, qty: String(Math.max(0, Math.round((num(x.qty) - 1) * 1000) / 1000)) } : x)).filter((x) => x.item_id !== l.item_id || num(x.qty) > 0)));

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} />
      <Title>New Sale/Service</Title>
      {tabs}
      {!items.length ? (
        <View>
          <Empty>There are no items on this phone yet. {mayOpenItems(profile) && hasAccess(profile, 'add_item') ? 'Add what you sell to start.' : 'The Business Owner, or a person allowed to add items, can add them.'}</Empty>
          {mayOpenItems(profile) && hasAccess(profile, 'add_item') ? <Btn label="Add items" onPress={() => navigation.navigate('BusinessItems')} /> : null}
        </View>
      ) : (
        <View>
          <StockAsOf info={info} />
          <ItemGrid items={items} today={eatDateString(Date.now())} disabled={(i, label) => !label.sellable} onPick={(i) => setCart((c) => addToCart(c, i))} />
          {mayOpenItems(profile) ? <Btn label="Items & Stock" kind="ghost" small onPress={() => navigation.navigate('BusinessItems')} style={{ marginBottom: 12 }} /> : null}
          <Card>
            <Text style={s.label}>Cart</Text>
            {!lines.length ? <Hint>Tap an item to add it.</Hint> : null}
            {lines.map((l) => {
              const item = byId[l.item_id];
              return (
                <View key={l.item_id} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8, gap: 6 }}>
                  <Text style={{ flex: 1, color: C.ink, fontWeight: '600' }}>{item.name}</Text>
                  <Btn label="−" kind="ghost" small onPress={() => step(l, -1)} />
                  <TextInput accessibilityLabel={`Quantity of ${item.name}`} value={l.qty} keyboardType="decimal-pad" style={[s.input, { width: 62, textAlign: 'center' }]}
                    onChangeText={(v) => setCart((c) => c.map((x) => (x.item_id === l.item_id ? { ...x, qty: v.replace(',', '.') } : x)))} />
                  <Btn label="+" kind="ghost" small onPress={() => step(l, 1)} />
                  <Text style={{ width: 80, textAlign: 'right', color: C.ink }}>{kes(cartTotalOf([l], byId))}</Text>
                  <Btn label="✕" kind="ghost" small onPress={() => setCart((c) => c.filter((x) => x.item_id !== l.item_id))} />
                </View>
              );
            })}
            {over.map((l) => <Banner key={l.item_id} tone="red" text={`Only ${byId[l.item_id].qty_m / 1000} of ${byId[l.item_id].name} in stock.`} />)}
            <Row k="Total" v={kes(total)} bold color={total > 0 ? C.green : C.soft} />
          </Card>
          <Text style={s.label}>Payment method</Text>
          <Tabs tabs={METHODS} value={pm} onChange={(v) => upd({ pm: v })} />
          {pm === 'LIPA_LATER' ? (
            <Card>
              <Text style={s.label}>Lipa Later customer</Text>
              <Field label="Customer name" value={name} onChangeText={(v) => upd({ name: v })} maxLength={80} />
              <Field label="Customer phone" value={phone} onChangeText={(v) => upd({ phone: v })} keyboardType="phone-pad" placeholder="0712 345 678" />
              <BizDateField label="Payment Due Date" value={due} onChange={(v) => upd({ due: v })} />
            </Card>
          ) : null}
          <Btn label="Save Sale/Service" onPress={save} disabled={busy || !ready} />
        </View>
      )}
      {saved.message ? <View testID="saved-notice" accessibilityRole="alert" accessibilityLiveRegion="polite"><Banner tone="green" text={saved.message} /></View> : null}
      <TodayHero owner={owner} today={today} />
      <ShortcutBar items={reportTile} onGo={(route) => navigation.navigate(route, reportTile[0].params)} />
      <ShortcutBar items={shortcuts} onGo={(route) => navigation.navigate(route)} />
    </Screen>
  );
}
