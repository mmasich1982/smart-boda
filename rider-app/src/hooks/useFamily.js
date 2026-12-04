// rider-app/src/hooks/useFamily.js
// SMART BIZNA RELEASE 5.0: hooks for the Parent app (/parent/v1) and the Student app (/student/v1). They have their OWN login (mobile + PIN) and token, separate from the
// rider / Smart Bizna sign-in. useFamilySession(kind) -> { client, session, ready, signedIn, onSignedIn, signOut }. A 401 from the server signs the person out.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { familyClient, onFamilySessionLost } from '../offline/canteenClient';

export function useFamilySession(kind) {
  const client = useMemo(() => familyClient(kind), [kind]);
  const [state, setState] = useState({ ready: false, session: null });
  useEffect(() => {
    let on = true;
    client.session().then((s) => on && setState({ ready: true, session: s && s.token ? s : null })).catch(() => on && setState({ ready: true, session: null }));
    const off = onFamilySessionLost((k) => { if (k === kind && on) setState({ ready: true, session: null }); });
    return () => { on = false; off(); };
  }, [client, kind]);
  const onSignedIn = useCallback(async () => { const s = await client.session(); setState({ ready: true, session: s }); }, [client]);
  const signOut = useCallback(async () => { await client.logout(); setState({ ready: true, session: null }); }, [client]);
  return { client, ...state, signedIn: !!state.session, onSignedIn, signOut };
}

export default { useFamilySession };
