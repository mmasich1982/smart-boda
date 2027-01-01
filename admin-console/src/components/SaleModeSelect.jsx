// admin-console/src/components/SaleModeSelect.jsx
// SMART BIZNA RELEASE 5.5 build 2: the sale mode (chosen by the Administrator) and the three Team roles, in the words used in the app.
// Sell is always on; Business Purchases and Business Expenses are off until the Owner or the Administrator switches them on.
import React from 'react';

export const SALE_MODES = [['CALCULATOR', 'Calculator'], ['ITEMS', 'Stock / Items'], ['BOTH', 'Both']];
export const TEAM_ROLES = [['sell', 'Sell'], ['purchases', 'Business Purchases'], ['expenses', 'Business Expenses']];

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

export const OFFERINGS = [['BOTH', 'Goods and services'], ['GOODS', 'Goods only'], ['SERVICES', 'Services only']];

export function OfferingSelect({ value, onChange, label = 'What does the business sell?' }) {
  return (
    <label style={{ display: 'block', margin: '8px 0' }}>{label}
      <select aria-label="Goods or services" value={value || 'BOTH'} onChange={(e) => onChange(e.target.value)} style={{ display: 'block', minWidth: 280, padding: 6 }}>
        {OFFERINGS.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  );
}
