//rider-app/src/screens/business/stock/ItemsScreen.js
// SMART BIZNA RELEASE 5.5 build 2: Items & Stock: every item with its price and quantity. Tap one to change it, receive stock, write off or count.
import React from 'react';
import { Screen, BackLink, Title, Sub, Btn, Banner, Empty } from '../BizUI';
import ItemGrid from './ItemGrid';
import store from '../../../offline/businessRepository';
import { eatDateString } from '../../../offline/businessReportUtils';
import { useBizData, useBusinessProfile } from '../../../hooks/useBusiness';
import { mayDo } from '../../../utils/saleModes';
import { starterFor } from '../../../utils/starterLists';

export default function ItemsScreen({ navigation }) {
  const { profile } = useBusinessProfile();
  const { data } = useBizData(() => store.listItems(), [profile && profile.business_id]);
  const items = data || [];
  const canEdit = mayDo(profile, 'items_prices');
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} />
      <Title>Items & Stock</Title>
      <Sub>What you sell, its price and how many are left.</Sub>
      <Banner tone="amber" text="Items and stock are kept on this phone only. Sharing them with your team's phones comes in the next update." />
      {canEdit ? <Btn label="＋ Add item" onPress={() => navigation.navigate('ItemForm', {})} /> : null}
      {canEdit && starterFor(profile).length ? <Btn label="Choose from a starter list" kind="ghost" onPress={() => navigation.navigate('StarterItems')} /> : null}
      {items.length ? <ItemGrid items={items} today={eatDateString(Date.now())} onPick={(i) => navigation.navigate('ItemForm', { itemId: i.id })} /> : <Empty>No items yet.</Empty>}
    </Screen>
  );
}
