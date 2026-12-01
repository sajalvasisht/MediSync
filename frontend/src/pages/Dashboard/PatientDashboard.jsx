import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Video, Calendar, FileText, Download, ShieldCheck, Plus, CheckCircle2, MessageSquare } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import UnreadBadge from '../../features/chat/components/UnreadBadge';
import { useChatThreads } from '../../features/chat/hooks/useChatThreads';
import {
  createOrGetChatThread,
  downloadMedicalRecord,
  downloadPrescriptionPdf,
  getAppointments,
  getMyPrescriptions,
  getMyRecords,
  uploadMedicalRecord,
} from '../../services/endpoints';
import Badge from '../../components/common/Badge';
import './PatientDashboard.css';

const mapAppointmentToCard = (apt) => ({
  id: apt.id || apt._id,
  doctorUserId: apt.doctor?.userId || null,
  doctor: apt.doctor?.name || apt.doctorName || 'Assigned Clinician',
  specialty: apt.doctor?.specialty || apt.specialty || 'Consultation',
  date: `${apt.date} at ${apt.start}`,
  status: apt.status || 'CONFIRMED',
  roomId: apt.id || apt._id,
  hospital: apt.doctor?.hospital || 'MediSync Clinic',
});

const mapRecordToCard = (rec) => ({
  id: rec.id || rec._id,
  title: rec.title,
  date: rec.createdAt ? new Date(rec.createdAt).toLocaleDateString() : 'Recent',
  type: rec.recordType || 'LAB_REPORT',
  size: rec.sizeBytes ? `${(rec.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : 'Encrypted',
});

const mapPrescriptionToCard = (rx) => ({
  id: rx.id || rx._id,
  code: rx.verificationCode || rx.id || rx._id,
  doctor: rx.doctor?.name || 'Clinician',
  date: rx.createdAt ? new Date(rx.createdAt).toLocaleDateString() : 'Recent',
  medications: (rx.medications || []).map((m) => ({
    name: m.name,
    dose: m.dosage || m.dose || '',
    duration: m.duration || '',
  })),
});

const triggerBlobDownload = ({ blob, filename }) => {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename || 'download';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

const ALLOWED_RECORD_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);
const ALLOWED_RECORD_EXTENSIONS = /\.(pdf|jpe?g|png|webp)$/i;
const MAX_RECORD_UPLOAD_BYTES = 5 * 1024 * 1024; // Matches server MAX_UPLOAD_BYTES (5MB)

const PatientDashboard = () => {
  const { user, isLoading: isAuthLoading } = useAuth();
  const navigate = useNavigate();
  const { totalUnread } = useChatThreads();
  const fileInputRef = useRef(null);
  const inFlightLoadRef = useRef(null);
  const loadedUserRef = useRef(null);

  const [activeTab, setActiveTab] = useState('appointments');
  const [appointments, setAppointments] = useState([]);
  const [records, setRecords] = useState([]);
  const [prescriptions, setPrescriptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [uploading, setUploading] = useState(false);

  const loadData = useCallback(async ({ force = false } = {}) => {
    if (isAuthLoading || user?.role !== 'PATIENT') {
      setLoading(false);
      return;
    }

    if (inFlightLoadRef.current) {
      return inFlightLoadRef.current;
    }

    if (!force && loadedUserRef.current === user.id) {
      return;
    }

    setLoading(true);
    setErrorMsg('');

    const req = Promise.all([
      getAppointments(),
      getMyRecords(),
      getMyPrescriptions(),
    ])
      .then(([apptsRes, recordsRes, rxRes]) => {
        loadedUserRef.current = user.id;
        const rawAppts = apptsRes?.appointments || apptsRes?.items || [];
        const rawRecords = recordsRes?.records || recordsRes?.items || [];
        const rawRx = rxRes?.prescriptions || rxRes?.items || [];

        setAppointments(rawAppts.map(mapAppointmentToCard));
        setRecords(rawRecords.map(mapRecordToCard));
        setPrescriptions(rawRx.map(mapPrescriptionToCard));
      })
      .catch((err) => {
        loadedUserRef.current = user.id;
        if (err?.status === 403) {
          setErrorMsg('Access denied: please sign in with a patient account to view your health vault.');
        } else {
          setErrorMsg(err?.message || 'Unable to load dashboard data.');
        }
      })
      .finally(() => {
        inFlightLoadRef.current = null;
        setLoading(false);
      });

    inFlightLoadRef.current = req;
    return req;
  }, [isAuthLoading, user?.id, user?.role]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';

    if (!file) {
      return;
    }
    if (user?.role !== 'PATIENT') {
      setErrorMsg('Only patient accounts can upload to the personal health vault.');
      return;
    }

    const typeOk =
      ALLOWED_RECORD_MIME_TYPES.has(file.type) ||
      (!file.type && ALLOWED_RECORD_EXTENSIONS.test(file.name));
    if (!typeOk) {
      setErrorMsg('Unsupported file type. Allowed types: PDF, JPEG, PNG, WEBP');
      return;
    }

    if (file.size <= 0 || file.size > MAX_RECORD_UPLOAD_BYTES) {
      setErrorMsg('File size exceeds maximum allowed limit of 5MB');
      return;
    }

    const title = (file.name || '').trim();
    if (title.length < 2) {
      setErrorMsg('Title must be at least 2 characters.');
      return;
    }

    setUploading(true);
    setErrorMsg('');
    try {
      const formData = new FormData();
      formData.append('title', title.slice(0, 200));
      formData.append('recordType', 'LAB_REPORT');
      formData.append('file', file);
      await uploadMedicalRecord(formData);
      await loadData({ force: true });
    } catch (err) {
      const firstFieldError = err?.fieldErrors ? Object.values(err.fieldErrors)[0] : null;
      setErrorMsg(firstFieldError || err?.message || 'Failed to upload medical report.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadRecord = async (recId) => {
    try {
      const fileData = await downloadMedicalRecord(recId);
      triggerBlobDownload(fileData);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to download record.');
    }
  };

  const handleDownloadRxPdf = async (rxId) => {
    try {
      const fileData = await downloadPrescriptionPdf(rxId);
      triggerBlobDownload(fileData);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to download prescription PDF.');
    }
  };

  return (
    <div className="patient-dash-page">
      <div className="patient-dash-container">
        {/* Header */}
        <div className="dash-hero">
          <div>
            <Badge variant="sage" className="dash-badge">
              PATIENT HEALTH VAULT &bull; ACTIVE
            </Badge>
            <h1 className="dash-title text-display">Welcome, {user?.name || 'Patient'}</h1>
            <p className="dash-subtitle">
              Manage your upcoming video visits, access doctor prescriptions, and upload encrypted diagnostic records.
            </p>
          </div>

          <div className="dash-stats-bar">
            <div className="dash-stat-chip">
              <span className="stat-number">{appointments.length}</span>
              <span className="stat-name">Active Visits</span>
            </div>
            <div className="dash-stat-chip">
              <span className="stat-number">{records.length}</span>
              <span className="stat-name">Vault Files</span>
            </div>
          </div>
        </div>

        {/* Tab Controls */}
        <div className="dash-nav-pills">
          <button
            type="button"
            className={`dash-pill-btn${activeTab === 'appointments' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('appointments')}
          >
            Video Consultations ({appointments.length})
          </button>
          <button
            type="button"
            className={`dash-pill-btn${activeTab === 'records' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('records')}
          >
            Health Records Vault ({records.length})
          </button>
          <button
            type="button"
            className={`dash-pill-btn${activeTab === 'prescriptions' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('prescriptions')}
          >
            Active E-Prescriptions ({prescriptions.length})
          </button>
          <Link to="/dashboard/patient/messages" className="dash-pill-btn" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <MessageSquare size={14} aria-hidden="true" />
            <span>Messages</span>
            <UnreadBadge count={totalUnread} />
          </Link>
        </div>

        {errorMsg && (
          <div className="auth-error-alert" role="alert" style={{ marginBottom: '1rem' }}>
            <span>{errorMsg}</span>
          </div>
        )}

        {loading ? (
          <div className="dash-section-body">
            <div className="apt-card">Loading your health vault...</div>
          </div>
        ) : (
          <>
            {/* Tab 1: Appointments */}
            {activeTab === 'appointments' && (
              <div className="dash-section-body">
                {appointments.length === 0 ? (
                  <div className="apt-card">
                    <div className="apt-card-left">
                      <h3 className="apt-doctor-name text-display">No appointments yet</h3>
                      <span className="apt-specialty-badge">Book a verified specialist to get started.</span>
                    </div>
                    <div className="apt-card-right">
                      <Link to="/doctors" className="apt-join-btn">
                        <Calendar size={16} />
                        <span>Find a Doctor</span>
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="dash-card-list">
                    {appointments.map((apt) => (
                      <div key={apt.id} className="apt-card">
                        <div className="apt-card-left">
                          <div className="apt-status-chip">
                            <span className="apt-status-dot" />
                            <span>{apt.status}</span>
                          </div>
                          <h3 className="apt-doctor-name text-display">{apt.doctor}</h3>
                          <span className="apt-specialty-badge">{apt.specialty} &bull; {apt.hospital}</span>
                          <div className="apt-time-row">
                            <Calendar size={14} />
                            <span>{apt.date}</span>
                          </div>
                        </div>

                        <div className="apt-card-right" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          {(apt.status === 'CONFIRMED' || apt.status === 'COMPLETED') && apt.doctorUserId && (
                            <button
                              type="button"
                              className="rx-download-pill"
                              onClick={async () => {
                                try {
                                  const res = await createOrGetChatThread({ doctorUserId: apt.doctorUserId });
                                  const threadId = res?.thread?.id;
                                  navigate(threadId ? `/dashboard/patient/messages?threadId=${threadId}` : '/dashboard/patient/messages');
                                } catch (err) {
                                  setErrorMsg(err?.message || 'Unable to open chat.');
                                }
                              }}
                            >
                              <MessageSquare size={14} />
                              <span>Message Doctor</span>
                            </button>
                          )}
                          <Link to={`/consult/${apt.roomId}`} className="apt-join-btn">
                            <Video size={16} />
                            <span>Join Video Consultation</span>
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Records Vault */}
            {activeTab === 'records' && (
              <div className="dash-section-body">
                <div className="vault-actions-bar">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                    style={{ display: 'none' }}
                    onChange={handleFileChange}
                  />
                  <button
                    type="button"
                    className="vault-upload-btn"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Plus size={16} />
                    <span>{uploading ? 'Uploading...' : 'Upload Medical Report'}</span>
                  </button>
                  <span className="vault-security-note">
                    <ShieldCheck size={14} /> Encrypted with AES-256 for HIPAA &amp; DPDP compliance
                  </span>
                </div>

                {records.length === 0 ? (
                  <div className="apt-card">
                    <div className="apt-card-left">
                      <h3 className="apt-doctor-name text-display">No medical records yet</h3>
                      <span className="apt-specialty-badge">Upload a lab report or scan to store it securely.</span>
                    </div>
                  </div>
                ) : (
                  <div className="vault-grid">
                    {records.map((rec) => (
                      <div key={rec.id} className="vault-card">
                        <div className="vault-icon-wrap">
                          <FileText size={22} />
                        </div>
                        <div className="vault-meta">
                          <span className="vault-type-badge">{rec.type} &bull; {rec.size}</span>
                          <h4 className="vault-doc-title">{rec.title}</h4>
                          <span className="vault-doc-date">Uploaded: {rec.date}</span>
                        </div>
                        <button
                          type="button"
                          className="vault-dl-btn"
                          title="Download Record"
                          onClick={() => handleDownloadRecord(rec.id)}
                        >
                          <Download size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Prescriptions */}
            {activeTab === 'prescriptions' && (
              <div className="dash-section-body">
                {prescriptions.length === 0 ? (
                  <div className="apt-card">
                    <div className="apt-card-left">
                      <h3 className="apt-doctor-name text-display">No prescriptions yet</h3>
                      <span className="apt-specialty-badge">E-prescriptions issued by your doctor will appear here.</span>
                    </div>
                  </div>
                ) : (
                  <div className="rx-grid">
                    {prescriptions.map((rx) => (
                      <div key={rx.id} className="rx-card">
                        <div className="rx-header">
                          <div>
                            <span className="rx-badge">{rx.code} &bull; E-SIGNED RX</span>
                            <h3 className="rx-doctor-name">{rx.doctor}</h3>
                            <span className="rx-date">Issued on: {rx.date}</span>
                          </div>
                          <button
                            type="button"
                            className="rx-download-pill"
                            onClick={() => handleDownloadRxPdf(rx.id)}
                          >
                            <Download size={13} />
                            <span>Download PDF</span>
                          </button>
                        </div>

                        <div className="rx-meds-list">
                          {rx.medications.map((m, i) => (
                            <div key={i} className="rx-med-item">
                              <CheckCircle2 size={16} className="rx-check" />
                              <div>
                                <h4 className="rx-med-name">{m.name}</h4>
                                <span className="rx-med-detail">{m.dose} &bull; {m.duration}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default PatientDashboard;
