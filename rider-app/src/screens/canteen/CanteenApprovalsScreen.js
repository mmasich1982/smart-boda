// rider-app/src/screens/canteen/CanteenApprovalsScreen.js
// SMART BIZNA RELEASE 5.0 (Owner only): TOP-UP APPROVALS. Top-ups above the school's approval limit wait here (GET /canteen/wallet/approvals?status=PENDING).
// The Owner approves or rejects each one (POST /canteen/wallet/approvals/{id}/decide {approve, reason}). Needs the internet.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Sub, Field, Btn, Banner, Card, Row, Hint } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { LoadState, OfflineNote } from '../../components/canteen/CanteenUI';
import { asList } from '../../utils/canteenRules';
import { kes, fmtDateTime } from '../../utils/businessFormat';

function ApprovalCard({ a, c, t, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(null);
  const decide = async (approve) => {
    if (busy) return;
    if (!approve && reason.trim().length < 2) { setErr({ message: t('approvals.need_reason') }); return; }
    setBusy(true); setErr(null);
    try { await c.client.post(`/wallet/approvals/${a.id}/decide`, { approve, reason: reason.trim() || undefined }); setDone(approve ? 'approved' : 'rejected'); onDone(); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <Card>
      <Text style={{ fontWeight: '800', fontSize: 16 }}>{a.student}</Text>
      <Row k={t('topup.amount')} v={kes(a.amount)} bold />
      <Row k={t('topup.from')} v={a.received_from || '-'} />
      <Row k={t('topup.by')} v={a.handed_over_by || '-'} />
      <Row k={t('approvals.requested_by')} v={a.requested_by || '-'} />
      {a.at ? <Hint>{fmtDateTime(a.at)}</Hint> : null}
      {done ? <Banner tone={done === 'approved' ? 'green' : 'amber'} text={t(`approvals.${done}`)} /> : (
        <View style={{ marginTop: 6 }}>
          <Field label={t('approvals.reason')} value={reason} onChangeText={setReason} maxLength={200} />
          {err ? <Banner tone="red" text={err.message && !err.code && !err.status ? err.message : errMsg(t, err)} /> : null}
          <Btn label={busy ? t('common.wait') : t('approvals.approve')} onPress={() => decide(true)} disabled={busy || !c.online} />
          <Btn label={t('approvals.reject')} kind="ghost" onPress={() => decide(false)} disabled={busy || !c.online} />
        </View>
      )}
    </Card>
  );
}

export default function CanteenApprovalsScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const res = useLoad(async () => (c.client && c.online ? asList(await c.client.get('/wallet/approvals', { status: 'PENDING' })) : null), [c.client, c.online]);
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <Title>{t('home.approvals')}</Title>
      <Sub>{t('approvals.sub')}</Sub>
      <OfflineNote online={c.online} t={t} onlineOnly />
      <LoadState loading={res.loading && c.online} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={res.data && !res.data.length} emptyText={t('approvals.none')}>
        {(res.data || []).map((a) => <ApprovalCard key={a.id} a={a} c={c} t={t} onDone={res.reload} />)}
      </LoadState>
    </Screen>
  );
}
