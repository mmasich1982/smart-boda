// rider-app/src/components/canteen/ItemPicker.js
// SMART BIZNA RELEASE 5.0: pick one catalogue item by name or SKU from the saved bootstrap (6 per page). Used by Receive Stock, Write-off, Stock Count lines and the Price List.
import React, { useState } from 'react';
import { Field, Card, Hint } from './CanteenUI';
import { ListRow, PageNav } from './CanteenUI';

export default function ItemPicker({ items, onPick, t, show }) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const needle = q.trim().toLowerCase();
  const all = (items || []).filter((i) => i.active !== false && (!needle || String(i.name || '').toLowerCase().includes(needle) || String(i.sku || '').toLowerCase().includes(needle)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const pages = Math.max(1, Math.ceil(all.length / 6));
  const p = Math.min(page, pages);
  return (
    <Card>
      <Field value={q} onChangeText={(v) => { setQ(v); setPage(1); }} placeholder={t('item.search_ph')} autoCapitalize="none" />
      {all.slice((p - 1) * 6, p * 6).map((i) => <ListRow key={i.id} title={i.name} sub={show ? show(i) : i.sku} right="＋" onPress={() => onPick(i)} />)}
      {!all.length ? <Hint>{t('sale.no_items')}</Hint> : null}
      <PageNav page={p} pages={pages} onChange={setPage} t={t} />
    </Card>
  );
}
