// SMART BIZNA RELEASE 5.5 build 2: the sale mode (chosen by the Administrator) and the six Team permissions, in the words used in the app.
//admin-console/src/components/SaleModeSelect.jsx
import React from 'react';

export const SALE_MODES = [['CALCULATOR', 'Calculator'], ['ITEMS', 'Stock / Items'], ['BOTH', 'Both']];
export const TEAM_PERMISSIONS = [['sell', 'Sell'], ['receive_stock', 'Receive stock'], ['writeoff', 'Write-off'], ['count_stock', 'Count stock'], ['view_reports', 'View reports'], ['items_prices', 'Items and prices']];

export default function SaleModeSelect({ value, onChange, error, label = 'How are sales and purchases captured? *' }) {
  return (
    <label style={{ display: 'block', margin: '8px 0' }}>{label}
      <select aria-label="Sale mode" value={value || ''} onChange={(e) => onChange(e.target.value)} style={{ display: 'block', minWidth: 280, padding: 6 }}>
        {!value && <option value="">Choose…</option>}
        {SALE_MODES.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
      {error && <span role="alert" style={{ color: 'red' }}>{error}</span>}
    </label>
  );
}
