// rider-app/src/components/canteen/LoyaltyPanel.js
// SMART BIZNA RELEASE 5.0: after a student is picked on the sales screen, show their wallet balance and loyalty points (GET /canteen/students/{id}/wallet) and a
// "Use points" action (POST /canteen/students/{id}/loyalty/redeem {client_id, points}) that turns points into wallet credit. Online only (it moves wallet money).
import React, { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { Card, Row, Field, Btn, Banner, Hint, Loading, C } from './CanteenUI';
import { errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { kes } from '../../utils/businessFormat';

export default function LoyaltyPanel({ client, student, online, t, pointValue }) {
  const [info, setInfo] = useState(null);
  const [loadErr, setLoadErr] = useState(null);
  const [pts, setPts] = useState('');
  const [done, setDone] = useState(null);
  const sub = useSubmit('loyalty');
  const sid = student && student.id;

  const load = async () => {
    if (!sid || !online) { setInfo(null); return; }
    try { setLoadErr(null); setInfo(await client.get(`/students/${sid}/wallet`)); } catch (e) { setLoadErr(e); }
  };
  useEffect(() => { setDone(null); setPts(''); setInfo(null); load(); }, [sid, online]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!sid) return null;
  if (!online) return <Card><Hint>{t('loyalty.offline')}</Hint></Card>;
  if (!info && !loadErr) return <Card><Loading /></Card>;

  const points = info ? Number(info.points || 0) : 0;
  const want = parseInt(String(pts || points), 10);
  const valid = Number.isFinite(want) && want > 0 && want <= points;
  const redeem = async () => {
    const r = await sub.run((client_id) => client.post(`/students/${sid}/loyalty/redeem`, { client_id, points: want }));
    if (r) { setDone(r); setPts(''); load(); }
  };

  return (
    <Card>
      {loadErr ? <Banner tone="red" text={errMsg(t, loadErr)} /> : null}
      {info ? (
        <View>
          <Row k={t('wallet.balance')} v={kes(info.balance)} bold />
          <Row k={t('wallet.points')} v={String(points)} />
          {pointValue ? <Hint>{t('loyalty.value')}: {kes(pointValue)}</Hint> : null}
        </View>
      ) : null}
      {points > 0 ? (
        <View style={{ marginTop: 6 }}>
          <Field label={t('loyalty.how_many')} value={pts} onChangeText={setPts} keyboardType="number-pad" placeholder={String(points)} />
          <Btn label={sub.busy ? t('common.wait') : t('loyalty.use')} kind="ghost" small onPress={redeem} disabled={sub.busy || !valid} />
        </View>
      ) : null}
      {sub.error ? <Banner tone="red" text={errMsg(t, sub.error)} /> : null}
      {done ? <Banner tone="green" text={`${t('loyalty.done')} ${kes(done.balance_after)} · ${t('loyalty.left')}: ${done.points_left}`} /> : null}
    </Card>
  );
}
