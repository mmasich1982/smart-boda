// rider-app/src/screens/canteen/CanteenSaleMoreScreen.js
// SMART BIZNA RELEASE 5.0: "More Options" of the sales screen: 11 products per page and Back in the 12th place, with a search box, category chips and paging.
// Online it asks GET /canteen/items/search; offline it searches the saved bootstrap. Tapping a product adds it to the SAME cart (the saved draft) and stays here.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Field, Btn, Hint } from '../business/BizUI';
import { useBizDraft } from '../../hooks/useBusiness';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT } from '../../hooks/useCanteenText';
import { BrandBar, LoadState, OfflineNote, ChoiceChips, PageNav } from '../../components/canteen/CanteenUI';
import { useCanteenStock } from '../../hooks/useCanteenStock';
import ProductGrid from '../../components/canteen/ProductGrid';
import { brandForLevel } from '../../theme/canteenBrand';
import { cartAdd, localSearch, gridSlots } from '../../utils/canteenRules';

const EMPTY = { lines: [], pm: 'CASH', student: null, lipaName: '', lipaPhone: '', lipaDue: '' };

export default function CanteenSaleMoreScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const draft = useBizDraft('canteen_cart', EMPTY);
  const lines = ((draft.value || EMPTY).lines) || [];
  const [q, setQ] = useState('');
  const [cat, setCat] = useState(null);
  const [page, setPage] = useState(1);
  const outletId = c.outlet && c.outlet.id;
  const stock = useCanteenStock(c);
  const brand = brandForLevel(c.outlet && c.outlet.level);

  const res = useLoad(async () => {
    if (!c.boot) return null;
    if (c.online && outletId && !c.unsentItems) {
      try { return await c.client.get('/items/search', { outlet_id: outletId, q: q.trim() || undefined, category_id: cat || undefined, page, page_size: 11 }); } catch { /* saved copy */ }
    }
    return localSearch(c.boot, { q, category_id: cat, page, page_size: 11 });
  }, [c.boot, c.online, outletId, q, cat, page]);

  const add = (tile) => draft.setValue((v) => ({ ...EMPTY, ...(v || {}), lines: cartAdd(((v || EMPTY).lines) || [], tile) }));
  const inCart = Object.fromEntries(lines.map((l) => [l.item_id, l.qty]));
  const data = res.data;
  const cats = (data && data.categories && data.categories.length ? data.categories : (c.boot && c.boot.categories) || []).filter((x) => x.active !== false);
  const tiles = data ? (data.items || []).map((i) => (i.kind ? i : { ...i, kind: 'item', item_id: i.item_id || i.id })).map(stock.withQty) : [];
  const slots = gridSlots(tiles).slice(0, 11).concat([{ kind: 'back' }]);
  const pages = (data && data.pages) || 1;

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('CanteenSale')} label={`← ${t('common.back')}`} />
      <BrandBar level={c.outlet && c.outlet.level} title={t('sale.more')} sub={c.outlet ? c.outlet.name : ''} />
      <OfflineNote online={c.online} t={t} />
      <Field value={q} onChangeText={(v) => { setQ(v); setPage(1); }} placeholder={t('sale.search_ph')} autoCapitalize="none" />
      <ChoiceChips options={[{ key: null, label: t('common.all') }].concat(cats.map((x) => ({ key: x.id, label: x.name })))} value={cat} onChange={(v) => { setCat(v); setPage(1); }} />
      <LoadState loading={res.loading || c.loading} error={res.error || c.error} t={t} onRetry={res.reload} hasData={!!data} empty={data && !tiles.length} emptyText={t('sale.no_items')}>
        <ProductGrid slots={slots} categories={c.boot && c.boot.categories} client={c.client} inCart={inCart} onAdd={add} onBack={() => navigation.navigate('CanteenSale')} t={t} accent={brand.primary} />
        <PageNav page={page} pages={pages} onChange={setPage} t={t} />
      </LoadState>
      <Hint>{lines.length ? `${t('sale.cart')}: ${lines.reduce((n, l) => n + l.qty, 0)}` : t('sale.cart_empty')}</Hint>
      <Btn label={t('sale.to_cart')} onPress={() => navigation.navigate('CanteenSale')} />
    </Screen>
  );
}
