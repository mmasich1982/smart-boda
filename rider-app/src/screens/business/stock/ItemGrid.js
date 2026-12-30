// rider-app/src/screens/business/stock/ItemGrid.js
// SMART BIZNA RELEASE 5.5 build 2: the item grid used to sell and to buy: search, category chips, 12 cards a page, 3 across.
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Image } from 'react-native';
import useItemPhotos from '../../../hooks/useItemPhotos';
import { Field, Chips, Pager, Empty, s, C } from '../BizUI';
import { stockLabel } from '../../../offline/stockEngine';
import { kes } from '../../../utils/businessFormat';

export const PER_PAGE = 12;
const TONE = { green: C.green, amber: C.amber, red: C.red, soft: C.soft };

/** onPick(item); `note(item, label)` may replace the second line; `disabled(item, label)` greys a card out. */
export default function ItemGrid({ items, today, onPick, disabled, price = (i) => kes(i.price) }) {
  const [q, setQ] = useState(''), [cat, setCat] = useState('ALL'), [page, setPage] = useState(1);
  const cats = [...new Set(items.map((i) => i.category))].sort();
  // where goods and services are sold side by side, one tap shows all the services whatever their category
  const mixed = items.some((i) => i.kind === 'SERVICE') && items.some((i) => i.kind !== 'SERVICE') && !cats.includes('Services');
  const chosen = cats.includes(cat) || (mixed && cat === '__SERVICES__') ? cat : 'ALL';
  const inChip = (i) => chosen === 'ALL' || (chosen === '__SERVICES__' ? i.kind === 'SERVICE' : i.category === chosen);
  const found = items.filter((i) => inChip(i) && i.name.toLowerCase().includes(q.trim().toLowerCase()));
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  const at = Math.min(page, pages);
  const shown = found.slice((at - 1) * PER_PAGE, at * PER_PAGE);
  const photos = useItemPhotos(shown);
  return (
    <View>
      <Field placeholder="Search items" accessibilityLabel="Search items" value={q} onChangeText={(v) => { setQ(v); setPage(1); }} />
      {cats.length > 1 ? <Chips tabs={[{ key: 'ALL', label: 'All' }, ...cats.map((c) => ({ key: c, label: c })), ...(mixed ? [{ key: '__SERVICES__', label: 'Services' }] : [])]} value={chosen} onChange={(c) => { setCat(c); setPage(1); }} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
        {shown.map((i) => {
          const label = stockLabel(i, today);
          const off = !!disabled && disabled(i, label);
          return (
            <View key={i.id} style={{ width: '33.33%', padding: 4 }}>
              <TouchableOpacity testID={`item-${i.name}`} onPress={() => onPick(i)} disabled={off} accessibilityRole="button" accessibilityState={{ disabled: off }}
                accessibilityLabel={`${i.name}, ${price(i)}, ${label.text}`} style={[s.card, { padding: 8, marginBottom: 0, minHeight: 112, alignItems: 'center', opacity: off ? 0.45 : 1 }]}>
                {photos[i.photo]
                  ? <Image source={{ uri: photos[i.photo] }} accessibilityIgnoresInvertColors style={{ width: 56, height: 56, borderRadius: 8 }} />
                  : <Text style={{ fontSize: 22, fontWeight: '800', color: C.soft }}>{i.name.charAt(0).toUpperCase()}</Text>}
                <Text numberOfLines={2} style={{ fontSize: 12.5, fontWeight: '700', color: C.ink, textAlign: 'center' }}>{i.name}</Text>
                <Text style={{ fontSize: 12.5, color: C.ink }}>{price(i)}</Text>
                <Text style={{ fontSize: 11, fontWeight: '700', color: TONE[label.tone], textAlign: 'center' }}>{label.text}</Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </View>
      {!shown.length ? <Empty>No item matches.</Empty> : null}
      {pages > 1 ? <Pager page={at} pages={pages} from={(at - 1) * PER_PAGE + 1} to={(at - 1) * PER_PAGE + shown.length} total={found.length} onChange={setPage} /> : null}
    </View>
  );
}
