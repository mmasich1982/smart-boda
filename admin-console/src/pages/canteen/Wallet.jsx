// admin-console/src/pages/canteen/Wallet.jsx
// Wallet: the students' balances, one student's latest wallet movements, and the ONE-OFF opening balance. (Reports are on the Owner's phone only.)
// The Smart Bizna Admin has NO top-up and NO refund here: those belong to the school's own staff and Owner.
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { getStudentWallet, listStudents, postOpeningBalance, newClientId } from '../../api/canteen';
import { useCanteenResource, asList, errMsg } from './useCanteenResource';
import { Resource, Notice, Field, Loading, ErrorBox, money } from './ui';
import ReportTable from './ReportTable';

const cols = (...pairs) => pairs.map(([key, label]) => ({ key, label }));
const BALANCE_COLUMNS = cols(['student', 'Student'], ['admission_no', 'Adm no'], ['balance', 'Balance'], ['held', 'Held for pre-orders']);
const MOVEMENT_COLUMNS = cols(['when', 'When'], ['kind', 'Kind'], ['amount', 'Amount'], ['balance_after', 'Balance'], ['receipt_no', 'Receipt'], ['note', 'Note']);

function StudentPicker({ businessId, value, onChange }) {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const res = useCanteenResource(() => listStudents(businessId, term ? { q: term } : undefined), [businessId, term]);
  const list = asList(res.data, 'students');
  return (
    <>
      <Field label="Find a student" hint="Search by name or admission number, then press Search.">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setTerm(q.trim()); } }} />
      </Field>
      <button type="button" className="secondary" onClick={() => setTerm(q.trim())}>Search</button>
      <Field label="Student" hint={res.loading ? 'Loading students…' : (res.error || (list.length === 0 ? 'No student found.' : ''))}>
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose…</option>
          {list.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.admission_no})</option>)}
        </select>
      </Field>
    </>
  );
}

function Balances({ businessId }) {
  const res = useCanteenResource(() => listStudents(businessId, { limit: 5000 }), [businessId]);
  const rows = asList(res.data, 'students').filter((s) => Number(s.wallet_balance))
    .map((s) => ({ student: s.full_name, admission_no: s.admission_no, balance: Number(s.wallet_balance), held: Number(s.held_amount) || 0 }));
  return (
    <div>
      <p className="muted">What the canteen owes students: the wallet money held for them.</p>
      <button className="secondary" onClick={res.refresh} style={{ marginBottom: 10 }}>Refresh</button>
      <Resource res={res}>{() => <div className="cn-card"><ReportTable data={{ columns: BALANCE_COLUMNS, rows, totals: {} }} empty="No wallet balances yet." /></div>}</Resource>
    </div>
  );
}

function Ledger({ businessId }) {
  const [studentId, setStudentId] = useState('');
  const [shown, setShown] = useState('');
  const wallet = useCanteenResource(() => (shown ? getStudentWallet(businessId, shown) : Promise.resolve(null)), [businessId, shown]);
  const s = wallet.data;
  const rows = ((s && s.txns) || []).map((t) => ({ when: t.at, kind: t.kind, amount: t.amount, balance_after: t.balance_after, receipt_no: t.receipt_no, note: t.note }));
  return (
    <div>
      <p className="muted">One student's latest wallet movements, with receipt numbers.</p>
      <div className="cn-card cn-row">
        <StudentPicker businessId={businessId} value={studentId} onChange={setStudentId} />
        <button className="cn-btn" disabled={!studentId} onClick={() => setShown(studentId)}>Show ledger</button>
      </div>
      {!shown && <div className="cn-empty">Choose a student to see the ledger.</div>}
      {shown && (
        <div className="cn-card">
          {wallet.loading && !s && <Loading />}
          {wallet.error && <ErrorBox message={wallet.error} onRetry={wallet.refresh} />}
          {s && typeof s === 'object' && (
            <>
              <p>
                <span className="cn-badge green">Balance {money(s.balance)}</span>{' '}
                <span className="cn-badge gold">Held {money(s.held)}</span>{' '}
                <span className="cn-badge">Points {s.points ?? 0}</span>
              </p>
              <ReportTable data={{ columns: MOVEMENT_COLUMNS, rows, totals: {} }} empty="No wallet movements for this student." />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function OpeningBalance({ businessId }) {
  const [studentId, setStudentId] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [sure, setSure] = useState(false);
  const [clientId, setClientId] = useState(newClientId());
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const amt = Number(amount);
    if (!studentId) { setMsg({ ok: false, text: 'Choose the student.' }); return; }
    if (!(amt > 0)) { setMsg({ ok: false, text: 'Type an amount greater than zero.' }); return; }
    if (!note.trim()) { setMsg({ ok: false, text: 'A note is required, for example "Balance carried over from the old exercise book".' }); return; }
    if (!sure) { setMsg({ ok: false, text: 'Tick the box to confirm you understand this is one-off and audited.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await postOpeningBalance(businessId, { client_id: clientId, student_id: studentId, amount: Math.round(amt * 100) / 100, note: note.trim() });
      const dup = r && r.status === 'duplicate';
      setMsg({ ok: true, text: `${dup ? 'This opening balance was already recorded (nothing was added twice).' : 'Opening balance recorded.'}${r && r.balance_after !== undefined ? ` New balance: ${money(r.balance_after)}.` : ''}` });
      setClientId(newClientId()); setAmount(''); setNote(''); setSure(false);
    } catch (err) { setMsg({ ok: false, text: errMsg(err, 'The opening balance was not recorded.') }); }
    finally { setBusy(false); }
  }

  return (
    <form className="cn-card" onSubmit={submit}>
      <div className="cn-msg warn" role="note">
        <b>One-off opening balance.</b> Use this only to bring a student's existing money onto Smart Bizna when the canteen starts. It is flagged, audited,
        and the school Owner is notified. There is no top-up or refund here: top-ups are taken at the canteen by authorised staff, and refunds are done by the Owner.
      </div>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <div className="cn-row"><StudentPicker businessId={businessId} value={studentId} onChange={setStudentId} /></div>
      <div className="cn-row">
        <Field label="Amount (KSh)"><input type="number" min="0.01" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Note (required)"><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
        <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
        <span>I understand this is a one-off entry that is audited and the Owner will be told.</span>
      </label>
      <button className="cn-btn purple" disabled={busy}>{busy ? 'Saving…' : 'Record opening balance'}</button>
    </form>
  );
}

const TABS = [['balances', 'Balances'], ['ledger', 'Student ledger'], ['opening', 'Opening balance']];

export default function Wallet() {
  const { businessId } = useParams();
  const [tab, setTab] = useState('balances');
  return (
    <div>
      <h2>Wallet</h2>
      <div className="cn-seg" role="tablist" aria-label="Wallet views">
        {TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      {tab === 'balances' && <Balances businessId={businessId} />}
      {tab === 'ledger' && <Ledger businessId={businessId} />}
      {tab === 'opening' && <OpeningBalance businessId={businessId} />}
    </div>
  );
}
