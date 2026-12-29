// rider-app/src/navigation/canteenScreens.js
// SMART BIZNA RELEASE 5.0 (School Canteen): the staff canteen screens as a list BusinessNavigator includes (same pattern as chamaScreens.js).
// Usage inside the business navigator:   {canteenScreens(Stack)}
// Each screen is wrapped by a GUARD (rules in utils/canteenRules.js guardCanteenRoute): Items, Units, Categories, Price List, Suppliers and the Suggested Purchase Order are
// Owner only; the other screens need the person's canteen permission. A refused screen sends the person back to the Smart Bizna Home. The server answers 403 as well.
import React, { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { useBusinessProfile } from '../hooks/useBusiness';
import { useCanteen } from '../hooks/useCanteen';
import { guardCanteenRoute } from '../utils/canteenRules';

import NewSaleScreen from '../screens/business/NewSaleScreen';      // RELEASE 5.5 build 2: one entry point for a sale
import CanteenSaleMoreScreen from '../screens/canteen/CanteenSaleMoreScreen';
import CanteenReceiptScreen from '../screens/canteen/CanteenReceiptScreen';
import CanteenTopupScreen from '../screens/canteen/CanteenTopupScreen';
import CanteenStudentsScreen from '../screens/canteen/CanteenStudentsScreen';
import CanteenStudentFormScreen from '../screens/canteen/CanteenStudentFormScreen';
import CanteenPreordersScreen from '../screens/canteen/CanteenPreordersScreen';
import CanteenPreorderNewScreen from '../screens/canteen/CanteenPreorderNewScreen';
import { CanteenReceiveStockScreen, CanteenWriteoffScreen } from '../screens/canteen/CanteenStockScreens';
import CanteenStockCountScreen from '../screens/canteen/CanteenStockCountScreen';
import { CanteenItemsHubScreen, CanteenUnitsScreen, CanteenCategoriesScreen, CanteenSuppliersScreen } from '../screens/canteen/CanteenCatalogueScreens';
import CanteenItemsScreen from '../screens/canteen/CanteenItemsScreen';
import CanteenItemFormScreen from '../screens/canteen/CanteenItemFormScreen';
import CanteenPriceListScreen from '../screens/canteen/CanteenPriceListScreen';
import CanteenPurchaseOrderScreen from '../screens/canteen/CanteenPurchaseOrderScreen';
import CanteenShiftCloseScreen from '../screens/canteen/CanteenShiftCloseScreen';
import { CanteenReportsScreen, CanteenReportViewScreen } from '../screens/canteen/CanteenReportsScreens';
import CanteenQueriesScreen from '../screens/canteen/CanteenQueriesScreen';
import CanteenOutletScreen from '../screens/canteen/CanteenOutletScreen';
import CanteenSalesTodayScreen from '../screens/canteen/CanteenSalesTodayScreen';
import CanteenHomeScreen from '../screens/canteen/CanteenHomeScreen';
import CanteenApprovalsScreen from '../screens/canteen/CanteenApprovalsScreen';
import CanteenTeamPermsScreen from '../screens/canteen/CanteenTeamPermsScreen';

export const CANTEEN_ROUTES = {
  CanteenSale: NewSaleScreen, CanteenSaleMore: CanteenSaleMoreScreen, CanteenReceipt: CanteenReceiptScreen, CanteenTopup: CanteenTopupScreen,
  CanteenStudents: CanteenStudentsScreen, CanteenStudentForm: CanteenStudentFormScreen, CanteenPreorders: CanteenPreordersScreen, CanteenPreorderNew: CanteenPreorderNewScreen,
  CanteenReceiveStock: CanteenReceiveStockScreen, CanteenWriteoff: CanteenWriteoffScreen, CanteenStockCount: CanteenStockCountScreen,
  CanteenItemsHub: CanteenItemsHubScreen, CanteenUnits: CanteenUnitsScreen, CanteenCategories: CanteenCategoriesScreen, CanteenItems: CanteenItemsScreen, CanteenItemForm: CanteenItemFormScreen,
  CanteenPriceList: CanteenPriceListScreen, CanteenSuppliers: CanteenSuppliersScreen, CanteenSuggestedPO: CanteenPurchaseOrderScreen,
  CanteenShiftClose: CanteenShiftCloseScreen, CanteenReports: CanteenReportsScreen, CanteenReportView: CanteenReportViewScreen, CanteenQueries: CanteenQueriesScreen, CanteenOutlet: CanteenOutletScreen,
  CanteenSalesToday: CanteenSalesTodayScreen, CanteenHome: CanteenHomeScreen, CanteenApprovals: CanteenApprovalsScreen, CanteenTeamPerms: CanteenTeamPermsScreen,
};

function guarded(Component, routeName) {
  function Guarded(props) {
    const { profile, loaded } = useBusinessProfile();
    const { perm } = useCanteen();
    const target = loaded ? guardCanteenRoute(routeName, profile, perm) : routeName;
    const denied = loaded && target !== routeName;
    useEffect(() => { if (denied) props.navigation.navigate(target); }, [denied, target]);   // eslint-disable-line react-hooks/exhaustive-deps
    if (!loaded || denied) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator /></View>;
    return <Component {...props} />;
  }
  Guarded.displayName = `GuardedCanteen(${routeName})`;
  return Guarded;
}

// built once (a new component type on every render would remount the screens)
const GUARDED = Object.fromEntries(Object.entries(CANTEEN_ROUTES).map(([name, Component]) => [name, guarded(Component, name)]));

export default function canteenScreens(Stack) {
  return <>{Object.keys(GUARDED).map((name) => <Stack.Screen key={name} name={name} component={GUARDED[name]} />)}</>;
}
