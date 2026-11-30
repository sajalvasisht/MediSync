import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  clearStoredTokens,
  getCurrentUser,
  getStoredTokens,
  loginUser,
  logoutAllSessions,
  logoutUser,
  onSessionExpired,
  registerUser,
} from '../services/api';

const AuthContext = createContext(null);

export const getDashboardPathForRole = (role) => {
  if (role === 'DOCTOR') return '/dashboard/doctor';
  if (role === 'PATIENT') return '/dashboard/patient';
  return '/';
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [isLoading, setIsLoading] = useState(() => Boolean(getStoredTokens().accessToken || getStoredTokens().refreshToken));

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
      const data = await getCurrentUser();
      setUser(data?.user || null);
      setProfile(data?.profile || null);
      return data;
    } catch {
      clearStoredTokens();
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
    });
  }, []);

  const login = useCallback(async (credentials, remember = true) => {
    const data = await loginUser(credentials, remember);
    setUser(data?.user || null);
    setProfile(data?.profile || null);
    return data;
  }, []);

  const register = useCallback(async (payload, remember = true) => {
    const data = await registerUser(payload, remember);
    setUser(data?.user || null);
    setProfile(data?.profile || null);
    return data;
  }, []);

  const logout = useCallback(async () => {
    await logoutUser();
    setUser(null);
    setProfile(null);
  }, []);

  const logoutAll = useCallback(async () => {
    await logoutAllSessions();
    setUser(null);
    setProfile(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      profile,
      isAuthenticated: Boolean(user),
      isLoading,
      login,
      register,
      logout,
      logoutAll,
      refreshUser: syncSession,
    }),
    [user, profile, isLoading, login, register, logout, logoutAll, syncSession],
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

