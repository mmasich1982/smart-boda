// rider-app/src/hooks/useSubmit.js
// SMART BIZNA RELEASE 5.0: one-shot submit helper for canteen forms. It keeps ONE client_id per attempt until the server accepts it, so pressing the button again after a
// slow or lost answer is a retry of the same write (the server answers "duplicate"), never a second write.
import { useRef, useState, useCallback } from 'react';
import { toCanteenError } from '../offline/canteenClient';

export const newClientId = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** const { run, busy, error, clientId, done } = useSubmit('topup'); await run(async (clientId) => api call) -> result | undefined (error is set) */
export function useSubmit(prefix) {
  const id = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = useCallback(async (fn) => {
    if (busy) return undefined;
    if (!id.current) id.current = newClientId(prefix);
    setBusy(true); setError(null);
    try { const out = await fn(id.current); id.current = null; return out; }
    catch (e) { const ce = toCanteenError(e); if (ce.status >= 400 && ce.status < 500 && !ce.network) id.current = null; setError(ce); return undefined; }
    finally { setBusy(false); }
  }, [busy, prefix]);
  return { run, busy, error, setError };
}

export default { useSubmit, newClientId };
