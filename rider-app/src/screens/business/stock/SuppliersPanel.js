// rider-app/src/screens/business/stock/SuppliersPanel.js
// SMART BIZNA RELEASE 5.5 build 2 step 4d: the suppliers of the business (a Sales/Service Person may view them, and add one if allowed; changing is the Owner's). Kept on the phone, so it works with no internet.
import React, { useState } from 'react';
import { View } from 'react-native';
import { Screen, BackLink, Title, Card, Row, Field, Btn, Banner, Empty, Hint } from '../BizUI';
import store, { BusinessRuleError } from '../../../offline/businessRepository';
import { useBizData, useBusinessProfile } from '../../../hooks/useBusiness';
import { hasAccess } from '../../../utils/saleModes';

export default function SuppliersPanel({ navigation }) {
  const { profile } = useBusinessProfile();
  const owner = !!profile && profile.role === 'OWNER';
  const { data, reload } = useBizData(() => store.listSuppliers({ includeRemoved: true }), [profile && profile.business_id]);
  const [form, setForm] = useState(null), [q, setQ] = useState(''), [error, setError] = useState(null), [busy, setBusy] = useState(false);
  const rows = (data || []).filter((x) => x.name.toLowerCase().includes(q.trim().toLowerCase()));
  const save = async (input, id) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await store.saveSupplier(input, id); setForm(null); await reload(); } catch (e) { setError(e instanceof BusinessRuleError ? e.message : 'We could not save this. Please try again.'); } finally { setBusy(false); }
  };
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} />
      <Title>Suppliers</Title>
      {form ? (
        <Card>
          <Field label="Supplier name" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} maxLength={80} />
          <Field label="Mobile number" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} keyboardType="phone-pad" placeholder="0712 345 678" />
          <Field label="Email address" value={form.email} onChangeText={(v) => setForm({ ...form, email: v })} keyboardType="email-address" autoCapitalize="none" />
          {error ? <Banner tone="red" text={error} /> : null}
          <Btn label="Save supplier" onPress={() => save({ name: form.name, phone: form.phone, email: form.email }, form.id)} disabled={busy} />
          {form.id ? <Btn label={form.active === false ? 'Put back on the list' : 'Remove from the list'} kind="ghost" onPress={() => save({ active: form.active === false }, form.id)} disabled={busy} /> : null}
          <Btn label="Cancel" kind="ghost" small onPress={() => { setForm(null); setError(null); }} />
        </Card>
      ) : (
        <View>
          {hasAccess(profile, 'add_supplier') ? <Btn label="＋ Add supplier" onPress={() => setForm({ name: '', phone: '', email: '' })} /> : null}
          {(data || []).length > 6 ? <Field placeholder="Search suppliers" accessibilityLabel="Search suppliers" value={q} onChangeText={setQ} /> : null}
          {rows.map((x) => (
            <Card key={x.id} onPress={owner ? () => setForm({ id: x.id, name: x.name, phone: x.phone || '', email: x.email || '', active: x.active }) : undefined}>
              <Row k={x.name} v={x.active === false ? 'Removed' : owner ? 'Edit ›' : ''} bold />
              {x.phone || x.email ? <Hint>{[x.phone, x.email].filter(Boolean).join(' · ')}</Hint> : null}
            </Card>
          ))}
          {!rows.length ? <Empty>No suppliers yet.</Empty> : null}
          {owner || (profile && profile.can_see_purchases) ? <Btn label="Lipa Later Suppliers Report" kind="ghost" onPress={() => navigation.navigate('SupplierLipaReport', { back: 'BusinessHome' })} /> : null}
        </View>
      )}
    </Screen>
  );
}
