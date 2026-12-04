// rider-app/src/screens/canteen/CanteenStudentFormScreen.js
// SMART BIZNA RELEASE 5.0: add or edit a STUDENT, with the guardians (at most TWO) and the wallet. Needs can_manage_students and the internet.
// The daily limit, the per-purchase limit and the blocked items are the OWNER's: a Sales/Service Person never sees those fields and the app never sends them
// (the server also refuses with LIMITS_OWNER_ONLY). Removing a guardian is the Owner's.
import React, { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Field, Btn, Banner, Card, Row, Section, Hint, C, s } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { LoadState, ChoiceChips, ListRow, OfflineNote } from '../../components/canteen/CanteenUI';
import { isOwner } from '../../utils/canteenRules';
import { kes } from '../../utils/businessFormat';

const BLANK = { admission_no: '', full_name: '', class_name: '', level: 'SCHOOL', student_app_enabled: false, student_mobile: '', whatsapp_consent: false, allergy_note: '', daily_limit: '', per_txn_limit: '', blocked_item_ids: [] };
const BLANK_G = { full_name: '', mobile_number: '', email: '', relationship: '', position: 1, whatsapp_opt_in: false };
const num = (v) => { const n = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(n) && n >= 0 ? n : null; };

export default function CanteenStudentFormScreen({ navigation, route }) {
  const { t } = useCT();
  const c = useCanteen();
  const owner = isOwner(c.profile);
  const given = route && route.params && route.params.student;
  const [id, setId] = useState(given ? given.id : null);
  const [f, setF] = useState({ ...BLANK, ...(given || {}), daily_limit: given && given.daily_limit != null ? String(given.daily_limit) : '', per_txn_limit: given && given.per_txn_limit != null ? String(given.per_txn_limit) : '' });
  const [guardians, setGuardians] = useState((given && given.guardians) || []);
  const [g, setG] = useState(BLANK_G);
  const [ok, setOk] = useState(null);
  const save = useSubmit('student');
  const gsub = useSubmit('guardian');
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const yn = [{ key: true, label: t('common.yes') }, { key: false, label: t('common.no') }];

  const detail = useLoad(async () => (id && c.client && c.online ? c.client.get(`/students/${id}`).catch(() => null) : null), [id, c.client, c.online]);
  useEffect(() => { const d = detail.data; if (d && d.id) { setGuardians(d.guardians || []); setF((x) => ({ ...x, ...d, daily_limit: d.daily_limit != null ? String(d.daily_limit) : '', per_txn_limit: d.per_txn_limit != null ? String(d.per_txn_limit) : '' })); } }, [detail.data]);
  const wallet = useLoad(async () => (id && c.client && c.online ? c.client.get(`/students/${id}/wallet`).catch(() => null) : null), [id, c.client, c.online]);

  const submit = async () => {
    setOk(null);
    const body = { admission_no: f.admission_no.trim(), full_name: f.full_name.trim(), class_name: f.class_name.trim(), level: f.level, student_app_enabled: !!f.student_app_enabled,
      student_mobile: f.student_mobile.trim() || null, whatsapp_consent: !!f.whatsapp_consent, allergy_note: f.allergy_note.trim() || null };
    if (owner) { body.daily_limit = num(f.daily_limit); body.per_txn_limit = num(f.per_txn_limit); body.blocked_item_ids = f.blocked_item_ids || []; }
    const r = await save.run(async () => (id ? c.client.patch(`/students/${id}`, body) : c.client.post('/students', body)));
    if (r) { if (r.id) setId(r.id); setOk(t('common.saved')); if (!id && r.id) navigation.setParams({ student: { ...r } }); }
  };
  const addGuardian = async () => {
    const r = await gsub.run(() => c.client.post(`/students/${id}/guardians`, { ...g, position: guardians.length + 1, full_name: g.full_name.trim(), mobile_number: g.mobile_number.replace(/[\s-]/g, ''), email: g.email.trim() || null, relationship: g.relationship.trim() || null }));
    if (r) { setGuardians((l) => l.concat([{ ...g, id: r.id || r.guardian_id }])); setG({ ...BLANK_G, position: 2 }); detail.reload(); }
  };
  const removeGuardian = async (gid) => { try { await c.client.del(`/students/${id}/guardians/${gid}`); setGuardians((l) => l.filter((x) => (x.id || x.guardian_id) !== gid)); } catch (e) { gsub.setError(e); } };
  const items = ((c.boot && c.boot.items) || []).filter((i) => i.active !== false);
  const toggleItem = (iid) => set('blocked_item_ids')((f.blocked_item_ids || []).includes(iid) ? f.blocked_item_ids.filter((x) => x !== iid) : (f.blocked_item_ids || []).concat([iid]));

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('CanteenStudents')} label={`← ${t('common.back')}`} />
      <Title>{id ? t('students.edit') : t('students.add')}</Title>
      <OfflineNote online={c.online} t={t} onlineOnly />
      <Field label={t('students.admission')} value={f.admission_no} onChangeText={set('admission_no')} maxLength={30} />
      <Field label={t('students.name')} value={f.full_name} onChangeText={set('full_name')} maxLength={100} />
      <Field label={t('students.class')} value={f.class_name} onChangeText={set('class_name')} maxLength={40} />
      <ChoiceChips label={t('students.level')} value={f.level} onChange={set('level')} options={[{ key: 'SCHOOL', label: t('outlet.school') }, { key: 'UNIVERSITY', label: t('outlet.university') }]} />
      <ChoiceChips label={t('students.app_on')} value={!!f.student_app_enabled} onChange={set('student_app_enabled')} options={yn} />
      {f.student_app_enabled ? <Field label={t('students.mobile')} value={f.student_mobile || ''} onChangeText={set('student_mobile')} keyboardType="phone-pad" /> : null}
      <ChoiceChips label={t('students.whatsapp')} value={!!f.whatsapp_consent} onChange={set('whatsapp_consent')} options={yn} />
      <Field label={t('students.allergy')} value={f.allergy_note || ''} onChangeText={set('allergy_note')} maxLength={200} multiline />
      {owner ? (
        <Card>
          <Text style={s.label}>{t('students.limits')}</Text>
          <Field label={t('students.daily_limit')} value={f.daily_limit} onChangeText={set('daily_limit')} keyboardType="decimal-pad" />
          <Field label={t('students.txn_limit')} value={f.per_txn_limit} onChangeText={set('per_txn_limit')} keyboardType="decimal-pad" />
          <ChoiceChips label={t('students.blocked')} value={null} onChange={toggleItem} options={items.map((i) => ({ key: i.id, label: `${(f.blocked_item_ids || []).includes(i.id) ? '⛔ ' : ''}${i.name}` }))} />
        </Card>
      ) : <Hint>{t('students.limits_owner')}</Hint>}
      {save.error ? <Banner tone="red" text={errMsg(t, save.error)} /> : null}
      {ok ? <Banner tone="green" text={ok} /> : null}
      <Btn label={save.busy ? t('common.wait') : t('common.save')} onPress={submit} disabled={save.busy || !c.online || !f.full_name.trim() || !f.admission_no.trim()} />

      {id ? (
        <View>
          <Section>{t('students.wallet')}</Section>
          <LoadState loading={wallet.loading} error={null} t={t} hasData={!!wallet.data} empty={!wallet.data && !wallet.loading} emptyText={t('common.empty')}>
            {wallet.data ? <Card><Row k={t('wallet.balance')} v={kes(wallet.data.balance)} bold /><Row k={t('wallet.held')} v={kes(wallet.data.held)} /><Row k={t('wallet.points')} v={String(wallet.data.points || 0)} /></Card> : null}
          </LoadState>
          <Section>{t('students.guardians')} ({guardians.length}/2)</Section>
          <Card>
            {guardians.map((x) => (
              <View key={x.id || x.guardian_id || x.mobile_number}>
                <ListRow title={x.full_name} sub={[x.mobile_number, x.relationship].filter(Boolean).join(' · ')} />
                {owner ? <Btn label={t('common.remove')} kind="ghost" small onPress={() => removeGuardian(x.id || x.guardian_id)} /> : null}
              </View>
            ))}
            {guardians.length >= 2 ? <Hint>{t('students.two_max')}</Hint> : (
              <View>
                <Field label={t('students.g_name')} value={g.full_name} onChangeText={(v) => setG({ ...g, full_name: v })} />
                <Field label={t('students.g_mobile')} value={g.mobile_number} onChangeText={(v) => setG({ ...g, mobile_number: v })} keyboardType="phone-pad" />
                <Field label={t('students.g_email')} value={g.email} onChangeText={(v) => setG({ ...g, email: v })} autoCapitalize="none" keyboardType="email-address" />
                <Field label={t('students.g_rel')} value={g.relationship} onChangeText={(v) => setG({ ...g, relationship: v })} />
                <ChoiceChips label={t('students.g_wa')} value={!!g.whatsapp_opt_in} onChange={(v) => setG({ ...g, whatsapp_opt_in: v })} options={yn} />
                {gsub.error ? <Banner tone="red" text={errMsg(t, gsub.error)} /> : null}
                <Btn label={t('students.g_add')} onPress={addGuardian} disabled={gsub.busy || !c.online || g.full_name.trim().length < 2 || !g.mobile_number.trim()} />
              </View>
            )}
          </Card>
        </View>
      ) : <Hint>{t('students.save_first')}</Hint>}
    </Screen>
  );
}
