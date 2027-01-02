// rider-app/src/screens/business/stock/WriteOffPanel.js
// SMART BIZNA RELEASE 5.5 build 2 step 4d: WRITE-OFF. Tap the damaged or expired item, give the quantity and the reason. A Sales/Service Person's write-off goes to the Owner for approval.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Card, Tabs, Field, Btn, Banner, Empty, Row, Hint, s } from '../BizUI';
import ItemGrid from './ItemGrid';
import store, { BusinessRuleError } from '../../../offline/businessRepository';
import { isService, qtyText, WRITEOFF_REASONS } from '../../../offline/stockEngine';
import { eatDateString } from '../../../offline/businessReportUtils';

export default function WriteOffPanel({ items, onSaved, approval = false }) {
  const [id, setId] = useState(null), [qty, setQty] = useState(''), [reason, setReason] = useState('DAMAGED'), [msg, setMsg] = useState(null), [busy, setBusy] = useState(false);
  const goods = items.filter((i) => !isService(i));
  const item = goods.find((i) => i.id === id) || null;
  const save = async () => {
    if (busy || !item) return;
    setBusy(true); setMsg(null);
    try {
      await store.writeOffStock(item.id, { qty: qty.replace(',', '.'), reason });
      setMsg({ tone: 'green', text: approval ? `${qty} x ${item.name} sent to the Business Owner for approval. The stock has not changed yet.` : `${qty} x ${item.name} written off.` }); setId(null); setQty('');
      await onSaved();
    } catch (e) { setMsg({ tone: 'red', text: e instanceof BusinessRuleError ? e.message : 'We could not save this. Please try again.' }); } finally { setBusy(false); }
  };
  if (!goods.length) return <Empty>There are no items to write off yet.</Empty>;
  return (
    <View>
      {msg ? <Banner tone={msg.tone} text={msg.text} /> : null}
      {item ? (
        <Card>
          <Row k={item.name} v={`${qtyText(Math.max(item.qty_m, 0))} in stock`} bold />
          <Field label="Quantity to write off" value={qty} onChangeText={setQty} keyboardType="decimal-pad" />
          <Text style={s.label}>Reason</Text>
          <Tabs tabs={WRITEOFF_REASONS} value={reason} onChange={setReason} />
          <Btn label={approval ? 'Send for approval' : 'Write off'} kind="danger" onPress={save} disabled={busy || !qty} />
          <Btn label="Choose another item" kind="ghost" small onPress={() => { setId(null); setQty(''); }} />
        </Card>
      ) : (
        <View>
          <Hint>Tap the item that is damaged or expired.</Hint>
          <ItemGrid items={goods} today={eatDateString(Date.now())} onPick={(i) => { setId(i.id); setMsg(null); }} />
        </View>
      )}
    </View>
  );
}
