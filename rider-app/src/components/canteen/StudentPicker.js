// rider-app/src/components/canteen/StudentPicker.js
// SMART BIZNA RELEASE 5.0: choose a student by name or admission number (GET /canteen/students/lookup?q=). Needed for Wallet sales, top-ups and pre-orders.
// The search needs the internet; offline it says so (the student list is not kept on the phone).
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Field, Card, Hint, Btn, Banner, Loading, ListRow, C, s } from './CanteenUI';
import { errMsg } from '../../hooks/useCanteenText';

export default function StudentPicker({ client, value, onChange, online, t, optional }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => {
    if (value || q.trim().length < 2 || !online) { setRows(null); return undefined; }
    let on = true; setBusy(true); setErr(null);
    const timer = setTimeout(async () => {
      try { const r = await client.get('/students/lookup', { q: q.trim() }); if (on) setRows(Array.isArray(r) ? r : (r && (r.items || r.students)) || []); }
      catch (e) { if (on) setErr(e); } finally { if (on) setBusy(false); }
    }, 300);
    return () => { on = false; clearTimeout(timer); };
  }, [q, value, online, client]);

  if (value) {
    return (
      <Card>
        <Text style={s.label}>{t('student.picked')}</Text>
        <Text style={{ fontSize: 16, fontWeight: '800', color: C.ink }}>{value.full_name}</Text>
        <Hint>{[value.admission_no, value.class_name].filter(Boolean).join(' · ')}</Hint>
        <View style={{ marginTop: 8 }}><Btn label={t('student.change')} kind="ghost" small onPress={() => { onChange(null); setQ(''); }} /></View>
      </Card>
    );
  }
  return (
    <Card>
      <Text style={s.label}>{t('student.pick')}{optional ? ` (${t('common.optional')})` : ''}</Text>
      {!online ? <Banner tone="amber" text={t('student.offline')} /> : null}
      <Field value={q} onChangeText={setQ} placeholder={t('student.search_ph')} editable={online} autoCapitalize="none" />
      {busy ? <Loading /> : null}
      {err ? <Banner tone="red" text={errMsg(t, err)} /> : null}
      {rows && !rows.length ? <Hint>{t('student.none')}</Hint> : null}
      {(rows || []).slice(0, 8).map((r) => (
        <ListRow key={r.id || r.student_id} title={r.full_name || r.name} sub={[r.admission_no, r.class_name].filter(Boolean).join(' · ')}
          onPress={() => onChange({ id: r.id || r.student_id, full_name: r.full_name || r.name, admission_no: r.admission_no, class_name: r.class_name, level: r.level })} />
      ))}
    </Card>
  );
}
