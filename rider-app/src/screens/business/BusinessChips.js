// rider-app/src/screens/business/BusinessChips.js
// SEVERAL BUSINESSES, ONE TAP: at the top of New Sale, one button per business this person can sell for. The open one is filled in, so it is always
// clear which business the money is going into. A tap opens New Sale of the other business; a half-entered sale stays with the business it was typed in.
// Works offline for any business that has loaded on this phone once. Nothing is drawn for a person with one business.
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Hint, C } from './BizUI';
import { useMyBusinesses } from '../../hooks/useBusiness';
import { registry, switchBusiness } from '../../offline/businessRepository';

export default function BusinessChips({ activeId }) {
  const { businesses } = useMyBusinesses();
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const live = businesses.filter((b) => b.active !== false);
  if (!activeId || live.length < 2) return null;

  const open = async (b) => {
    if (busy || b.business_id === activeId) return;
    setBusy(true); setNote(null);
    try {
      if (!(await registry.status(b.business_id)).loaded && !(await require('../../offline/chamaConnectivity').isOnlineNow().catch(() => false))) { setNote(`Connect once to open ${b.business_name}.`); return; }
      await switchBusiness(b.business_id, { route: 'NewSale' });        // the navigator rebuilds every screen for it, opening on New Sale
      require('../../offline/businessSyncService').runBusinessSyncCycle().catch(() => {});
    } catch (e) { setNote('This business cannot be opened.'); } finally { setBusy(false); }
  };

  return (
    <View style={{ marginBottom: 8 }}>
      <Hint>Selling for</Hint>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {live.map((b) => {
          const on = b.business_id === activeId;
          return (
            <TouchableOpacity key={b.business_id} onPress={() => open(b)} accessibilityRole="button" accessibilityState={{ selected: on }}
              accessibilityLabel={on ? `Selling for ${b.business_name}` : `Sell for ${b.business_name}`}
              style={{ paddingVertical: 10, paddingHorizontal: 14, borderRadius: 20, borderWidth: 2, borderColor: C.orange, backgroundColor: on ? C.orange : 'transparent' }}>
              <Text style={{ fontWeight: '800', color: on ? '#fff' : C.ink }}>{b.business_name}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {note ? <Hint style={{ color: C.red }}>{note}</Hint> : null}
    </View>
  );
}
