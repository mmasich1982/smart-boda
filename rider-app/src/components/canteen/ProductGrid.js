// rider-app/src/components/canteen/ProductGrid.js
// SMART BIZNA RELEASE 5.0: the 12-picture sales grid (3 x 4): 11 product tiles and, in the 12th place, "More Options". The same component draws the secondary
// screen (11 products and Back, in the 12th place). Tiles: tiles = [{kind:'item'|'more'|'back'|'empty', ...}]. An item out of stock is dimmed and cannot be added.
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { C } from './CanteenUI';
import CanteenImage from './CanteenImage';
import { kes } from '../../utils/businessFormat';

export default function ProductGrid({ slots, categories, client, inCart, onAdd, onMore, onBack, t, accent }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }} accessibilityLabel={t('sale.grid')}>
      {slots.map((tile, i) => {
        const wrap = { width: '32%', marginBottom: 8, minHeight: 124 };
        if (tile.kind === 'empty') return <View key={tile.key || `e${i}`} style={wrap} />;
        if (tile.kind === 'more' || tile.kind === 'back') {
          const more = tile.kind === 'more';
          return (
            <TouchableOpacity key={tile.kind} onPress={more ? onMore : onBack} accessibilityRole="button" accessibilityLabel={more ? t('sale.more') : t('common.back')}
              style={[wrap, { backgroundColor: accent || C.asphalt, borderRadius: 12, alignItems: 'center', justifyContent: 'center', padding: 6 }]}>
              <Text style={{ fontSize: 26, color: '#fff' }}>{more ? '⋯' : '←'}</Text>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13, textAlign: 'center', marginTop: 4 }}>{more ? t('sale.more') : t('common.back')}</Text>
            </TouchableOpacity>
          );
        }
        const out = tile.qty != null && Number(tile.qty) <= 0;
        const n = (inCart && inCart[tile.item_id]) || 0;
        return (
          <TouchableOpacity key={tile.item_id} onPress={() => !out && onAdd(tile)} disabled={out} accessibilityRole="button" accessibilityLabel={`${tile.name} ${kes(tile.price)}${out ? ` ${t('sale.out')}` : ''}`}
            style={[wrap, { backgroundColor: C.white, borderRadius: 12, borderWidth: n ? 2 : 1, borderColor: n ? (accent || C.orange) : C.line, alignItems: 'center', padding: 6, opacity: out ? 0.45 : 1 }]}>
            <CanteenImage image={tile.image} item={tile} categories={categories} client={client} box={56} />
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: C.ink, textAlign: 'center', marginTop: 4 }} numberOfLines={2}>{tile.name}</Text>
            <Text style={{ fontSize: 12.5, color: C.soft }}>{out ? t('sale.out') : kes(tile.price)}</Text>
            {n ? <View style={{ position: 'absolute', top: 4, right: 4, backgroundColor: accent || C.orange, borderRadius: 999, minWidth: 20, paddingHorizontal: 5, alignItems: 'center' }}><Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{n}</Text></View> : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
