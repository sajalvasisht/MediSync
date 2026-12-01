import React from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth, getDashboardPathForRole } from '../../context/AuthContext';
import './ProtectedRoute.css';

const ProtectedRoute = ({ children, roles = null }) => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="route-guard-loader" role="status" aria-live="polite">
        <div className="route-guard-spinner" aria-hidden="true" />
        <p className="route-guard-text">Verifying encrypted session...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    const redirectTarget = `${location.pathname}${location.search || ''}`;
    return (
      <Navigate
        to={`/login?redirect=${encodeURIComponent(redirectTarget)}`}
        replace
        state={{ from: location }}
      />
    );
  }

  if (Array.isArray(roles) && roles.length > 0 && !roles.includes(user?.role)) {
    return (
      <div className="route-guard-loader" role="alert">
        <ShieldAlert size={36} style={{ color: '#c0392b' }} aria-hidden="true" />
        <h1 style={{ fontSize: '1.5rem', margin: '0.5rem 0 0.25rem' }}>Access Denied</h1>
        <p className="route-guard-text" style={{ marginBottom: '1rem' }}>
          Your account role ({user?.role || 'UNKNOWN'}) does not have permission to view this page.
        </p>
        <Link
          to={getDashboardPathForRole(user?.role)}
          style={{
            padding: '0.6rem 1.2rem',
            borderRadius: '999px',
            background: '#1C2420',
            color: '#F7F8F4',
            textDecoration: 'none',
            fontSize: '0.9rem',
          }}
        >
          Go to My Dashboard
        </Link>
      </div>
    );
  }

  return children;
};

export default ProtectedRoute;
