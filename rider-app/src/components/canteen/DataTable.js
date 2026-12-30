// rider-app/src/components/canteen/DataTable.js
// SMART BIZNA RELEASE 5.0, used for all reports since 5.5 build 2: a generic table viewer: { title, columns:[{key,label}], rows:[...], totals }. Scrolls sideways on a narrow phone,
// 20 rows per page. Numbers are right-aligned; keys that look like money are shown with 2 decimals.
import React, { useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { C, Pager } from '../../screens/business/BizUI';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const fmt = (k, v) => (v == null ? '' : isNum(v) ? (/qty|count|rank|points|days|number/i.test(k) && Number.isInteger(v) ? String(v) : v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })) : typeof v === 'object' ? JSON.stringify(v) : String(v));
const PER = 20;

export default function DataTable({ columns, rows, totals }) {
  const [page, setPage] = useState(1);
  const cols = columns && columns.length ? columns : Object.keys((rows && rows[0]) || {}).map((k) => ({ key: k, label: k }));
  const pages = Math.max(1, Math.ceil((rows || []).length / PER));
  const p = Math.min(page, pages);
  const w = (c) => (/name|description|reason|note|message|item|student/i.test(c.key) ? 170 : 105);
  const cell = (c, v, bold) => <Text key={c.key} style={{ width: w(c), paddingHorizontal: 6, paddingVertical: 7, fontSize: 12.5, color: C.ink, fontWeight: bold ? '800' : '400', textAlign: isNum(v) ? 'right' : 'left' }}>{fmt(c.key, v)}</Text>;
  return (
    <View>
      <ScrollView horizontal>
        <View>
          <View style={{ flexDirection: 'row', backgroundColor: C.asphalt }}>
            {cols.map((c) => <Text key={c.key} style={{ width: w(c), paddingHorizontal: 6, paddingVertical: 8, fontSize: 12, fontWeight: '800', color: '#fff' }}>{c.label}</Text>)}
          </View>
          {(rows || []).slice((p - 1) * PER, p * PER).map((r, i) => (
            <View key={i} style={{ flexDirection: 'row', backgroundColor: i % 2 ? '#faf9f5' : C.white, borderBottomWidth: 1, borderBottomColor: C.line }}>{cols.map((c) => cell(c, r[c.key]))}</View>
          ))}
          {totals && typeof totals === 'object' ? <View style={{ flexDirection: 'row', backgroundColor: '#efede6' }}>{cols.map((c, i) => cell(c, totals[c.key] !== undefined ? totals[c.key] : (i === 0 ? 'Totals' : ''), true))}</View> : null}
        </View>
      </ScrollView>
      {pages > 1 ? <Pager page={p} pages={pages} from={(p - 1) * PER + 1} to={Math.min(p * PER, (rows || []).length)} total={(rows || []).length} onChange={setPage} /> : null}
    </View>
  );
}
