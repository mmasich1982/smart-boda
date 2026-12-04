// rider-app/src/screens/family/FamilyFrame.js
// SMART BIZNA RELEASE 5.0: the shared frame of the Parent app and the Student app: Lukenya brand bar (Schools purple / University green from the child's level), the offline note,
// a Home / Sign out row, the balance card and the tile grid of the home screen. Both apps need the internet for everything, and the frame says so plainly when the phone is offline.
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Screen, Title, Card, Row, Hint, Banner, C } from '../business/BizUI';
import { BrandBar } from '../../components/canteen/CanteenUI';
import { useOnline } from '../../hooks/useCanteen';
import { brandForLevel } from '../../theme/canteenBrand';
import { kes } from '../../utils/businessFormat';

/** kind: 'parent' | 'student'. section: null on the home screen, else the section title. */
export default function FamilyFrame({ kind, level, title, sub, section, onHome, onSignOut, t, children }) {
  const online = useOnline();
  const b = brandForLevel(level);
  return (
    <Screen>
      <BrandBar level={level} title={title} sub={sub} />
      {online ? null : <Banner tone="amber" text={kind === 'student' ? t('fam.offline_student') : t('fam.offline_parent')} />}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        {section
          ? <TouchableOpacity onPress={onHome} accessibilityRole="button"><Text style={{ color: b.primary, fontWeight: '800', fontSize: 14 }}>{`← ${t('common.home')}`}</Text></TouchableOpacity>
          : <View />}
        <TouchableOpacity onPress={onSignOut} accessibilityRole="button" accessibilityLabel={t('fam.signout')}>
          <Text style={{ color: C.soft, fontWeight: '700', fontSize: 14, textDecorationLine: 'underline' }}>{t('fam.signout')}</Text>
        </TouchableOpacity>
      </View>
      {section ? <Title>{section}</Title> : null}
      {children}
    </Screen>
  );
}

/** Balance, held for pre-orders, available, points, and the low-balance warning (the child card of /parent/v1/children or /student/v1/me). */
export function BalanceCard({ card, t, showName = true }) {
  if (!card) return null;
  const b = brandForLevel(card.level);
  return (
    <View>
      <Card style={{ borderColor: b.primary, borderWidth: 2 }}>
        {showName ? <Text style={{ fontSize: 17, fontWeight: '800', color: b.primary }}>{card.name}</Text> : null}
        <Hint>{[card.class, card.school].filter(Boolean).join(' · ')}</Hint>
        <View style={{ height: 8 }} />
        <Row k={t('wallet.balance')} v={kes(card.balance)} bold color={b.good} />
        <Row k={t('wallet.held')} v={kes(card.held)} />
        <Row k={t('fam.available')} v={kes(card.available != null ? card.available : Number(card.balance || 0) - Number(card.held || 0))} bold />
        <Row k={t('wallet.points')} v={String(card.points != null ? card.points : 0)} />
      </Card>
      {card.low_balance ? <Banner tone="amber" text={t('fam.low_balance')} /> : null}
    </View>
  );
}

/** The home tiles. items: [{key, icon, label}]. */
export function TileGrid({ items, onGo, level }) {
  const b = brandForLevel(level);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 }}>
      {items.map((i) => (
        <View key={i.key} style={{ width: '50%', padding: 5 }}>
          <TouchableOpacity onPress={() => onGo(i.key)} accessibilityRole="button" accessibilityLabel={i.label}
            style={{ backgroundColor: C.white, borderRadius: 14, borderWidth: 1, borderColor: C.line, borderTopWidth: 4, borderTopColor: b.primary, paddingVertical: 16, paddingHorizontal: 8, alignItems: 'center', minHeight: 92, justifyContent: 'center' }}>
            <Text style={{ fontSize: 26 }}>{i.icon}</Text>
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: C.ink, textAlign: 'center', marginTop: 4 }}>{i.label}</Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}
