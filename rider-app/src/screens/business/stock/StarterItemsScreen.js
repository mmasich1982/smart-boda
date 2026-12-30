// rider-app/src/screens/business/stock/StarterItemsScreen.js
// SMART BIZNA RELEASE 5.5 build 2: tick what the business sells from its type's starter list, and give each a price (and, if stock may be received, how many there are).
import React, { useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import { Screen, BackLink, Title, Sub, Card, Field, Btn, Empty, C } from '../BizUI';
import store, { BusinessRuleError } from '../../../offline/businessRepository';
import { useBizData, useBusinessProfile } from '../../../hooks/useBusiness';
import { mayDo } from '../../../utils/saleModes';
import { starterFor } from '../../../utils/starterLists';
import { offeringOf } from '../../../utils/categories';

export default function StarterItemsScreen({ navigation }) {
  const { profile } = useBusinessProfile();
  const { data, reload } = useBizData(() => store.listItems(), [profile && profile.business_id], { pollMs: 0 });
  const [ticked, setTicked] = useState({}), [busy, setBusy] = useState(false);
  const have = new Set((data || []).map((i) => i.name.toLowerCase()));
  const offer = offeringOf(profile);
  const rows = starterFor(profile).filter((r) => !have.has(r.name.toLowerCase()) && (offer === 'BOTH' || (r.kind === 'SERVICE') === (offer === 'SERVICES')));
  const chosen = rows.filter((r) => ticked[r.name]);
  const set = (name, patch) => setTicked((t) => ({ ...t, [name]: { ...t[name], ...patch } }));

  const save = async () => {
    if (busy) return;
    setBusy(true);
    const left = { ...ticked };
    try {
      for (const r of chosen) {   // one by one: what is saved stays saved, and a refused item stays ticked
        await store.addItem({ ...r, price: ticked[r.name].price }, r.kind === 'SERVICE' ? null : { qty: ticked[r.name].qty });
        delete left[r.name];
      }
      navigation.navigate('BusinessItems');
    } catch (e) { Alert.alert('Starter list', e instanceof BusinessRuleError ? e.message : 'We could not save this. Please try again.'); } finally { setTicked(left); await reload(); setBusy(false); }
  };

  return (
    <Screen>
      <BackLink label="← Items" onPress={() => navigation.navigate('BusinessItems')} />
      <Title>Starter list</Title>
      <Sub>Tick what you sell and enter your own price.</Sub>
      {!rows.length ? <Empty>Nothing more to add from the starter list.</Empty> : null}
      {rows.map((r) => (
        <Card key={r.name}>
          <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!ticked[r.name] }} accessibilityLabel={r.name}
            onPress={() => setTicked((t) => { const n = { ...t }; if (n[r.name]) delete n[r.name]; else n[r.name] = { price: '', qty: '' }; return n; })}>
            <Text style={{ fontWeight: '700', color: C.ink, fontSize: 15 }}>{ticked[r.name] ? '☑' : '☐'} {r.name}</Text>
          </TouchableOpacity>
          {ticked[r.name] ? (
            <View style={{ marginTop: 8 }}>
              <Field label={`Price of ${r.name}`} value={ticked[r.name].price} onChangeText={(v) => set(r.name, { price: v })} keyboardType="decimal-pad" />
              {r.kind !== 'SERVICE' && mayDo(profile, 'receive_stock') ? <Field label={`How many ${r.name} you have`} value={ticked[r.name].qty} onChangeText={(v) => set(r.name, { qty: v })} keyboardType="decimal-pad" /> : null}
            </View>
          ) : null}
        </Card>
      ))}
      {rows.length ? <Btn label={`Add ${chosen.length} item${chosen.length === 1 ? '' : 's'}`} onPress={save} disabled={busy || !chosen.length || chosen.some((r) => !ticked[r.name].price)} /> : null}
    </Screen>
  );
}
