import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { getStoredTokens } from '../../../services/api';
import { disconnectChatSocket, getChatSocket } from '../service/chatSocket';

export const useChatSocket = ({
  activeThreadId = null,
  onIncomingMessage = null,
  onReadReceipt = null,
  onUnreadUpdate = null,
} = {}) => {
  const { isAuthenticated, isLoading: isAuthLoading, user } = useAuth();
  const [isConnected, setIsConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState(() => new Set());
  const [typingUsersByThread, setTypingUsersByThread] = useState({});

  const activeThreadRef = useRef(activeThreadId);
  const outboundQueueRef = useRef([]);
  const seenClientIdsRef = useRef(new Set());
  const callbacksRef = useRef({ onIncomingMessage, onReadReceipt, onUnreadUpdate });

  activeThreadRef.current = activeThreadId;
  callbacksRef.current = { onIncomingMessage, onReadReceipt, onUnreadUpdate };

  const flushQueue = useCallback((socket) => {
    if (!socket || !socket.connected || outboundQueueRef.current.length === 0) return;
    const pending = [...outboundQueueRef.current];
    outboundQueueRef.current = [];
    pending.forEach((item) => {
      socket.emit('chat:message', item.payload, (ack) => {
        if (ack?.ok && ack.message) {
          item.onAck?.(ack.message);
        } else if (!ack?.ok) {
          item.onError?.(ack);
        }
      });
    });
  }, []);

  useEffect(() => {
    const canConnect =
      !isAuthLoading &&
      isAuthenticated &&
      (user?.role === 'PATIENT' || user?.role === 'DOCTOR') &&
      Boolean(getStoredTokens().accessToken);

    if (!canConnect) {
      disconnectChatSocket();
      setIsConnected(false);
      return undefined;
    }

    const socket = getChatSocket();
    if (!socket) return undefined;

    const handleConnect = () => {
      setIsConnected(true);
      if (activeThreadRef.current) {
        socket.emit('chat:join', { threadId: activeThreadRef.current });
      }
      flushQueue(socket);
    };

    const handleDisconnect = () => {
      setIsConnected(false);
    };

    const handleMessage = (msg) => {
      if (!msg) return;
      const dedupeKey = `${msg.senderUserId}:${msg.clientMessageId}`;
      seenClientIdsRef.current.add(dedupeKey);
      callbacksRef.current.onIncomingMessage?.(msg);
    };

    const handleTyping = ({ threadId, userId: senderId, isTyping }) => {
      if (!threadId || senderId === user.id) return;
      setTypingUsersByThread((prev) => ({
        ...prev,
        [threadId]: Boolean(isTyping),
      }));
    };

    const handleRead = (payload) => {
      callbacksRef.current.onReadReceipt?.(payload);
    };

    const handleUnread = (payload) => {
      callbacksRef.current.onUnreadUpdate?.(payload);
    };

    const handlePresenceOnline = ({ userId: peerId }) => {
      if (!peerId) return;
      setOnlineUsers((prev) => {
        const next = new Set(prev);
        next.add(peerId);
        return next;
      });
    };

    const handlePresenceOffline = ({ userId: peerId }) => {
      if (!peerId) return;
      setOnlineUsers((prev) => {
        const next = new Set(prev);
        next.delete(peerId);
        return next;
      });
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('chat:message', handleMessage);
    socket.on('chat:typing', handleTyping);
    socket.on('chat:read', handleRead);
    socket.on('chat:unread', handleUnread);
    socket.on('presence:online', handlePresenceOnline);
    socket.on('presence:offline', handlePresenceOffline);

    if (socket.connected) {
      handleConnect();
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('chat:message', handleMessage);
      socket.off('chat:typing', handleTyping);
      socket.off('chat:read', handleRead);
      socket.off('chat:unread', handleUnread);
      socket.off('presence:online', handlePresenceOnline);
      socket.off('presence:offline', handlePresenceOffline);
    };
  }, [isAuthLoading, isAuthenticated, user, flushQueue]);

  useEffect(() => {
    const socket = getChatSocket();
    if (!socket || !socket.connected || !activeThreadId) return undefined;
    socket.emit('chat:join', { threadId: activeThreadId });
    return () => {
      socket.emit('chat:leave', { threadId: activeThreadId });
    };
  }, [activeThreadId, isConnected]);

  const sendMessage = useCallback((payload, { onAck, onError } = {}) => {
    const socket = getChatSocket();
    if (socket && socket.connected) {
      socket.emit('chat:message', payload, (ack) => {
        if (ack?.ok && ack.message) {
          onAck?.(ack.message);
        } else {
          onError?.(ack || { code: 'SEND_FAILED', message: 'Failed to send message' });
        }
      });
      return true;
    }

    outboundQueueRef.current.push({ payload, onAck, onError });
    return false;
  }, []);

  const emitTyping = useCallback((threadId, isTyping) => {
    const socket = getChatSocket();
    if (socket && socket.connected && threadId) {
      socket.emit('chat:typing', { threadId, isTyping });
    }
  }, []);

  const emitRead = useCallback((threadId) => {
    const socket = getChatSocket();
    if (socket && socket.connected && threadId) {
      socket.emit('chat:read', { threadId });
    }
  }, []);

  return {
    isConnected,
    onlineUsers,
    typingUsersByThread,
    sendMessage,
    emitTyping,
    emitRead,
  };
};
