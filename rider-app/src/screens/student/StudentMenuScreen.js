// rider-app/src/screens/student/StudentMenuScreen.js
// SMART BIZNA RELEASE 5.0: the Student Menu (GET /student/v1/menu?q=&category_id=&page=). Search, category chips taken from the response, page by page, a picture when has_image
// (the image path is loaded with the student's bearer token by CanteenImage), the price for the student's outlet level, and "Add to pre-order".
import React, { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { Card, Field, Btn, Badge, Hint, C } from '../business/BizUI';
import { LoadState, ChoiceChips, PageNav } from '../../components/canteen/CanteenUI';
import CanteenImage from '../../components/canteen/CanteenImage';
import { useLoad } from '../../hooks/useCanteen';
import { asList, cartAdd, cartCount } from '../../utils/canteenRules';
import { brandForLevel } from '../../theme/canteenBrand';
import { kes, fmtDateTime } from '../../utils/businessFormat';

export default function StudentMenuScreen({ client, level, cart, setCart, onOutlet, onOpenCart, t }) {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState(null);
  const [page, setPage] = useState(1);
  const [cats, setCats] = useState([]);
  const b = brandForLevel(level);

  useEffect(() => { const id = setTimeout(() => { setPage(1); setQ(text.trim()); }, 400); return () => clearTimeout(id); }, [text]);

  const res = useLoad(async () => {
    const r = await client.get('/menu', { q: q || undefined, category_id: cat || undefined, page });
    if (r && Array.isArray(r.categories)) setCats(r.categories);
    if (r && r.outlet_id && onOutlet) onOutlet(r.outlet_id);
    return r;
  }, [client, q, cat, page]);

  const d = res.data;
  const items = asList(d && d.items);
  const catList = (d && d.categories) || cats;
  const inCart = (id) => { const l = cart.find((x) => x.item_id === id); return l ? l.qty : 0; };
  const add = (it) => setCart((c) => cartAdd(c, { item_id: it.id, name: it.name, price: it.price, qty: null, image: it.has_image ? it.image_url : null }, 1));

  return (
    <View>
      <Field label={t('menu.search')} value={text} onChangeText={setText} placeholder={t('sale.search_ph')} autoCapitalize="none" />
      {catList.length ? (
        <ChoiceChips value={cat} onChange={(k) => { setCat(k); setPage(1); }}
          options={[{ key: null, label: t('common.all') }].concat(catList.filter((c) => c.active !== false).map((c) => ({ key: c.id, label: c.name })))} />
      ) : null}
      {cartCount(cart) > 0 ? <Btn label={`${t('student.t_preorder')} (${cartCount(cart)})`} kind="dark" small onPress={onOpenCart} style={{ marginBottom: 10 }} /> : null}
      <LoadState loading={res.loading} error={res.error} t={t} onRetry={res.reload} hasData={!!d} empty={!!d && !items.length} emptyText={t('sale.no_items')}>
        {d && d.as_of ? <Hint>Stock as of {fmtDateTime(d.as_of)}</Hint> : null}
        {items.map((it) => {
          const out = it.qty != null && Number(it.qty) <= 0;
          const n = inCart(it.id);
          return (
            <Card key={it.id}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <CanteenImage image={it.has_image && it.image_url ? { 256: it.image_url } : null} item={it} categories={catList} client={client} box={72} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={{ fontSize: 15.5, fontWeight: '800', color: C.ink }}>{it.name}</Text>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: b.primary }}>{kes(it.price)}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                    {!out && it.qty != null ? <Badge text={`${it.qty} available`} tone="soft" /> : null}
                    {out ? <Badge text={t('sale.out')} tone="red" /> : null}
                    {it.expired ? <Badge text={t('menu.expired')} tone="red" /> : null}
                    {n > 0 ? <Badge text={`${t('menu.in_preorder')}: ${n}`} tone="green" /> : null}
                  </View>
                </View>
              </View>
              {it.note ? <Hint>{it.note}</Hint> : null}
              <Btn label={t('menu.add')} small kind="dark" onPress={() => add(it)} disabled={it.expired} style={{ marginTop: 8, alignSelf: 'flex-start' }} />
            </Card>
          );
        })}
        <PageNav page={(d && d.page) || page} pages={d && d.pages} onChange={setPage} t={t} />
      </LoadState>
    </View>
  );
}
