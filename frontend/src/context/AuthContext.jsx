import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { post } from '../services/api.js';

const Auth = createContext(null);
const key = 'railwayx.session';

function readSession() {
  try {
    const session = JSON.parse(sessionStorage.getItem(key));
    return session?.token && session.expiresAt > Date.now() ? session : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession);
  const [notice, setNotice] = useState('');
  const logout = useCallback((message = '') => {
    sessionStorage.removeItem(key);
    setNotice(message);
    setSession(null);
  }, []);

  useEffect(() => {
    if (!session) {
      sessionStorage.removeItem(key);
      return;
    }
    const expired = () => logout('Your session expired. Sign in again to continue.');
    const timer = setTimeout(expired, Math.max(0, session.expiresAt - Date.now()));
    const rejected = event => {
      if (event.detail === `Bearer ${session.token}`) expired();
    };
    window.addEventListener('railwayx:unauthorized', rejected);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('railwayx:unauthorized', rejected);
    };
  }, [session, logout]);

  async function login(credentials) {
    const { data } = await post('/auth/login', credentials);
    const next = { token: data.accessToken, user: data.user, expiresAt: Date.now() + data.expiresIn * 1000 };
    sessionStorage.setItem(key, JSON.stringify(next));
    setNotice('');
    setSession(next);
  }

  return <Auth.Provider value={{ session, notice, login, logout }}>{children}</Auth.Provider>;
}

export const useAuth = () => useContext(Auth);
