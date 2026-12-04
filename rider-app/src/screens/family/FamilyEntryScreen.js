// rider-app/src/screens/family/FamilyEntryScreen.js
// SMART BIZNA RELEASE 5.0: the entry for PARENTS and STUDENTS (a screen of the sign-in navigator, reached from "Parent / Student sign in" on the Login screen).
//   1. choose Parent or Student   2. sign in with mobile number + PIN (FamilySignInScreen, /parent/v1/auth/login or /student/v1/auth/login)
//   3. once signed in, the Parent app (ParentNavigator) or the Student app (StudentNavigator) opens. They get { client, kind, signOut, onExit } as props.
// A server 401 signs the person out and brings them back to the sign-in form (useFamilySession). Nothing here reads or changes the staff session.
import React, { useState } from 'react';
import { View } from 'react-native';
import { Screen, BackLink, Title, Sub, Btn } from '../business/BizUI';
import { BrandBar } from '../../components/canteen/CanteenUI';
import { useCT } from '../../hooks/useCanteenText';
import { useFamilySession } from '../../hooks/useFamily';
import FamilySignInScreen from './FamilySignInScreen';
import ParentNavigator from '../parent/ParentNavigator';
import StudentNavigator from '../student/StudentNavigator';

function Gate({ kind, onBack, onExit }) {
  const fam = useFamilySession(kind);
  if (!fam.ready) return <View style={{ flex: 1 }} />;
  if (!fam.signedIn) return <FamilySignInScreen client={fam.client} kind={kind} onSignedIn={fam.onSignedIn} onBack={onBack} />;
  const App = kind === 'parent' ? ParentNavigator : StudentNavigator;
  return <App client={fam.client} kind={kind} session={fam.session} signOut={fam.signOut} onExit={onExit} />;
}

export default function FamilyEntryScreen({ navigation }) {
  const { t } = useCT();
  const [kind, setKind] = useState(null);
  const leave = () => navigation.navigate('PinLogin');
  if (kind) return <Gate kind={kind} onBack={() => setKind(null)} onExit={() => { setKind(null); leave(); }} />;
  return (
    <Screen>
      <BackLink onPress={leave} label={`← ${t('common.back')}`} />
      <BrandBar level="SCHOOL" title={t('family.entry_title')} sub={t('family.sub')} />
      <Title>{t('family.entry_title')}</Title>
      <Sub>{t('family.entry_sub')}</Sub>
      <Btn label={t('family.parent_title')} onPress={() => setKind('parent')} />
      <Btn label={t('family.student_title')} kind="ghost" onPress={() => setKind('student')} />
    </Screen>
  );
}
