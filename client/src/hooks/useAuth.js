// The signed-in user. The session itself is an HttpOnly cookie; this context only mirrors what the
// gateway says (/api/auth/me) and keeps the CSRF token for the API client. Role checks here decide
// what to show; the gateway enforces them.
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { clearPersistentState } from './usePersistentState.js';
import { api, getTabToken, setCsrfToken, setSessionLostHandler, setTabToken, setWantsTabLogin, wantsTabLogin } from '../api.js';

const AuthContext = createContext(null);

export const ROLE_LABEL = { ADMIN: 'Administrator', RESEARCHER: 'Researcher', VIEWER: 'Viewer' };

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', user: null, registration: false, error: null });

  const apply = useCallback((res) => {
    setCsrfToken(res?.csrf ?? null);
    setState((s) => ({ status: 'ready', user: res?.user ?? null, registration: res?.registration ?? s.registration, error: null }));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      // This tab asked for its own sign-in: show the sign-in page even though the browser has a session
      apply(wantsTabLogin() && !getTabToken() ? { ...me, user: null } : me);
    } catch (err) {
      // The gateway cannot be reached: keep what we know and say so (never pretend to be signed out)
      setState((s) => ({ ...s, status: s.status === 'loading' ? 'unreachable' : s.status, error: err.message }));
    }
  }, [apply]);

  useEffect(() => {
    refresh();
    setSessionLostHandler(() => {
      // The tab's own session ended (expired, revoked): forget it and ask this tab to sign in again
      if (getTabToken()) {
        setTabToken(null);
        setWantsTabLogin(true);
        refresh();
      } else {
        apply({ user: null });
      }
    });
    return () => setSessionLostHandler(null);
  }, [refresh, apply]);

  // tab: sign in for this tab only (other tabs keep their account)
  const login = useCallback(async (email, password, { tab = false } = {}) => {
    const res = await api.login(email, password, tab);
    if (res.tab_token) {
      setTabToken(res.tab_token);
      setWantsTabLogin(false);
    }
    apply(res);
  }, [apply]);
  /** Show the sign-in page in this tab only, for another account; the other tabs stay as they are. */
  const signInAnotherAccount = useCallback(() => {
    clearPersistentState();
    setWantsTabLogin(true);
    refresh(); // shows the sign-in page, keeping the browser session's CSRF token for the request
  }, [refresh]);
  /** Leave the tab sign-in page and go back to the browser's account (if any). */
  const cancelTabLogin = useCallback(async () => {
    setWantsTabLogin(false);
    await refresh();
  }, [refresh]);
  const register = useCallback(async (email, name, password) => apply(await api.register(email, name, password)), [apply]);
  const logout = useCallback(async () => {
    clearPersistentState();
    const tab = Boolean(getTabToken());
    try {
      await api.logout();
    } finally {
      if (tab) {
        // Only this tab's account signed out; the tab offers the sign-in page again
        setTabToken(null);
        setWantsTabLogin(true);
        await refresh();
      } else {
        apply({ user: null });
      }
    }
  }, [apply, refresh]);
  const setUser = useCallback((user) => setState((s) => ({ ...s, user })), []);

  const value = useMemo(() => {
    const role = state.user?.role ?? null;
    return {
      ...state, login, register, logout, refresh, setUser, signInAnotherAccount, cancelTabLogin,
      tabSession: Boolean(state.user) && Boolean(getTabToken()),
      tabLogin: !state.user && wantsTabLogin(),
      isAdmin: role === 'ADMIN',
      canControl: role === 'ADMIN' || role === 'RESEARCHER',
    };
  }, [state, login, register, logout, refresh, setUser, signInAnotherAccount, cancelTabLogin]);
  return createElement(AuthContext.Provider, { value }, children);
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
