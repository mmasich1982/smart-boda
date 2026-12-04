// rider-app/src/screens/canteen/CanteenSalesTodayScreen.js
// SMART BIZNA RELEASE 5.0: TODAY'S SALES of this outlet (GET /canteen/sales?outlet_id=&day=). A Sales/Service Person sees their own; the Owner sees all.
// Each sale can be voided on the same day (POST /canteen/sales/{client_id}/void). Needs the internet.
import React from 'react';
import { Text } from 'react-native';
import { Screen, BackLink, Title, Card, Row, Hint, Badge } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT } from '../../hooks/useCanteenText';
import { BrandBar, LoadState, OfflineNote } from '../../components/canteen/CanteenUI';
import VoidSale from '../../components/canteen/VoidSale';
import { asList, todayEat, PAY_LABEL_KEY } from '../../utils/canteenRules';
import { kes, fmtDateTime } from '../../utils/businessFormat';

export default function CanteenSalesTodayScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const outletId = c.outlet && c.outlet.id;
  const res = useLoad(async () => (c.client && c.online && outletId ? asList(await c.client.get('/sales', { outlet_id: outletId, day: todayEat() })) : null), [c.client, c.online, outletId]);
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('CanteenSale')} label={`← ${t('common.back')}`} />
      <BrandBar level={c.outlet && c.outlet.level} title={t('sale.today')} sub={c.outlet ? c.outlet.name : ''} />
      <OfflineNote online={c.online} t={t} onlineOnly />
      <LoadState loading={res.loading && c.online} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={res.data && !res.data.length} emptyText={t('sale.today_none')}>
        {(res.data || []).map((x) => {
          const voided = /void/i.test(String(x.status || ''));
          return (
            <Card key={x.client_id || x.id}>
              <Text style={{ fontWeight: '800', fontSize: 16 }}>{x.receipt_no || x.client_id}</Text>
              <Row k={t('sale.total')} v={kes(x.total)} bold />
              <Hint>{[x.at || x.trading_at ? fmtDateTime(x.at || x.trading_at) : '', PAY_LABEL_KEY[x.payment_method] ? t(PAY_LABEL_KEY[x.payment_method]) : x.payment_method, x.student].filter(Boolean).join(' · ')}</Hint>
              {voided ? <Badge text={t('void.voided')} tone="red" /> : <VoidSale client={c.client} clientId={x.client_id} online={c.online} t={t} onVoided={res.reload} />}
            </Card>
          );
        })}
      </LoadState>
    </Screen>
  );
}
