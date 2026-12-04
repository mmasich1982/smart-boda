// rider-app/src/components/canteen/PaymentPicker.js
// SMART BIZNA RELEASE 5.0: Cash / M-Pesa / Card / Lipa Later / Wallet. Wallet is greyed, with the reason written under it, when the phone is offline or no student is chosen.
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Hint, C, s } from './CanteenUI';
import { PAY_METHODS, PAY_LABEL_KEY, methodState } from '../../utils/canteenRules';

export default function PaymentPicker({ value, onChange, online, hasStudent, t }) {
  const wallet = methodState('WALLET', { online, hasStudent });
  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={s.label}>{t('sale.payment')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {PAY_METHODS.map((m) => {
          const st = methodState(m, { online, hasStudent });
          const on = value === m;
          return (
            <TouchableOpacity key={m} onPress={() => st.enabled && onChange(m)} disabled={!st.enabled} accessibilityRole="button" accessibilityState={{ selected: on, disabled: !st.enabled }}
              style={{ paddingHorizontal: 13, paddingVertical: 9, borderRadius: 999, backgroundColor: on ? C.asphalt : '#efede6', marginRight: 8, marginBottom: 8, opacity: st.enabled ? 1 : 0.4 }}>
              <Text style={{ fontWeight: '700', color: on ? C.white : C.ink }}>{t(PAY_LABEL_KEY[m])}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {!wallet.enabled ? <Hint>{t('pay.wallet')}: {t(wallet.reasonKey)}</Hint> : null}
    </View>
  );
}
