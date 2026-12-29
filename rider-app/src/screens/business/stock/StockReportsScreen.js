// rider-app/src/screens/business/stock/StockReportsScreen.js
// SMART BIZNA RELEASE 5.5 build 2 step 3: the simple stock reports: what is on hand and what it is worth, and what moved. Buying values only for people who may see costs.
import React, { useState } from 'react';
import { Screen, BackLink, Title, Card, Row, Tabs, Section, Empty } from '../BizUI';
import StockAsOf from './StockAsOf';
import store from '../../../offline/businessRepository';
import { useBizData, useBusinessProfile } from '../../../hooks/useBusiness';
import { qtyText, isService } from '../../../offline/stockEngine';
import { eatDateString } from '../../../offline/businessReportUtils';
import { seesCosts } from '../../../utils/saleModes';
import { kes } from '../../../utils/businessFormat';

const PERIODS = [{ key: '0', label: 'Today' }, { key: '6', label: '7 days' }, { key: '29', label: '30 days' }];
const held = (i) => Math.max(i.qty_m, 0);

export default function StockReportsScreen({ navigation }) {
  const { profile } = useBusinessProfile();
  const [days, setDays] = useState('0');
  const from = eatDateString(Date.now() - Number(days) * 86400000);
  const { data: items } = useBizData(() => store.listItems({ includeRemoved: true }), [profile && profile.business_id]);
  const { data: moved } = useBizData(() => store.stockMovement(from), [profile && profile.business_id, from]);
  const { data: info } = useBizData(() => store.stockInfo(), [profile && profile.business_id]);
  const all = items || [];
  const stocked = all.filter((i) => i.active && !isService(i));
  const selling = stocked.reduce((s, i) => s + Math.round((held(i) * Math.round(i.price * 100)) / 1000), 0) / 100;
  const buying = stocked.reduce((s, i) => s + Math.round((held(i) * Math.round((i.avg_cost || 0) * 100)) / 1000), 0) / 100;
  const rows = all.filter((i) => moved && moved[i.id]);
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} />
      <Title>Stock Reports</Title>
      <StockAsOf info={info} />
      <Section>Stock on hand</Section>
      <Card>
        <Row k="Value at selling price" v={kes(selling)} bold />
        {seesCosts(profile) ? <Row k="Value at buying price" v={kes(buying)} /> : null}
        {stocked.map((i) => <Row key={i.id} k={i.name} v={qtyText(held(i))} />)}
      </Card>
      <Section>What moved</Section>
      <Tabs tabs={PERIODS} value={days} onChange={setDays} />
      {rows.length ? (
        <Card>{rows.map((i) => { const m = moved[i.id]; return <Row key={i.id} k={i.name} v={`sold ${qtyText(m.sold)} · in ${qtyText(m.in)} · written off ${qtyText(m.off)}`} />; })}</Card>
      ) : <Empty>No stock moved in this period.</Empty>}
    </Screen>
  );
}
