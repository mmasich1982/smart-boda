// rider-app/src/screens/business/stock/ItemsScreen.js
// SMART BIZNA RELEASE 5.5 build 2 step 4d: ITEMS & STOCK. A menu of cards; only what the chosen card is about is shown under the menu. The Owner has every card; a Sales/Service Person only those switched on for them.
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
import { qtyText, WRITEOFF_REASONS } from '../../../offline/stockEngine';
import { eatDateString } from '../../../offline/businessReportUtils';
import { useBizData, useBusinessProfile } from '../../../hooks/useBusiness';
import { starterFor } from '../../../utils/starterLists';
import { hasAccess } from '../../../utils/saleModes';

const MENU = [['items', '📦', 'Items'], ['add', '➕', 'Add item'], ['count', '🔢', 'Stock count'], ['writeoff', '🗑️', 'Write-off'],
  ['reorder', '📝', 'Suggested order'], ['suppliers', '🚚', 'Suppliers'], ['reports', '📊', 'Reports']];
// the switch behind each card for a Sales/Service Person; a card not named here (Reports, Catalogue set-up) is the Owner's alone
const STAFF_CARD = { items: 'items', add: 'add_item', count: 'stock_count', writeoff: 'write_off', reorder: 'suggested_order', suppliers: 'suppliers' };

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
  const owner = !!profile && profile.role === 'OWNER';
  const entries = (canteen ? [...MENU, ['setup', '🗂️', 'Catalogue set-up']] : MENU).filter(([key]) => owner || (!!STAFF_CARD[key] && hasAccess(profile, STAFF_CARD[key])));
  const shown = entries.some(([key]) => key === menu) ? menu : entries.length ? entries[0][0] : null;
  const mine = owner || !profile ? [] : items.filter((i) => i.created_by === profile.business_user_id);
  const refresh = async () => { await reload(); await reloadInfo(); };
  const counts = ((info && info.pending) || []).filter((m) => m.type === 'COUNT_REQUEST');
  const offs = ((info && info.pending) || []).filter((m) => m.type === 'WRITEOFF_REQUEST');
  const decide = async (id, ok) => {
    try { await store.decideCount(id, ok); } catch (e) { Alert.alert('Approval', e instanceof BusinessRuleError ? e.message : 'We could not save this. Please try again.'); }
    await refresh();
  };

  const panel = () => {
    if (!shown) return <Empty>Nothing here has been switched on for you yet. Ask the Business Owner.</Empty>;
    if (shown === 'count') {
      return (
        <View>
          {counts.length ? (
            <Card>
              <Text style={s.label}>Stock counts to approve</Text>
              {counts.map((m) => (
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
          <StockCountPanel items={items} onSaved={refresh} approval={!owner} />
        </View>
      );
    }
    if (shown === 'writeoff') return (
        <View>
          {offs.length ? (
            <Card>
              <Text style={s.label}>Write-offs to approve</Text>
              {offs.map((m) => (
                <View key={m.id} style={{ marginBottom: 8 }}>
                  <Row k={`${m.name}${m.by ? ` · ${m.by.name}` : ''}`} v={`${qtyText(m.counted_m)} ${(WRITEOFF_REASONS.find((r) => r.key === m.reason) || { label: '' }).label.toLowerCase()}`} />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Btn label={`Approve write-off of ${m.name}`} small onPress={() => decide(m.id, true)} />
                    <Btn label={`Refuse write-off of ${m.name}`} small kind="ghost" onPress={() => decide(m.id, false)} />
                  </View>
                </View>
              ))}
            </Card>
          ) : null}
          <WriteOffPanel items={items} onSaved={refresh} approval={!owner} />
        </View>
      );
    if (shown === 'suppliers') return <SuppliersPanel navigation={navigation} />;
    if (shown === 'reports') return <ReportsScreen navigation={navigation} />;
    if (shown === 'reorder') return canteen && owner ? <CanteenPanel name="reorder" navigation={navigation} /> : <SuggestedOrderScreen navigation={navigation} />;
    if (shown === 'setup') return <CanteenPanel name="setup" navigation={navigation} />;
    if (shown === 'add') {
      if (canteen) {
        if (owner) return <CanteenPanel key={round} name="add" navigation={navigation} />;
        const Mine = require('../../canteen/CanteenMyItems').default;
        return <Mine key={round} navigation={navigation} me={profile.business_user_id} />;
      }
      return (
        <View>
          {starterFor(profile).length ? <Btn label="Choose from a starter list" kind="ghost" onPress={() => navigation.navigate('StarterItems')} /> : null}
          <ItemFormScreen key={round} navigation={navigation} route={{ params: {} }} onDone={() => { setRound(round + 1); setMenu(hasAccess(profile, 'items') ? 'items' : 'add'); refresh(); }} />
          {mine.length ? (
            <View>
              <Text style={s.label}>Items you added (tap to edit)</Text>
              <ItemGrid items={mine} today={eatDateString(Date.now())} onPick={(i) => navigation.navigate('ItemForm', { itemId: i.id })} />
            </View>
          ) : null}
        </View>
      );
    }
    if (canteen && owner) return <CanteenPanel name="items" navigation={navigation} />;
    return items.length ? <ItemGrid items={items} today={eatDateString(Date.now())} onPick={(i) => navigation.navigate('ItemForm', { itemId: i.id })} /> : <Empty>No items yet.</Empty>;
  };

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} />
      <Title>Items & Stock</Title>
      <StockAsOf info={info} />
      {info && info.refused ? <Banner tone="red" text={`${info.refused} stock change${info.refused === 1 ? ' was' : 's were'} not accepted.`} /> : null}
      {info && info.shortages.length ? <Banner tone="red" text={`More was sold than was in stock: ${info.shortages.map((x) => `${x.name} (${x.short})`).join(', ')}. Count these items to correct them.`} /> : null}
      {counts.length && shown !== 'count' ? <Banner tone="amber" text={`${counts.length} stock count${counts.length === 1 ? '' : 's'} to approve`} onPress={() => setMenu('count')} /> : null}
      {offs.length && shown !== 'writeoff' ? <Banner tone="amber" text={`${offs.length} write-off${offs.length === 1 ? '' : 's'} to approve`} onPress={() => setMenu('writeoff')} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 10 }} accessibilityRole="tablist">
        {entries.map(([key, icon, label]) => {
          const on = shown === key;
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
        <View key={shown}>{panel()}</View>
      </Embedded.Provider>
    </Screen>
  );
}
