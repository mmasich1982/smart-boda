// admin-console/src/components/StockView.jsx
// Read-only stock of one business (RELEASE 5.5 build 2 step 3). Quantities are as the Owner's phone last sent them.
import React, { useState } from 'react';
import { getBusinessStock } from '../api/businesses';
import { errText } from './TriChoice';

export default function StockView({ business }) {
  const [stock, setStock] = useState(null);
  const [error, setError] = useState(null);
  async function toggle() {
    if (stock) { setStock(null); return; }
    setError(null);
    try { setStock(await getBusinessStock(business.id)); } catch (err) { setError(errText(err, 'Could not load the stock.')); }
  }
  return (
    <div style={{ marginTop: 8 }}>
      <button className="secondary" onClick={toggle}>{stock ? 'Hide stock' : 'View stock'} ({business.business_name})</button>
      {error && <p role="alert" style={{ color: 'red' }}>{error}</p>}
      {stock && (
        <div style={{ overflowX: 'auto' }}>
          <p className="muted">{stock.as_of ? `Stock as of ${new Date(stock.as_of).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })}` : 'The Owner’s phone has not sent any quantities yet.'}
            {stock.waiting ? ` · ${stock.waiting} change${stock.waiting === 1 ? '' : 's'} waiting for the Owner’s phone` : ''}</p>
          <table>
            <thead><tr><th>Item</th><th>Category</th><th>Quantity</th><th>Selling price</th><th>Buying price (average)</th><th>Expiry</th></tr></thead>
            <tbody>
              {stock.items.map((i) => (
                <tr key={i.id}><td>{i.name}</td><td>{i.category}</td><td>{i.kind === 'SERVICE' ? 'Service' : i.quantity ?? '—'}</td><td>{i.price}</td><td>{i.avg_cost ?? '—'}</td><td>{i.expiry || '—'}</td></tr>))}
              {stock.items.length === 0 && <tr><td colSpan={6} className="muted">No items yet.</td></tr>}
            </tbody>
          </table>
        </div>)}
    </div>
  );
}
