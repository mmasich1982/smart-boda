// admin-console/src/pages/canteen/CanteenHome.jsx
// School Canteen > business picker: choose which school canteen to configure. The choice lives in the URL (/canteen/:businessId/...).
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { listCanteenBusinesses, loadStarterCatalogue } from '../../api/canteen';
import { useCanteenResource, asList, errMsg } from './useCanteenResource';
import { Resource, Notice } from './ui';

export default function CanteenHome() {
  const [q, setQ] = useState('');
  const res = useCanteenResource(() => listCanteenBusinesses(), []);
  const [msg, setMsg] = useState(null);
  const [busyId, setBusyId] = useState(null);

  async function starter(b) {
    if (!window.confirm(`Load the 27-product starter list (no prices, no pictures) into ${b.name}?`)) return;
    setBusyId(b.id); setMsg(null);
    try {
      await loadStarterCatalogue(b.id);
      setMsg({ ok: true, text: `Starter catalogue loaded into ${b.name}. Now set prices and pictures.` });
      res.refresh();
    } catch (e) { setMsg({ ok: false, text: errMsg(e, 'The starter catalogue could not be loaded.') }); }
    finally { setBusyId(null); }
  }
  return (
    <div className="page cn">
      <h1>School Canteen / Tuck Shop</h1>
      <p className="muted">Pick a school canteen to set up its catalogue, price list, students, wallets and settings. Register a new canteen under Register a Business, choosing the business type School Canteen.</p>
      <input className="cn-in" placeholder="Search canteens…" aria-label="Search canteens" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 12, minWidth: 260 }} />
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <Resource res={res} isEmpty={(d) => asList(d, 'businesses').length === 0} empty="No school canteen businesses yet. Register one with the business type School Canteen.">
        {(d) => {
          const rows = asList(d, 'businesses').filter((b) => (b.name || '').toLowerCase().includes(q.trim().toLowerCase()));
          if (!rows.length) return <p className="muted">No canteen matches that search.</p>;
          return (
            <div className="cn-tiles">
              {rows.map((b) => (
                <div key={b.id} className="cn-tile">
                  <Link to={`/canteen/${b.id}/items`} style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
                    <b>{b.name}</b>
                    <div className="muted">{b.outlets_count ?? 0} outlet{b.outlets_count === 1 ? '' : 's'}</div>
                  </Link>
                  <button type="button" className="secondary" style={{ marginTop: 10 }} disabled={busyId === b.id} onClick={() => starter(b)}>
                    {busyId === b.id ? 'Loading…' : 'Load starter catalogue'}
                  </button>
                </div>
              ))}
            </div>
          );
        }}
      </Resource>
    </div>
  );
}
