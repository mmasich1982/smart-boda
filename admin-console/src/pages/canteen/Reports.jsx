// admin-console/src/pages/canteen/Reports.jsx
// Reports: pick any report name, outlet and dates; the result is shown as a generic table of {title, columns, rows, totals}.
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { getReport, listOutlets, listStudents } from '../../api/canteen';
import { useCanteenResource, asList, errMsg } from './useCanteenResource';
import { Field, Loading, ErrorBox } from './ui';
import ReportTable from './ReportTable';

export const REPORT_NAMES = [
  'sales-by-item', 'sales-by-category', 'sales-by-outlet', 'sales-by-user', 'best-sellers', 'slow-movers',
  'stock-levels', 'stock-valuation', 'low-stock', 'expiring', 'expired', 'write-offs', 'stock-movements', 'variance',
  'wallet-liability', 'wallet-topups', 'wallet-statement', 'topup-cash-trail', 'low-balances', 'loyalty',
  'preorders', 'queries', 'profit', 'shift-closes', 'audit',
];

export default function Reports() {
  const { businessId } = useParams();
  const outlets = useCanteenResource(() => listOutlets(businessId), [businessId]);
  const students = useCanteenResource(() => listStudents(businessId), [businessId]);
  const [name, setName] = useState('sales-by-item');
  const [outletId, setOutletId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [studentId, setStudentId] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function run(e) {
    e.preventDefault();
    if (name === 'wallet-statement' && !studentId) { setError('Choose a student for the wallet statement.'); return; }
    if (from && to && from > to) { setError('The "from" date is after the "to" date.'); return; }
    const params = {};
    if (outletId) params.outlet_id = outletId;
    if (from) params.from = from;
    if (to) params.to = to;
    if (name === 'wallet-statement') params.student_id = studentId;
    setLoading(true); setError(''); setResult(null);
    try { setResult({ name, data: await getReport(businessId, name, params) }); }
    catch (err) { setError(errMsg(err, 'The report could not be loaded.')); }
    finally { setLoading(false); }
  }

  const outletList = asList(outlets.data);
  const studentList = asList(students.data, 'students');
  return (
    <div>
      <h2>Reports</h2>
      <p className="muted">Choose a report, then the outlet and dates if they apply. Leave the dates empty for the default period.</p>
      <form className="cn-card" onSubmit={run}>
        <div className="cn-row">
          <Field label="Report">
            <select value={name} onChange={(e) => setName(e.target.value)}>
              {REPORT_NAMES.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
          <Field label="Outlet">
            <select value={outletId} onChange={(e) => setOutletId(e.target.value)}>
              <option value="">All outlets</option>
              {outletList.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Field>
          <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          {name === 'wallet-statement' && (
            <Field label="Student" hint={students.loading ? 'Loading students…' : (students.error || '')}>
              <select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                <option value="">Choose…</option>
                {studentList.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.admission_no})</option>)}
              </select>
            </Field>
          )}
          <button className="cn-btn" disabled={loading}>{loading ? 'Loading…' : 'Show report'}</button>
        </div>
      </form>
      {outlets.error && <ErrorBox message={`Outlets could not be loaded: ${outlets.error}`} onRetry={outlets.refresh} />}
      {loading && <Loading text="Loading report…" />}
      {error && <ErrorBox message={error} />}
      {result && <div className="cn-card"><ReportTable data={result.data} /></div>}
      {!result && !loading && !error && <div className="cn-empty">Pick a report and press Show report.</div>}
    </div>
  );
}
