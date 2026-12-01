import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { getStoredTokens } from '../../../services/api';
import { getChatThreads } from '../../../services/endpoints';
import { useChatSocket } from './useChatSocket';

const ChatThreadsContext = createContext(null);

export const ChatThreadsProvider = ({ children }) => {
  const { isAuthenticated, isLoading: isAuthLoading, user } = useAuth();
  const [threads, setThreads] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef(null);
  const fetchedForUserRef = useRef(null);

  const canChat =
    !isAuthLoading &&
    isAuthenticated &&
    (user?.role === 'PATIENT' || user?.role === 'DOCTOR') &&
    Boolean(getStoredTokens().accessToken);

  const fetchThreads = useCallback(async ({ silent = false } = {}) => {
    if (!canChat) {
      setThreads([]);
      setError('');
      return [];
    }

    if (inFlightRef.current) {
      return inFlightRef.current;
    }

    if (!silent) {
      setLoading(true);
    }
    setError('');

    const request = getChatThreads({ limit: 50 })
      .then((data) => {
        const list = data?.threads || [];
        setThreads(list);
        return list;
      })
      .catch((err) => {
        if (!silent) {
          setError(err?.message || 'Unable to load conversations.');
        }
        return [];
      })
      .finally(() => {
        inFlightRef.current = null;
        if (!silent) {
          setLoading(false);
        }
      });

    inFlightRef.current = request;
    return request;
  }, [canChat]);

  useEffect(() => {
    if (!canChat) {
      fetchedForUserRef.current = null;
      setThreads([]);
      setError('');
      return;
    }

    const userKey = `${user.id}:${user.role}`;
    if (fetchedForUserRef.current === userKey) {
      return;
    }
    fetchedForUserRef.current = userKey;
    fetchThreads({ silent: true });
  }, [canChat, user?.id, user?.role, fetchThreads]);

  const handleUnreadUpdate = useCallback(({ threadId, unreadCount }) => {
    if (!threadId) return;
    setThreads((prev) => {
      const exists = prev.some((t) => t.id === threadId);
      if (!exists) return prev;
      return prev
        .map((t) =>
          t.id === threadId
            ? {
                ...t,
                unreadCount,
                lastMessageAt: unreadCount > 0 ? new Date().toISOString() : t.lastMessageAt,
              }
            : t,
        )
        .sort((a, b) => {
          const timeA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
          const timeB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
          return timeB - timeA;
        });
    });
  }, []);

  useChatSocket({
    onUnreadUpdate: handleUnreadUpdate,
  });

  const totalUnread = useMemo(
    () => threads.reduce((sum, t) => sum + (Number(t.unreadCount) || 0), 0),
    [threads],
  );

  const value = useMemo(
    () => ({
      threads,
      setThreads,
      totalUnread,
      loading,
      error,
      refreshThreads: () => fetchThreads({ silent: false }),
    }),
    [threads, totalUnread, loading, error, fetchThreads],
  );

  return React.createElement(ChatThreadsContext.Provider, { value }, children);
};

export const useChatThreads = () => {
  const ctx = useContext(ChatThreadsContext);
  if (!ctx) {
    throw new Error('useChatThreads must be used within ChatThreadsProvider');
  }
  return ctx;
};
