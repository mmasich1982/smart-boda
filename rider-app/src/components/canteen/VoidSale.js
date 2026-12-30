// rider-app/src/components/canteen/VoidSale.js
// SMART BIZNA RELEASE 5.0: "Void this sale" for TODAY's own sale (POST /canteen/sales/{client_id}/void {reason}). The phone puts the stock back; the server credits the wallet back and
// reverses the points; it refuses a sale from another day or another person (the Owner may void any). Needs the internet. The reason is asked first.
import React, { useState } from 'react';
import { View } from 'react-native';
import { Field, Btn, Banner } from './CanteenUI';
import { errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import store from '../../offline/businessRepository';

export default function VoidSale({ client, clientId, online, t, onVoided }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState(false);
  const sub = useSubmit('void');
  if (done) return <Banner tone="green" text={t('void.done')} />;
  if (!open) return <Btn label={t('void.start')} kind="ghost" small onPress={() => setOpen(true)} disabled={!online || !clientId} />;
  const go = async () => {
    const r = await sub.run(() => client.post(`/sales/${encodeURIComponent(clientId)}/void`, { reason: reason.trim() }));
    if (r) { try { await store.returnStock(clientId); } catch { /* a count corrects it */ } setDone(true); if (onVoided) onVoided(r); }
  };
  return (
    <View>
      <Field label={t('void.reason')} value={reason} onChangeText={setReason} maxLength={200} />
      {sub.error ? <Banner tone="red" text={errMsg(t, sub.error)} /> : null}
      <Btn label={sub.busy ? t('common.wait') : t('void.confirm')} onPress={go} disabled={sub.busy || reason.trim().length < 2} />
      <Btn label={t('common.cancel')} kind="ghost" small onPress={() => setOpen(false)} />
    </View>
  );
}
