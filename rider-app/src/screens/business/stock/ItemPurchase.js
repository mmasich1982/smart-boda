// rider-app/src/screens/business/stock/ItemPurchase.js
// SMART BIZNA RELEASE 5.5 build 2: the Stock / Items tab of Record Purchase: pick the items bought, give the quantity and the buying price of each. Saving adds them to stock.
import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Screen, BackLink, Title, Card, Row, Tabs, Field, Btn, Hint, Empty, ShortcutBar, s, C } from '../BizUI';
import BizDateField from '../BizDateField';
import ItemGrid from './ItemGrid';
import SupplierPicker from './SupplierPicker';
import store, { BusinessRuleError } from '../../../offline/businessRepository';
import { lineCents, isService } from '../../../offline/stockEngine';
import { eatDateString } from '../../../offline/businessReportUtils';
import { useBizDraft, useBizData } from '../../../hooks/useBusiness';
import useShortcuts, { useReportTiles } from '../../../hooks/useShortcuts';
import { kes, defaultDueDate } from '../../../utils/businessFormat';

const METHODS = [{ key: 'CASH', label: 'Cash' }, { key: 'MPESA', label: 'M-Pesa' }, { key: 'CARD', label: 'Card' }, { key: 'LIPA_LATER', label: 'Lipa Later' }];
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export default function ItemPurchase({ navigation, tabs, profile }) {
  const [busy, setBusy] = useState(false);
  const { data, reload } = useBizData(() => store.listItems(), [profile && profile.business_id]);
  const items = (data || []).filter((i) => !isService(i));
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const draft = useBizDraft('purchase_items', { cart: [], pm: 'CASH', name: '', phone: '', due: defaultDueDate(), supplier: null });
  const { cart, pm, name, phone, due, supplier } = draft.value;
  const owner = !!profile && profile.role === 'OWNER';
  const upd = (patch) => draft.setValue((d) => ({ ...d, ...patch }));
  const setLine = (id, patch) => draft.setValue((d) => ({ ...d, cart: d.cart.map((l) => (l.item_id === id ? { ...l, ...patch } : l)) }));
  const shortcuts = useShortcuts('purchase');
  const reportTile = useReportTiles('purchase');
  const lines = cart.filter((l) => byId[l.item_id]);
  const amount = (l) => lineCents(num(l.price), Math.round(num(l.qty) * 1000)) / 100;
  const total = lines.reduce((sum, l) => sum + Math.round(amount(l) * 100), 0) / 100;
  const ready = lines.length > 0 && lines.every((l) => num(l.qty) > 0 && num(l.price) > 0);
  const pick = (i) => draft.setValue((d) => (d.cart.some((l) => l.item_id === i.id) ? d : { ...d, cart: [...d.cart, { item_id: i.id, qty: '1', price: owner && i.avg_cost ? String(i.avg_cost) : '', expiry: '' }] }));

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await store.recordPurchase({ items: lines.map((l) => ({ item_id: l.item_id, qty: l.qty, price: l.price, expiry: l.expiry })), paymentMethod: pm, supplierName: name, supplierPhone: phone, dueDate: due, supplierId: supplier });
      draft.clear(); reload();
      navigation.navigate('PurchaseHistory');
    } catch (e) { Alert.alert('Record Purchase', e instanceof BusinessRuleError ? e.message : 'We could not save this. Please try again.'); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <BackLink label="← Purchases" onPress={() => navigation.navigate('BusinessPurchases')} />
      <Title>Record Purchase</Title>
      {tabs}
      {!items.length ? (
        <View>
          <Empty>There are no stock items on this phone yet. {owner ? 'Add them first.' : 'The Business Owner adds them.'}</Empty>
          {owner ? <Btn label="Add items" onPress={() => navigation.navigate('BusinessItems')} /> : null}
        </View>
      ) : (
        <View>
          <ItemGrid items={items} today={eatDateString(Date.now())} onPick={pick} />
          <Card>
            <Text style={s.label}>Bought</Text>
            {!lines.length ? <Hint>Tap the items you have bought.</Hint> : null}
            {lines.map((l) => (
              <View key={l.item_id} style={{ borderBottomWidth: 1, borderBottomColor: C.line, marginBottom: 8 }}>
                <Row k={byId[l.item_id].name} v={kes(amount(l))} bold />
                <Field label={`Quantity of ${byId[l.item_id].name}`} value={l.qty} keyboardType="decimal-pad" onChangeText={(v) => setLine(l.item_id, { qty: v.replace(',', '.') })} />
                <Field label={`Buying price of one ${byId[l.item_id].name}`} value={l.price} keyboardType="decimal-pad" onChangeText={(v) => setLine(l.item_id, { price: v.replace(',', '.') })} />
                <Field label="Expiry date (optional)" value={l.expiry} placeholder="YYYY-MM-DD" onChangeText={(v) => setLine(l.item_id, { expiry: v })} />
                <Btn label="Remove" kind="ghost" small onPress={() => upd({ cart: cart.filter((x) => x.item_id !== l.item_id) })} style={{ marginBottom: 8 }} />
              </View>
            ))}
            <Row k="Total" v={kes(total)} bold color={total > 0 ? C.green : C.soft} />
          </Card>
          <SupplierPicker profile={profile} value={supplier} onChange={(id, x) => upd({ supplier: id, ...(x ? { name: x.name, phone: x.phone || '' } : {}) })} />
          <Text style={s.label}>Payment method</Text>
          <Tabs tabs={METHODS} value={pm} onChange={(v) => upd({ pm: v })} />
          {pm === 'LIPA_LATER' ? (
            <Card>
              <Text style={s.label}>Lipa Later supplier</Text>
              <Field label="Supplier name" value={name} onChangeText={(v) => upd({ name: v })} maxLength={80} />
              <Field label="Supplier phone" value={phone} onChangeText={(v) => upd({ phone: v })} keyboardType="phone-pad" placeholder="0712 345 678" />
              <BizDateField label="Payment Due Date" value={due} onChange={(v) => upd({ due: v })} />
            </Card>
          ) : null}
          <Btn label="Save Purchase" onPress={save} disabled={busy || !ready} />
        </View>
      )}
      <ShortcutBar items={reportTile} onGo={(route) => navigation.navigate(route, reportTile[0].params)} />
      <ShortcutBar items={shortcuts} onGo={(route) => navigation.navigate(route)} />
    </Screen>
  );
}
