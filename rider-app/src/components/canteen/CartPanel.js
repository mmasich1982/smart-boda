// rider-app/src/components/canteen/CartPanel.js
// SMART BIZNA RELEASE 5.0: the cart under the grid: each line with - / + and remove, and the total. lines = [{item_id,name,price,qty}]
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Card, Row, Hint, C, s } from './CanteenUI';
import { kes } from '../../utils/businessFormat';
import { cartTotal, cartCount, lineAmount } from '../../utils/canteenRules';

const Step = ({ label, a11y, onPress }) => (
  <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: '#efede6', alignItems: 'center', justifyContent: 'center' }}>
    <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink }}>{label}</Text>
  </TouchableOpacity>
);

export default function CartPanel({ lines, onInc, onDec, onRemove, t }) {
  if (!lines.length) return <Card><Hint>{t('sale.cart_empty')}</Hint></Card>;
  return (
    <Card>
      <Text style={s.label}>{t('sale.cart')} ({cartCount(lines)})</Text>
      {lines.map((l) => (
        <View key={l.item_id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.line }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: C.ink }} numberOfLines={1}>{l.name}</Text>
            <Text style={s.hint}>{kes(l.price)} × {l.qty} = {kes(lineAmount(l))}</Text>
          </View>
          <Step label="−" a11y={`${t('sale.less')} ${l.name}`} onPress={() => onDec(l)} />
          <Text style={{ width: 30, textAlign: 'center', fontWeight: '800' }}>{l.qty}</Text>
          <Step label="+" a11y={`${t('sale.more_qty')} ${l.name}`} onPress={() => onInc(l)} />
          <TouchableOpacity onPress={() => onRemove(l)} accessibilityRole="button" accessibilityLabel={`${t('common.remove')} ${l.name}`} style={{ marginLeft: 8 }}><Text style={{ color: C.red, fontWeight: '800' }}>✕</Text></TouchableOpacity>
        </View>
      ))}
      <Row k={t('sale.total')} v={kes(cartTotal(lines))} bold color={C.green} />
    </Card>
  );
}
