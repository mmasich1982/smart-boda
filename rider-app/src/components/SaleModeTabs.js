//rider-app/src/components/SaleModeTabs.js
// SMART BIZNA RELEASE 5.5 build 2: the "Stock / Items" and "Calculator" tabs, and which one is open. Nothing is drawn for a business with only one mode.
import React, { useState } from 'react';
import { Tabs } from '../screens/business/BizUI';
import { saleTabs, firstTab } from '../utils/saleModes';

export default function useSaleModeTabs(profile, hasItems = false) {
  const tabs = saleTabs(profile);
  const [chosen, setChosen] = useState(null);
  const tab = tabs.some((x) => x.key === chosen) ? chosen : firstTab(profile, hasItems);
  const bar = tabs.length > 1 ? <Tabs tabs={tabs} value={tab} onChange={setChosen} /> : null;
  return { tab, bar };
}
