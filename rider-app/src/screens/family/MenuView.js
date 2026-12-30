// rider-app/src/screens/family/MenuView.js
// SMART BIZNA RELEASE 5.5 build 2 step 4: what the child's canteen sells, with prices and the quantities as of the last sync (GET /parent/v1/children/{id}/menu). View only:
// parents do not order, and no buying price or cost is ever sent to this screen.
import React, { useState } from 'react';
import { View } from 'react-native';
import { Card, Field, Row, Hint } from '../business/BizUI';
import { LoadState, PageNav } from '../../components/canteen/CanteenUI';
import { useLoad } from '../../hooks/useCanteen';
import { asList } from '../../utils/canteenRules';
import { kes, fmtDateTime } from '../../utils/businessFormat';

export default function MenuView({ client, path, t }) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const res = useLoad(async () => client.get(path, { q: q.trim() || undefined, page }), [client, path, q, page]);
  const d = res.data;
  const items = asList(d && d.items);
  return (
    <View>
      <Field value={q} onChangeText={(v) => { setQ(v); setPage(1); }} placeholder={t('sale.search_ph')} autoCapitalize="none" />
      <LoadState loading={res.loading} error={res.error} t={t} onRetry={res.reload} hasData={!!d} empty={!!d && !items.length} emptyText={t('sale.no_items')}>
        <Hint>{d && d.as_of ? `Stock as of ${fmtDateTime(d.as_of)}` : 'Quantities are not known yet.'}</Hint>
        {items.map((i) => (
          <Card key={i.id}>
            <Row k={i.name} v={kes(i.price)} bold />
            <Hint>{i.expired ? t('menu.expired') : i.qty === null || i.qty === undefined ? 'Quantity not known' : i.qty > 0 ? `${i.qty} available` : t('sale.out')}</Hint>
          </Card>
        ))}
        <PageNav page={(d && d.page) || page} pages={d && d.pages} onChange={setPage} t={t} />
      </LoadState>
    </View>
  );
}
