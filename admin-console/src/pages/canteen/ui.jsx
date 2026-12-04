// admin-console/src/pages/canteen/ui.jsx
// Small shared pieces for the canteen pages: loading / error / empty states, notices, fields, helpers.
import React from 'react';
import './canteen.css';

export function Loading({ text = 'Loading…' }) {
  return <p className="muted" role="status" aria-live="polite">{text}</p>;
}

export function ErrorBox({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="cn-msg err" role="alert">
      {message}{' '}
      {onRetry && <button type="button" className="secondary" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Empty({ children }) {
  return <div className="cn-empty">{children}</div>;
}

// Wraps a resource: shows loading, then error, then the children (render function receives the data).
export function Resource({ res, empty, isEmpty, children }) {
  if (res.loading && !res.data) return <Loading />;
  if (res.error) return <ErrorBox message={res.error} onRetry={res.refresh} />;
  if (isEmpty && isEmpty(res.data)) return <Empty>{empty || 'Nothing here yet.'}</Empty>;
  return children(res.data);
}

export function Notice({ msg, onClose }) {
  if (!msg) return null;
  return (
    <div className={`cn-msg ${msg.kind || (msg.ok ? 'ok' : 'err')}`} role={msg.ok === false ? 'alert' : 'status'}>
      {msg.text} {onClose && <button type="button" className="secondary" onClick={onClose}>OK</button>}
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="cn-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export const AUDIENCES = ['BOTH', 'SCHOOL', 'UNIVERSITY'];
export const LEVELS = ['SCHOOL', 'UNIVERSITY'];

export function money(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '-';
  return `KSh ${v.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Empty text box -> null, otherwise a number (NaN is returned as null).
export function numOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function fmtDate(s) {
  if (!s) return '-';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' });
}
