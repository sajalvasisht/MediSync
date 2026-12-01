import React from 'react';

const UnreadBadge = ({ count = 0, className = '' }) => {
  const num = Number(count) || 0;
  if (num <= 0) return null;

  return (
    <span
      className={`chat-unread-badge${className ? ` ${className}` : ''}`}
      aria-label={`${num} unread messages`}
    >
      {num > 99 ? '99+' : num}
    </span>
  );
};

export default UnreadBadge;
