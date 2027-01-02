// rider-app/src/screens/canteen/CanteenHomeScreen.js
// SMART BIZNA RELEASE 5.0 (School Canteen / Tuck Shop) HOME. BusinessHomeScreen shows this for a business whose type is 'school_canteen'.
// Tiles (saved on the phone, so right offline): Sell, Pre-Orders, Students, Wallet Top-up, Items & Stock (Owner), Business Purchases and Expenses (by role),
// Shift Close (everyone), Queries, Outlet switcher. Items & Stock is never shown to a Sales/Service Person.
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Screen, Hint, Sub, Btn, Banner, C, s } from '../business/BizUI';
import BellButton from '../business/BellButton';
import SignInNotice from '../../components/SignInNotice';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT } from '../../hooks/useCanteenText';
import { useMyBusinesses } from '../../hooks/useBusiness';
import { BrandBar, OfflineNote, LoadState } from '../../components/canteen/CanteenUI';
import { brandForLevel } from '../../theme/canteenBrand';
import { canteenTiles, isOwner } from '../../utils/canteenRules';
import { offlineSalesFor } from '../../offline/canteenRepository';
import { performLogout } from '../../offline/logout';
import { confirmAction } from '../../utils/confirmDialog';
import { useCanteenStock } from '../../hooks/useCanteenStock';
import { stockNotices } from '../../offline/stockEngine';
import { eatDateString } from '../../offline/businessReportUtils';

function Tile({ icon, label, onPress, accent }) {
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={{ width: '48.5%', backgroundColor: C.white, borderRadius: 14, borderWidth: 1, borderColor: C.line, borderTopWidth: 3, borderTopColor: accent, paddingVertical: 16, paddingHorizontal: 10, alignItems: 'center', marginBottom: 10 }}>
      <Text style={{ fontSize: 24 }}>{icon}</Text>
      <Text style={{ fontSize: 13, fontWeight: '700', color: C.ink, textAlign: 'center', marginTop: 4 }}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function CanteenHomeScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const { businesses } = useMyBusinesses();
  const waiting = useLoad(async () => (c.businessId ? (await offlineSalesFor(c.businessId)).filter((r) => r.status !== 'sent').length : 0), [c.businessId]);
  const go = (name, params) => navigation.navigate(name, params);
  const brand = brandForLevel(c.outlet && c.outlet.level);
  const owner = isOwner(c.profile);
  const multi = businesses.length > 1;
  const tiles = canteenTiles(c.profile, c.perm);
  // reorder and expiry notices are worked out here, from the stock on this phone
  const stock = useCanteenStock(c);
  const notes = owner ? stockNotices(stock.items.filter((i) => c.outlet && i.outlet_id === c.outlet.id), eatDateString(Date.now())) : null;
  const names = (list) => `${list.slice(0, 6).join(', ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}`;
  const asked = (stock.info && stock.info.pending) || [];
  const waitingCounts = asked.filter((m) => m.type === 'COUNT_REQUEST').length;
  const waitingOffs = asked.filter((m) => m.type === 'WRITEOFF_REQUEST').length;
  const short = (stock.info && stock.info.shortages.length) || 0;
  const logout = async () => {
    const yes = await confirmAction({ title: t('home.logout'), message: t('home.logout_q'), confirmText: t('home.logout') });
    if (!yes) return;
    try { await performLogout(); } catch { /* still leave */ }
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={s.hint}>Smart Bizna</Text>
        {owner ? <BellButton onPress={() => go('Notifications')} /> : null}
      </View>
      <BrandBar level={c.outlet && c.outlet.level} title={(c.profile && c.profile.business_name) || t('home.title')} sub={`${c.outlet ? c.outlet.name : t('home.no_outlet')} · ${c.profile ? c.profile.full_name : ''}`} />
      <SignInNotice />
      <OfflineNote online={c.online} t={t} />
      {c.fromCache && c.online ? <Banner tone="amber" text={t('home.cached')} /> : null}
      {waiting.data ? <Banner tone="amber" text={`${waiting.data} ${t('sale.waiting')}`} onPress={() => go('CanteenReceipt', { list: true })} /> : null}
      {owner && waitingCounts ? <Banner tone="amber" text={`${waitingCounts} stock count${waitingCounts === 1 ? '' : 's'} to approve`} onPress={() => go('BusinessItems', { menu: 'count' })} /> : null}
      {owner && waitingOffs ? <Banner tone="amber" text={`${waitingOffs} write-off${waitingOffs === 1 ? '' : 's'} to approve`} onPress={() => go('BusinessItems', { menu: 'writeoff' })} /> : null}
      {owner && short ? <Banner tone="red" text={`${short} item${short === 1 ? ' was' : 's were'} sold beyond the stock. Count to correct.`} onPress={() => go('BusinessItems', { menu: 'count' })} /> : null}
      {notes && notes.low.length ? <Banner tone="amber" text={`Running low: ${names(notes.low)}`} /> : null}
      {notes && notes.expired.length ? <Banner tone="red" text={`Expired: ${names(notes.expired)}`} /> : null}
      {notes && notes.expiring.length ? <Banner tone="amber" text={`Expiring within 14 days: ${names(notes.expiring)}`} /> : null}
      <LoadState loading={c.loading} error={c.error} t={t} onRetry={c.reload} hasData={!!c.boot}>
        <Sub>{t('home.students_count')}: {c.boot ? c.boot.students_count : 0}</Sub>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          {tiles.map((x) => <Tile key={x.key} icon={x.icon} label={t(x.labelKey)} accent={brand.primary} onPress={() => go(x.route)} />)}
        </View>
      </LoadState>
      {owner ? (
        <View>
          <Btn label={t('home.daily_summary')} kind="ghost" onPress={() => go('DailyTradeSummary')} />
          {multi ? <Btn label={t('home.switch_business')} kind="ghost" onPress={() => go('BusinessSwitcher')} /> : null}
        </View>
      ) : null}
      <TouchableOpacity onPress={logout} style={{ paddingVertical: 14 }}><Text style={{ color: C.red, fontWeight: '700', textAlign: 'center' }}>🚪 {t('home.logout')}</Text></TouchableOpacity>
    </Screen>
  );
}
