// rider-app/src/screens/parent/ParentSections.js
// SMART BIZNA RELEASE 5.0: the Parent app screens for one child (Purchases, WalletLedger, Payments, Pre-Orders, Loyalty, Statement, Limits) and for the parent (Alerts, My Queries).
// Each is a thin screen around a panel from src/screens/family. All are VIEW ONLY.
import React from 'react';
import { View } from 'react-native';
import { Hint } from '../business/BizUI';
import { WalletPanel, PaymentsPanel, PreordersPanel, LoyaltyPanel, AlertsPanel } from '../family/FamilyPanels';
import { PurchasesPanel, LimitsPanel, StatementPanel, ParentQueries } from '../family/ParentPanels';
import MenuView from '../family/MenuView';

const base = (child) => `/children/${child.student_id}`;

export const PurchasesScreen = ({ client, child, t }) => <PurchasesPanel client={client} child={child} t={t} />;
export const WalletLedgerScreen = ({ client, child, t }) => <WalletPanel client={client} path={`${base(child)}/wallet`} t={t} />;
export const PaymentsScreen = ({ client, child, t }) => <PaymentsPanel client={client} path={`${base(child)}/payments`} t={t} />;
export const PreOrdersScreen = ({ client, child, t }) => <PreordersPanel client={client} path={`${base(child)}/preorders`} t={t} />;
export const MenuScreen = ({ client, child, t }) => <MenuView client={client} path={`${base(child)}/menu`} t={t} />;
export const LoyaltyScreen = ({ client, child, t }) => <LoyaltyPanel client={client} path={`${base(child)}/loyalty`} t={t} />;
export const StatementScreen = ({ client, child, t }) => <StatementPanel client={client} child={child} t={t} />;
export const LimitsScreen = ({ child, t }) => <LimitsPanel child={child} t={t} />;
export const MyQueriesScreen = ({ client, kids, t }) => <View><Hint>{t('fam.queries_hint')}</Hint><ParentQueries client={client} t={t} kids={kids} /></View>;
export const AlertsScreen = ({ client, t }) => <AlertsPanel client={client} t={t} onRead={(a) => client.post(`/alerts/${a.id}/read`, {})} />;

export default { PurchasesScreen, WalletLedgerScreen, PaymentsScreen, PreOrdersScreen, LoyaltyScreen, StatementScreen, LimitsScreen, MyQueriesScreen, AlertsScreen };
