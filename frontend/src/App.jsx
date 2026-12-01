import React, { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import ProtectedRoute from './components/auth/ProtectedRoute';
import PageShell from './components/layout/PageShell';
import { getDashboardPathForRole, useAuth } from './context/AuthContext';
import LandingPage from './pages/Landing/LandingPage';
import DoctorsPage from './pages/Doctors/DoctorsPage';
import DoctorProfilePage from './pages/DoctorProfile/DoctorProfilePage';
import BookingPage from './pages/Booking/BookingPage';
import LoginPage from './pages/Auth/LoginPage';
import RegisterPage from './pages/Auth/RegisterPage';
import PatientDashboard from './pages/Dashboard/PatientDashboard';
import DoctorDashboard from './pages/Dashboard/DoctorDashboard';
import ConsultRoom from './pages/Consult/ConsultRoom';
import ChatPage from './features/chat/ChatPage';
import NotFoundPage from './pages/NotFound/NotFoundPage';

const ScrollToTop = () => {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [pathname, hash]);

  return null;
};

const GuestOnlyRoute = ({ children }) => {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return null;
  }

  if (isAuthenticated) {
    return <Navigate to={getDashboardPathForRole(user?.role)} replace />;
  }

  return children;
};

const App = () => {
  const { isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="route-guard-loader" role="status" aria-live="polite">
        <div className="route-guard-spinner" aria-hidden="true" />
        <p className="route-guard-text">Restoring your MediSync session...</p>
      </div>
    );
  }

  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route element={<PageShell />}>
          <Route path="/" element={<LandingPage />} />
          <Route path="/doctors" element={<DoctorsPage />} />
          <Route path="/doctors/:id" element={<DoctorProfilePage />} />
          <Route
            path="/login"
            element={
              <GuestOnlyRoute>
                <LoginPage />
              </GuestOnlyRoute>
            }
          />
          <Route
            path="/register"
            element={
              <GuestOnlyRoute>
                <RegisterPage />
              </GuestOnlyRoute>
            }
          />
          <Route
            path="/book/:doctorId"
            element={
              <ProtectedRoute roles={['PATIENT', 'DOCTOR', 'ADMIN']}>
                <BookingPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/patient"
            element={
              <ProtectedRoute roles={['PATIENT']}>
                <PatientDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/patient/messages"
            element={
              <ProtectedRoute roles={['PATIENT']}>
                <ChatPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/doctor"
            element={
              <ProtectedRoute roles={['DOCTOR']}>
                <DoctorDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/doctor/messages"
            element={
              <ProtectedRoute roles={['DOCTOR']}>
                <ChatPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/consult/:roomId"
            element={
              <ProtectedRoute roles={['PATIENT', 'DOCTOR', 'ADMIN']}>
                <ConsultRoom />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </>
  );
};

export default App;
