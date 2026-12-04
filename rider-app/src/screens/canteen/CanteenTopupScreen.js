// rider-app/src/screens/canteen/CanteenTopupScreen.js
// SMART BIZNA RELEASE 5.0: WALLET TOP-UP (needs can_topup). ONLINE ONLY: it moves a student's money, so it never runs from a saved copy. Fields: student, received from,
// handed over by, hand-over receipt number, amount (and an optional note). POST /canteen/wallet/topup answers posted / pending_approval (above the school's approval limit,
// the Owner decides) / duplicate. The receipt number the server gives is shown big.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Sub, Field, Btn, Banner, Card, Row, C, s } from '../business/BizUI';
import { useCanteen } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { BrandBar, OfflineNote } from '../../components/canteen/CanteenUI';
import StudentPicker from '../../components/canteen/StudentPicker';
import { parseAmount } from '../../utils/canteenRules';
import { kes } from '../../utils/businessFormat';

const BLANK = { from: '', by: '', rno: '', amount: '', note: '' };

export default function CanteenTopupScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const [student, setStudent] = useState(null);
  const [f, setF] = useState(BLANK);
  const [result, setResult] = useState(null);
  const [problem, setProblem] = useState(null);
  const sub = useSubmit('topup');
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const amount = parseAmount(f.amount);

  const submit = async () => {
    setProblem(null); setResult(null);
    if (!student) return setProblem(t('err.STUDENT_REQUIRED'));
    if (f.from.trim().length < 2) return setProblem(t('topup.need_from'));
    if (f.by.trim().length < 2) return setProblem(t('topup.need_by'));
    if (!f.rno.trim()) return setProblem(t('topup.need_receipt'));
    if (!amount) return setProblem(t('topup.need_amount'));
    const r = await sub.run((client_id) => c.client.post('/wallet/topup', { client_id, student_id: student.id, amount, outlet_id: c.outlet && c.outlet.id, received_from: f.from.trim(),
      handed_over_by: f.by.trim(), handover_receipt_no: f.rno.trim(), note: f.note.trim() || undefined }));
    if (r) { setResult({ ...r, student: student.full_name, amount }); setStudent(null); setF(BLANK); }
  };

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <BrandBar level={c.outlet && c.outlet.level} title={t('topup.title')} sub={c.outlet ? c.outlet.name : ''} />
      <Sub>{t('topup.sub')}</Sub>
      <OfflineNote online={c.online} t={t} onlineOnly />
      {result ? (
        <Card>
          {result.status === 'pending_approval'
            ? <Banner tone="amber" text={`${t('topup.pending')} ${kes(result.amount)} · ${result.student}`} />
            : <Banner tone="green" text={result.status === 'duplicate' ? t('topup.duplicate') : t('topup.posted')} />}
          {result.receipt_no ? <Row k={t('receipt.number')} v={result.receipt_no} bold /> : null}
          {result.balance_after != null && result.status !== 'pending_approval' ? <Row k={t('wallet.balance_after')} v={kes(result.balance_after)} /> : null}
        </Card>
      ) : null}
      <StudentPicker client={c.client} value={student} onChange={setStudent} online={c.online} t={t} />
      <Field label={t('topup.from')} value={f.from} onChangeText={set('from')} maxLength={80} />
      <Field label={t('topup.by')} value={f.by} onChangeText={set('by')} maxLength={80} />
      <Field label={t('topup.receipt')} value={f.rno} onChangeText={set('rno')} maxLength={40} autoCapitalize="characters" />
      <Field label={t('topup.amount')} value={f.amount} onChangeText={set('amount')} keyboardType="decimal-pad" placeholder="0.00" />
      <Field label={t('common.note')} value={f.note} onChangeText={set('note')} maxLength={120} />
      {problem ? <Banner tone="red" text={problem} /> : null}
      {sub.error ? <Banner tone="red" text={errMsg(t, sub.error)} /> : null}
      <Btn label={sub.busy ? t('common.wait') : t('topup.submit')} onPress={submit} disabled={sub.busy || !c.online} />
    </Screen>
  );
}
