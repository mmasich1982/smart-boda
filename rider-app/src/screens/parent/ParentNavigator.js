// rider-app/src/screens/parent/ParentNavigator.js
// SMART BIZNA RELEASE 5.0: the PARENT app (VIEW ONLY, /parent/v1). Opened by FamilyEntryScreen with { client, kind, session, signOut, onExit }.
// Screens: ParentHome, Purchases, WalletLedger, Payments, Pre-Orders, Loyalty, Alerts, Statement, My Queries, Limits (read only, "Set by the school"). Sign out.
// No screen tops up, orders or changes anything. A small state-based navigator is used so the app lives inside the one FamilyEntry route and needs no extra navigation container.
import React, { useState } from 'react';
import { useCT } from '../../hooks/useCanteenText';
import { useLoad } from '../../hooks/useCanteen';
import { asList } from '../../utils/canteenRules';
import FamilyFrame from '../family/FamilyFrame';
import ParentHome, { PARENT_TILES } from './ParentHome';
import { PurchasesScreen, WalletLedgerScreen, PaymentsScreen, PreOrdersScreen, LoyaltyScreen, StatementScreen, LimitsScreen, MyQueriesScreen, AlertsScreen, MenuScreen } from './ParentSections';

const SCREENS = { menu: MenuScreen, purchases: PurchasesScreen, ledger: WalletLedgerScreen, payments: PaymentsScreen, preorders: PreOrdersScreen, loyalty: LoyaltyScreen, statement: StatementScreen, limits: LimitsScreen, queries: MyQueriesScreen, alerts: AlertsScreen };

export default function ParentNavigator({ client, signOut }) {
  const { t } = useCT();
  const [route, setRoute] = useState('home');
  const [childId, setChildId] = useState(null);
  const res = useLoad(async () => asList(await client.get('/children')), [client]);
  const kids = res.data || [];
  const child = kids.find((c) => c.student_id === childId) || kids[0] || null;
  const tile = PARENT_TILES.find((x) => x.key === route);
  const Section = SCREENS[route];
  const needsChild = !!tile && tile.child;
  const showSection = route !== 'home' && Section && (!needsChild || child);
  const home = () => { setRoute('home'); res.reload(); };
  return (
    <FamilyFrame kind="parent" level={child ? child.level : 'SCHOOL'} title={t('parent.app_title')} sub={child ? [child.name, child.school].filter(Boolean).join(' · ') : t('family.sub')}
      section={showSection ? t(tile.labelKey) : null} onHome={home} onSignOut={signOut} t={t}>
      {showSection
        ? <Section client={client} child={child} kids={kids} t={t} />
        : <ParentHome res={res} kids={kids} child={child} onPick={setChildId} onGo={setRoute} t={t} />}
    </FamilyFrame>
  );
}
