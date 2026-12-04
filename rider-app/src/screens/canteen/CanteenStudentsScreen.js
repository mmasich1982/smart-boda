// rider-app/src/screens/canteen/CanteenStudentsScreen.js
// SMART BIZNA RELEASE 5.0: STUDENTS list and search (name or admission number). Any active user may look; adding needs can_manage_students.
// Importing a class list from a CSV file is done in the admin console only (stated on the screen). The student list needs the internet.
import React, { useState } from 'react';
import { Screen, BackLink, Title, Sub, Field, Btn, Card, Hint } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT } from '../../hooks/useCanteenText';
import { LoadState, ListRow, OfflineNote, PageNav } from '../../components/canteen/CanteenUI';
import { asList, isOwner } from '../../utils/canteenRules';

export default function CanteenStudentsScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const canAdd = isOwner(c.profile) || !!(c.perm && c.perm.can_manage_students);
  const res = useLoad(async () => {
    if (!c.client || !c.online) return null;
    const needle = q.trim();
    const r = needle.length >= 2 ? await c.client.get('/students/lookup', { q: needle }) : await c.client.get('/students', { page, page_size: 25 });
    return { rows: asList(r), pages: (r && r.pages) || 1 };
  }, [c.client, c.online, q, page]);

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <Title>{t('students.title')}</Title>
      <Sub>{t('students.csv_note')}</Sub>
      <OfflineNote online={c.online} t={t} onlineOnly />
      <Field value={q} onChangeText={(v) => { setQ(v); setPage(1); }} placeholder={t('student.search_ph')} autoCapitalize="none" />
      {canAdd ? <Btn label={`＋ ${t('students.add')}`} onPress={() => navigation.navigate('CanteenStudentForm', {})} disabled={!c.online} /> : null}
      <LoadState loading={res.loading && c.online} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={res.data && !res.data.rows.length} emptyText={t('student.none')}>
        <Card>
          {((res.data && res.data.rows) || []).map((r) => (
            <ListRow key={r.id || r.student_id} title={r.full_name || r.name} sub={[r.admission_no, r.class_name, r.level].filter(Boolean).join(' · ')}
              onPress={() => navigation.navigate('CanteenStudentForm', { student: { ...r, id: r.id || r.student_id } })} />
          ))}
        </Card>
        <PageNav page={page} pages={res.data ? res.data.pages : 1} onChange={setPage} t={t} />
      </LoadState>
      {!c.online ? <Hint>{t('student.offline')}</Hint> : null}
    </Screen>
  );
}
