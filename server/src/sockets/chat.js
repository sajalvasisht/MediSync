import { env } from '../config/env.js';
import {
  assertThreadParticipant,
  getSharedThreadPeerIds,
  markThreadRead,
  notifyNewChatMessageIfOffline,
  sendMessage,
} from '../modules/chat/chat.service.js';
import { sanitizeChatText } from '../modules/chat/chat.validation.js';

// In-memory presence and per-user socket rate limiting (never written to DB)
const onlineSocketCounts = new Map(); // userId -> count
const socketRateBuckets = new Map(); // userId -> number[] timestamps

export const isUserOnline = (userId) => (onlineSocketCounts.get(String(userId)) || 0) > 0;

const checkSocketSendRate = (userId) => {
  const limit = env.isTest ? 500 : 20;
  const now = Date.now();
  const windowStart = now - 60 * 1000;
  const key = String(userId);
  const existing = (socketRateBuckets.get(key) || []).filter((ts) => ts > windowStart);
  if (existing.length >= limit) {
    socketRateBuckets.set(key, existing);
    return false;
  }
  existing.push(now);
  socketRateBuckets.set(key, existing);
  return true;
};

export const registerChatHandlers = (io, socket) => {
  const userId = socket.user.id;
  const personalRoom = `user:${userId}`;
  socket.join(personalRoom);
  socket.joinedChatThreads = new Set();

  const prevCount = onlineSocketCounts.get(userId) || 0;
  onlineSocketCounts.set(userId, prevCount + 1);

  if (prevCount === 0) {
    getSharedThreadPeerIds(userId)
      .then((peerIds) => {
        peerIds.forEach((peerId) => {
          io.to(`user:${peerId}`).emit('presence:online', { userId });
        });
      })
      .catch(() => {});
  }

  // Tell newly connected user which of their peers are already online
  getSharedThreadPeerIds(userId)
    .then((peerIds) => {
      peerIds.forEach((peerId) => {
        if (isUserOnline(peerId)) {
          socket.emit('presence:online', { userId: peerId });
        }
      });
    })
    .catch(() => {});

  const emitChatError = (ack, code, message) => {
    if (typeof ack === 'function') {
      ack({ ok: false, code, message });
    } else {
      socket.emit('chat:error', { code, message });
    }
  };

  socket.on('chat:join', async (payload = {}, ack) => {
    try {
      const { threadId } = payload;
      await assertThreadParticipant(socket.user, threadId);
      const room = `chat:${threadId}`;
      await socket.join(room);
      socket.joinedChatThreads.add(String(threadId));
      socket.emit('chat:joined', { threadId: String(threadId) });
      if (typeof ack === 'function') {
        ack({ ok: true, threadId: String(threadId) });
      }
    } catch (err) {
      emitChatError(ack, err.code || 'CHAT_JOIN_ERROR', err.message);
    }
  });

  socket.on('chat:leave', async (payload = {}, ack) => {
    const { threadId } = payload;
    if (threadId) {
      await socket.leave(`chat:${threadId}`);
      socket.joinedChatThreads.delete(String(threadId));
    }
    if (typeof ack === 'function') {
      ack({ ok: true });
    }
  });

  socket.on('chat:message', async (payload = {}, ack) => {
    try {
      const { threadId, text, clientMessageId } = payload;
      if (!checkSocketSendRate(userId)) {
        emitChatError(ack, 'RATE_LIMIT_EXCEEDED', 'Too many messages sent. Please slow down.');
        return;
      }

      const cleanText = sanitizeChatText(text);
      if (!cleanText) {
        emitChatError(ack, 'VALIDATION_ERROR', 'Message cannot be empty');
        return;
      }
      if (cleanText.length > env.chatMaxMessageLength) {
        emitChatError(
          ack,
          'VALIDATION_ERROR',
          `Message cannot exceed ${env.chatMaxMessageLength} characters`,
        );
        return;
      }
      if (!clientMessageId || typeof clientMessageId !== 'string') {
        emitChatError(ack, 'VALIDATION_ERROR', 'clientMessageId is required');
        return;
      }

      const result = await sendMessage(socket.user, threadId, {
        text: cleanText,
        clientMessageId: clientMessageId.trim(),
      });

      if (!result.duplicate) {
        io.to(`chat:${result.threadId}`).emit('chat:message', result.message);
        io.to(`user:${result.recipientUserId}`).emit('chat:unread', {
          threadId: result.threadId,
          unreadCount: result.recipientUnreadCount,
        });

        if (!isUserOnline(result.recipientUserId)) {
          notifyNewChatMessageIfOffline({
            threadId: result.threadId,
            recipientUserId: result.recipientUserId,
          });
        }
      }

      if (typeof ack === 'function') {
        ack({ ok: true, message: result.message });
      }
    } catch (err) {
      emitChatError(ack, err.code || 'CHAT_MESSAGE_ERROR', err.message);
    }
  });

  socket.on('chat:typing', async (payload = {}) => {
    try {
      const { threadId, isTyping } = payload;
      if (!threadId) return;
      await assertThreadParticipant(socket.user, threadId);
      socket.to(`chat:${threadId}`).emit('chat:typing', {
        threadId: String(threadId),
        userId,
        isTyping: Boolean(isTyping),
      });
    } catch {
      // Ignore unauthorized typing events
    }
  });

  socket.on('chat:read', async (payload = {}, ack) => {
    try {
      const { threadId } = payload;
      const result = await markThreadRead(socket.user, threadId);
      io.to(`chat:${result.threadId}`).emit('chat:read', {
        threadId: result.threadId,
        readAt: result.readAt,
        readerUserId: userId,
      });
      io.to(personalRoom).emit('chat:unread', {
        threadId: result.threadId,
        unreadCount: 0,
      });
      if (typeof ack === 'function') {
        ack({ ok: true, readAt: result.readAt });
      }
    } catch (err) {
      emitChatError(ack, err.code || 'CHAT_READ_ERROR', err.message);
    }
  });

  socket.on('disconnect', () => {
    const current = onlineSocketCounts.get(userId) || 0;
    const next = Math.max(0, current - 1);
    if (next === 0) {
      onlineSocketCounts.delete(userId);
      getSharedThreadPeerIds(userId)
        .then((peerIds) => {
          peerIds.forEach((peerId) => {
            io.to(`user:${peerId}`).emit('presence:offline', { userId });
          });
        })
        .catch(() => {});
    } else {
      onlineSocketCounts.set(userId, next);
    }
    socket.joinedChatThreads.clear();
  });
};
