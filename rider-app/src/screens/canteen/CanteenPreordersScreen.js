// rider-app/src/screens/canteen/CanteenPreordersScreen.js
// SMART BIZNA RELEASE 5.0: PRE-ORDERS of a day at this outlet: collection number, student, who ordered, items, total and state. Collect (creates the sale, income now) or
// cancel (releases the held wallet money).
// RELEASE 5.5 build 2: a pre-order is "Requested" until a seller's phone ACCEPTS it, which it may only do when the stock is there; the quantity is then reserved. Creating one needs can_preorder (button opens CanteenPreorderNew). ONLINE ONLY: pre-orders hold wallet money.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Sub, Field, Btn, Card, Badge, Banner, Hint, Row } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { LoadState, OfflineNote } from '../../components/canteen/CanteenUI';
import { asList, isOwner, todayEat } from '../../utils/canteenRules';
import { kes } from '../../utils/businessFormat';
import store, { BusinessRuleError } from '../../offline/businessRepository';
import { useCanteenStock } from '../../hooks/useCanteenStock';

const DONE = /collected|cancel|released|expired/i;

export default function CanteenPreordersScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const [day, setDay] = useState(todayEat());
  const act = useSubmit('preorder-act');
  const canCreate = isOwner(c.profile) || !!(c.perm && c.perm.can_preorder);
  const res = useLoad(async () => (c.client && c.online && c.outlet ? asList(await c.client.get('/preorders', { outlet_id: c.outlet.id, day })) : null), [c.client, c.online, c.outlet && c.outlet.id, day]);
  const stock = useCanteenStock(c);
  const [problem, setProblem] = useState(null);
  const doAct = async (p, what) => {
    setProblem(null);
    const lines = (p.lines || p.items || []).map((l) => ({ item_id: stock.stockId(l.item_id), qty: l.qty }));
    const collecting = what === 'collect' && !!p.accepted;
    if (what !== 'cancel') {
      try { await store.checkStockSale(lines, { collecting }); } catch (e) { setProblem(e instanceof BusinessRuleError ? e.message : String(e.message || e)); return; }
    }
    const r = await act.run((client_id) => c.client.post(`/preorders/${p.id}/${what}`, { client_id }));
    if (!r) return;
    if (what === 'collect') { try { await store.takeStockSale(`pre-${p.id}`, lines, { collecting }); } catch { /* a count corrects the stock */ } }
    res.reload(); stock.reload();                   // the reservation comes (or goes) with the next stock sync
  };

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <Title>{t('pre.title')}</Title>
      <Sub>{c.outlet ? c.outlet.name : ''}</Sub>
      <OfflineNote online={c.online} t={t} onlineOnly />
      <Field label={t('pre.day')} value={day} onChangeText={setDay} placeholder="YYYY-MM-DD" maxLength={10} />
      {canCreate ? <Btn label={`＋ ${t('pre.new')}`} onPress={() => navigation.navigate('CanteenPreorderNew')} disabled={!c.online} /> : null}
      {problem ? <Banner tone="red" text={problem} /> : null}
      {act.error ? <Banner tone="red" text={errMsg(t, act.error)} /> : null}
      <LoadState loading={res.loading && c.online} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={res.data && !res.data.length} emptyText={t('pre.none')}>
        {(res.data || []).map((p) => {
          const open = !DONE.test(String(p.status || ''));
          return (
            <Card key={p.id}>
              <Row k={`${t('pre.collection_no')} ${p.collection_no || ''}`} v={kes(p.total)} bold />
              <Text style={{ fontWeight: '700' }}>{p.student_name || p.student || ''}</Text>
              <Hint>{t('pre.ordered_by')}: {p.ordered_by_name || '-'} · {p.pickup_day || day}</Hint>
              {(p.lines || p.items || []).map((l, i) => <Hint key={i}>{l.name || l.item_name} × {l.qty}</Hint>)}
              <Badge text={p.status === 'HELD' ? (p.accepted ? 'Accepted' : 'Requested') : String(p.status || '')} tone={open ? 'amber' : 'soft'} />
              {open ? (
                <View style={{ flexDirection: 'row', marginTop: 8 }}>
                  {p.status === 'HELD' && !p.accepted ? <Btn label="Accept" small onPress={() => doAct(p, 'accept')} disabled={act.busy || !c.online} style={{ marginRight: 8 }} /> : null}
                  <Btn label={t('pre.collect')} small onPress={() => doAct(p, 'collect')} disabled={act.busy || !c.online} style={{ marginRight: 8 }} />
                  <Btn label={t('common.cancel')} small kind="ghost" onPress={() => doAct(p, 'cancel')} disabled={act.busy || !c.online} />
                </View>
              ) : null}
            </Card>
          );
        })}
      </LoadState>
    </Screen>
  );
}
