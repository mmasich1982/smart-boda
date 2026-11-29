// rider-app/src/screens/business/BellButton.js
// RELEASE 4.4: the bell on the Business Owner's Home screen. A red number shows how many notices have not been read yet (99+ for more). It reads the notices kept on this phone,
// so it works offline and updates by itself (when the Home screen is shown again and every 15 seconds); a new notice appears as soon as a sync brings a fulfilled request.
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useBizData } from '../../hooks/useBusiness';
import store from '../../offline/businessRepository';
import { C } from './BizUI';

export default function BellButton({ onPress }) {
  const { data } = useBizData(async () => store.unreadNotificationCount());
  const n = data || 0;
  const label = n ? `Notifications. ${n} unread` : 'Notifications. None unread';
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID="bell" style={{ padding: 6 }}>
      <Text style={{ fontSize: 24 }}>🔔</Text>
      {n > 0 ? (
        <View testID="bell-badge" style={{ position: 'absolute', top: 0, right: 0, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
          <Text style={{ color: C.white, fontSize: 11, fontWeight: '800' }}>{n > 99 ? '99+' : n}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}
