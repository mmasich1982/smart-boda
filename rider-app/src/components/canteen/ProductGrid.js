// rider-app/src/components/canteen/ProductGrid.js
// SMART BIZNA RELEASE 5.5: each product is an ITEM CARD: the picture the Administrator uploaded (public picture address, no sign-in header), the name, the PRICE, the quantity AVAILABLE, and a friendly
//   coloured notice when the item is running down (near its reorder level), low, very low, out, expired or about to expire, so the Sales Person is warned before the shelf is empty. Out of stock or expired cannot be added.
// SMART BIZNA RELEASE 5.0: the 12-picture sales grid (3 x 4): 11 product tiles and, in the 12th place, "More Options". The same component draws the secondary
// screen (11 products and Back, in the 12th place). Tiles: tiles = [{kind:'item'|'more'|'back'|'empty', ...}]. An item out of stock is dimmed and cannot be added.
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { C } from './CanteenUI';
import CanteenImage from './CanteenImage';
import { kes } from '../../utils/businessFormat';
import { stockNote } from '../../utils/canteenRules';

const TONES = { red: { bg: '#fdecec', fg: '#b3261e' }, amber: { bg: '#fff1dc', fg: '#9a5b00' }, yellow: { bg: '#fff9d6', fg: '#7a6500' } };
const qtyText = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

/** The small stock lines of one card (exported for tests). */
export function cardNotice(tile, t) {
  const n = stockNote(tile);
  const out = n.state === 'OUT' || n.expired;
  const left = n.qty === null ? null : (n.state === 'OUT' ? t('card.out') : t('card.left', { n: qtyText(n.qty) }));
  const warn = n.expired ? { text: t('card.expired'), tone: 'red' } : n.noteKey && n.tone ? { text: t(n.noteKey), tone: n.tone } : (n.expiringSoon ? { text: t('card.expiring'), tone: 'yellow' } : null);
  return { out, left, warn, hint: n.hintKey ? t(n.hintKey) : null };
}

export default function ProductGrid({ slots, categories, client, inCart, onAdd, onMore, onBack, t, accent }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }} accessibilityLabel={t('sale.grid')}>
      {slots.map((tile, i) => {
        const wrap = { width: '32%', marginBottom: 8, minHeight: 156 };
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
        const n = (inCart && inCart[tile.item_id]) || 0;
        const info = cardNotice(tile, t);
        const out = info.out;
        const tone = info.warn ? TONES[info.warn.tone] : null;
        return (
          <TouchableOpacity key={tile.item_id} onPress={() => !out && onAdd(tile)} disabled={out} accessibilityRole="button"
            accessibilityLabel={`${tile.name} ${kes(tile.price)}${info.left ? `, ${info.left}` : ''}${info.warn ? `, ${info.warn.text}` : ''}${info.hint ? `. ${info.hint}` : ''}`}
            style={[wrap, { backgroundColor: C.white, borderRadius: 12, borderWidth: n ? 2 : 1, borderColor: n ? (accent || C.orange) : (tone ? tone.fg : C.line), alignItems: 'center', padding: 6, opacity: out ? 0.5 : 1 }]}>
            <CanteenImage url={tile.picture_url} image={tile.image} item={tile} categories={categories} client={client} box={64} />
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: C.ink, textAlign: 'center', marginTop: 4 }} numberOfLines={2}>{tile.name}</Text>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: accent || C.orange }}>{kes(tile.price)}</Text>
            {info.left ? <Text style={{ fontSize: 11.5, color: C.soft }}>{info.left}</Text> : null}
            {info.warn ? <View style={{ marginTop: 3, backgroundColor: tone.bg, borderRadius: 8, paddingHorizontal: 5, paddingVertical: 1 }}><Text style={{ fontSize: 10.5, fontWeight: '700', color: tone.fg, textAlign: 'center' }}>{info.warn.text}</Text></View> : null}
            {n ? <View style={{ position: 'absolute', top: 4, right: 4, backgroundColor: accent || C.orange, borderRadius: 999, minWidth: 20, paddingHorizontal: 5, alignItems: 'center' }}><Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{n}</Text></View> : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
