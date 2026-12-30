// rider-app/src/screens/canteen/CanteenPriceListScreen.js
// SMART BIZNA RELEASE 5.0 (Owner only): the PRICE LIST. Choose an item, then set its selling price at each outlet and its buying price from each supplier (one preferred).
// PUT /canteen/items/{id}/prices {prices:[{outlet_id,selling_price}]} and {supplier_prices:[{supplier_id,buy_price,preferred}]}. The item's current prices are read from
// GET /canteen/items/{id} when the server gives them (fields prices / supplier_prices); the current outlet's price is also known from the bootstrap.
import React, { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Sub, Field, Btn, Banner, Card, Row } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { OfflineNote, ChoiceChips } from '../../components/canteen/CanteenUI';
import ItemPicker from '../../components/canteen/ItemPicker';
import { asList, parseAmount } from '../../utils/canteenRules';
import { kes } from '../../utils/businessFormat';

export default function CanteenPriceListScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const [item, setItem] = useState(null);
  const [sell, setSell] = useState({});
  const [buy, setBuy] = useState({});
  const [preferred, setPreferred] = useState(null);
  const [msg, setMsg] = useState(null);
  const save = useSubmit('prices');
  const outlets = c.outlets.filter((o) => o.active !== false);
  const sup = useLoad(async () => (c.client && c.online ? asList(await c.client.get('/suppliers').catch(() => [])).filter((x) => x.active !== false) : []), [c.client, c.online]);
  const detail = useLoad(async () => (item && c.online ? c.client.get(`/items/${item.id}`).catch(() => null) : null), [item && item.id, c.online]);

  useEffect(() => {
    if (!item) return;
    const s0 = {}, b0 = {};
    if (c.outlet && item.price != null) s0[c.outlet.id] = String(item.price);
    const d = detail.data;
    if (d) {
      asList(d.prices).forEach((p) => { s0[p.outlet_id] = String(p.selling_price); });
      asList(d.supplier_prices).forEach((p) => { b0[p.supplier_id] = String(p.buy_price); if (p.preferred) setPreferred(p.supplier_id); });
    }
    setSell(s0); setBuy(b0);
  }, [item, detail.data]);   // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    setMsg(null);
    const prices = [], supplier_prices = [];
    for (const o of outlets) { const v = sell[o.id]; if (v !== undefined && String(v).trim() !== '') { const n = parseAmount(v); if (!n) return setMsg({ tone: 'red', text: `${o.name}: ${t('topup.need_amount')}` }); prices.push({ outlet_id: o.id, selling_price: n }); } }
    for (const x of sup.data || []) { const v = buy[x.id]; if (v !== undefined && String(v).trim() !== '') { const n = parseAmount(v); if (!n) return setMsg({ tone: 'red', text: `${x.name}: ${t('topup.need_amount')}` }); supplier_prices.push({ supplier_id: x.id, buy_price: n, preferred: preferred === x.id }); } }
    if (!prices.length && !supplier_prices.length) return setMsg({ tone: 'red', text: t('price.need_one') });
    const r = await save.run(() => c.client.put(`/items/${item.id}/prices`, { ...(prices.length ? { prices } : {}), ...(supplier_prices.length ? { supplier_prices } : {}) }));
    if (r) { setMsg({ tone: 'green', text: t('common.saved') }); c.reload(); }
    return undefined;
  };

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('CanteenItemsHub')} label={`← ${t('common.back')}`} />
      <Title>{t('hub.prices')}</Title>
      <OfflineNote online={c.online} t={t} onlineOnly />
      {!item ? <ItemPicker items={c.boot && c.boot.items} t={t} onPick={setItem} show={(i) => (i.price != null ? kes(i.price) : t('item.no_price'))} /> : (
        <View>
          <Card><Row k={item.name} v="" bold /><Btn label={t('student.change')} kind="ghost" small onPress={() => { setItem(null); setMsg(null); }} /></Card>
          <Sub>{t('price.selling')}</Sub>
          {outlets.map((o) => <Field key={o.id} label={o.name} value={sell[o.id] || ''} onChangeText={(v) => setSell({ ...sell, [o.id]: v })} keyboardType="decimal-pad" placeholder="0.00" />)}
          <Sub>{t('price.buying')}</Sub>
          {(sup.data || []).map((x) => (
            <View key={x.id}>
              <Field label={x.name} value={buy[x.id] || ''} onChangeText={(v) => setBuy({ ...buy, [x.id]: v })} keyboardType="decimal-pad" placeholder="0.00" />
            </View>
          ))}
          {(sup.data || []).length ? <ChoiceChips label={t('price.preferred')} value={preferred} onChange={setPreferred} options={(sup.data || []).map((x) => ({ key: x.id, label: x.name }))} /> : null}
          {msg ? <Banner tone={msg.tone} text={msg.text} /> : null}
          {save.error ? <Banner tone="red" text={errMsg(t, save.error)} /> : null}
          <Btn label={save.busy ? t('common.wait') : t('common.save')} onPress={submit} disabled={save.busy || !c.online} />
        </View>
      )}
    </Screen>
  );
}
