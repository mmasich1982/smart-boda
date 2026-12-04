// rider-app/src/screens/canteen/CanteenPurchaseOrderScreen.js
// SMART BIZNA RELEASE 5.0 (Owner only): SUGGESTED PURCHASE ORDER. Low items grouped by supplier using the reorder quantity (GET /canteen/purchase-orders/suggested).
// Each supplier group shows a preview (lines, total, the order text). Share as text saves the order and marks it shared; Send by email asks the Owner to CONFIRM with a tap and
// only then sends (POST .../send-email {confirm:true}); when the server cannot send it answers a mailto link and the phone's mail program is opened instead.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Sub, Btn, Banner, Card, Row, Hint, Section } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { LoadState, OfflineNote, BrandBar } from '../../components/canteen/CanteenUI';
import { confirmAction } from '../../utils/confirmDialog';
import { shareText, openMailto } from '../../utils/canteenShare';
import { kes } from '../../utils/businessFormat';

function Group({ g, c, t }) {
  const [id, setId] = useState(null);
  const [msg, setMsg] = useState(null);
  const sub = useSubmit('po');
  const ensureSaved = async (client_id) => {
    if (id) return id;
    const r = await c.client.post('/purchase-orders', { client_id, outlet_id: c.outlet.id, supplier_id: g.supplier_id, lines: g.lines.map((l) => ({ item_id: l.item_id, qty: l.qty, buy_price: l.buy_price })), total: g.total, text: g.text });
    const nid = r.id || r.purchase_order_id; setId(nid); return nid;
  };
  const share = async () => {
    setMsg(null);
    const r = await sub.run(async (cid) => { const pid = await ensureSaved(cid); const how = await shareText(g.text); if (how !== 'failed') await c.client.post(`/purchase-orders/${pid}/shared`, {}); return how; });
    if (r) setMsg({ tone: r === 'failed' ? 'amber' : 'green', text: r === 'copied' ? t('po.copied') : r === 'shared' ? t('po.shared') : t('po.share_failed') });
  };
  const email = async () => {
    setMsg(null);
    const yes = await confirmAction({ title: t('po.send_email'), message: `${t('po.confirm_email')} ${g.supplier_name}${g.email ? ` (${g.email})` : ''}?`, confirmText: t('po.send_email') });
    if (!yes) return;
    const r = await sub.run(async (cid) => { const pid = await ensureSaved(cid); return c.client.post(`/purchase-orders/${pid}/send-email`, { confirm: true }); });
    if (!r) return;
    if (r.status === 'mailto_fallback' && r.mailto) { await openMailto(r.mailto); setMsg({ tone: 'amber', text: t('po.mailto') }); } else setMsg({ tone: 'green', text: t('po.sent') });
  };
  return (
    <Card>
      <Text style={{ fontSize: 16, fontWeight: '800' }}>{g.supplier_name || t('po.no_supplier')}</Text>
      {g.lines.map((l) => <Row key={l.item_id} k={`${l.name} × ${l.qty} ${l.unit || ''}`} v={kes(l.amount)} />)}
      <Row k={t('sale.total')} v={kes(g.total)} bold />
      <Section>{t('po.preview')}</Section>
      <Text selectable style={{ fontSize: 13, color: '#333', backgroundColor: '#f6f4ef', padding: 8, borderRadius: 8 }}>{g.text}</Text>
      {msg ? <Banner tone={msg.tone} text={msg.text} /> : null}
      {sub.error ? <Banner tone="red" text={errMsg(t, sub.error)} /> : null}
      <View style={{ marginTop: 8 }}>
        <Btn label={t('po.share')} onPress={share} disabled={sub.busy || !c.online} />
        <Btn label={t('po.send_email')} kind="dark" onPress={email} disabled={sub.busy || !c.online || !g.supplier_id} />
        {!g.email ? <Hint>{t('po.no_email')}</Hint> : null}
      </View>
    </Card>
  );
}

export default function CanteenPurchaseOrderScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const res = useLoad(async () => (c.client && c.online && c.outlet ? c.client.get('/purchase-orders/suggested', { outlet_id: c.outlet.id }) : null), [c.client, c.online, c.outlet && c.outlet.id]);
  const groups = (res.data && res.data.groups) || [];
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <BrandBar level={c.outlet && c.outlet.level} title={t('home.po')} sub={c.outlet ? c.outlet.name : ''} />
      <Sub>{t('po.sub')}</Sub>
      <OfflineNote online={c.online} t={t} onlineOnly />
      <LoadState loading={res.loading && c.online} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={res.data && !groups.length} emptyText={t('po.none')}>
        {groups.map((g) => <Group key={g.supplier_id || 'none'} g={g} c={c} t={t} />)}
      </LoadState>
    </Screen>
  );
}
