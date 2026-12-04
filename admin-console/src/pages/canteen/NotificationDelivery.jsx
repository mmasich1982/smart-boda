// admin-console/src/pages/canteen/NotificationDelivery.jsx
// Notification delivery: the outbox (TOPUP, LOW_BALANCE, PURCHASE, ...) with channel and status filters. View only.
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { listOutbox } from '../../api/canteen';
import { useCanteenResource } from './useCanteenResource';
import { Resource, Field } from './ui';
import ReportTable, { normalizeReport } from './ReportTable';

const CHANNELS = ['APP', 'WHATSAPP', 'EMAIL', 'MIZIZI'];

export default function NotificationDelivery() {
  const { businessId } = useParams();
  const [channel, setChannel] = useState('');
  const [status, setStatus] = useState('');
  const [statusInput, setStatusInput] = useState('');
  const params = {};
  if (channel) params.channel = channel;
  if (status) params.status = status;
  const res = useCanteenResource(() => listOutbox(businessId, params), [businessId, channel, status]);

  return (
    <div>
      <h2>Notification Delivery</h2>
      <p className="muted">What the canteen has sent to parents, students and suppliers. APP messages always show in the app; WhatsApp needs the student's consent and the guardian's opt-in; Mizizi is switched off.</p>
      <form className="cn-card cn-row" onSubmit={(e) => { e.preventDefault(); setStatus(statusInput.trim()); }}>
        <Field label="Channel">
          <select value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="">All channels</option>
            {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Status" hint="For example PENDING, SENT, FAILED. Leave empty for all.">
          <input list="cn-outbox-status" value={statusInput} onChange={(e) => setStatusInput(e.target.value)} />
          <datalist id="cn-outbox-status"><option value="PENDING" /><option value="SENT" /><option value="FAILED" /></datalist>
        </Field>
        <button className="cn-btn">Apply</button>
        <button type="button" className="secondary" onClick={() => { setChannel(''); setStatus(''); setStatusInput(''); }}>Clear</button>
        <button type="button" className="secondary" onClick={res.refresh}>Refresh</button>
      </form>
      <Resource res={res} isEmpty={(d) => normalizeReport(d).rows.length === 0} empty="No notifications match these filters.">
        {(d) => <div className="cn-card"><ReportTable data={d} /></div>}
      </Resource>
    </div>
  );
}
