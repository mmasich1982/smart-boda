// admin-console/src/components/ItemsAndSuppliers.jsx
// Businesses and Users > Items and Suppliers (read only). The advice is worked out on this device (utils/itemsAdvice.js) for the
// Administrator to review and share with the business.
import React, { useEffect, useMemo, useState } from 'react';
import { getBusinessStock } from '../api/businesses';
import { analyse, adviceMessage, shillings } from '../utils/itemsAdvice';
import { errText } from './TriChoice';

const or = (v) => (v === null || v === undefined || v === '' ? '—' : v);

export default function ItemsAndSuppliers({ business }) {
  const [stock, setStock] = useState(null);
  const [error, setError] = useState(null);
  const [left, setLeft] = useState({});               // advice the Administrator has unticked
  const [shared, setShared] = useState(null);
  useEffect(() => {
    let live = true;
    getBusinessStock(business.id).then((d) => { if (live) setStock(d); }).catch((e) => { if (live) setError(errText(e, 'Could not load the items.')); });
    return () => { live = false; };
  }, [business.id]);
  const a = useMemo(() => (stock ? analyse(stock) : null), [stock]);

  if (error) return <p role="alert" style={{ color: 'red' }}>{error}</p>;
  if (!a) return <p className="muted">Loading…</p>;
  if (!a.rows.length && !a.suppliers.length) return <p className="muted">This business has no items or suppliers yet.</p>;
  const chosen = a.advice.filter((x) => !left[x.key]);
  const message = adviceMessage(business.business_name, chosen);
  async function copy() {
    try { await navigator.clipboard.writeText(message); setShared('Copied.'); } catch (e) { setShared('Could not copy. Select the text and copy it.'); }
  }

  return (
    <div style={{ marginTop: 10 }}>
      <p className="muted">{stock.as_of ? `Stock as of ${new Date(stock.as_of).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })}` : 'The Owner’s phone has not sent any quantities yet.'}
        {stock.waiting ? ` · ${stock.waiting} change${stock.waiting === 1 ? '' : 's'} waiting for the Owner’s phone` : ''}</p>
      <p><b>{a.totals.items}</b> items · <b>{a.totals.suppliers}</b> suppliers · Stock at buying price <b>{shillings(a.totals.stockCost)}</b> · at selling price <b>{shillings(a.totals.stockSelling)}</b></p>

      <h4>Advice to review and share</h4>
      {!a.advice.length && <p className="muted">Nothing to advise right now.</p>}
      {a.advice.map((x) => (
        <label key={x.key} style={{ display: 'block', color: '#1b5e20', background: '#e8f5e9', border: '1px solid #a5d6a7', borderRadius: 6, padding: 8, marginBottom: 6 }}>
          <input type="checkbox" checked={!left[x.key]} onChange={() => setLeft({ ...left, [x.key]: !left[x.key] })} /> <b>{x.title}.</b> {x.text}
        </label>))}
      {!a.recorded && <p className="muted">No daily records for the last 30 days yet, so sales are not analysed.</p>}
      {a.advice.length > 0 && (
        <p>
          <button className="primary" disabled={!chosen.length} onClick={copy}>Copy advice</button>{' '}
          {chosen.length > 0 && <a className="secondary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>}{' '}
          {shared && <span role="status">{shared}</span>}
        </p>)}

      <h4>Items</h4>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Item</th><th>Supplier</th><th>Buying price (average)</th><th>Selling price</th><th>Profit per unit</th><th>Margin</th><th>Available</th><th>Sold (30 days)</th></tr></thead>
          <tbody>
            {a.rows.map((r) => (
              <tr key={r.id}><td>{r.name}</td><td>{or(r.supplier)}</td><td>{or(r.cost)}</td><td>{r.price}</td><td>{or(r.margin)}</td>
                <td>{r.marginPct === null ? '—' : `${r.marginPct}%`}</td><td>{r.service ? 'Service' : or(r.qty)}</td><td>{r.sold30}</td></tr>))}
          </tbody>
        </table>
      </div>

      <h4>Suppliers</h4>
      {!a.suppliers.length ? <p className="muted">No suppliers recorded.</p> : (
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th>Supplier</th><th>Mobile</th><th>Email</th><th>Items supplied</th><th>Bought (30 days)</th><th>On credit (30 days)</th></tr></thead>
            <tbody>
              {a.suppliers.map((s) => (
                <tr key={s.id}><td>{s.name}{s.active ? '' : ' (off)'}</td><td>{or(s.phone)}</td><td>{or(s.email)}</td><td>{s.items.join(', ') || '—'}</td><td>{shillings(s.spend30)}</td><td>{shillings(s.owed30)}</td></tr>))}
            </tbody>
          </table>
        </div>)}
    </div>
  );
}
