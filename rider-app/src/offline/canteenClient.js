// rider-app/src/offline/canteenClient.js
// SMART BIZNA RELEASE 5.0 (School Canteen): the HTTP clients, following docs/CANTEEN_API.md.
//   * makeStaffClient(businessId)  /canteen/*   the rider's sign-in token (added by api/client.js) + X-Business-Id, exactly like api/businessClient.js
//   * familyClient('parent'|'student')   /parent/v1/* and /student/v1/*   their OWN login (mobile + PIN) and their own token; the rider token is never sent
// Every failure is turned into a CanteenError { status, code, message, network } so screens show one calm message (never a raw axios error).
// No credentials are kept in code: tokens come from the server and are stored on this phone only.
import axios from 'axios';
import api from '../api/client';
import { forBusiness } from '../api/businessClient';
import indexedDbAdapter from './adapters/indexedDbAdapter';
import { getLocalAuthToken } from './db';
import { isNetworkFailure } from './chamaConnectivity';

export class CanteenError extends Error {
  constructor({ status = 0, code = '', message = '', network = false } = {}) {
    super(message || code || 'Error');
    this.name = 'CanteenError'; this.status = status; this.code = code; this.network = network;
  }
}

/** Turn an axios error into a CanteenError. detail may be "text", {code,message} or a FastAPI validation list. */
export function toCanteenError(err) {
  if (err instanceof CanteenError) return err;
  if (isNetworkFailure(err) || (err && !err.response)) return new CanteenError({ network: true, code: 'NETWORK', message: 'No internet connection.' });
  const status = err.response.status;
  const d = err.response.data && err.response.data.detail;
  if (d && typeof d === 'object' && !Array.isArray(d)) return new CanteenError({ status, code: String(d.code || ''), message: String(d.message || '') });
  if (Array.isArray(d)) return new CanteenError({ status, code: 'VALIDATION', message: d.map((x) => x && x.msg).filter(Boolean).join('; ') });
  return new CanteenError({ status, code: '', message: typeof d === 'string' ? d : '' });
}

const run = async (p) => { try { return (await p).data; } catch (e) { throw toCanteenError(e); } };
export const absoluteUrl = (u) => (!u ? null : /^https?:\/\//i.test(u) ? u : `${String(api.defaults.baseURL || '').replace(/\/$/, '')}${u.startsWith('/') ? '' : '/'}${u}`);

/** Staff (Owner / Sales-Service Person) client for ONE named business. Paths are relative to /canteen, e.g. get('/students', {q}). */
export function makeStaffClient(businessId) {
  const cfg = (config) => forBusiness(businessId, config);
  const url = (p) => `/canteen${p}`;
  return {
    businessId,
    get: (p, params) => run(api.get(url(p), cfg(params ? { params } : {}))),
    post: (p, body) => run(api.post(url(p), body || {}, cfg())),
    put: (p, body) => run(api.put(url(p), body || {}, cfg())),
    patch: (p, body) => run(api.patch(url(p), body || {}, cfg())),
    del: (p, params) => run(api.delete(url(p), cfg(params ? { params } : {}))),
    /** Headers an <Image> needs to load /canteen/images/... (the picture routes need the sign-in token). */
    async imageHeaders() { const t = await getLocalAuthToken(); return { ...(t ? { Authorization: `Bearer ${t}` } : {}), 'X-Business-Id': String(businessId) }; },
  };
}

// ------------------------------------------------------------------------------------------------------------ Parent / Student
const FAMILY = { parent: '/parent/v1', student: '/student/v1' };
const TOKEN_KEY = (kind) => `canteen_${kind}_session_v1`;
const raw = axios.create({ baseURL: api.defaults.baseURL, timeout: 20000 });      // its own instance: api/client.js would add the rider's token
const sessions = {};
const lostHandlers = new Set();
export const onFamilySessionLost = (fn) => { lostHandlers.add(fn); return () => lostHandlers.delete(fn); };

async function readSession(kind) {
  if (sessions[kind] !== undefined) return sessions[kind];
  try { const v = await indexedDbAdapter.kvGet(TOKEN_KEY(kind)); sessions[kind] = v ? (typeof v === 'string' ? JSON.parse(v) : v) : null; } catch { sessions[kind] = null; }
  return sessions[kind];
}
async function writeSession(kind, value) {
  sessions[kind] = value;
  try { await indexedDbAdapter.kvSet(TOKEN_KEY(kind), value ? JSON.stringify(value) : null); } catch { /* the in-memory session still works for this visit */ }
}

/** The Parent or Student client. Methods: session(), login(mobile,pin), setPin(mobile,pin), logout(), get/post/del(path), blob(path) (the statement PDF), imageHeaders(). */
export function familyClient(kind) {
  const base = FAMILY[kind];
  if (!base) throw new Error('kind must be parent or student');
  const authed = async (config = {}) => {
    const s = await readSession(kind);
    return { ...config, headers: { ...(config.headers || {}), ...(s && s.token ? { Authorization: `Bearer ${s.token}` } : {}) } };
  };
  const call = async (fn) => {
    try { return (await fn()).data; } catch (e) {
      const ce = toCanteenError(e);
      if (ce.status === 401) { await writeSession(kind, null); lostHandlers.forEach((h) => { try { h(kind); } catch { /* never break a request */ } }); }
      throw ce;
    }
  };
  return {
    kind,
    session: () => readSession(kind),
    /** POST auth/set-pin (first time: the number must be one the school registered) */
    setPin: (mobile, pin) => run(raw.post(`${base}/auth/set-pin`, { mobile_number: mobile, pin })),
    async login(mobile, pin) {
      const out = await run(raw.post(`${base}/auth/login`, { mobile_number: mobile, pin }));
      await writeSession(kind, { token: out.token, who: out.guardian || out.parent || out.student || null, at: new Date().toISOString() });
      return out;
    },
    logout: () => writeSession(kind, null),
    get: async (p, params) => call(async () => raw.get(`${base}${p}`, await authed(params ? { params } : {}))),
    post: async (p, body) => call(async () => raw.post(`${base}${p}`, body || {}, await authed())),
    del: async (p) => call(async () => raw.delete(`${base}${p}`, await authed())),
    /** A file (the statement PDF) as a Blob. */
    blob: async (p, params) => call(async () => raw.get(`${base}${p}`, await authed({ params, responseType: 'blob' }))),
    async imageHeaders() { const s = await readSession(kind); return s && s.token ? { Authorization: `Bearer ${s.token}` } : {}; },
  };
}

export default { makeStaffClient, familyClient, toCanteenError, CanteenError, absoluteUrl, onFamilySessionLost };
