import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { post } from '../services/api.js';

const Auth = createContext(null);
const cookieHeaders = { headers: { 'X-RailwayX-CSRF': '1' } };
let refreshing;

function refreshSession() {
  if (!refreshing) {
    refreshing = post('/auth/refresh', undefined, cookieHeaders)
      .then(({ data }) => data)
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

function toSession(data) {
  return { token: data.accessToken, user: data.user, expiresAt: Date.now() + data.expiresIn * 1000 };
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [restoring, setRestoring] = useState(true);
  const [notice, setNotice] = useState('');
  const generation = useRef(0);

  useEffect(() => {
    let alive = true;
    const started = generation.current;
    sessionStorage.removeItem('railwayx.session');
    refreshSession().then(data => {
      if (alive && generation.current === started) setSession(toSession(data));
    }).catch(() => {}).finally(() => { if (alive) setRestoring(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!session) return;
    let alive = true;
    const started = generation.current;
    const renew = () => refreshSession().then(data => {
      if (alive && generation.current === started) setSession(toSession(data));
    }).catch(() => {
      if (alive && generation.current === started) {
        setNotice('Your session expired. Sign in to continue.');
        setSession(null);
      }
    });
    const timer = setTimeout(renew, Math.max(0, session.expiresAt - Date.now() - 10000));
    const rejected = event => {
      if (event.detail === 'Bearer ' + session.token) void renew();
    };
    window.addEventListener('railwayx:unauthorized', rejected);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener('railwayx:unauthorized', rejected);
    };
  }, [session]);

  async function login(credentials) {
    const { data } = await post('/auth/login', credentials);
    if (data.accessToken) {
      generation.current++;
      setNotice('');
      setSession(toSession(data));
    }
    return data;
  }

  const logout = useCallback(async (all = false, token) => {
    generation.current++;
    if (refreshing) await refreshing.catch(() => {});
    await post(all ? '/auth/logout-all' : '/auth/logout', undefined,
      all ? { token } : cookieHeaders);
    setSession(null);
    setNotice('');
  }, []);

  function updateUser(user) {
    setSession(current => current ? { ...current,user } : null);
  }

  function forgetSession() {
    generation.current++;
    setSession(null);
  }

  return <Auth.Provider value={{ session, restoring, notice, login, logout, updateUser,forgetSession }}>{children}</Auth.Provider>;
}

export const useAuth = () => useContext(Auth);
