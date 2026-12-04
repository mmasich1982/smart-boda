// admin-console/src/pages/canteen/ReportTable.jsx
// Generic table for the canteen report shape {title, columns:[{key,label}], rows:[...], totals}. Also accepts a bare array of objects.
import React from 'react';
import { Empty } from './ui';

function labelOf(key) {
  return String(key).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

export function normalizeReport(data) {
  if (Array.isArray(data)) return { title: '', columns: autoColumns(data), rows: data, totals: null };
  if (!data || typeof data !== 'object') return { title: '', columns: [], rows: [], totals: null };
  const rows = Array.isArray(data.rows) ? data.rows : (Array.isArray(data.items) ? data.items : (Array.isArray(data.outbox) ? data.outbox : []));
  const columns = Array.isArray(data.columns) && data.columns.length
    ? data.columns.map((c) => (typeof c === 'string' ? { key: c, label: labelOf(c) } : { key: c.key, label: c.label || labelOf(c.key) }))
    : autoColumns(rows);
  return { title: data.title || '', columns, rows, totals: data.totals ?? null };
}

function autoColumns(rows) {
  const keys = [];
  rows.slice(0, 50).forEach((r) => {
    if (r && typeof r === 'object' && !Array.isArray(r)) Object.keys(r).forEach((k) => { if (!keys.includes(k)) keys.push(k); });
  });
  return keys.map((k) => ({ key: k, label: labelOf(k) }));
}

export function cell(v) {
  if (v === null || v === undefined || v === '') return '-';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('en-KE') : v.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function valueAt(row, col, idx) {
  if (Array.isArray(row)) return row[idx];
  return row ? row[col.key] : undefined;
}

export default function ReportTable({ data, empty = 'No rows for these choices.' }) {
  const rep = normalizeReport(data);
  const t = rep.totals;
  const totalsIsMap = t && typeof t === 'object' && !Array.isArray(t);
  const hasColTotals = totalsIsMap && rep.columns.some((c) => t[c.key] !== undefined);
  return (
    <div>
      {rep.title && <h3>{rep.title}</h3>}
      {rep.rows.length === 0 ? <Empty>{empty}</Empty> : (
        <div className="cn-table">
          <table>
            <thead><tr>{rep.columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
            <tbody>
              {rep.rows.map((r, i) => (
                <tr key={i}>{rep.columns.map((c, j) => <td key={c.key}>{cell(valueAt(r, c, j))}</td>)}</tr>
              ))}
            </tbody>
            {hasColTotals && (
              <tfoot>
                <tr>{rep.columns.map((c, j) => <th key={c.key}>{j === 0 && t[c.key] === undefined ? 'Totals' : (t[c.key] === undefined ? '' : cell(t[c.key]))}</th>)}</tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {t && !hasColTotals && (
        <p className="muted">
          Totals: {totalsIsMap ? Object.entries(t).map(([k, v]) => `${labelOf(k)} ${cell(v)}`).join(' | ') : cell(t)}
        </p>
      )}
    </div>
  );
}
