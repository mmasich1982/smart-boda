// rider-app/src/screens/canteen/CanteenReceiptScreen.js
// SMART BIZNA RELEASE 5.0: the receipt after a sale, with the receipt number from the server. A sale saved offline shows its local reference and says the receipt
// number comes after it is sent. With params.list the screen instead lists this phone's offline sales and their state (waiting / sent / not accepted).
import React from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Card, Row, Hint, Banner, Btn, Badge, C, s } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT } from '../../hooks/useCanteenText';
import VoidSale from '../../components/canteen/VoidSale';
import { LoadState, ListRow } from '../../components/canteen/CanteenUI';
import { offlineSalesFor } from '../../offline/canteenRepository';
import { kes, fmtDateTime } from '../../utils/businessFormat';
import { PAY_LABEL_KEY, lineAmount } from '../../utils/canteenRules';

function OfflineList({ t, navigation }) {
  const c = useCanteen();
  const list = useLoad(async () => (c.businessId ? offlineSalesFor(c.businessId) : []), [c.businessId]);
  const tone = { waiting: 'amber', sent: 'green', failed: 'red', unqueued: 'red' };
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('CanteenSale')} label={`← ${t('common.back')}`} />
      <Title>{t('receipt.offline_list')}</Title>
      <LoadState loading={list.loading} error={list.error} t={t} onRetry={list.reload} hasData={!!list.data} empty={list.data && !list.data.length}>
        {(list.data || []).map((r) => (
          <Card key={r.client_id}>
            <ListRow title={`${r.local_ref} · ${kes(r.total)}`} sub={`${fmtDateTime(r.at)} · ${t(PAY_LABEL_KEY[r.payment_method])}`} />
            <Badge text={t(`receipt.state_${r.status}`)} tone={tone[r.status] || 'soft'} />
            {r.error ? <Hint>{r.error}</Hint> : null}
          </Card>
        ))}
      </LoadState>
      <Btn label={t('common.refresh')} kind="ghost" onPress={list.reload} />
    </Screen>
  );
}

export default function CanteenReceiptScreen({ navigation, route }) {
  const { t } = useCT();
  const params = (route && route.params) || {};
  const c = useCanteen();
  if (params.list) return <OfflineList t={t} navigation={navigation} />;
  const r = params.receipt;
  if (!r) return <Screen><BackLink onPress={() => navigation.navigate('CanteenSale')} label={`← ${t('common.back')}`} /><Hint>{t('common.empty')}</Hint></Screen>;
  return (
    <Screen>
      <Title>{t('receipt.title')}</Title>
      {r.offline ? <Banner tone="amber" text={t('receipt.offline_note')} /> : <Banner tone="green" text={t('receipt.saved')} />}
      <View style={[s.hero, { backgroundColor: C.asphalt }]}>
        <Text style={s.heroLabel}>{t('receipt.number')}</Text>
        <Text style={s.heroAmt} testID="receipt-no">{r.receipt_no || r.local_ref || '-'}</Text>
        <Text style={s.heroSmall}>{kes(r.total)} · {t(PAY_LABEL_KEY[r.payment_method] || 'pay.cash')} · {fmtDateTime(r.at)}</Text>
      </View>
      <Card>
        {(r.lines || []).map((l) => <Row key={l.item_id} k={`${l.name} × ${l.qty}`} v={kes(lineAmount(l))} />)}
        <Row k={t('sale.total')} v={kes(r.total)} bold />
        {r.student_name ? <Row k={t('student.picked')} v={r.student_name} /> : null}
        {r.balance_after != null ? <Row k={t('wallet.balance_after')} v={kes(r.balance_after)} /> : null}
        {r.points_earned ? <Row k={t('receipt.points')} v={String(r.points_earned)} /> : null}
      </Card>
      {!r.offline && r.client_id ? <VoidSale client={c.client} clientId={r.client_id} online={c.online} t={t} /> : null}
      <Btn label={t('receipt.new_sale')} onPress={() => navigation.navigate('CanteenSale')} />
      <Btn label={t('common.home')} kind="ghost" onPress={() => navigation.navigate('BusinessHome')} />
    </Screen>
  );
}
