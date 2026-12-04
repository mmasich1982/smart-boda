// rider-app/src/screens/family/FamilyLink.js
// SMART BIZNA RELEASE 5.0: the small "Parent / Student sign in" link on the Smart Bizna Login screen. It opens the FamilyEntry screen (OnboardingNavigator), which is separate from
// the staff sign-in: parents and students sign in with the mobile number the school registered and a PIN, and never touch the rider session.
import React from 'react';
import { TouchableOpacity, Text } from 'react-native';
import { useCT } from '../../hooks/useCanteenText';

export default function FamilyLink({ navigation, disabled }) {
  const { t } = useCT();
  return (
    <TouchableOpacity onPress={() => navigation.navigate('FamilyEntry')} disabled={disabled} accessibilityRole="link" accessibilityLabel={t('family.link')}
      style={{ alignItems: 'center', paddingVertical: 10, marginHorizontal: 20 }}>
      <Text style={{ color: '#4b3d8e', fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' }}>{t('family.link')}</Text>
    </TouchableOpacity>
  );
}
