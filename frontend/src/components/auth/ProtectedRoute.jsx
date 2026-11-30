import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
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
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (Array.isArray(roles) && roles.length > 0 && !roles.includes(user?.role)) {
    return <Navigate to={getDashboardPathForRole(user?.role)} replace />;
  }

  return children;
};

export default ProtectedRoute;

