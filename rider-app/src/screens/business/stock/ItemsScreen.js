// rider-app/src/screens/business/stock/ItemsScreen.js
// SMART BIZNA RELEASE 5.5 build 2 step 4d (Business Owner only): ITEMS & STOCK. A menu of cards; only what the chosen card is about is shown under the menu.
// Stock comes in through Business Purchases only. A school canteen uses its own catalogue screens for items, suggested order and suppliers' orders.
import React, { useEffect, useState } from 'react';
import { Alert, Text, View, TouchableOpacity } from 'react-native';
import { Screen, BackLink, Title, Btn, Banner, Empty, Card, Row, Embedded, s, C } from '../BizUI';
import ItemGrid from './ItemGrid';
import StockAsOf from './StockAsOf';
import StockCountPanel from './StockCountPanel';
import WriteOffPanel from './WriteOffPanel';
import SuppliersPanel from './SuppliersPanel';
import SuggestedOrderScreen from './SuggestedOrderScreen';
import ItemFormScreen from './ItemFormScreen';
import ReportsScreen from '../ReportsScreen';
import store, { BusinessRuleError } from '../../../offline/businessRepository';
import { qtyText } from '../../../offline/stockEngine';
import { eatDateString } from '../../../offline/businessReportUtils';
import { useBizData, useBusinessProfile } from '../../../hooks/useBusiness';
import { starterFor } from '../../../utils/starterLists';

const MENU = [['items', '📦', 'Items'], ['add', '➕', 'Add item'], ['count', '🔢', 'Stock count'], ['writeoff', '🗑️', 'Write-off'],
  ['reorder', '📝', 'Suggested order'], ['suppliers', '🚚', 'Suppliers'], ['reports', '📊', 'Reports']];

/** The canteen screens are loaded only for a canteen. */
function CanteenPanel({ name, navigation }) {
  const Panel = name === 'add' ? require('../../canteen/CanteenItemFormScreen').default
    : name === 'items' ? require('../../canteen/CanteenItemsScreen').default
      : name === 'reorder' ? require('../../canteen/CanteenPurchaseOrderScreen').default : require('../../canteen/CanteenCatalogueScreens').CanteenItemsHubScreen;
  return <Panel navigation={navigation} route={{ params: {} }} />;
}

export default function ItemsScreen({ navigation, route }) {
  const { profile } = useBusinessProfile();
  const { data, reload } = useBizData(() => store.listItems(), [profile && profile.business_id]);
  const { data: info, reload: reloadInfo } = useBizData(() => store.stockInfo(), [profile && profile.business_id]);
  const items = data || [];
  const canteen = !!profile && profile.business_type_code === 'school_canteen';
  const wanted = (route && route.params && route.params.menu) || 'items';
  const [menu, setMenu] = useState(wanted);
  const [round, setRound] = useState(0);                                        // a fresh Add item form after each save
  useEffect(() => { setMenu(wanted); }, [route && route.params]);               // eslint-disable-line react-hooks/exhaustive-deps
  const entries = canteen ? [...MENU, ['setup', '🗂️', 'Catalogue set-up']] : MENU;
  const refresh = async () => { await reload(); await reloadInfo(); };
  const decide = async (id, ok) => {
    try { await store.decideCount(id, ok); } catch (e) { Alert.alert('Stock count', e instanceof BusinessRuleError ? e.message : 'We could not save this. Please try again.'); }
    await refresh();
  };

  const panel = () => {
    if (menu === 'count') {
      return (
        <View>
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
          <StockCountPanel items={items} onSaved={refresh} />
        </View>
      );
    }
    if (menu === 'writeoff') return <WriteOffPanel items={items} onSaved={refresh} />;
    if (menu === 'suppliers') return <SuppliersPanel navigation={navigation} />;
    if (menu === 'reports') return <ReportsScreen navigation={navigation} />;
    if (menu === 'reorder') return canteen ? <CanteenPanel name="reorder" navigation={navigation} /> : <SuggestedOrderScreen navigation={navigation} />;
    if (menu === 'setup') return <CanteenPanel name="setup" navigation={navigation} />;
    if (menu === 'add') {
      if (canteen) return <CanteenPanel key={round} name="add" navigation={navigation} />;
      return (
        <View>
          {starterFor(profile).length ? <Btn label="Choose from a starter list" kind="ghost" onPress={() => navigation.navigate('StarterItems')} /> : null}
          <ItemFormScreen key={round} navigation={navigation} route={{ params: {} }} onDone={() => { setRound(round + 1); setMenu('items'); refresh(); }} />
        </View>
      );
    }
    if (canteen) return <CanteenPanel name="items" navigation={navigation} />;
    return items.length ? <ItemGrid items={items} today={eatDateString(Date.now())} onPick={(i) => navigation.navigate('ItemForm', { itemId: i.id })} /> : <Empty>No items yet.</Empty>;
  };

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} />
      <Title>Items & Stock</Title>
      <StockAsOf info={info} />
      {info && info.refused ? <Banner tone="red" text={`${info.refused} stock change${info.refused === 1 ? ' was' : 's were'} not accepted.`} /> : null}
      {info && info.shortages.length ? <Banner tone="red" text={`More was sold than was in stock: ${info.shortages.map((x) => `${x.name} (${x.short})`).join(', ')}. Count these items to correct them.`} /> : null}
      {info && info.pending.length && menu !== 'count' ? <Banner tone="amber" text={`${info.pending.length} stock count${info.pending.length === 1 ? '' : 's'} to approve`} onPress={() => setMenu('count')} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 10 }} accessibilityRole="tablist">
        {entries.map(([key, icon, label]) => {
          const on = menu === key;
          return (
            <View key={key} style={{ width: '25%', padding: 4 }}>
              <TouchableOpacity testID={`menu-${key}`} onPress={() => setMenu(key)} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }}
                style={{ borderRadius: 14, borderWidth: on ? 2 : 1, borderColor: on ? C.orange : C.line, backgroundColor: on ? '#fff1e3' : C.white, alignItems: 'center', justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 4, minHeight: 74 }}>
                <Text style={{ fontSize: 22 }}>{icon}</Text>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: on ? C.orangeDark : C.ink, textAlign: 'center', marginTop: 2 }}>{label}</Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </View>
      <Embedded.Provider value>
        <View key={menu}>{panel()}</View>
      </Embedded.Provider>
    </Screen>
  );
}
