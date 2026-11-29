// rider-app/src/screens/business/NotificationsScreen.js
// RELEASE 4.4: the notices behind the bell (Owner only). Today there is one kind: "Your statement is ready", made when the Smart Bizna Administrator has fulfilled a statement request older
// than 3 months. Opening this screen marks the notices as read (the red number on the bell goes), but the ones that were new stay marked "New" while you look at them. Tapping a statement
// notice opens the statements list where the prepared statement can be downloaded.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Screen, BackLink, Title, Sub, Card, Hint, Badge, Empty, Pager, s, C } from './BizUI';
import { paginate } from '../../utils/businessLists';
import { useBizData } from '../../hooks/useBusiness';
import store from '../../offline/businessRepository';
import { fmtDateTime } from '../../utils/businessFormat';

export default function NotificationsScreen({ navigation }) {
  const [page, setPage] = useState(1);
  const { data, reload } = useBizData(async () => store.listNotifications(), [], { pollMs: 0 });
  const fresh = useRef(null);                                                    // the ids that were unread when the screen opened
  useEffect(() => {
    if (!data) return;
    if (fresh.current === null) {
      fresh.current = new Set(data.filter((n) => !n.read).map((n) => n.id));
      if (fresh.current.size) store.markNotificationsRead().then(() => reload());
    }
  }, [data]);                                                                    // eslint-disable-line
  const list = data || [];
  const pg = paginate(list, page);                                               // PAGING: 20 a page
  return (
    <Screen>
      <BackLink label="← Home" onPress={() => navigation.navigate('BusinessHome')} />
      <Title>Notifications</Title>
      <Sub>Messages about your requests, for example a statement that Smart Bizna Admin has prepared.</Sub>
      <Pager {...pg} onChange={setPage} />
      {pg.rows.map((n) => (
        <Card key={n.id} onPress={n.type === 'statement_ready' ? () => navigation.navigate('StatementList') : undefined}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
            <Text style={{ fontWeight: '800', color: C.ink, fontSize: 15, marginRight: 8 }}>{n.type === 'statement_ready' ? '📄 ' : ''}{n.title}</Text>
            {fresh.current && fresh.current.has(n.id) ? <Badge text="New" tone="green" /> : null}
          </View>
          <Text style={[s.hint, { marginTop: 4 }]}>{n.message}</Text>
          <Hint>{fmtDateTime(n.created_at)}</Hint>
        </Card>
      ))}
      {!list.length ? <Empty>You have no notifications yet. When Smart Bizna Admin prepares a statement you requested, you will be told here.</Empty> : null}
      <Pager {...pg} onChange={setPage} />
    </Screen>
  );
}
