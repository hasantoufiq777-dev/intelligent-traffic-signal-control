// REST client for the gateway. Base URL is empty (same origin / Vite proxy) unless VITE_API_URL is set.
// The session lives in an HttpOnly cookie the browser sends by itself; state-changing requests also
// carry the session's CSRF token, which the gateway hands out at sign-in and from /api/auth/me.
export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
    this.code = body?.code ?? null;
  }
}

let csrfToken = null;
let onSessionLost = null;

// A sign-in for this tab only keeps its session token in sessionStorage (one per tab, gone when the
// tab closes) and sends it as a Bearer header; the other tabs keep using the browser's cookie session.
const TAB_TOKEN_KEY = 'itsc-tab-session';
const TAB_LOGIN_KEY = 'itsc-tab-login'; // this tab asked to sign in with another account
const fromSession = (key) => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const toSession = (key, value) => {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    /* without storage a tab sign-in lasts until the page reloads */
  }
};
let tabToken = fromSession(TAB_TOKEN_KEY);

export const getTabToken = () => tabToken;
export function setTabToken(token) {
  tabToken = token || null;
  toSession(TAB_TOKEN_KEY, tabToken);
}
export const wantsTabLogin = () => fromSession(TAB_LOGIN_KEY) === '1';
export const setWantsTabLogin = (on) => toSession(TAB_LOGIN_KEY, on ? '1' : null);

export function setCsrfToken(token) {
  csrfToken = token || null;
}

/** Called when the gateway answers "not signed in" to a request that expected a session. */
export function setSessionLostHandler(fn) {
  onSessionLost = fn;
}

async function request(path, { method = 'GET', body, quiet = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken;
  if (tabToken) headers.authorization = `Bearer ${tabToken}`;
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method, headers, credentials: API_BASE ? 'include' : 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0, null);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    if (res.status === 401 && data?.code === 'unauthenticated' && !quiet) onSessionLost?.();
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data);
  }
  return data;
}

const post = (path, body) => request(path, { method: 'POST', body });
const q = (params) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
  return s ? `?${s}` : '';
};

export const api = {
  // session
  me: () => request('/api/auth/me', { quiet: true }),
  login: (email, password, tab = false) => post('/api/auth/login', { email, password, ...(tab ? { tab: true } : {}) }),
  logout: () => post('/api/auth/logout'),
  register: (email, name, password) => post('/api/auth/register', { email, name, password }),
  forgotPassword: (email) => post('/api/auth/forgot', { email }),
  resetPassword: (token, password) => post('/api/auth/reset', { token, password }),
  updateProfile: (name) => request('/api/auth/profile', { method: 'PATCH', body: { name } }),
  changePassword: (current_password, new_password) => post('/api/auth/password', { current_password, new_password }),

  // live simulation and results
  health: () => request('/api/health'),
  options: () => request('/api/options'),
  liveStatus: () => request('/api/live/status'),
  playlist: () => request('/api/live/playlist'),
  ecoCars: () => request('/api/live/eco-cars', { quiet: true }),
  summary: () => request('/api/experiments/summary'),
  ga: () => request('/api/experiments/ga'),
  dynamicComparison: () => request('/api/experiments/dynamic', { quiet: true }),
  ecoSelectComparison: () => request('/api/experiments/eco_select', { quiet: true }),
  runs: (limit = 20, offset = 0) => request(`/api/runs${q({ limit, offset })}`),
  run: (id) => request(`/api/runs/${encodeURIComponent(id)}`),
  start: (entry) => post('/api/live/start', entry),
  startIfIdle: (entry) => post('/api/live/start?if_idle=1', entry),
  stop: () => post('/api/live/stop'),
  // Playback of the running simulation (wall-clock pacing only): pause, resume, speed 0.5/1/2/4, restart
  pause: () => post('/api/live/pause'),
  resume: () => post('/api/live/resume'),
  speed: (speed) => post('/api/live/speed', { speed }),
  restart: () => post('/api/live/restart'),
  // Send an ambulance now; without roads the simulation picks the longest crossing
  ambulance: (roads) => post('/api/live/ambulance', roads ?? {}),
  sumoGui: () => request('/api/sumo/gui'),
  setSumoGui: (enabled) => post('/api/sumo/gui', { enabled }),
  driver: () => request('/api/driver'),
  setDriver: (enabled) => post('/api/driver', { enabled }),
  releaseDriver: () => post('/api/driver/release'),

  // incident reports from users, and driving trips
  reports: (mine) => request(`/api/reports${mine ? '?mine=1' : ''}`),
  createReport: (report) => post('/api/reports', report),
  approveReport: (id, duration_s) => post(`/api/reports/${id}/approve`, { duration_s }),
  rejectReport: (id, note) => post(`/api/reports/${id}/reject`, { note }),
  clearReport: (id) => post(`/api/reports/${id}/clear`, {}),
  myTrips: (all) => request(`/api/driver/trips${all ? '?all=1' : ''}`),
  profile: () => request('/api/profile'),
  // driver accounts and their profiles (administrators)
  drivers: () => request('/api/drivers'),
  driverProfile: (id) => request(`/api/drivers/${id}`),
  createFleet: (count, password) => post('/api/fleet', { count, password: password || undefined }),

  // administration
  users: (limit = 50, offset = 0) => request(`/api/users${q({ limit, offset })}`),
  createUser: (user) => post('/api/users', user),
  updateUser: (id, change) => request(`/api/users/${id}`, { method: 'PATCH', body: change }),
  deleteUser: (id) => request(`/api/users/${id}`, { method: 'DELETE' }),
  resetLink: (id) => post(`/api/users/${id}/reset-link`),
  sessions: (limit = 50, offset = 0) => request(`/api/sessions${q({ limit, offset })}`),
  revokeSession: (id) => request(`/api/sessions/${id}`, { method: 'DELETE' }),
  audit: (limit = 50, offset = 0, action = '') => request(`/api/audit${q({ limit, offset, action })}`),
  settings: () => request('/api/settings'),
  saveSettings: (settings) => request('/api/settings', { method: 'PUT', body: settings }),
  system: () => request('/api/system'),
};
