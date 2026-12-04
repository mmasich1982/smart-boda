// admin-console/src/pages/canteen/useCanteenResource.js
// Like useApiResource, but turns the canteen API's {detail:{code,message}} errors into readable text.
import { useCallback, useEffect, useState } from 'react';

export function errMsg(err, fallback = 'Something went wrong.') {
  const d = err?.response?.data?.detail;
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    return d.message ? (d.code ? `${d.message} (${d.code})` : d.message) : (d.code || fallback);
  }
  if (Array.isArray(d)) return d.map((x) => x?.msg || JSON.stringify(x)).join('; ') || fallback;
  if (typeof d === 'string' && d) return d;
  if (err?.response?.status === 403) return 'You do not have permission for that.';
  if (err?.isTimeout) return 'The server took too long to answer. Try again.';
  if (err?.isNetworkError) return 'Cannot reach the server. Check the connection and try again.';
  return err?.message || fallback;
}

// The structured error code (for example IMAGE_NOT_WHITE), or ''.
export function errCode(err) {
  const d = err?.response?.data?.detail;
  return d && typeof d === 'object' && d.code ? d.code : '';
}

// Lists may come back as a bare array or wrapped ({items:[...]} or {<key>:[...]}).
export function asList(data, key) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  if (key && Array.isArray(data[key])) return data[key];
  if (Array.isArray(data.items)) return data.items;
  return [];
}

export function useCanteenResource(fetcher, deps = []) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.resolve()
      .then(() => fetcher())
      .then((r) => { if (!cancelled) setData(r); })
      .catch((e) => { if (!cancelled) setError(errMsg(e, 'Could not load.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [...deps, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { data, loading, error, refresh };
}
