// rider-app/src/screens/business/stock/SuggestedOrderScreen.js
// SMART BIZNA RELEASE 5.5 build 2 step 3: what is running down. Suggested quantity: enough to reach twice the reorder level.
import React from 'react';
import { Screen, BackLink, Title, Sub, Card, Row, Empty } from '../BizUI';
import StockAsOf from './StockAsOf';
import store from '../../../offline/businessRepository';
import { useBizData, useBusinessProfile } from '../../../hooks/useBusiness';
import { qtyText, isService } from '../../../offline/stockEngine';

export const suggestions = (items) => items.filter((i) => !isService(i) && i.reorder !== null && i.qty_m <= i.reorder * 1000)
  .map((i) => ({ ...i, order: Math.max(0, Math.ceil(i.reorder * 2 - Math.max(i.qty_m, 0) / 1000)) }));

export default function SuggestedOrderScreen({ navigation }) {
  const { profile } = useBusinessProfile();
  const { data } = useBizData(() => store.listItems(), [profile && profile.business_id]);
  const { data: info } = useBizData(() => store.stockInfo(), [profile && profile.business_id]);
  const rows = suggestions(data || []);
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} />
      <Title>Suggested order</Title>
      <Sub>Items at or below their reorder level.</Sub>
      <StockAsOf info={info} />
      {rows.length ? <Card>{rows.map((i) => <Row key={i.id} k={`${i.name} (${qtyText(Math.max(i.qty_m, 0))} left)`} v={`order ${i.order}`} bold />)}</Card>
        : <Empty>Nothing is running down. Set a reorder level on an item to see it here.</Empty>}
    </Screen>
  );
}
