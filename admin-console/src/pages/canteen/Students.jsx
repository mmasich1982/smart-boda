// admin-console/src/pages/canteen/Students.jsx
// Students: search, add / edit (with guardians, limits, blocked items, WhatsApp consent) and CSV import.
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { listStudents, listItems, listCategories } from '../../api/canteen';
import { useCanteenResource, asList } from './useCanteenResource';
import { Resource, Notice, money } from './ui';
import StudentForm from './StudentForm';
import StudentImport from './StudentImport';

export default function Students() {
  const { businessId } = useParams();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [mode, setMode] = useState(null); // null | 'form' | 'import'
  const [editing, setEditing] = useState(null);
  const res = useCanteenResource(() => listStudents(businessId, term ? { q: term } : undefined), [businessId, term]);
  const refs = useCanteenResource(() => Promise.all([listItems(businessId), listCategories(businessId)]), [businessId]);
  const items = asList(refs.data && refs.data[0]);
  const categories = asList(refs.data && refs.data[1]);

  return (
    <div>
      <h2>Students</h2>
      <p className="muted">Limits and blocked items are set here because the school controls them; till staff and parents cannot change them.</p>
      <div className="cn-row">
        <form onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }} className="cn-row" style={{ margin: 0 }}>
          <input className="cn-in" placeholder="Search name or admission no" aria-label="Search students" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="secondary">Search</button>
          {term && <button type="button" className="secondary" onClick={() => { setQ(''); setTerm(''); }}>Clear</button>}
        </form>
        <button className="cn-btn" onClick={() => { setEditing(null); setMode('form'); }}>Add a student</button>
        <button className="cn-btn purple" onClick={() => setMode('import')}>Import CSV</button>
      </div>
      {refs.error && <Notice msg={{ ok: false, text: `Items and categories could not be loaded for the blocked-items lists: ${refs.error}` }} />}
      {mode === 'import' && <StudentImport businessId={businessId} onImported={res.refresh} onClose={() => setMode(null)} />}
      {mode === 'form' && <StudentForm key={editing ? editing.id : 'new'} businessId={businessId} student={editing} items={items} categories={categories} onSaved={res.refresh} onClose={() => setMode(null)} />}
      <Resource res={res} isEmpty={(d) => asList(d, 'students').length === 0} empty={term ? 'No student matches that search.' : 'No students yet. Add one or import a CSV.'}>
        {(d) => (
          <div className="cn-card cn-table">
            <table>
              <thead><tr><th>Adm. no</th><th>Name</th><th>Class</th><th>Level</th><th>Daily limit</th><th>Blocked</th><th>Guardians</th><th>WhatsApp</th><th /></tr></thead>
              <tbody>
                {asList(d, 'students').map((s) => (
                  <tr key={s.id}>
                    <td>{s.admission_no}</td><td>{s.full_name}</td><td>{s.class_name || '-'}</td><td>{s.level || '-'}</td>
                    <td>{s.daily_limit != null ? money(s.daily_limit) : 'None'}</td>
                    <td>{(s.blocked_item_ids || []).length + (s.blocked_category_ids || []).length || '-'}</td>
                    <td>{(s.guardians || []).length}</td>
                    <td>{s.whatsapp_consent ? 'Consent' : 'No'}</td>
                    <td><button className="secondary" onClick={() => { setEditing(s); setMode('form'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Resource>
    </div>
  );
}
