// rider-app/src/screens/canteen/CanteenShiftCloseScreen.js
// SMART BIZNA RELEASE 5.0: SHIFT CLOSE. Shows the day's summary for this outlet (GET /canteen/shift/summary: expected cash = cash sales + cash top-ups of the person that day),
// the person counts the cash and closes (POST /canteen/shift/close {client_id,outlet_id,counted_cash,note}); the variance is shown. Needs the internet.
import React, { useState } from 'react';
import { Screen, BackLink, Title, Sub, Field, Btn, Banner, Card, Row } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { BrandBar, LoadState, OfflineNote } from '../../components/canteen/CanteenUI';
import { todayEat } from '../../utils/canteenRules';
import { kes } from '../../utils/businessFormat';

const label = (k) => String(k).replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
const isMoney = (k) => /cash|total|sales|topup|amount|variance|expected|counted|refund/i.test(k);

export default function CanteenShiftCloseScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const day = todayEat();
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [result, setResult] = useState(null);
  const [problem, setProblem] = useState(null);
  const sub = useSubmit('shift');
  const sum = useLoad(async () => (c.client && c.online && c.outlet ? c.client.get('/shift/summary', { outlet_id: c.outlet.id, day }) : null), [c.client, c.online, c.outlet && c.outlet.id]);

  const close = async () => {
    setProblem(null);
    const n = parseFloat(String(counted).replace(/,/g, ''));
    if (!Number.isFinite(n) || n < 0) return setProblem(t('shift.need_cash'));
    const r = await sub.run((client_id) => c.client.post('/shift/close', { client_id, outlet_id: c.outlet.id, counted_cash: n, note: note.trim() || undefined }));
    if (r) { setResult(r); sum.reload(); }
    return undefined;
  };
  const rows = Object.entries((sum.data && typeof sum.data === 'object') ? sum.data : {}).filter(([, v]) => typeof v === 'number' || typeof v === 'string');

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <BrandBar level={c.outlet && c.outlet.level} title={t('shift.title')} sub={`${c.outlet ? c.outlet.name : ''} · ${day}`} />
      <OfflineNote online={c.online} t={t} onlineOnly />
      <LoadState loading={sum.loading && c.online} error={sum.error} t={t} onRetry={sum.reload} hasData={!!sum.data}>
        {rows.length ? <Card>{rows.map(([k, v]) => <Row key={k} k={label(k)} v={typeof v === 'number' && isMoney(k) ? kes(v) : String(v)} />)}</Card> : null}
      </LoadState>
      <Sub>{t('shift.count_sub')}</Sub>
      <Field label={t('shift.counted')} value={counted} onChangeText={setCounted} keyboardType="decimal-pad" placeholder="0.00" />
      <Field label={t('common.note')} value={note} onChangeText={setNote} maxLength={120} />
      {problem ? <Banner tone="red" text={problem} /> : null}
      {sub.error ? <Banner tone="red" text={errMsg(t, sub.error)} /> : null}
      {result ? <Card><Banner tone="green" text={t('shift.closed')} />{Object.entries(result).filter(([, v]) => typeof v === 'number').map(([k, v]) => <Row key={k} k={label(k)} v={kes(v)} bold={/variance/i.test(k)} />)}</Card> : null}
      <Btn label={sub.busy ? t('common.wait') : t('shift.close')} onPress={close} disabled={sub.busy || !c.online} />
    </Screen>
  );
}
