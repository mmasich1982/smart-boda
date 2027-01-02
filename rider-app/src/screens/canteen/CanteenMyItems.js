// rider-app/src/screens/canteen/CanteenMyItems.js
// A canteen Sales/Service Person with "Add item": the Add item form, and under it the items they added themselves, which they may open and edit.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Card, Row, Btn, s } from '../business/BizUI';
import CanteenItemFormScreen from './CanteenItemFormScreen';
import { useCanteen } from '../../hooks/useCanteen';
import { kes } from '../../utils/businessFormat';

export default function CanteenMyItems({ navigation, me }) {
  const c = useCanteen();
  const [picked, setPicked] = useState(null);
  const mine = ((c.boot && c.boot.items) || []).filter((i) => i.pending || i.created_by === me);
  if (picked) {
    return (
      <View>
        <Btn label="← Add another item" kind="ghost" small onPress={() => setPicked(null)} />
        <CanteenItemFormScreen key={picked.id} navigation={navigation} route={{ params: { item: picked } }} />
      </View>
    );
  }
  return (
    <View>
      <CanteenItemFormScreen navigation={navigation} route={{ params: {} }} />
      {mine.length ? <Text style={s.label}>Items you added (tap to edit)</Text> : null}
      {mine.map((i) => (
        <Card key={i.id} onPress={() => setPicked(i)}>
          <Row k={i.name} v={i.price != null ? kes(i.price) : ''} bold />
        </Card>
      ))}
    </View>
  );
}
