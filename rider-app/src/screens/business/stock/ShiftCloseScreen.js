// rider-app/src/screens/business/stock/ShiftCloseScreen.js
// SMART BIZNA RELEASE 5.5 build 2 step 3: today's sales by how they were paid, to check against the money in hand. It changes nothing.
import React from 'react';
import { Screen, BackLink, Title, Sub, Card, Row, Hint } from '../BizUI';
import store from '../../../offline/businessRepository';
import { useBizData, useBusinessProfile } from '../../../hooks/useBusiness';
import { eatDateString } from '../../../offline/businessReportUtils';
import { kes } from '../../../utils/businessFormat';

const METHODS = [['CASH', 'Cash'], ['MPESA', 'M-Pesa'], ['CARD', 'Card'], ['WALLET', 'Wallet'], ['LIPA_LATER', 'Lipa Later (not yet paid)']];

export function shiftTotals(sales, today) {
  const todays = (sales || []).filter((r) => r.status !== 'voided' && eatDateString(Date.parse(r.trading_at)) === today);
  const by = {};
  todays.forEach((r) => { by[r.payment_method] = (by[r.payment_method] || 0) + Math.round(r.total * 100); });
  return { count: todays.length, by, total: Object.values(by).reduce((a, b) => a + b, 0) };
}

export default function ShiftCloseScreen({ navigation }) {
  const { profile } = useBusinessProfile();
  const { data } = useBizData(() => store.getData(), [profile && profile.business_id]);
  const owner = !!profile && profile.role === 'OWNER';
  const t = shiftTotals(data && data.sales, eatDateString(Date.now()));
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} />
      <Title>Shift Close</Title>
      <Sub>{owner ? "Today's sales, whole business." : 'Your sales today.'}</Sub>
      <Card>
        {METHODS.filter(([k]) => t.by[k] || k === 'CASH' || k === 'MPESA').map(([k, label]) => <Row key={k} k={label} v={kes((t.by[k] || 0) / 100)} />)}
        <Row k={`Total (${t.count} sale${t.count === 1 ? '' : 's'})`} v={kes(t.total / 100)} bold />
      </Card>
      <Hint>Money received for earlier Lipa Later sales is in the Lipa Later report.</Hint>
    </Screen>
  );
}
