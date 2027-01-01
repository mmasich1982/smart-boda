// admin-console/src/pages/canteen/Suppliers.jsx
// Suppliers (name, contact, phone, email): the Administrator can see them. Only the Business Owner adds or changes them, in the app.
import React from 'react';
import { useParams } from 'react-router-dom';
import { listSuppliers } from '../../api/canteen';
import { useCanteenResource, asList } from './useCanteenResource';
import { Resource } from './ui';

export default function Suppliers() {
  const { businessId } = useParams();
  const res = useCanteenResource(() => listSuppliers(businessId), [businessId]);
  return (
    <div>
      <h2>Suppliers</h2>
      <p className="muted">Who the canteen buys from. Only the Business Owner adds or changes suppliers, in the Smart Bizna app.</p>
      <Resource res={res} isEmpty={(d) => asList(d).length === 0} empty="No suppliers yet.">
        {(d) => (
          <div className="cn-card cn-table">
            <table>
              <thead><tr><th>Name</th><th>Contact</th><th>Phone</th><th>Email</th><th>Status</th></tr></thead>
              <tbody>
                {asList(d).map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td><td>{s.contact_name || '-'}</td><td>{s.phone || '-'}</td><td>{s.email || '-'}</td>
                    <td><span className={`cn-badge ${s.active === false ? 'red' : 'green'}`}>{s.active === false ? 'Off' : 'On'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Resource>
    </div>
  );
}
