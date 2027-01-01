// rider-app/src/screens/admin/AdminItemsSuppliers.js
// Businesses and Users > Items and Suppliers on the Administrator's phone (read only). The advice is worked out on THIS phone
// (admin/itemsAdvice.js) for the Administrator to review and share with the business.
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Share } from 'react-native';
import { Card, Btn, Hint, Section, errText, C } from './AdminUI';
import { getBusinessStock } from '../../admin/adminApi';
import { analyse, adviceMessage, shillings } from '../../admin/itemsAdvice';
import { when } from '../../admin/adminFormat';

const or = (v) => (v === null || v === undefined || v === '' ? '—' : v);

export default function AdminItemsSuppliers({ business }) {
  const [stock, setStock] = useState(null);
  const [error, setError] = useState(null);
  const [left, setLeft] = useState({});
  const [shared, setShared] = useState(null);
  useEffect(() => {
    let live = true;
    getBusinessStock(business.id).then((d) => { if (live) setStock(d); }).catch((e) => { if (live) setError(errText(e, 'Could not load the items.')); });
    return () => { live = false; };
  }, [business.id]);
  const a = useMemo(() => (stock ? analyse(stock) : null), [stock]);

  if (error) return <Hint>{error}</Hint>;
  if (!a) return <Hint>Loading…</Hint>;
  if (!a.rows.length && !a.suppliers.length) return <Hint>This business has no items or suppliers yet.</Hint>;
  const chosen = a.advice.filter((x) => !left[x.key]);
  const share = async () => {
    try { await Share.share({ message: adviceMessage(business.business_name, chosen) }); } catch (e) { setShared('Sharing is not available on this device.'); }
  };

  return (
    <View style={{ marginTop: 8 }}>
      <Hint>{stock.as_of ? `Stock as of ${when(stock.as_of)}` : 'The Owner’s phone has not sent any quantities yet.'}{stock.waiting ? ` · ${stock.waiting} waiting for the Owner’s phone` : ''}</Hint>
      <Hint>{a.totals.items} items · {a.totals.suppliers} suppliers · stock at buying price {shillings(a.totals.stockCost)} · at selling price {shillings(a.totals.stockSelling)}</Hint>

      <Section>Advice to review and share</Section>
      {!a.advice.length ? <Hint>Nothing to advise right now.</Hint> : null}
      {a.advice.map((x) => (
        <View key={x.key} style={{ backgroundColor: '#E8F5E9', borderColor: '#A5D6A7', borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 6 }}>
          <Text style={{ color: '#1B5E20', fontWeight: '800' }}>{x.title}</Text>
          <Text style={{ color: '#1B5E20' }}>{x.text}</Text>
          <Btn small kind="ghost" label={left[x.key] ? 'Left out. Tap to include' : '✓ Will be shared. Tap to leave out'} onPress={() => setLeft({ ...left, [x.key]: !left[x.key] })} />
        </View>
      ))}
      {!a.recorded ? <Hint>No daily records for the last 30 days yet, so sales are not analysed.</Hint> : null}
      {a.advice.length ? <Btn label="Share advice" disabled={!chosen.length} onPress={share} style={{ marginTop: 8 }} /> : null}
      {shared ? <Hint>{shared}</Hint> : null}

      <Section>Items</Section>
      {a.rows.map((r) => (
        <Card key={r.id}>
          <Text style={{ color: C.ink, fontWeight: '800' }}>{r.name}</Text>
          <Hint>Supplier: {or(r.supplier)}</Hint>
          <Hint>Buys {or(r.cost)} · sells {r.price}{r.margin === null ? '' : ` · profit ${r.margin} (${or(r.marginPct)}%)`}</Hint>
          <Hint>{r.service ? 'Service' : `Available: ${or(r.qty)}`} · sold in 30 days: {r.sold30}</Hint>
        </Card>
      ))}

      <Section>Suppliers</Section>
      {!a.suppliers.length ? <Hint>No suppliers recorded.</Hint> : null}
      {a.suppliers.map((x) => (
        <Card key={x.id}>
          <Text style={{ color: C.ink, fontWeight: '800' }}>{x.name}{x.active ? '' : ' (off)'}</Text>
          <Hint>{[x.phone, x.email].filter(Boolean).join(' · ') || 'No contact details'}</Hint>
          <Hint>Supplies: {x.items.join(', ') || '—'}</Hint>
          <Hint>Bought in 30 days: {shillings(x.spend30)} · on credit: {shillings(x.owed30)}</Hint>
        </Card>
      ))}
    </View>
  );
}
