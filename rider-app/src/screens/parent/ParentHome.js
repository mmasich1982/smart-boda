// rider-app/src/screens/parent/ParentHome.js
// SMART BIZNA RELEASE 5.0: ParentHome. A children switcher (one chip per linked child), the selected child's balance, held for pre-orders, available, points and low-balance warning,
// and the tiles to every view-only screen. There is no top-up, order or change button anywhere in the Parent app: the school does those.
import React from 'react';
import { Hint, Btn } from '../business/BizUI';
import { ChoiceChips, LoadState } from '../../components/canteen/CanteenUI';
import { BalanceCard, TileGrid } from '../family/FamilyFrame';

export const PARENT_TILES = [
  { key: 'purchases', icon: '🧾', labelKey: 'parent.t_purchases', child: true },
  { key: 'ledger', icon: '📒', labelKey: 'parent.t_ledger', child: true },
  { key: 'payments', icon: '💳', labelKey: 'parent.t_payments', child: true },
  { key: 'preorders', icon: '🕒', labelKey: 'parent.t_preorders', child: true },
  { key: 'menu', icon: '🍎', labelKey: 'parent.t_menu', child: true },
  { key: 'loyalty', icon: '⭐', labelKey: 'parent.t_loyalty', child: true },
  { key: 'alerts', icon: '🔔', labelKey: 'parent.t_alerts', child: false },
  { key: 'statement', icon: '📄', labelKey: 'parent.t_statement', child: true },
  { key: 'queries', icon: '💬', labelKey: 'parent.t_queries', child: false },
  { key: 'limits', icon: '🛡️', labelKey: 'parent.t_limits', child: true },
];

export default function ParentHome({ res, kids, child, onPick, onGo, t }) {
  const tiles = PARENT_TILES.filter((x) => child || !x.child).map((x) => ({ key: x.key, icon: x.icon, label: t(x.labelKey) }));
  return (
    <LoadState loading={res.loading} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={!!res.data && !kids.length} emptyText={t('parent.no_children')}>
      {kids.length > 1 ? <ChoiceChips label={t('parent.children')} options={kids.map((c) => ({ key: c.student_id, label: c.name }))} value={child && child.student_id} onChange={onPick} /> : null}
      <BalanceCard card={child} t={t} />
      <Hint>{t('family.view_only')}</Hint>
      <TileGrid items={tiles} onGo={onGo} level={child && child.level} />
      <Btn label={t('common.refresh')} kind="ghost" small onPress={res.reload} style={{ marginTop: 12 }} />
    </LoadState>
  );
}
