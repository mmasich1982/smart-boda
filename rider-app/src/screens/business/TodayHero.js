// rider-app/src/screens/business/TodayHero.js
// SMART BIZNA: the hero card under Save on New Sale/Service (both tabs): today's total and how many sales were made today. Same figures and wording as the Home hero.
import React from 'react';
import { Text, View } from 'react-native';
import { s, C } from './BizUI';
import { kes } from '../../utils/businessFormat';

export default function TodayHero({ owner, today }) {
  const t = today || { income: 0, sales: 0 };
  return (
    <View style={[s.hero, { backgroundColor: C.asphalt }]} testID="today-hero" accessibilityLabel="Today's sales">
      <Text style={s.heroLabel}>{owner ? "Today's Sales/Service Total (whole business)" : "Today's Sales/Service Total (yours)"}</Text>
      <Text style={s.heroAmt} testID="today-hero-amount">{kes(t.income)}</Text>
      <Text style={s.heroSmall} testID="today-hero-count">{t.sales} {t.sales === 1 ? 'sale/service' : 'sales/services'} made today</Text>
    </View>
  );
}
