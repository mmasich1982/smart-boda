// rider-app/src/screens/admin/AdminStockView.js
// Read-only stock of one business (RELEASE 5.5 build 2 step 3). Quantities are as the Owner's phone last sent them.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Btn, Hint, errText, C } from './AdminUI';
import { getBusinessStock } from '../../admin/adminApi';
import { when } from '../../admin/adminFormat';

export default function AdminStockView({ business }) {
  const [stock, setStock] = useState(null), [error, setError] = useState(null);
  const toggle = async () => {
    if (stock) { setStock(null); return; }
    setError(null);
    try { setStock(await getBusinessStock(business.id)); } catch (e) { setError(errText(e, 'Could not load the stock.')); }
  };
  return (
    <View style={{ marginTop: 8 }}>
      <Btn small kind="ghost" label={stock ? 'Hide stock' : 'View stock'} onPress={toggle} />
      {error ? <Hint>{error}</Hint> : null}
      {stock ? (
        <View>
          <Hint>{stock.as_of ? `Stock as of ${when(stock.as_of)}` : 'The Owner’s phone has not sent any quantities yet.'}{stock.waiting ? ` · ${stock.waiting} waiting for the Owner’s phone` : ''}</Hint>
          {stock.items.map((i) => (
            <Text key={i.id} style={{ color: C.ink, marginTop: 4 }}>
              {i.name}: {i.kind === 'SERVICE' ? 'service' : (i.quantity ?? '—')} · sells {i.price}{i.avg_cost != null ? ` · bought ${i.avg_cost}` : ''}{i.expiry ? ` · expires ${i.expiry}` : ''}
            </Text>
          ))}
          {!stock.items.length ? <Hint>No items yet.</Hint> : null}
        </View>
      ) : null}
    </View>
  );
}
