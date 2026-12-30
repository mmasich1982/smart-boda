// rider-app/src/screens/business/stock/CategorySelect.js
// SMART BIZNA RELEASE 5.5 build 2: a drop-down list of categories, with "New category" for one that is not in the list.
import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Field, s, C } from '../BizUI';

export default function CategorySelect({ value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const [own, setOwn] = useState(false);
  const all = value && !own && !options.includes(value) ? [value, ...options] : options;
  const choose = (v) => { setOpen(false); setOwn(v === null); onChange(v === null ? '' : v); };
  const row = (key, label, v, on) => (
    <TouchableOpacity key={key} onPress={() => choose(v)} accessibilityRole="button" accessibilityLabel={label} style={{ paddingVertical: 11, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: C.line }}>
      <Text style={{ color: C.ink, fontWeight: on ? '800' : '400' }}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>Category</Text>
      <TouchableOpacity testID="category-select" onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={s.input}>
        <Text style={{ color: value ? C.ink : C.soft }}>{own ? 'New category' : value || 'Choose a category'}  ▾</Text>
      </TouchableOpacity>
      {open ? (
        <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 10, backgroundColor: C.white, marginTop: 4 }}>
          {all.map((o) => row(o, o, o, o === value))}
          {row('__own__', '＋ New category…', null, own)}
        </View>
      ) : null}
      {own ? <Field accessibilityLabel="New category name" placeholder="Type the new category" value={value} onChangeText={onChange} maxLength={40} style={{ marginTop: 8 }} /> : null}
    </View>
  );
}
