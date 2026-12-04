// rider-app/src/screens/family/FamilySignInScreen.js
// SMART BIZNA RELEASE 5.0: Parent / Student sign-in. Mobile number + PIN against /parent/v1/auth/login or /student/v1/auth/login.
// First time: "Create my PIN" calls auth/set-pin (the number must be one the school registered; for students, only when the Student app is On for them), then signs in.
// This is NOT the Smart Bizna staff sign-in: it keeps its own token and never touches the rider's session.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Sub, Field, Btn, Banner, Hint } from '../business/BizUI';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { BrandBar } from '../../components/canteen/CanteenUI';
import { ChoiceChips } from '../../components/canteen/CanteenUI';

export default function FamilySignInScreen({ client, kind, onSignedIn, onBack }) {
  const { t } = useCT();
  const [mobile, setMobile] = useState('');
  const [pin, setPin] = useState('');
  const [first, setFirst] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [problem, setProblem] = useState(null);
  const ok = mobile.replace(/\D/g, '').length >= 9 && /^\d{4,6}$/.test(pin);

  const submit = async () => {
    setErr(null); setProblem(null);
    if (!ok) return setProblem(t('family.need_both'));
    setBusy(true);
    try {
      const num = mobile.replace(/[\s-]/g, '');
      if (first) await client.setPin(num, pin);
      await client.login(num, pin);
      await onSignedIn();
    } catch (e) { setErr(e); } finally { setBusy(false); }
    return undefined;
  };

  return (
    <Screen>
      {onBack ? <BackLink onPress={onBack} label={`← ${t('common.back')}`} /> : null}
      <BrandBar level="SCHOOL" title={kind === 'parent' ? t('family.parent_title') : t('family.student_title')} sub={t('family.sub')} />
      <Title>{t('family.signin')}</Title>
      <Sub>{kind === 'parent' ? t('family.parent_hint') : t('family.student_hint')}</Sub>
      <ChoiceChips value={first} onChange={setFirst} options={[{ key: false, label: t('family.have_pin') }, { key: true, label: t('family.create_pin') }]} />
      <Field label={t('family.mobile')} value={mobile} onChangeText={setMobile} keyboardType="phone-pad" placeholder="0712 345 678" />
      <Field label={t('family.pin')} value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" secureTextEntry maxLength={6} hint={first ? t('family.pin_rule') : undefined} />
      {problem ? <Banner tone="red" text={problem} /> : null}
      {err ? <Banner tone="red" text={err.status === 401 ? t('family.bad_login') : errMsg(t, err)} /> : null}
      <Btn label={busy ? t('common.wait') : first ? t('family.create_pin') : t('family.signin')} onPress={submit} disabled={busy} />
      <Hint>{t('family.view_only')}</Hint>
    </Screen>
  );
}
