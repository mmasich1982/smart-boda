// rider-app/src/screens/canteen/CanteenQueriesScreen.js
// SMART BIZNA RELEASE 5.0: QUERIES that parents raised with "Query this transaction" (GET /canteen/queries/open). Any active user can read them and answer
// (POST /canteen/queries/{id}/answer {answer}). Needs the internet.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Field, Btn, Banner, Card, Badge, Hint } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { LoadState, OfflineNote } from '../../components/canteen/CanteenUI';
import { asList } from '../../utils/canteenRules';
import { fmtDateTime } from '../../utils/businessFormat';

function QueryCard({ q, c, t, onDone }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const sub = useSubmit('answer');
  const send = async () => { const r = await sub.run(() => c.client.post(`/queries/${q.id}/answer`, { answer: text.trim() })); if (r) { setOpen(false); setText(''); onDone(); } };
  const answered = /answer|closed|resolved/i.test(String(q.status || '')) || !!q.answer;
  return (
    <Card>
      <Text style={{ fontWeight: '700' }}>{q.student_name || q.student || ''}</Text>
      <Hint>{[q.ref_type, q.ref_id, q.created_at ? fmtDateTime(q.created_at) : ''].filter(Boolean).join(' · ')}</Hint>
      <Text style={{ marginVertical: 6 }}>{q.message}</Text>
      {q.answer ? <Banner tone="green" text={q.answer} /> : null}
      <Badge text={String(q.status || (answered ? 'ANSWERED' : 'OPEN'))} tone={answered ? 'green' : 'amber'} />
      {open ? (
        <View style={{ marginTop: 8 }}>
          <Field label={t('queries.answer')} value={text} onChangeText={setText} multiline maxLength={500} />
          {sub.error ? <Banner tone="red" text={errMsg(t, sub.error)} /> : null}
          <Btn label={sub.busy ? t('common.wait') : t('queries.send')} onPress={send} disabled={sub.busy || text.trim().length < 2 || !c.online} />
        </View>
      ) : <Btn label={t('queries.reply')} kind="ghost" small onPress={() => setOpen(true)} disabled={!c.online} />}
    </Card>
  );
}

export default function CanteenQueriesScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const res = useLoad(async () => (c.client && c.online ? asList(await c.client.get('/queries/open')) : null), [c.client, c.online]);
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <Title>{t('home.queries')}</Title>
      <OfflineNote online={c.online} t={t} onlineOnly />
      <LoadState loading={res.loading && c.online} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={res.data && !res.data.length} emptyText={t('queries.none')}>
        {(res.data || []).map((q) => <QueryCard key={q.id} q={q} c={c} t={t} onDone={res.reload} />)}
      </LoadState>
    </Screen>
  );
}
