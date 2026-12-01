import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  clearStoredTokens,
  getStoredTokens,
  onSessionExpired,
} from '../services/api';
import {
  getMyProfile,
  loginUser,
  logoutAllSessions,
  logoutUser,
  registerUser,
} from '../services/endpoints';

const AuthContext = createContext(null);

const AUTH_STORAGE_KEYS = new Set([
  'medisync_access_token',
  'medisync_refresh_token',
  'medisync_remember_session',
]);

export const getDashboardPathForRole = (role) => {
  if (role === 'DOCTOR') return '/dashboard/doctor';
  if (role === 'PATIENT') return '/dashboard/patient';
  return '/';
};

export const AuthProvider = ({ children }) => {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [sessionNotice, setSessionNotice] = useState('');
  const [isLoading, setIsLoading] = useState(() =>
    Boolean(getStoredTokens().accessToken || getStoredTokens().refreshToken),
  );

  const userRef = useRef(null);
  userRef.current = user;

  const clearSessionNotice = useCallback(() => {
    setSessionNotice('');
  }, []);

  const syncSession = useCallback(async () => {
    const { accessToken, refreshToken } = getStoredTokens();
    if (!accessToken && !refreshToken) {
      setUser(null);
      setProfile(null);
      setIsLoading(false);
      return null;
    }

    setIsLoading(true);
    try {
      const data = await getMyProfile();
      setUser(data?.user || null);
      setProfile(data?.profile || null);
      return data;
    } catch (err) {
      if (err?.status === 401) {
        clearStoredTokens();
      }
      setUser(null);
      setProfile(null);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    syncSession();
  }, [syncSession]);

  useEffect(() => {
    return onSessionExpired(() => {
      setUser(null);
      setProfile(null);
      navigate('/login', {
        replace: true,
        state: {
          sessionExpired: true,
          toastMessage: 'Session expired. Please sign in again.',
        },
      });
    });
  }, [navigate]);

  // Keep session consistent across tabs when localStorage tokens change
  useEffect(() => {
    let debounceTimer = null;

    const syncFromStorage = async () => {
      const prevUser = userRef.current;
      const { accessToken, refreshToken } = getStoredTokens();

      if (!accessToken && !refreshToken) {
        setUser(null);
        setProfile(null);
        if (prevUser) {
          setSessionNotice('You were signed out in another tab.');
          navigate('/login', {
            replace: true,
            state: { toastMessage: 'You were signed out in another tab.' },
          });
        }
        return;
      }

      try {
        const data = await getMyProfile();
        const nextUser = data?.user || null;
        const nextProfile = data?.profile || null;
        setUser(nextUser);
        setProfile(nextProfile);

        const userChanged =
          nextUser &&
          (!prevUser || prevUser.id !== nextUser.id || prevUser.role !== nextUser.role);

        if (userChanged) {
          const msg = 'You were signed in as a different user in another tab';
          setSessionNotice(msg);
          navigate(getDashboardPathForRole(nextUser.role), {
            replace: true,
            state: { toastMessage: msg },
          });
        }
      } catch (err) {
        if (err?.status === 401) {
          clearStoredTokens();
          setUser(null);
          setProfile(null);
        }
      }
    };

    const handleStorage = (event) => {
      if (event.storageArea !== window.localStorage) return;
      if (event.key !== null && !AUTH_STORAGE_KEYS.has(event.key)) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        syncFromStorage();
      }, 80);
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener('storage', handleStorage);
    };
  }, [navigate]);

  const login = useCallback(async (credentials, remember = true) => {
    const data = await loginUser(credentials, remember);
    setUser(data?.user || null);
    setProfile(data?.profile || null);
    setSessionNotice('');
    return data;
  }, []);

  const register = useCallback(async (payload) => {
    return registerUser(payload);
  }, []);

  const logout = useCallback(async () => {
    await logoutUser();
    setUser(null);
    setProfile(null);
    setSessionNotice('');
  }, []);

  const logoutAll = useCallback(async () => {
    await logoutAllSessions();
    setUser(null);
    setProfile(null);
    setSessionNotice('');
  }, []);

  const value = useMemo(
    () => ({
      user,
      profile,
      isAuthenticated: Boolean(user),
      isLoading,
      sessionNotice,
      clearSessionNotice,
      login,
      register,
      logout,
      logoutAll,
      refreshUser: syncSession,
    }),
    [
      user,
      profile,
      isLoading,
      sessionNotice,
      clearSessionNotice,
      login,
      register,
      logout,
      logoutAll,
      syncSession,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
};

export default AuthContext;
