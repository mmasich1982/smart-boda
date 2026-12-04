// admin-console/src/pages/canteen/StudentImport.jsx
// CSV import: paste or choose a file, run a DRY RUN to preview (created / updated / error rows), then import for real.
import React, { useRef, useState } from 'react';
import { importStudents } from '../../api/canteen';
import { errMsg } from './useCanteenResource';
import { Notice } from './ui';

const SAMPLE = 'admission_no,full_name,class_name,level,student_mobile,guardian1_name,guardian1_mobile\n';

export default function StudentImport({ businessId, onImported, onClose }) {
  const [csv, setCsv] = useState('');
  const [result, setResult] = useState(null);
  const [previewOf, setPreviewOf] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  function onFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => { setCsv(String(r.result)); setResult(null); setPreviewOf(''); };
    r.onerror = () => setMsg({ ok: false, text: 'The file could not be read.' });
    r.readAsText(f);
  }

  async function run(dry) {
    if (!csv.trim()) { setMsg({ ok: false, text: 'Paste the CSV text or choose a CSV file first.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await importStudents(businessId, csv, dry);
      setResult({ ...r, dry });
      if (dry) setPreviewOf(csv);
      else { setMsg({ ok: true, text: `Import done: ${r.created ?? 0} created, ${r.updated ?? 0} updated.` }); onImported(); }
    } catch (err) { setMsg({ ok: false, text: errMsg(err, 'The import failed.') }); }
    finally { setBusy(false); }
  }

  const errors = (result && result.errors) || [];
  const previewed = result && result.dry && previewOf === csv;
  return (
    <div className="cn-card">
      <h3 style={{ marginTop: 0 }}>Import students from CSV</h3>
      <p className="muted">First line is the header, for example: <code>{SAMPLE.trim()}</code>. Run the preview first: nothing is saved until you press Import.</p>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" onChange={onFile} aria-label="Choose a CSV file" />
      <textarea className="cn-in" rows={8} style={{ width: '100%', marginTop: 8, fontFamily: 'monospace' }} aria-label="CSV text" value={csv} onChange={(e) => { setCsv(e.target.value); setResult(null); }} placeholder={SAMPLE} />
      <div className="cn-row" style={{ marginTop: 8 }}>
        <button className="cn-btn purple" disabled={busy} onClick={() => run(true)}>{busy ? 'Working…' : 'Preview (dry run)'}</button>
        <button className="cn-btn" disabled={busy || !previewed} onClick={() => run(false)}>Import now</button>
        <button className="secondary" onClick={onClose}>Close</button>
      </div>
      {result && (
        <div className={`cn-msg ${errors.length ? 'warn' : 'info'}`}>
          <b>{result.dry ? 'Preview' : 'Result'}:</b> {result.created ?? 0} to create, {result.updated ?? 0} to update, {errors.length} row{errors.length === 1 ? '' : 's'} with errors.
          {result.dry && errors.length > 0 && ' Rows with errors are skipped on import; fix them and preview again if you want them included.'}
        </div>
      )}
      {errors.length > 0 && (
        <div className="cn-table"><table>
          <thead><tr><th>Row</th><th>Problem</th></tr></thead>
          <tbody>{errors.map((er, i) => <tr key={i}><td>{er.row}</td><td>{er.message}</td></tr>)}</tbody>
        </table></div>
      )}
    </div>
  );
}
