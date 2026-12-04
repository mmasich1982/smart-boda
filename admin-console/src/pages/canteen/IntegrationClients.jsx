// admin-console/src/pages/canteen/IntegrationClients.jsx
// Integration clients (read-only for now): none exist by default. Nothing calls Mizizi until that is agreed.
import React from 'react';
import { listIntegrationClients } from '../../api/canteen';
import { useCanteenResource, asList } from './useCanteenResource';
import { Resource, Notice } from './ui';
import ReportTable from './ReportTable';

export default function IntegrationClients() {
  const res = useCanteenResource(() => listIntegrationClients(), []);
  return (
    <div>
      <h2>Integration Clients</h2>
      <Notice msg={{ kind: 'info', text: 'Nothing calls Mizizi until that is agreed. No integration client is set up from this console yet, and the MIZIZI notification channel stays disabled.' }} />
      <Resource res={res} isEmpty={(d) => asList(d, 'clients').length === 0} empty="No integration clients. This list is empty by default.">
        {(d) => <div className="cn-card"><ReportTable data={asList(d, 'clients')} /></div>}
      </Resource>
    </div>
  );
}
