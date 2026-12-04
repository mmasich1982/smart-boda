// rider-app/src/screens/student/StudentHome.js
// SMART BIZNA RELEASE 5.0: StudentHome. Balance, held for pre-orders, points, and the tiles to Menu, Pre-Order, My Pre-Orders, Purchases, Wallet, Loyalty and Alerts.
// The Student app is online only; the frame shows a plain offline note when there is no internet.
import React from 'react';
import { Hint, Btn, Banner } from '../business/BizUI';
import { LoadState } from '../../components/canteen/CanteenUI';
import { BalanceCard, TileGrid } from '../family/FamilyFrame';

export const STUDENT_TILES = [
  { key: 'menu', icon: '🍎', labelKey: 'student.t_menu' },
  { key: 'preorder', icon: '🛒', labelKey: 'student.t_preorder' },
  { key: 'preorders', icon: '🕒', labelKey: 'student.t_preorders' },
  { key: 'purchases', icon: '🧾', labelKey: 'student.t_purchases' },
  { key: 'wallet', icon: '💰', labelKey: 'student.t_wallet' },
  { key: 'loyalty', icon: '⭐', labelKey: 'student.t_loyalty' },
  { key: 'alerts', icon: '🔔', labelKey: 'student.t_alerts' },
];

export default function StudentHome({ res, me, cartCount, onGo, t }) {
  const tiles = STUDENT_TILES.map((x) => ({ key: x.key, icon: x.icon, label: x.key === 'preorder' && cartCount > 0 ? `${t(x.labelKey)} (${cartCount})` : t(x.labelKey) }));
  return (
    <LoadState loading={res.loading} error={res.error} t={t} onRetry={res.reload} hasData={!!me}>
      <BalanceCard card={me} t={t} showName />
      {me ? <Banner tone="soft" text={t('student.online_only')} /> : null}
      <TileGrid items={tiles} onGo={onGo} level={me && me.level} />
      <Hint>{t('student.preorder_note')}</Hint>
      <Btn label={t('common.refresh')} kind="ghost" small onPress={res.reload} style={{ marginTop: 12 }} />
    </LoadState>
  );
}
