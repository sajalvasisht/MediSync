import React from 'react';
import { MessageSquare, RefreshCw } from 'lucide-react';
import UnreadBadge from './UnreadBadge';

const formatTimeShort = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

const getInitials = (name) => {
  if (!name) return 'MS';
  return name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
};

const ThreadList = ({
  threads = [],
  activeThreadId = null,
  onlineUsers = new Set(),
  loading = false,
  error = '',
  onSelect,
  onRetry,
}) => {
  if (loading) {
    return (
      <div className="chat-thread-list" aria-busy="true">
        {[1, 2, 3].map((i) => (
          <div key={i} className="chat-thread-skeleton" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="chat-thread-empty" role="alert">
        <p>{error}</p>
        {onRetry && (
          <button type="button" className="chat-retry-btn" onClick={onRetry}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        )}
      </div>
    );
  }

  if (threads.length === 0) {
    return (
      <div className="chat-thread-empty">
        <MessageSquare size={28} className="chat-empty-icon" aria-hidden="true" />
        <p>
          No conversations yet. You can message a doctor after your appointment is confirmed.
        </p>
      </div>
    );
  }

  return (
    <div className="chat-thread-list" role="list" aria-label="Conversations">
      {threads.map((thread) => {
        const peer = thread.otherParticipant || {};
        const isActive = thread.id === activeThreadId;
        const isOnline = peer.id && onlineUsers.has(peer.id);

        return (
          <button
            key={thread.id}
            type="button"
            role="listitem"
            className={`chat-thread-item${isActive ? ' is-active' : ''}`}
            onClick={() => onSelect(thread.id)}
          >
            <div className="chat-thread-avatar">
              {peer.avatar ? (
                <img src={peer.avatar} alt={peer.name || 'User'} />
              ) : (
                <span>{getInitials(peer.name)}</span>
              )}
              {isOnline && <span className="chat-online-dot" aria-label="Online" />}
            </div>

            <div className="chat-thread-body">
              <div className="chat-thread-top">
                <span className="chat-thread-name">{peer.name || 'MediSync User'}</span>
                <span className="chat-thread-time">{formatTimeShort(thread.lastMessageAt)}</span>
              </div>

              <div className="chat-thread-bottom">
                <span className="chat-thread-meta">
                  {peer.specialty || (peer.role === 'DOCTOR' ? 'Clinician' : 'Patient')}
                  {' • '}
                  {thread.isOpen ? 'Open' : 'Closed'}
                </span>
                <UnreadBadge count={thread.unreadCount} />
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};

export default ThreadList;
