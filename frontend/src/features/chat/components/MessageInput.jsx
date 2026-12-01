import React, { useRef, useState } from 'react';
import { Send, Lock } from 'lucide-react';

const MAX_LENGTH = 2000;

const MessageInput = ({ isOpen = true, onSend, onTyping }) => {
  const [text, setText] = useState('');
  const typingTimerRef = useRef(null);

  const trimmedLength = text.trim().length;
  const remaining = MAX_LENGTH - text.length;
  const showCounter = text.length >= MAX_LENGTH - 300;

  const triggerSend = () => {
    const clean = text.trim();
    if (!clean || clean.length > MAX_LENGTH || !isOpen) return;
    onSend(clean);
    setText('');
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    onTyping?.(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      triggerSend();
    }
  };

  const handleChange = (e) => {
    const val = e.target.value;
    setText(val);
    if (!isOpen) return;

    onTyping?.(true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      onTyping?.(false);
    }, 1500);
  };

  if (!isOpen) {
    return (
      <div className="chat-input-closed" role="status">
        <Lock size={15} aria-hidden="true" />
        <span>
          This follow-up chat window is closed. Book a new appointment to continue messaging.
        </span>
      </div>
    );
  }

  return (
    <form
      className="chat-input-form"
      onSubmit={(e) => {
        e.preventDefault();
        triggerSend();
      }}
    >
      <div className="chat-input-wrap">
        <label htmlFor="chat-message-input" className="sr-only">
          Write a follow-up message
        </label>
        <textarea
          id="chat-message-input"
          rows={1}
          maxLength={MAX_LENGTH}
          placeholder="Write a follow-up message... (Enter to send, Shift+Enter for newline)"
          value={text}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          className="chat-textarea"
        />
        {showCounter && (
          <span className={`chat-char-counter${remaining < 0 ? ' is-over' : ''}`}>
            {remaining}
          </span>
        )}
      </div>

      <button
        type="submit"
        className="chat-send-button"
        disabled={trimmedLength === 0 || text.length > MAX_LENGTH}
        aria-label="Send message"
      >
        <Send size={16} aria-hidden="true" />
      </button>
    </form>
  );
};

export default MessageInput;
