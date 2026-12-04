// rider-app/src/screens/student/StudentSections.js
// SMART BIZNA RELEASE 5.0: the Student app list screens: Purchases (/student/v1/purchases), Wallet (/student/v1/wallet), Loyalty (/student/v1/loyalty), Alerts (/student/v1/alerts).
// They reuse the panels of src/screens/family; the Student API has no "mark read" call, so alerts are only listed.
import React from 'react';
import { WalletPanel, LoyaltyPanel, AlertsPanel } from '../family/FamilyPanels';
import { PurchasesPanel } from '../family/ParentPanels';

export const StudentPurchasesScreen = ({ client, t }) => <PurchasesPanel client={client} child={null} path="/purchases" canQuery={false} t={t} />;
export const StudentWalletScreen = ({ client, t }) => <WalletPanel client={client} path="/wallet" t={t} />;
export const StudentLoyaltyScreen = ({ client, t }) => <LoyaltyPanel client={client} path="/loyalty" t={t} />;
export const StudentAlertsScreen = ({ client, t }) => <AlertsPanel client={client} t={t} />;

export default { StudentPurchasesScreen, StudentWalletScreen, StudentLoyaltyScreen, StudentAlertsScreen };
