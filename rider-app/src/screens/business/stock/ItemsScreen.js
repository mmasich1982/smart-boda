// rider-app/src/screens/business/stock/ItemsScreen.js
// SMART BIZNA RELEASE 5.5 build 2: Items & Stock: every item with its price and quantity. Tap one to change it, receive stock, write off or count.
import React from 'react';
import { Alert, Text, View } from 'react-native';
import { Screen, BackLink, Title, Sub, Btn, Banner, Empty, Card, Row, s } from '../BizUI';
import ItemGrid from './ItemGrid';
import StockAsOf from './StockAsOf';
import store, { BusinessRuleError } from '../../../offline/businessRepository';
import { qtyText } from '../../../offline/stockEngine';
import { eatDateString } from '../../../offline/businessReportUtils';
import { useBizData, useBusinessProfile } from '../../../hooks/useBusiness';
import { mayDo } from '../../../utils/saleModes';
import { starterFor } from '../../../utils/starterLists';

export default function ItemsScreen({ navigation, route }) {
  const { profile } = useBusinessProfile();
  const { data, reload } = useBizData(() => store.listItems(), [profile && profile.business_id]);
  const { data: info, reload: reloadInfo } = useBizData(() => store.stockInfo(), [profile && profile.business_id]);
  const items = data || [];
  const canteen = !!profile && profile.business_type_code === 'school_canteen';
  const canEdit = mayDo(profile, 'items_prices') && !canteen;          // a canteen adds and prices items in its own catalogue screens
  const purpose = route && route.params ? route.params.purpose : undefined;
  const decide = async (id, ok) => {
    try { await store.decideCount(id, ok); } catch (e) { Alert.alert('Stock count', e instanceof BusinessRuleError ? e.message : 'We could not save this. Please try again.'); }
    await reload(); await reloadInfo();
  };
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} />
      <Title>{purpose === 'receive' ? 'Receive Stock' : purpose === 'writeoff' ? 'Write-off' : purpose === 'count' ? 'Stock Count' : 'Items & Stock'}</Title>
      <Sub>{purpose ? 'Tap the item.' : 'What you sell, its price and how many are left.'}</Sub>
      <StockAsOf info={info} />
      {info && info.refused ? <Banner tone="red" text={`${info.refused} stock change${info.refused === 1 ? ' was' : 's were'} not accepted because you no longer have that permission.`} /> : null}
      {info && info.shortages.length ? <Banner tone="red" text={`More was sold than was in stock: ${info.shortages.map((x) => `${x.name} (${x.short})`).join(', ')}. Count these items to correct them.`} /> : null}
      {info && info.pending.length ? (
        <Card>
          <Text style={s.label}>Stock counts to approve</Text>
          {info.pending.map((m) => (
            <View key={m.id} style={{ marginBottom: 8 }}>
              <Row k={`${m.name}${m.by ? ` · ${m.by.name}` : ''}`} v={`counted ${qtyText(m.counted_m)}`} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn label={`Approve ${m.name}`} small onPress={() => decide(m.id, true)} />
                <Btn label={`Refuse ${m.name}`} small kind="ghost" onPress={() => decide(m.id, false)} />
              </View>
            </View>
          ))}
        </Card>
      ) : null}
      {canEdit && !purpose ? <Btn label="＋ Add item" onPress={() => navigation.navigate('ItemForm', {})} /> : null}
      {canEdit && !purpose && starterFor(profile).length ? <Btn label="Choose from a starter list" kind="ghost" onPress={() => navigation.navigate('StarterItems')} /> : null}
      {items.length ? <ItemGrid items={purpose ? items.filter((i) => i.kind !== 'SERVICE') : items} today={eatDateString(Date.now())} onPick={(i) => navigation.navigate('ItemForm', { itemId: i.id })} /> : <Empty>No items yet.</Empty>}
    </Screen>
  );
}
