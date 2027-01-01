// rider-app/src/screens/canteen/CanteenItemsScreen.js
// SMART BIZNA RELEASE 5.0 (Owner only): the ITEMS list (search, paging, add). Tapping an item opens CanteenItemForm. Reads the saved bootstrap, so it lists offline too.
import React, { useState } from 'react';
import { Screen, BackLink, Title, Field, Btn, Card } from '../business/BizUI';
import { useCanteen } from '../../hooks/useCanteen';
import { useCT } from '../../hooks/useCanteenText';
import { ListRow, PageNav, LoadState } from '../../components/canteen/CanteenUI';
import CanteenImage from '../../components/canteen/CanteenImage';
import { kes } from '../../utils/businessFormat';

const PER = 12;

export default function CanteenItemsScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const needle = q.trim().toLowerCase();
  const all = ((c.boot && c.boot.items) || []).filter((i) => !needle || String(i.name).toLowerCase().includes(needle) || String(i.sku || '').toLowerCase().includes(needle)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const pages = Math.max(1, Math.ceil(all.length / PER));
  const p = Math.min(page, pages);
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessItems', { menu: 'items' })} label={`← ${t('common.back')}`} />
      <Title>{t('hub.items')}</Title>
      <Field value={q} onChangeText={(v) => { setQ(v); setPage(1); }} placeholder={t('item.search_ph')} autoCapitalize="none" />
      <Btn label={`＋ ${t('item.add')}`} onPress={() => navigation.navigate('CanteenItemForm', {})} />
      <LoadState loading={c.loading} error={c.error} t={t} onRetry={c.reload} hasData={!!c.boot} empty={c.boot && !all.length}>
        <Card>
          {all.slice((p - 1) * PER, p * PER).map((i) => (
            <ListRow key={i.id} title={i.name} sub={`${i.sku || ''} · ${t('stock.in_stock')}: ${i.qty}`} right={i.active === false ? t('common.inactive') : (i.price != null ? kes(i.price) : t('item.no_price'))} tone={i.active === false || i.price == null ? 'red' : undefined}
              onPress={() => navigation.navigate('CanteenItemForm', { item: i })} />
          ))}
        </Card>
        <PageNav page={p} pages={pages} onChange={setPage} t={t} />
      </LoadState>
    </Screen>
  );
}
