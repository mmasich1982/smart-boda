// rider-app/src/screens/canteen/CanteenStockCountScreen.js
// SMART BIZNA RELEASE 5.0: STOCK COUNT. Anyone with can_count starts a count and enters what is on the shelf (POST /canteen/stock/counts, PUT .../lines); only the OWNER
// posts it (POST .../post), which writes the difference to the stock as a COUNT_ADJ. Needs the internet. Items not counted are left alone.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Sub, Field, Btn, Banner, Card, Row, Hint } from '../business/BizUI';
import { useCanteen } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { BrandBar, OfflineNote } from '../../components/canteen/CanteenUI';
import ItemPicker from '../../components/canteen/ItemPicker';
import { isOwner } from '../../utils/canteenRules';

export default function CanteenStockCountScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const owner = isOwner(c.profile);
  const [count, setCount] = useState(null);
  const [rows, setRows] = useState({});
  const [msg, setMsg] = useState(null);
  const start = useSubmit('count');
  const save = useSubmit('count-lines');
  const post = useSubmit('count-post');
  const items = (c.boot && c.boot.items) || [];

  const begin = async () => { const r = await start.run((client_id) => c.client.post('/stock/counts', { client_id, outlet_id: c.outlet.id })); if (r) { setCount(r); setMsg(null); } };
  const saveLines = async () => {
    const fixed = Object.entries(rows).filter(([, v]) => String(v).trim() !== '').map(([item_id, v]) => ({ item_id, counted_qty: Number(String(v).replace(/,/g, '')) })).filter((l) => Number.isFinite(l.counted_qty) && l.counted_qty >= 0);
    if (!fixed.length) return setMsg({ tone: 'red', text: t('count.need_lines') });
    const r = await save.run(() => c.client.put(`/stock/counts/${count.id}/lines`, { lines: fixed }));
    if (r) setMsg({ tone: 'green', text: t('count.saved') });
  };
  const doPost = async () => { const r = await post.run(() => c.client.post(`/stock/counts/${count.id}/post`, {})); if (r) { setMsg({ tone: 'green', text: t('count.posted') }); setCount(null); setRows({}); c.reload(); } };
  const err = start.error || save.error || post.error;

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate(owner ? 'CanteenItemsHub' : 'BusinessHome')} label={`← ${t('common.back')}`} />
      <BrandBar level={c.outlet && c.outlet.level} title={t('count.title')} sub={c.outlet ? c.outlet.name : ''} />
      <OfflineNote online={c.online} t={t} onlineOnly />
      {msg ? <Banner tone={msg.tone} text={msg.text} /> : null}
      {err ? <Banner tone="red" text={errMsg(t, err)} /> : null}
      {!count ? (<View><Hint>{t('count.sub')}</Hint><Btn label={t('count.start')} onPress={begin} disabled={start.busy || !c.online || !c.outlet} /></View>) : (
        <View>
          <ItemPicker items={items} t={t} onPick={(i) => setRows((r) => (r[i.id] === undefined ? { ...r, [i.id]: '' } : r))} show={(i) => `${t('count.expected')}: ${i.qty}`} />
          {Object.keys(rows).map((id) => {
            const it = items.find((x) => x.id === id) || { name: id, qty: 0 };
            return (
              <Card key={id}>
                <Row k={it.name} v={`${t('count.expected')}: ${it.qty}`} />
                <Field label={t('count.counted')} value={rows[id]} onChangeText={(v) => setRows((r) => ({ ...r, [id]: v }))} keyboardType="decimal-pad" />
              </Card>
            );
          })}
          <Btn label={save.busy ? t('common.wait') : t('count.save')} onPress={saveLines} disabled={save.busy || !c.online} />
          {owner ? <Btn label={post.busy ? t('common.wait') : t('count.post')} kind="dark" onPress={doPost} disabled={post.busy || !c.online} /> : <Hint>{t('count.owner_posts')}</Hint>}
        </View>
      )}
    </Screen>
  );
}
