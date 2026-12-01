import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowDown, Check, CheckCheck, RefreshCw, ShieldAlert } from 'lucide-react';
import MessageInput from './MessageInput';
import TypingIndicator from './TypingIndicator';

const formatDayLabel = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
};

const formatMsgTime = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const ChatWindow = ({
  thread,
  messages = [],
  currentUserId,
  isOnline = false,
  isTyping = false,
  loading = false,
  loadingMore = false,
  hasMore = false,
  error = '',
  errorCode = '',
  onLoadMore,
  onRetry,
  onSend,
  onTyping,
  onBack,
}) => {
  const listRef = useRef(null);
  const nearBottomRef = useRef(true);
  const prevLengthRef = useRef(0);
  const [showNewPill, setShowNewPill] = useState(false);

  const peer = thread?.otherParticipant || {};

  const scrollToBottom = (behavior = 'smooth') => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    setShowNewPill(false);
  };

  useEffect(() => {
    prevLengthRef.current = 0;
    setShowNewPill(false);
  }, [thread?.id]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;

    const prevLen = prevLengthRef.current;
    prevLengthRef.current = messages.length;

    if (prevLen === 0 && messages.length > 0) {
      el.scrollTop = el.scrollHeight;
      nearBottomRef.current = true;
      return;
    }

    if (messages.length > prevLen && !loadingMore) {
      if (nearBottomRef.current) {
        el.scrollTop = el.scrollHeight;
      } else {
        setShowNewPill(true);
      }
    }
  }, [messages.length, loadingMore]);

  const handleScroll = async () => {
    const el = listRef.current;
    if (!el) return;

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottomRef.current = distanceFromBottom < 120;
    if (nearBottomRef.current && showNewPill) {
      setShowNewPill(false);
    }

    if (el.scrollTop < 60 && hasMore && !loadingMore) {
      const prevHeight = el.scrollHeight;
      await onLoadMore?.();
      requestAnimationFrame(() => {
        if (listRef.current) {
          listRef.current.scrollTop = listRef.current.scrollHeight - prevHeight + el.scrollTop;
        }
      });
    }
  };

  if (!thread) {
    return (
      <div className="chat-window-empty">
        <p>Select a conversation to view follow-up messages.</p>
      </div>
    );
  }

  let lastDay = '';

  return (
    <div className="chat-window">
      <div className="chat-window-header">
        <button
          type="button"
          className="chat-back-btn"
          onClick={onBack}
          aria-label="Back to conversations"
        >
          <ArrowLeft size={18} />
        </button>

        <div className="chat-header-info">
          <div className="chat-header-name-row">
            <h2 className="chat-header-name">{peer.name || 'MediSync User'}</h2>
            <span className={`chat-presence-tag${isOnline ? ' is-online' : ''}`}>
              <span className="chat-presence-dot" />
              <span>{isOnline ? 'Online' : 'Offline'}</span>
            </span>
          </div>
          {peer.specialty && <span className="chat-header-sub">{peer.specialty}</span>}
        </div>
      </div>

      <div className="chat-notice-bar" role="note">
        <ShieldAlert size={14} aria-hidden="true" />
        <span>
          Chat is for follow-up questions, not emergencies. For urgent problems contact emergency services.
        </span>
      </div>

      {!thread.isOpen && (
        <div className="chat-closed-banner" role="status">
          Follow-up messaging window has closed. You can still read past messages.
        </div>
      )}

      <div
        ref={listRef}
        className="chat-messages-area"
        onScroll={handleScroll}
        aria-live="polite"
        aria-relevant="additions"
      >
        {loadingMore && <div className="chat-loading-more">Loading older messages...</div>}

        {loading ? (
          <div className="chat-messages-skeleton">
            <div className="chat-msg-skel is-left" />
            <div className="chat-msg-skel is-right" />
            <div className="chat-msg-skel is-left" />
          </div>
        ) : error ? (
          <div className="chat-error-box" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <p>
              {errorCode === 'FORBIDDEN'
                ? 'You do not have permission to view this conversation.'
                : error}
            </p>
            {errorCode !== 'FORBIDDEN' && onRetry && (
              <button type="button" className="chat-retry-btn" onClick={onRetry}>
                <RefreshCw size={14} aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
          </div>
        ) : messages.length === 0 ? (
          <div className="chat-messages-empty">
            <p>No messages yet. Send a follow-up question below.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const dayLabel = formatDayLabel(msg.createdAt);
            const showDay = dayLabel && dayLabel !== lastDay;
            lastDay = dayLabel;
            const isOwn = msg.senderUserId === currentUserId;

            return (
              <React.Fragment key={msg.id || msg.clientMessageId}>
                {showDay && (
                  <div className="chat-day-separator">
                    <span>{dayLabel}</span>
                  </div>
                )}

                <div className={`chat-msg-row${isOwn ? ' is-own' : ' is-peer'}`}>
                  <div className="chat-msg-bubble">
                    <p className="chat-msg-text">{msg.text}</p>
                    <div className="chat-msg-meta">
                      <span>{formatMsgTime(msg.createdAt)}</span>
                      {isOwn && (
                        <span className="chat-msg-status" aria-label={msg.status || (msg.readAt ? 'Seen' : 'Sent')}>
                          {msg.status === 'sending' ? (
                            'Sending...'
                          ) : msg.readAt ? (
                            <>
                              <CheckCheck size={13} aria-hidden="true" />
                              <span>Seen</span>
                            </>
                          ) : (
                            <>
                              <Check size={13} aria-hidden="true" />
                              <span>Sent</span>
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}

        <TypingIndicator visible={isTyping} name={peer.name || 'Participant'} />
      </div>

      {showNewPill && (
        <button
          type="button"
          className="chat-new-messages-pill"
          onClick={() => scrollToBottom('smooth')}
        >
          <ArrowDown size={13} aria-hidden="true" />
          <span>New messages</span>
        </button>
      )}

      <MessageInput
        isOpen={Boolean(thread.isOpen)}
        onSend={onSend}
        onTyping={onTyping}
      />
    </div>
  );
};

export default ChatWindow;
