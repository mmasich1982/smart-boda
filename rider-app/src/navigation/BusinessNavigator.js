// rider-app/src/navigation/BusinessNavigator.js
// SMART BIZNA navigator: every Smart Bizna screen. Each screen is wrapped by a GUARD so that an Owner-only, Purchases or Expenses screen can never be
// opened by tile, link or a saved route without permission: the person is sent back to Home (rules in utils/userTypeRouting.js; the server also
// answers 403). The guard reads the saved profile, so it also works offline and closes a screen when a permission is switched off at the next sync.
import React, { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useBusinessProfile, useBusinessSession } from '../hooks/useBusiness';
import { guardBusinessRoute } from '../utils/userTypeRouting';
import SuggestedOrderScreen from '../screens/business/stock/SuggestedOrderScreen';
import ShiftCloseScreen from '../screens/business/stock/ShiftCloseScreen';
import SuppliersPanel from '../screens/business/stock/SuppliersPanel';
import ReportsScreen from '../screens/business/ReportsScreen';
import ItemsScreen from '../screens/business/stock/ItemsScreen';
import ItemFormScreen from '../screens/business/stock/ItemFormScreen';
import StarterItemsScreen from '../screens/business/stock/StarterItemsScreen';
import { closeAllBusinessDays, startMidnightCloser } from '../offline/businessDayClose';

import BusinessHomeScreen from '../screens/business/BusinessHomeScreen';
import NewSaleScreen from '../screens/business/NewSaleScreen';
import RecordHistoryScreen from '../screens/business/RecordHistoryScreen';
import { LipaLaterCustomersScreen, RecordLipaPaymentScreen, LipaLaterAgeingScreen } from '../screens/business/LipaLaterScreens';
import { BusinessPurchasesScreen, BusinessExpensesScreen, RecordPurchaseScreen, RecordExpenseScreen } from '../screens/business/PurchaseExpenseScreens';
import { SupplierLipaDetailsScreen, SupplierLipaReportScreen, RecordSupplierPaymentScreen, SupplierLipaAgeingScreen } from '../screens/business/SupplierLipaScreens';
import { CorrectRecordScreen, VoidRecordScreen } from '../screens/business/CorrectVoidScreens';
import { YesterdayNetProfitScreen, DailyTradeSummaryScreen, BusinessFinancialPerformanceScreen, BusinessFinancialHistoryScreen, BusinessTransactionsScreen } from '../screens/business/OwnerReportsScreens';
import { StatementSetupScreen, StatementPreviewScreen, StatementListScreen } from '../screens/business/StatementScreens';
import { BusinessSwitcherScreen, AllBusinessesScreen } from '../screens/business/BusinessSwitcherScreens';
import TeamScreen from '../screens/business/TeamScreen';      // RELEASE 5.5 build 2
import NotificationsScreen from '../screens/business/NotificationsScreen';      // RELEASE 4.4: the bell
import canteenScreens from './canteenScreens';      // RELEASE 5.0: School Canteen / Tuck Shop screens (guarded inside)
import chamaScreens from './chamaScreens';      // SMART CABZ: group screens for a business user who is in a group

const Stack = createNativeStackNavigator();

function guarded(Component, routeName) {
  function Guarded(props) {
    const { profile, loaded } = useBusinessProfile();
    const target = loaded ? guardBusinessRoute(routeName, profile) : routeName;
    const denied = loaded && target !== routeName;
    useEffect(() => { if (denied) props.navigation.navigate(target); }, [denied, target]);   // eslint-disable-line
    if (!loaded || denied) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator /></View>;
    return <Component {...props} />;
  }
  Guarded.displayName = `Guarded(${routeName})`;
  return Guarded;
}

// name -> component. Names are the ones used in utils/userTypeRouting.js (OWNER_ROUTES / PURCHASE_ROUTES / EXPENSE_ROUTES).
export const BUSINESS_ROUTES = {
  BusinessHome: BusinessHomeScreen, NewSale: NewSaleScreen, SalesHistory: RecordHistoryScreen,
  LipaLaterCustomers: LipaLaterCustomersScreen, RecordLipaPayment: RecordLipaPaymentScreen, LipaLaterAgeing: LipaLaterAgeingScreen,
  BusinessPurchases: BusinessPurchasesScreen, RecordPurchase: RecordPurchaseScreen, PurchaseHistory: RecordHistoryScreen,
  SupplierLipaDetails: SupplierLipaDetailsScreen, SupplierLipaReport: SupplierLipaReportScreen, RecordSupplierPayment: RecordSupplierPaymentScreen, SupplierLipaAgeing: SupplierLipaAgeingScreen,
  BusinessExpenses: BusinessExpensesScreen, RecordExpense: RecordExpenseScreen, ExpenseHistory: RecordHistoryScreen,
  CorrectRecord: CorrectRecordScreen, VoidRecord: VoidRecordScreen,
  DailyTradeSummary: DailyTradeSummaryScreen, YesterdayNetProfit: YesterdayNetProfitScreen, BusinessFinancialPerformance: BusinessFinancialPerformanceScreen, BusinessFinancialHistory: BusinessFinancialHistoryScreen,
  BusinessTransactions: BusinessTransactionsScreen,
  StatementSetup: StatementSetupScreen, StatementPreview: StatementPreviewScreen, StatementList: StatementListScreen, Notifications: NotificationsScreen,
  BusinessTeam: TeamScreen,
  SuggestedOrder: SuggestedOrderScreen, ShiftClose: ShiftCloseScreen, Reports: ReportsScreen, Suppliers: SuppliersPanel,
  BusinessItems: ItemsScreen, ItemForm: ItemFormScreen, StarterItems: StarterItemsScreen,       // RELEASE 5.5 build 2
  BusinessSwitcher: BusinessSwitcherScreen, AllBusinesses: AllBusinessesScreen,          // MULTIPLE BUSINESSES (All my businesses: Owner only, guarded)
};

// built once (a new component type on every render would remount the screens)
const GUARDED = Object.fromEntries(Object.entries(BUSINESS_ROUTES).map(([name, Component]) => [name, guarded(Component, name)]));

export default function BusinessNavigator() {
  // MULTIPLE BUSINESSES + DATA ISOLATION: the whole navigator is rebuilt whenever the open business changes, so no screen, list, search box or total
  // from one business can still be on screen (or loading into it) after a switch. The key changes on every switch, even back to the same business.
  const session = useBusinessSession();
  // THE END-OF-DAY CLOSE: now (the app has just opened, or a day has passed since) and again at every midnight East Africa Time while the app stays open.
  useEffect(() => {
    const run = () => closeAllBusinessDays(require('../offline/businessRepository'));
    run().catch(() => {});
    return startMidnightCloser(run);
  }, []);
  return (
    <Stack.Navigator key={`${session.id || 'none'}:${session.epoch}`} initialRouteName={session.route || 'BusinessHome'} screenOptions={{ headerShown: false, animation: 'fade' }}>
      {Object.keys(BUSINESS_ROUTES).map((name) => <Stack.Screen key={name} name={name} component={GUARDED[name]} />)}
      {canteenScreens(Stack)}
      {chamaScreens(Stack)}
    </Stack.Navigator>
  );
}
