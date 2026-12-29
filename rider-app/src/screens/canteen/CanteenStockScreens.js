// rider-app/src/screens/canteen/CanteenStockScreens.js
// SMART BIZNA RELEASE 5.0: RECEIVE STOCK (needs can_receive_stock; average cost is updated by the server) and WRITE-OFF (needs can_writeoff; a reason is required).
// Both need the internet (they are not queued): the screen says so when offline. One client_id per attempt, so a retry never posts twice.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Sub, Field, Btn, Banner, Card, Row, Hint } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { BrandBar, OfflineNote, ChoiceChips, ListRow } from '../../components/canteen/CanteenUI';
import ItemPicker from '../../components/canteen/ItemPicker';
import { asList, parseAmount, parseQty, todayEat } from '../../utils/canteenRules';

export function CanteenReceiveStockScreen({ navigation, tabs = null }) {
  const { t } = useCT();
  const c = useCanteen();
  const [supplier, setSupplier] = useState(null);
  const [lines, setLines] = useState([]);
  const [expiry, setExpiry] = useState('');
  const [problem, setProblem] = useState(null);
  const [done, setDone] = useState(false);
  const sub = useSubmit('receive');
  const sup = useLoad(async () => (c.client && c.online ? asList(await c.client.get('/suppliers')).filter((x) => x.active !== false) : []), [c.client, c.online]);
  const setLine = (id, patch) => setLines((l) => l.map((x) => (x.item_id === id ? { ...x, ...patch } : x)));

  const submit = async () => {
    setProblem(null); setDone(false);
    if (!lines.length) return setProblem(t('stock.need_lines'));
    const out = [];
    for (const l of lines) {
      const qty = parseQty(l.qty), cost = l.cost === '' ? null : parseAmount(l.cost);
      if (!qty || cost == null) return setProblem(`${l.name}: ${t('stock.need_qty_cost')}`);
      out.push({ item_id: l.item_id, qty, unit_cost: cost });
    }
    if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return setProblem(t('stock.bad_expiry'));
    const r = await sub.run((client_id) => c.client.post('/stock/receive', { client_id, outlet_id: c.outlet.id, supplier_id: supplier || undefined, lines: out, expiry_date: expiry || undefined }));
    if (r) { setLines([]); setExpiry(''); setDone(true); c.reload(); }
  };

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <BrandBar level={c.outlet && c.outlet.level} title={t('stock.receive_title')} sub={c.outlet ? c.outlet.name : ''} />
      {tabs}
      <OfflineNote online={c.online} t={t} onlineOnly />
      {done ? <Banner tone="green" text={t('stock.received')} /> : null}
      {sup.data && sup.data.length ? <ChoiceChips label={t('stock.supplier')} value={supplier} onChange={setSupplier} options={[{ key: null, label: t('common.none') }].concat(sup.data.map((x) => ({ key: x.id, label: x.name })))} /> : null}
      <ItemPicker items={c.boot && c.boot.items} t={t} onPick={(i) => setLines((l) => (l.some((x) => x.item_id === i.id) ? l : l.concat([{ item_id: i.id, name: i.name, qty: '', cost: '' }])))} show={(i) => `${t('stock.in_stock')}: ${i.qty}`} />
      {lines.map((l) => (
        <Card key={l.item_id}>
          <Row k={l.name} v="" />
          <Field label={t('stock.qty')} value={l.qty} onChangeText={(v) => setLine(l.item_id, { qty: v })} keyboardType="decimal-pad" />
          <Field label={t('stock.unit_cost')} value={l.cost} onChangeText={(v) => setLine(l.item_id, { cost: v })} keyboardType="decimal-pad" />
          <Btn label={t('common.remove')} kind="ghost" small onPress={() => setLines((x) => x.filter((y) => y.item_id !== l.item_id))} />
        </Card>
      ))}
      <Field label={t('stock.expiry')} value={expiry} onChangeText={setExpiry} placeholder={todayEat()} maxLength={10} hint={t('common.optional')} />
      {problem ? <Banner tone="red" text={problem} /> : null}
      {sub.error ? <Banner tone="red" text={errMsg(t, sub.error)} /> : null}
      <Btn label={sub.busy ? t('common.wait') : t('stock.receive_submit')} onPress={submit} disabled={sub.busy || !c.online} />
    </Screen>
  );
}

export function CanteenWriteoffScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const [item, setItem] = useState(null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState(null);
  const [done, setDone] = useState(false);
  const sub = useSubmit('writeoff');

  const submit = async () => {
    setProblem(null); setDone(false);
    const q = parseQty(qty);
    if (!item) return setProblem(t('stock.need_item'));
    if (!q) return setProblem(t('stock.need_qty'));
    if (reason.trim().length < 3) return setProblem(t('stock.need_reason'));
    const r = await sub.run((client_id) => c.client.post('/stock/writeoff', { client_id, outlet_id: c.outlet.id, item_id: item.id, qty: q, reason: reason.trim() }));
    if (r) { setItem(null); setQty(''); setReason(''); setDone(true); c.reload(); }
  };

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <BrandBar level={c.outlet && c.outlet.level} title={t('stock.writeoff_title')} sub={c.outlet ? c.outlet.name : ''} />
      <OfflineNote online={c.online} t={t} onlineOnly />
      {done ? <Banner tone="green" text={t('stock.written_off')} /> : null}
      {item ? <Card><Row k={item.name} v={`${t('stock.in_stock')}: ${item.qty}`} bold /><Btn label={t('student.change')} kind="ghost" small onPress={() => setItem(null)} /></Card>
        : <ItemPicker items={c.boot && c.boot.items} t={t} onPick={setItem} show={(i) => `${t('stock.in_stock')}: ${i.qty}`} />}
      <Field label={t('stock.qty')} value={qty} onChangeText={setQty} keyboardType="decimal-pad" />
      <Field label={t('stock.reason')} value={reason} onChangeText={setReason} maxLength={120} hint={t('stock.reason_hint')} />
      {problem ? <Banner tone="red" text={problem} /> : null}
      {sub.error ? <Banner tone="red" text={errMsg(t, sub.error)} /> : null}
      <Btn label={sub.busy ? t('common.wait') : t('stock.writeoff_submit')} kind="danger" onPress={submit} disabled={sub.busy || !c.online} />
    </Screen>
  );
}
