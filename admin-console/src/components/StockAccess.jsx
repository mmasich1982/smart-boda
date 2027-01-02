// admin-console/src/components/StockAccess.jsx
// Items and Stock for one Sales/Service Person in one business, set on the Business Owner's behalf. All off until switched on; the menus show only when
// the main switch is on; "Add new supplier" and "See buying prices" stand on their own. Reports are never given. Each tick is saved by itself.
import React from 'react';

const MENUS = [['items', 'Item'], ['add_item', 'Add item'], ['stock_count', 'Stock count'], ['write_off', 'Write-off'], ['suggested_order', 'Suggested order'], ['suppliers', 'Suppliers']];
const EXTRAS = [['add_supplier', 'Add new supplier'], ['buying_prices', 'See buying prices']];

export default function StockAccess({ user, itemList, onChange }) {
  const a = user.stock_access || {};
  const box = (key, label) => (
    <label key={key} style={{ marginRight: 12, whiteSpace: 'nowrap' }}>
      <input type="checkbox" aria-label={`${label} for ${user.full_name}`} checked={!!a[key]} onChange={() => onChange(key, !a[key])} /> {label}
    </label>);
  return (
    <div style={{ marginTop: 8 }}>
      <strong>{user.full_name}</strong>
      <div>{itemList && box('items_stock', 'Items and Stock')}{EXTRAS.map(([k, l]) => box(k, l))}</div>
      {itemList && a.items_stock && <div style={{ marginLeft: 24 }}>{MENUS.map(([k, l]) => box(k, l))}</div>}
    </div>);
}
