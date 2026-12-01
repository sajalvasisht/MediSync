import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { getDashboardPathForRole, useAuth } from '../../context/AuthContext';
import {
  getChatMessages,
  markChatThreadRead,
  sendChatMessageRest,
} from '../../services/endpoints';
import ChatWindow from './components/ChatWindow';
import ThreadList from './components/ThreadList';
import { useChatSocket } from './hooks/useChatSocket';
import { useChatThreads } from './hooks/useChatThreads';
import './Chat.css';

const createClientMessageId = () =>
  `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const mergeDedupeMessages = (existing, incoming) => {
  const map = new Map();
  existing.forEach((m) => {
    map.set(m.clientMessageId || m.id, m);
  });
  incoming.forEach((m) => {
    const key = m.clientMessageId || m.id;
    map.set(key, { ...map.get(key), ...m, status: undefined });
  });
  return Array.from(map.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
};

const ChatPage = () => {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialThreadId = searchParams.get('threadId');
  const dashboardPath = getDashboardPathForRole(user?.role);

  const {
    threads,
    setThreads,
    loading: loadingThreads,
    error: threadsError,
    refreshThreads,
  } = useChatThreads();

  const [activeThreadId, setActiveThreadId] = useState(initialThreadId || null);
  const [messagesByThread, setMessagesByThread] = useState({});
  const [cursorByThread, setCursorByThread] = useState({});
  const [hasMoreByThread, setHasMoreByThread] = useState({});
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [msgError, setMsgError] = useState('');
  const [msgErrorCode, setMsgErrorCode] = useState('');

  useEffect(() => {
    if (initialThreadId) {
      setActiveThreadId(initialThreadId);
    } else if (!activeThreadId && threads.length > 0 && window.innerWidth >= 768) {
      setActiveThreadId(threads[0].id);
    }
  }, [initialThreadId, threads, activeThreadId]);

  const handleSelectThread = (threadId) => {
    setActiveThreadId(threadId);
    setSearchParams(threadId ? { threadId } : {});
  };

  const loadMessages = useCallback(async (threadId) => {
    if (!threadId) return;
    setLoadingMsgs(true);
    setMsgError('');
    setMsgErrorCode('');
    try {
      const data = await getChatMessages(threadId, { limit: 30 });
      const chronological = [...(data?.messages || [])].reverse();
      setMessagesByThread((prev) => ({
        ...prev,
        [threadId]: chronological,
      }));
      setCursorByThread((prev) => ({ ...prev, [threadId]: data?.nextCursor || null }));
      setHasMoreByThread((prev) => ({ ...prev, [threadId]: Boolean(data?.hasMore) }));

      await markChatThreadRead(threadId).catch(() => {});
      setThreads((prev) =>
        prev.map((t) => (t.id === threadId ? { ...t, unreadCount: 0 } : t)),
      );
    } catch (err) {
      setMsgError(err?.message || 'Unable to load messages.');
      setMsgErrorCode(err?.code || '');
    } finally {
      setLoadingMsgs(false);
    }
  }, [setThreads]);

  useEffect(() => {
    if (activeThreadId) {
      loadMessages(activeThreadId);
    }
  }, [activeThreadId, loadMessages]);

  const handleLoadMore = async () => {
    const before = cursorByThread[activeThreadId];
    if (!activeThreadId || !before || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await getChatMessages(activeThreadId, { before, limit: 30 });
      const older = [...(data?.messages || [])].reverse();
      setMessagesByThread((prev) => ({
        ...prev,
        [activeThreadId]: mergeDedupeMessages(older, prev[activeThreadId] || []),
      }));
      setCursorByThread((prev) => ({ ...prev, [activeThreadId]: data?.nextCursor || null }));
      setHasMoreByThread((prev) => ({ ...prev, [activeThreadId]: Boolean(data?.hasMore) }));
    } catch {
      // Ignore pagination failure
    } finally {
      setLoadingMore(false);
    }
  };

  const handleIncomingMessage = useCallback(
    (msg) => {
      if (!msg?.threadId) return;
      setMessagesByThread((prev) => ({
        ...prev,
        [msg.threadId]: mergeDedupeMessages(prev[msg.threadId] || [], [msg]),
      }));
      setThreads((prev) =>
        prev
          .map((t) =>
            t.id === msg.threadId ? { ...t, lastMessageAt: msg.createdAt } : t,
          )
          .sort((a, b) => {
            const tA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
            const tB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
            return tB - tA;
          }),
      );
      if (msg.threadId === activeThreadId && msg.senderUserId !== user?.id) {
        markChatThreadRead(activeThreadId).catch(() => {});
      }
    },
    [activeThreadId, setThreads, user?.id],
  );

  const handleReadReceipt = useCallback(({ threadId, readAt, readerUserId }) => {
    if (!threadId || readerUserId === user?.id) return;
    setMessagesByThread((prev) => ({
      ...prev,
      [threadId]: (prev[threadId] || []).map((m) =>
        m.senderUserId === user?.id && !m.readAt ? { ...m, readAt } : m,
      ),
    }));
  }, [user?.id]);

  const {
    onlineUsers,
    typingUsersByThread,
    sendMessage,
    emitTyping,
  } = useChatSocket({
    activeThreadId,
    onIncomingMessage: handleIncomingMessage,
    onReadReceipt: handleReadReceipt,
  });

  const handleSend = async (text) => {
    if (!activeThreadId || !user) return;
    const clientMessageId = createClientMessageId();
    const optimistic = {
      id: clientMessageId,
      threadId: activeThreadId,
      senderUserId: user.id,
      senderRole: user.role,
      text,
      clientMessageId,
      createdAt: new Date().toISOString(),
      status: 'sending',
    };

    setMessagesByThread((prev) => ({
      ...prev,
      [activeThreadId]: [...(prev[activeThreadId] || []), optimistic],
    }));

    const sentViaSocket = sendMessage(
      { threadId: activeThreadId, text, clientMessageId },
      {
        onAck: (saved) => {
          setMessagesByThread((prev) => ({
            ...prev,
            [activeThreadId]: mergeDedupeMessages(prev[activeThreadId] || [], [saved]),
          }));
        },
        onError: (ackErr) => {
          if (ackErr?.code === 'CHAT_CLOSED') {
            setThreads((prev) =>
              prev.map((t) => (t.id === activeThreadId ? { ...t, isOpen: false } : t)),
            );
          }
          setMsgError(ackErr?.message || 'Failed to send message.');
        },
      },
    );

    if (!sentViaSocket) {
      try {
        const res = await sendChatMessageRest(activeThreadId, { text, clientMessageId });
        if (res?.message) {
          setMessagesByThread((prev) => ({
            ...prev,
            [activeThreadId]: mergeDedupeMessages(prev[activeThreadId] || [], [res.message]),
          }));
        }
      } catch (err) {
        if (err?.code === 'CHAT_CLOSED') {
          setThreads((prev) =>
            prev.map((t) => (t.id === activeThreadId ? { ...t, isOpen: false } : t)),
          );
        }
        setMsgError(err?.message || 'Failed to send message.');
      }
    }
  };

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const activeMessages = activeThreadId ? messagesByThread[activeThreadId] || [] : [];

  return (
    <div className="chat-page">
      <div className="chat-page-container">
        <div className="chat-page-topbar">
          <Link to={dashboardPath} className="chat-dash-back">
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to Dashboard</span>
          </Link>
          <h1 className="chat-page-title text-display">Follow-up Messages</h1>
        </div>

        <div className={`chat-shell${activeThreadId ? ' has-active-thread' : ''}`}>
          <aside className="chat-sidebar" aria-label="Message threads">
            <ThreadList
              threads={threads}
              activeThreadId={activeThreadId}
              onlineUsers={onlineUsers}
              loading={loadingThreads}
              error={threadsError}
              onSelect={handleSelectThread}
              onRetry={refreshThreads}
            />
          </aside>

          <main className="chat-main">
            <ChatWindow
              thread={activeThread}
              messages={activeMessages}
              currentUserId={user?.id}
              isOnline={Boolean(
                activeThread?.otherParticipant?.id &&
                  onlineUsers.has(activeThread.otherParticipant.id),
              )}
              isTyping={Boolean(activeThreadId && typingUsersByThread[activeThreadId])}
              loading={loadingMsgs}
              loadingMore={loadingMore}
              hasMore={Boolean(activeThreadId && hasMoreByThread[activeThreadId])}
              error={msgError}
              errorCode={msgErrorCode}
              onLoadMore={handleLoadMore}
              onRetry={() => loadMessages(activeThreadId)}
              onSend={handleSend}
              onTyping={(typing) => emitTyping(activeThreadId, typing)}
              onBack={() => handleSelectThread(null)}
            />
          </main>
        </div>
      </div>
    </div>
  );
};

export default ChatPage;
