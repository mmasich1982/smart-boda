// admin-console/src/pages/canteen/ItemPrices.jsx
// Price list per outlet and supplier buying prices for one item (controlled by the item form).
import React from 'react';

export default function ItemPrices({ outlets, suppliers, prices, onPrices, supplierPrices, onSupplierPrices }) {
  const setSupplier = (i, patch) => onSupplierPrices(supplierPrices.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const usedIds = new Set(supplierPrices.map((r) => String(r.supplier_id)));
  const free = suppliers.filter((s) => !usedIds.has(String(s.id)));
  return (
    <div className="cn-card">
      <h3 style={{ marginTop: 0 }}>Selling price per outlet (KSh)</h3>
      {outlets.length === 0 ? <p className="muted">No outlets yet. Add an outlet under Outlets &amp; Settings first.</p> : (
        <div className="cn-row">
          {outlets.map((o) => (
            <label key={o.id} className="cn-field">
              <span>{o.name} <span className="cn-badge">{o.level}</span></span>
              <input type="number" min="0" step="0.01" inputMode="decimal" value={prices[o.id] ?? ''} onChange={(e) => onPrices({ ...prices, [o.id]: e.target.value })} placeholder="No price" />
            </label>
          ))}
        </div>
      )}
      <h3>Supplier buying prices (KSh)</h3>
      {supplierPrices.length === 0 && <p className="muted">No supplier prices yet.</p>}
      {supplierPrices.map((r, i) => (
        <div className="cn-row" key={r.supplier_id}>
          <div className="cn-field"><span>Supplier</span><b>{(suppliers.find((s) => String(s.id) === String(r.supplier_id)) || {}).name || `Supplier ${r.supplier_id}`}</b></div>
          <label className="cn-field"><span>Buying price</span><input type="number" min="0" step="0.01" inputMode="decimal" value={r.buy_price ?? ''} onChange={(e) => setSupplier(i, { buy_price: e.target.value })} /></label>
          <label className="cn-field"><span>Preferred</span><input type="checkbox" checked={!!r.preferred} onChange={(e) => onSupplierPrices(supplierPrices.map((x, k) => ({ ...x, preferred: k === i ? e.target.checked : (e.target.checked ? false : x.preferred) })))} /></label>
          <button type="button" className="secondary" onClick={() => onSupplierPrices(supplierPrices.filter((_, k) => k !== i))}>Remove</button>
        </div>
      ))}
      {free.length > 0 && (
        <label className="cn-field" style={{ maxWidth: 280 }}>
          <span>Add a supplier</span>
          <select value="" onChange={(e) => e.target.value && onSupplierPrices([...supplierPrices, { supplier_id: e.target.value, buy_price: '', preferred: supplierPrices.length === 0 }])}>
            <option value="">Choose…</option>
            {free.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
