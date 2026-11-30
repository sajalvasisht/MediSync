import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AlertCircle, Eye, EyeOff, Lock, LogIn, Mail, Sparkles } from 'lucide-react';
import Badge from '../../components/common/Badge';
import { getDashboardPathForRole, useAuth } from '../../context/AuthContext';
import './Auth.css';

const DEMO_DOCTOR = {
  email: 'priya.sharma@medisync.health',
  password: 'DoctorSeed#2026',
};

const LoginPage = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [portalHint, setPortalHint] = useState('patient');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handlePortalSwitch = (nextPortal) => {
    setPortalHint(nextPortal);
    setErrorMsg('');
  };

  const handleFillSeededDoctor = () => {
    setPortalHint('doctor');
    setEmail(DEMO_DOCTOR.email);
    setPassword(DEMO_DOCTOR.password);
    setErrorMsg('');
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!email.trim() || !password) {
      setErrorMsg('Please enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      const data = await login({ email: email.trim(), password }, rememberMe);
      const role = data?.user?.role;
      const fromLocation = location.state?.from;
      const targetPath = fromLocation
        ? `${fromLocation.pathname}${fromLocation.search || ''}`
        : getDashboardPathForRole(role);

      navigate(targetPath, { replace: true });
    } catch (err) {
      const firstDetail = Array.isArray(err?.details) && err.details.length > 0
        ? err.details[0]?.message
        : null;
      setErrorMsg(firstDetail || err?.message || 'Unable to sign in. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-container">
        <motion.div
          className="auth-card"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        >
          <Badge variant="sage" className="auth-badge">
            PORTAL ACCESS &bull; MEDISYNC
          </Badge>

          <h1 className="auth-title text-display">Welcome Back</h1>
          <p className="auth-subtitle">
            Sign in to access your encrypted health vault, prescriptions, and live video consultations.
          </p>

          <div className="auth-role-tabs" role="tablist" aria-label="Portal preference">
            <button
              type="button"
              role="tab"
              aria-selected={portalHint === 'patient'}
              className={`auth-role-btn${portalHint === 'patient' ? ' is-active' : ''}`}
              onClick={() => handlePortalSwitch('patient')}
            >
              Patient Portal
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={portalHint === 'doctor'}
              className={`auth-role-btn${portalHint === 'doctor' ? ' is-active' : ''}`}
              onClick={() => handlePortalSwitch('doctor')}
            >
              Doctor Workspace
            </button>
          </div>

          {portalHint === 'doctor' && (
            <div className="auth-demo-banner">
              <div className="auth-demo-copy">
                <Sparkles size={14} aria-hidden="true" />
                <span>Seeded demo clinician available</span>
              </div>
              <button
                type="button"
                className="auth-demo-btn"
                onClick={handleFillSeededDoctor}
              >
                Use Dr. Priya Demo
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="auth-error-alert" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="auth-form" noValidate>
            <div className="auth-field">
              <label className="auth-label" htmlFor="login-email">Email Address</label>
              <div className="auth-input-wrap">
                <Mail size={15} className="auth-input-icon" aria-hidden="true" />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder={portalHint === 'doctor' ? 'priya.sharma@medisync.health' : 'you@example.com'}
                  className="auth-input auth-input--with-icon"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="auth-field">
              <label className="auth-label" htmlFor="login-password">Password</label>
              <div className="auth-input-wrap">
                <Lock size={15} className="auth-input-icon" aria-hidden="true" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  className="auth-input auth-input--with-icon auth-input--with-toggle"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div className="auth-options-row">
              <label className="auth-checkbox-label">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>Keep me signed in</span>
              </label>
            </div>

            <button type="submit" className="auth-submit-btn" disabled={submitting}>
              {submitting ? (
                <>
                  <span className="auth-btn-spinner" aria-hidden="true" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <LogIn size={16} aria-hidden="true" />
                  <span>Sign In to {portalHint === 'doctor' ? 'Doctor Workspace' : 'MediSync'}</span>
                </>
              )}
            </button>
          </form>

          <div className="auth-divider">or</div>

          <p className="auth-footer-text">
            Don't have a registered health profile?
            <Link to="/register" className="auth-link">Create Account</Link>
          </p>
        </motion.div>
      </div>
    </div>
  );
};

export default LoginPage;
