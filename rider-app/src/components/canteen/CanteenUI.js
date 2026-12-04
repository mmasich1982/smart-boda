// rider-app/src/components/canteen/CanteenUI.js
// SMART BIZNA RELEASE 5.0: small shared pieces of every canteen screen. Staff screens use the Smart Bizna palette (BizUI.C); the brand preset (Lukenya Schools purple /
// University green) is used for the header bar and accents. Loading, empty and error states are done here once so every screen looks and reads the same.
import React from 'react';
import { View, Text, Image, TouchableOpacity, ActivityIndicator } from 'react-native';
import { C, Btn, Banner, Hint, Empty, Card, Row, Field, s } from '../../screens/business/BizUI';
import { brandForLevel } from '../../theme/canteenBrand';
import { errMsg } from '../../hooks/useCanteenText';

export { C, s, Btn, Banner, Hint, Card, Row, Field };

/** The coloured top bar with the Lukenya logo and the outlet name. */
export function BrandBar({ level, title, sub }) {
  const b = brandForLevel(level);
  return (
    <View style={{ backgroundColor: b.primary, borderRadius: 14, padding: 12, marginBottom: 12, flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ backgroundColor: '#fff', borderRadius: 10, padding: 3, marginRight: 10 }}>
        <Image source={{ uri: b.logo.src }} accessibilityLabel={b.logo.alt} style={{ width: 40, height: 40 }} resizeMode="contain" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: b.primaryInk, fontWeight: '800', fontSize: 16 }} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={{ color: '#e8e6f5', fontSize: 12.5 }} numberOfLines={1}>{sub}</Text> : null}
      </View>
    </View>
  );
}

export const Loading = ({ text }) => (<View style={{ paddingVertical: 24, alignItems: 'center' }}><ActivityIndicator color={C.orange} />{text ? <Hint style={{ marginTop: 8 }}>{text}</Hint> : null}</View>);

/** Error with a Try again button. */
export function ErrorBox({ error, t, onRetry }) {
  if (!error) return null;
  return (<View><Banner tone="red" text={errMsg(t, error)} />{onRetry ? <Btn label={t('common.retry')} kind="ghost" small onPress={onRetry} /> : null}</View>);
}

/** loading -> spinner, error -> ErrorBox, empty -> message, else children. */
export function LoadState({ loading, error, empty, emptyText, t, onRetry, children, hasData }) {
  if (loading && !hasData) return <Loading text={t('common.loading')} />;
  if (error && !hasData) return <ErrorBox error={error} t={t} onRetry={onRetry} />;
  if (empty) return <Empty>{emptyText || t('common.empty')}</Empty>;
  return <>{error ? <ErrorBox error={error} t={t} onRetry={onRetry} /> : null}{children}</>;
}

/** Amber banner saying the phone is offline. what: which function needs the internet (online-only message) or null for the general offline note. */
export function OfflineNote({ online, t, onlineOnly }) {
  if (online) return null;
  return <Banner tone="amber" text={onlineOnly ? t('offline.online_only') : t('offline.note')} />;
}

/** A tappable list row: title, subtitle, optional right text. */
export function ListRow({ title, sub, right, onPress, tone }) {
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: '700', color: C.ink }}>{title}</Text>
        {sub ? <Text style={s.hint}>{sub}</Text> : null}
      </View>
      {right != null ? <Text style={{ fontWeight: '800', color: tone === 'red' ? C.red : tone === 'green' ? C.green : C.ink }}>{right}</Text> : null}
    </View>
  );
  return onPress ? <TouchableOpacity onPress={onPress} accessibilityRole="button">{body}</TouchableOpacity> : body;
}

/** Choose one of a list by tapping chips (outlets, suppliers, levels...). options: [{key,label}] */
export function ChoiceChips({ options, value, onChange, label }) {
  return (
    <View style={{ marginBottom: 10 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {options.map((o) => (
          <TouchableOpacity key={String(o.key)} onPress={() => onChange(o.key)} accessibilityRole="button" accessibilityState={{ selected: value === o.key }}
            style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: value === o.key ? C.asphalt : '#efede6', marginRight: 8, marginBottom: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: value === o.key ? C.white : C.ink }}>{o.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

/** Previous / Next with "page 2 of 5" (the canteen lists give page and pages, not a total). */
export function PageNav({ page, pages, onChange, t }) {
  if (!pages || pages <= 1) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
      <Btn label={`‹ ${t('common.prev')}`} kind="ghost" small disabled={page <= 1} onPress={() => onChange(page - 1)} />
      <Text style={s.hint}>{t('common.page')} {page} / {pages}</Text>
      <Btn label={`${t('common.next')} ›`} kind="ghost" small disabled={page >= pages} onPress={() => onChange(page + 1)} />
    </View>
  );
}

export default { PageNav, BrandBar, Loading, ErrorBox, LoadState, OfflineNote, ListRow, ChoiceChips };
