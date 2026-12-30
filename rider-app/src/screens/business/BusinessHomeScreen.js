// rider-app/src/screens/business/BusinessHomeScreen.js
// SMART BIZNA HOME (journey C). Only Sales Today stays of the old information. What shows depends on the saved role and the Administrator's two tile
// permissions, so it is correct offline and changes by itself at the next sync.
//   Tile order (prototype v48): New Sale/Service; Business Purchases | Business Expenses; Lipa Later Customers Report | Lipa Later Suppliers Report;
//   then, for the Owner only, My Business Financial Performance as the LAST tile; then the Owner list: My Daily Trade Summary, My Business Financial
//   History and Statements.
//   Owner               : everything above, Sales Today for the whole business and Yesterday's total
// RELEASE 4.4: the Owner also has a BELL at the top right: a red number counts the notices not yet read, such as "Your statement is ready" when the Administrator has
//   fulfilled a statement request older than 3 months. Tapping it opens the notices (screens/business/NotificationsScreen.js).
//   Sales/Service Person: Sales Today (own), New Sale/Service, Lipa Later Customers Report, and Business Purchases / Business Expenses / Lipa Later Suppliers
//                         Report only when the Administrator allowed Purchases (Expenses for the Expenses tile)
import React, { useCallback } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Screen, Title, Sub, Card, Banner, Hint, Btn, Section, s, C } from './BizUI';
import { useBusinessProfile, useBizData, useMyBusinesses } from '../../hooks/useBusiness';
import store from '../../offline/businessRepository';
import { performLogout } from '../../offline/logout';   // PERSISTENT SESSION: explicit Logout is the only way back to Sign-In
import { confirmAction } from '../../utils/confirmDialog';
import { businessHomeTiles } from '../../utils/userTypeRouting';
import { periodBounds } from '../../offline/businessReportUtils';
import SignInNotice from '../../components/SignInNotice';
import BusinessGroupSection from './BusinessGroupSection';      // SMART CABZ
import BellButton from './BellButton';                          // RELEASE 4.4: the bell
import { kes } from '../../utils/businessFormat';
import CanteenHomeScreen from '../canteen/CanteenHomeScreen';   // RELEASE 5.0: a school_canteen business opens the Canteen Home
import { isCanteenBusiness } from '../../utils/canteenRules';

const ROLE = { OWNER: 'Business Owner', SALES_PERSON: 'Sales/Service Person' };
const tileGrid = { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 4 };

/** A Home tile: two to a row. */
function Tile({ icon, label, onPress }) {
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={{ width: '48.5%', backgroundColor: C.white, borderRadius: 14, borderWidth: 1, borderColor: C.line, paddingVertical: 16, paddingHorizontal: 10, alignItems: 'center', marginBottom: 10 }}>
      <Text style={{ fontSize: 22 }}>{icon}</Text>
      <Text style={{ fontSize: 13, fontWeight: '700', color: C.ink, textAlign: 'center', marginTop: 4 }}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function BusinessHomeScreen({ navigation }) {
  const { profile, loaded } = useBusinessProfile();
  const { businesses } = useMyBusinesses();
  const multi = businesses.filter((b) => b.role === 'OWNER').length > 1;        // MULTIPLE BUSINESSES: the switcher only shows for an Owner of more than one
  const tiles = businessHomeTiles(profile);
  const { data } = useBizData(async () => {
    const p = await store.getProfile();
    if (!p) return null;
    const today = await store.homeToday();
    const [a, z] = periodBounds('yesterday');
    const owner = store.isOwner(p);
    const yesterday = owner ? await store.profit(a, z) : null;
    return { today, yesterday };
  }, [profile && profile.role]);

  const go = useCallback((name, params) => navigation.navigate(name, params), [navigation]);
  const logout = useCallback(async () => {
    const yes = await confirmAction({ title: 'Logout', message: 'Are you sure you want to logout? Records waiting to sync are kept and sent later.', confirmText: 'Logout' });
    if (!yes) return;
    try { await performLogout(); } catch (e) { /* still leave */ }
  }, []);

  if (loaded && profile && profile.active !== false && isCanteenBusiness(profile)) return <CanteenHomeScreen navigation={navigation} />;      // RELEASE 5.0: school_canteen (business_type_code from /business/me)

  if (!loaded || !profile) return <Screen><Title>Smart Bizna</Title><Hint>Loading your business…</Hint></Screen>;

  if (tiles.locked) {                                  // the Administrator switched the account off: records already saved stay in the business history
    return (
      <Screen>
        <Title>Smart Bizna</Title>
        <Banner tone="red" text="This account has been switched off by the Administrator. Records you saved earlier will still be sent. Please contact your Business Owner or Smart Bizna support." />
        <Btn label="Logout" kind="dark" onPress={logout} />
      </Screen>
    );
  }

  const owner = profile.role === 'OWNER';
  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={s.hint}>Smart Bizna</Text>
        {owner ? <BellButton onPress={() => go('Notifications')} /> : null}
      </View>
      {multi && owner ? (
        <TouchableOpacity onPress={() => go('BusinessSwitcher')} accessibilityRole="button" accessibilityLabel={`${profile.business_name}. Switch business`}>
          <Title>{profile.business_name} ▾</Title>
        </TouchableOpacity>
      ) : <Title>{profile.business_name}</Title>}
      <SignInNotice />
      <Sub>{profile.business_type_name ? `${profile.business_type_name} · ` : ''}{ROLE[profile.role] || ''} · {profile.full_name}</Sub>

      <View style={[s.hero, { backgroundColor: C.asphalt }]}>
        <Text style={s.heroLabel}>{owner ? "Today's Sales/Service Total (whole business)" : "Today's Sales/Service Total (yours)"}</Text>
        <TouchableOpacity onPress={() => go('SalesHistory')} accessibilityRole="button" accessibilityLabel="Today's total. Open Sales/Service History">
          <Text style={s.heroAmt}>{kes(data ? data.today.income : 0)}</Text>
        </TouchableOpacity>
        <Text style={[s.heroSmall, { marginBottom: 12 }]}>Sales Today · tap the amount for history</Text>
        <TouchableOpacity onPress={() => go('NewSale')} accessibilityRole="button" accessibilityLabel="New Sale / Service"
          style={{ backgroundColor: C.orange, borderRadius: 14, paddingVertical: 14, alignItems: 'center', width: '100%' }}>
          <Text style={{ color: C.white, fontWeight: '700', fontSize: 15.5 }}>＋ New Sale / Service</Text>
        </TouchableOpacity>
      </View>

      {tiles.yesterdayCard && data && data.yesterday ? (
        <Card onPress={() => go('YesterdayNetProfit')}>
          <Text style={s.label}>Yesterday's Total</Text>
          <Text style={{ fontSize: 20, fontWeight: '800', color: data.yesterday.net_profit < 0 ? C.red : C.green }}>{kes(data.yesterday.net_profit)} Net Profit</Text>
          <Hint>Income {kes(data.yesterday.income)}{data.yesterday.costed ? ` · Items sold cost ${kes(data.yesterday.cogs)}` : ''} · Purchases {kes(data.yesterday.purchases)} · Expenses {kes(data.yesterday.expenses)}</Hint>
        </Card>
      ) : null}

      <View style={tileGrid}>
        {tiles.items ? <Tile icon="📦" label="Items & Stock" onPress={() => go('BusinessItems', { purpose: undefined })} /> : null}
        {tiles.receive ? <Tile icon="📥" label="Receive Stock" onPress={() => go('BusinessItems', { purpose: 'receive' })} /> : null}
        {tiles.writeoff ? <Tile icon="🗑️" label="Write-off" onPress={() => go('BusinessItems', { purpose: 'writeoff' })} /> : null}
        {tiles.suppliers ? <Tile icon="🚚" label="Suppliers" onPress={() => go('SupplierLipaReport')} /> : null}
        {tiles.reorder ? <Tile icon="📝" label="Suggested order" onPress={() => go('SuggestedOrder')} /> : null}
        {tiles.shift ? <Tile icon="🕒" label="Shift Close" onPress={() => go('ShiftClose')} /> : null}
        {tiles.reports ? <Tile icon="📊" label="Reports" onPress={() => go('Reports')} /> : null}
        {tiles.purchases ? <Tile icon="🛒" label="Business Purchases" onPress={() => go('BusinessPurchases')} /> : null}
        {tiles.expenses ? <Tile icon="🧾" label="Business Expenses" onPress={() => go('BusinessExpenses')} /> : null}
        <Tile icon="🤝" label="Lipa Later Customers Report" onPress={() => go('LipaLaterCustomers')} />
        {tiles.supplierLipa ? <Tile icon="🏦" label="Lipa Later Suppliers Report" onPress={() => go('SupplierLipaReport', { back: 'BusinessHome' })} /> : null}
        {tiles.performance ? <Tile icon="📈" label="My Business Financial Performance" onPress={() => go('BusinessFinancialPerformance')} /> : null}
      </View>

      <BusinessGroupSection go={go} />      {/* SMART CABZ: only for a business user who is in a group */}

      {/* Sales Today row, just above My Business (Owner) / the end of the page (Sales/Service Person): like Smart Boda's "Trips today" */}
      <Card>
        <View style={s.kv}>
          <Text style={s.k}>Sales Today</Text>
          <Text style={s.v}>{data ? data.today.sales : 0}</Text>
        </View>
      </Card>

      {owner ? (
        <>
          <Section>My Business</Section>
          <Card>
            {[['📊 My Daily Trade Summary', 'DailyTradeSummary'], ['📜 My Business Financial History and Statements', 'BusinessFinancialHistory'], ['👥 My Team', 'BusinessTeam'], ...(multi ? [['🏢 All my businesses', 'AllBusinesses']] : [])].map(([label, route]) => (
              <TouchableOpacity key={route} onPress={() => go(route)} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line }} accessibilityRole="button">
                <Text style={{ fontSize: 15, fontWeight: '700', color: C.ink }}>{label}</Text>
              </TouchableOpacity>
            ))}
          </Card>
        </>
      ) : null}
      <TouchableOpacity onPress={logout} style={{ paddingVertical: 14 }}><Text style={{ color: C.red, fontWeight: '700', textAlign: 'center' }}>🚪 Logout</Text></TouchableOpacity>
    </Screen>
  );
}
