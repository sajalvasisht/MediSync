import React from 'react';

const TypingIndicator = ({ visible = false, name = 'Participant' }) => {
  if (!visible) return null;

  return (
    <div className="chat-typing-indicator" aria-live="polite">
      <span className="chat-typing-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span>{name} is typing...</span>
    </div>
  );
};

export default TypingIndicator;
