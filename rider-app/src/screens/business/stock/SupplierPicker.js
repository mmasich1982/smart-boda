// rider-app/src/screens/business/stock/SupplierPicker.js
// SMART BIZNA RELEASE 5.5 build 2 step 4d: an OPTIONAL supplier, found by typing its name. The Business Owner, or a person allowed to add suppliers, can add a new one here.
import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Card, Field, Btn, Hint, Banner, s, C } from '../BizUI';
import store, { BusinessRuleError } from '../../../offline/businessRepository';
import { useBizData } from '../../../hooks/useBusiness';
import { hasAccess } from '../../../utils/saleModes';

const SHOWN = 6;

/** value = supplier id or null; onChange(id, supplier). */
export default function SupplierPicker({ profile, value, onChange }) {
  const { data, reload } = useBizData(() => store.listSuppliers(), [profile && profile.business_id], { pollMs: 0 });
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), [adding, setAdding] = useState(null), [error, setError] = useState(null), [busy, setBusy] = useState(false);
  const mayAdd = hasAccess(profile, 'add_supplier');
  const list = data || [];
  const chosen = list.find((x) => x.id === value) || null;
  const found = list.filter((x) => x.name.toLowerCase().includes(q.trim().toLowerCase()));
  const close = () => { setOpen(false); setQ(''); setAdding(null); setError(null); };
  const pick = (x) => { onChange(x ? x.id : null, x); close(); };
  const save = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try { const x = await store.saveSupplier(adding); await reload(); pick(x); } catch (e) { setError(e instanceof BusinessRuleError ? e.message : 'We could not save this. Please try again.'); } finally { setBusy(false); }
  };

  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>Supplier (optional)</Text>
      <TouchableOpacity onPress={() => (open ? close() : setOpen(true))} accessibilityRole="button" accessibilityLabel="Choose a supplier" style={[s.input, { flexDirection: 'row', justifyContent: 'space-between' }]}>
        <Text style={{ color: chosen ? C.ink : C.soft, fontSize: 15 }}>{chosen ? chosen.name : 'No supplier'}</Text><Text style={{ color: C.soft }}>{open ? '▲' : '▼'}</Text>
      </TouchableOpacity>
      {open ? (
        <Card style={{ marginTop: 6 }}>
          {adding ? (
            <View>
              <Field label="Supplier name" value={adding.name} onChangeText={(v) => setAdding({ ...adding, name: v })} maxLength={80} />
              <Field label="Mobile number" value={adding.phone} onChangeText={(v) => setAdding({ ...adding, phone: v })} keyboardType="phone-pad" placeholder="0712 345 678" />
              <Field label="Email address" value={adding.email} onChangeText={(v) => setAdding({ ...adding, email: v })} keyboardType="email-address" autoCapitalize="none" />
              {error ? <Banner tone="red" text={error} /> : null}
              <Btn label="Save supplier" onPress={save} disabled={busy} />
              <Btn label="Cancel" kind="ghost" small onPress={() => { setAdding(null); setError(null); }} />
            </View>
          ) : (
            <View>
              <Field placeholder="Search suppliers" accessibilityLabel="Search suppliers" value={q} onChangeText={setQ} />
              <Option label="No supplier" onPress={() => pick(null)} />
              {found.slice(0, SHOWN).map((x) => <Option key={x.id} label={x.name} sub={x.phone} onPress={() => pick(x)} />)}
              {found.length > SHOWN ? <Hint>Type more of the name to see the other {found.length - SHOWN}.</Hint> : null}
              {!found.length ? <Hint>{list.length ? 'No supplier matches.' : 'No suppliers yet.'}</Hint> : null}
              {mayAdd ? <Btn label="＋ Add new supplier" kind="ghost" small onPress={() => setAdding({ name: q.trim(), phone: '', email: '' })} style={{ marginTop: 8 }} /> : null}
            </View>
          )}
        </Card>
      ) : null}
    </View>
  );
}

const Option = ({ label, sub, onPress }) => (
  <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
    <Text style={{ fontSize: 15, fontWeight: '700', color: C.ink }}>{label}</Text>
    {sub ? <Text style={{ color: C.soft, fontSize: 12.5 }}>{sub}</Text> : null}
  </TouchableOpacity>
);
