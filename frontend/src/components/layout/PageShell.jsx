import React, { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import Navbar from './Navbar';
import Footer from './Footer';
import './PageShell.css';

/** Root layout wrapper — rendered for every route */
const PageShell = () => {
  const { sessionNotice, clearSessionNotice } = useAuth();

  useEffect(() => {
    if (!sessionNotice) return undefined;
    const timer = setTimeout(() => clearSessionNotice(), 6000);
    return () => clearTimeout(timer);
  }, [sessionNotice, clearSessionNotice]);

  return (
    <div className="page-shell">
      <Navbar />
      {sessionNotice && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            top: 'calc(var(--nav-height, 72px) + 12px)',
            right: '16px',
            zIndex: 450,
            background: '#1c2420',
            color: '#f7f8f4',
            padding: '0.65rem 1rem',
            borderRadius: '12px',
            fontSize: '0.85rem',
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          <span>{sessionNotice}</span>
          <button
            type="button"
            onClick={clearSessionNotice}
            aria-label="Dismiss notification"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#a8baa9',
              cursor: 'pointer',
              fontSize: '0.9rem',
            }}
          >
            ✕
          </button>
        </div>
      )}
      <main className="page-shell__main" id="main-content" tabIndex={-1}>
        <Outlet />
      </main>
      <Footer />
    </div>
  );
};

export default PageShell;
