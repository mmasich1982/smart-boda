// rider-app/src/screens/student/StudentMyPreorders.js
// SMART BIZNA RELEASE 5.0: My Pre-Orders (GET /student/v1/preorders). A HELD pre-order can be cancelled before collection (POST /student/v1/preorders/{id}/cancel); the held money returns to the wallet.
import React, { useState } from 'react';
import { Banner } from '../business/BizUI';
import { LoadState } from '../../components/canteen/CanteenUI';
import { PreorderList } from '../family/FamilyPanels';
import { useLoad } from '../../hooks/useCanteen';
import { errMsg } from '../../hooks/useCanteenText';
import { asList } from '../../utils/canteenRules';
import { confirmAction } from '../../utils/confirmDialog';

export default function StudentMyPreorders({ client, notice, onChanged, t }) {
  const res = useLoad(async () => asList(await client.get('/preorders')), [client]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const cancel = async (p) => {
    const ok = await confirmAction({ title: t('fam.cancel_preorder'), message: t('fam.cancel_q'), confirmText: t('common.yes'), cancelText: t('common.no') });
    if (!ok) return;
    setBusy(true); setMsg(null);
    try {
      await client.post(`/preorders/${p.preorder_id || p.id}/cancel`, {});
      setMsg({ tone: 'green', text: t('fam.cancelled') });
      await res.reload();
      if (onChanged) onChanged();
    } catch (e) { setMsg({ tone: 'red', text: errMsg(t, e) }); } finally { setBusy(false); }
  };
  return (
    <LoadState loading={res.loading} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={!!res.data && !res.data.length} emptyText={t('fam.no_preorders')}>
      {notice ? <Banner tone="green" text={notice} /> : null}
      {msg ? <Banner tone={msg.tone} text={msg.text} /> : null}
      <PreorderList rows={res.data || []} t={t} onCancel={cancel} busy={busy} />
    </LoadState>
  );
}
