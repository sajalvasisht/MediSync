import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Eye, EyeOff, Lock, Mail, Stethoscope, User, UserPlus } from 'lucide-react';
import Badge from '../../components/common/Badge';
import { useAuth } from '../../context/AuthContext';
import './Auth.css';

const SPECIALTY_OPTIONS = [
  'Cardiology',
  'Dermatology',
  'Pediatrics',
  'Orthopedics',
  'Gynecology',
  'Neurology',
  'Psychiatry',
  'General Medicine',
];

const passwordHasLetterAndDigit = (val) => /[A-Za-z]/.test(val) && /\d/.test(val);

const RegisterPage = () => {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [role, setRole] = useState('PATIENT');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Patient optional fields
  const [phone, setPhone] = useState('');
  const [patientCity, setPatientCity] = useState('');

  // Doctor fields (specialty is required by backend)
  const [specialty, setSpecialty] = useState('Cardiology');
  const [doctorCity, setDoctorCity] = useState('');
  const [hospital, setHospital] = useState('');
  const [fee, setFee] = useState('600');
  const [yearsExp, setYearsExp] = useState('5');
  const [licenseNumber, setLicenseNumber] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleRegister = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setErrorMsg('Full name must be at least 2 characters.');
      return;
    }
    if (!trimmedEmail) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (password.length < 8 || !passwordHasLetterAndDigit(password)) {
      setErrorMsg('Password must be at least 8 characters and include at least 1 letter and 1 number.');
      return;
    }
    if (role === 'DOCTOR' && specialty.trim().length < 2) {
      setErrorMsg('Medical specialty is required for clinician registration.');
      return;
    }

    const payload = {
      name: trimmedName,
      email: trimmedEmail,
      password,
      role,
    };

    if (role === 'DOCTOR') {
      payload.doctorProfile = {
        specialty: specialty.trim(),
        ...(doctorCity.trim() ? { city: doctorCity.trim() } : {}),
        ...(hospital.trim() ? { hospital: hospital.trim() } : {}),
        ...(fee !== '' && !Number.isNaN(Number(fee)) ? { fee: Number(fee) } : {}),
        ...(yearsExp !== '' && !Number.isNaN(Number(yearsExp)) ? { yearsExp: Number(yearsExp) } : {}),
        ...(licenseNumber.trim() ? { licenseNumber: licenseNumber.trim() } : {}),
        consultType: ['Video', 'Chat'],
      };
    } else if (phone.trim() || patientCity.trim()) {
      payload.patientProfile = {
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(patientCity.trim() ? { city: patientCity.trim() } : {}),
      };
    }

    setSubmitting(true);
    try {
      await register(payload);
      navigate('/login', {
        replace: true,
        state: {
          email: trimmedEmail,
          toastMessage: 'Account created successfully. Please sign in.',
        },
      });
    } catch (err) {
      const firstFieldError = err?.fieldErrors ? Object.values(err.fieldErrors)[0] : null;
      const firstDetail = Array.isArray(err?.details) && err.details.length > 0
        ? err.details[0]?.message
        : null;
      setErrorMsg(firstFieldError || firstDetail || err?.message || 'Registration failed. Please verify your details.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className={`auth-container${role === 'DOCTOR' ? ' auth-container--wide' : ''}`}>
        <motion.div
          className="auth-card"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        >
          <Badge variant="sage" className="auth-badge">
            NEW REGISTRATION &bull; SECURE CARE
          </Badge>

          <h1 className="auth-title text-display">Join MediSync</h1>
          <p className="auth-subtitle">
            Create your unified health account for encrypted telemedicine, medical records, and specialist booking.
          </p>

          <div className="auth-role-tabs" role="tablist" aria-label="Account role">
            <button
              type="button"
              role="tab"
              aria-selected={role === 'PATIENT'}
              className={`auth-role-btn${role === 'PATIENT' ? ' is-active' : ''}`}
              onClick={() => {
                setRole('PATIENT');
                setErrorMsg('');
              }}
            >
              As a Patient
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={role === 'DOCTOR'}
              className={`auth-role-btn${role === 'DOCTOR' ? ' is-active' : ''}`}
              onClick={() => {
                setRole('DOCTOR');
                setErrorMsg('');
              }}
            >
              As a Clinician
            </button>
          </div>

          {errorMsg && (
            <div className="auth-error-alert" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleRegister} className="auth-form" noValidate>
            <div className="auth-field">
              <label className="auth-label" htmlFor="reg-name">Full Legal Name</label>
              <div className="auth-input-wrap">
                <User size={15} className="auth-input-icon" aria-hidden="true" />
                <input
                  id="reg-name"
                  type="text"
                  required
                  autoComplete="name"
                  placeholder={role === 'DOCTOR' ? 'e.g. Dr. Rohan Kulkarni' : 'e.g. Vikramaditya Sen'}
                  className="auth-input auth-input--with-icon"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            </div>

            <div className="auth-field">
              <label className="auth-label" htmlFor="reg-email">Email Address</label>
              <div className="auth-input-wrap">
                <Mail size={15} className="auth-input-icon" aria-hidden="true" />
                <input
                  id="reg-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="vikram@example.com"
                  className="auth-input auth-input--with-icon"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="auth-field">
              <label className="auth-label" htmlFor="reg-password">Set Password</label>
              <div className="auth-input-wrap">
                <Lock size={15} className="auth-input-icon" aria-hidden="true" />
                <input
                  id="reg-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  placeholder="Min 8 chars, include a letter & number"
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
              <span className="auth-field-hint">
                At least 8 characters with 1 letter and 1 number.
              </span>
            </div>

            <AnimatePresence mode="wait">
              {role === 'PATIENT' ? (
                <motion.div
                  key="patient-fields"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="auth-field-row"
                >
                  <div className="auth-field">
                    <label className="auth-label" htmlFor="reg-phone">Phone (Optional)</label>
                    <input
                      id="reg-phone"
                      type="tel"
                      placeholder="+91 98765 43210"
                      className="auth-input"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </div>
                  <div className="auth-field">
                    <label className="auth-label" htmlFor="reg-patient-city">City (Optional)</label>
                    <input
                      id="reg-patient-city"
                      type="text"
                      placeholder="Mumbai"
                      className="auth-input"
                      value={patientCity}
                      onChange={(e) => setPatientCity(e.target.value)}
                    />
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="doctor-fields"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="auth-doctor-section"
                >
                  <div className="auth-doctor-heading">
                    <Stethoscope size={14} aria-hidden="true" />
                    <span>Clinician Credentials</span>
                  </div>

                  <div className="auth-field-row">
                    <div className="auth-field">
                      <label className="auth-label" htmlFor="reg-specialty">Specialty *</label>
                      <select
                        id="reg-specialty"
                        className="auth-input"
                        value={specialty}
                        onChange={(e) => setSpecialty(e.target.value)}
                      >
                        {SPECIALTY_OPTIONS.map((spec) => (
                          <option key={spec} value={spec}>{spec}</option>
                        ))}
                      </select>
                    </div>
                    <div className="auth-field">
                      <label className="auth-label" htmlFor="reg-doc-city">City</label>
                      <input
                        id="reg-doc-city"
                        type="text"
                        placeholder="Delhi"
                        className="auth-input"
                        value={doctorCity}
                        onChange={(e) => setDoctorCity(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="auth-field">
                    <label className="auth-label" htmlFor="reg-hospital">Hospital / Clinic</label>
                    <input
                      id="reg-hospital"
                      type="text"
                      placeholder="e.g. Apollo Specialty Hospital"
                      className="auth-input"
                      value={hospital}
                      onChange={(e) => setHospital(e.target.value)}
                    />
                  </div>

                  <div className="auth-field-row auth-field-row--3">
                    <div className="auth-field">
                      <label className="auth-label" htmlFor="reg-fee">Fee (₹)</label>
                      <input
                        id="reg-fee"
                        type="number"
                        min="0"
                        max="100000"
                        className="auth-input"
                        value={fee}
                        onChange={(e) => setFee(e.target.value)}
                      />
                    </div>
                    <div className="auth-field">
                      <label className="auth-label" htmlFor="reg-exp">Years Exp</label>
                      <input
                        id="reg-exp"
                        type="number"
                        min="0"
                        max="80"
                        className="auth-input"
                        value={yearsExp}
                        onChange={(e) => setYearsExp(e.target.value)}
                      />
                    </div>
                    <div className="auth-field">
                      <label className="auth-label" htmlFor="reg-license">License ID</label>
                      <input
                        id="reg-license"
                        type="text"
                        placeholder="MCI-XX-1234"
                        className="auth-input"
                        value={licenseNumber}
                        onChange={(e) => setLicenseNumber(e.target.value)}
                      />
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <button type="submit" className="auth-submit-btn" disabled={submitting}>
              {submitting ? (
                <>
                  <span className="auth-btn-spinner" aria-hidden="true" />
                  <span>Creating Account...</span>
                </>
              ) : (
                <>
                  <UserPlus size={16} aria-hidden="true" />
                  <span>Create {role === 'DOCTOR' ? 'Clinician Profile' : 'Patient Vault'}</span>
                </>
              )}
            </button>
          </form>

          <div className="auth-divider">or</div>

          <p className="auth-footer-text">
            Already registered with MediSync?
            <Link to="/login" className="auth-link">Sign In</Link>
          </p>
        </motion.div>
      </div>
    </div>
  );
};

export default RegisterPage;
