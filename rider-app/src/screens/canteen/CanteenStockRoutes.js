// rider-app/src/screens/canteen/CanteenStockRoutes.js
// SMART BIZNA RELEASE 5.5 build 2 step 4: Receive Stock, Write-off and Stock Count of a canteen are the same phone screens every business uses (they work with no internet).
// They show the items of the outlet being worked.
import React from 'react';
import ItemsScreen from '../business/stock/ItemsScreen';

const open = (purpose) => function CanteenStockRoute({ navigation }) { return <ItemsScreen navigation={navigation} route={{ params: { purpose } }} />; };
export const CanteenReceiveStockScreen = open('receive');
export const CanteenWriteoffScreen = open('writeoff');
export const CanteenStockCountScreen = open('count');
