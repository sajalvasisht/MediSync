import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, Video, Plus, Trash2, MessageSquare } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import UnreadBadge from '../../features/chat/components/UnreadBadge';
import { useChatThreads } from '../../features/chat/hooks/useChatThreads';
import {
  createOrGetChatThread,
  getAppointments,
  getMyAvailability,
  updateMyAvailability,
} from '../../services/endpoints';
import Badge from '../../components/common/Badge';
import './DoctorDashboard.css';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const mapAppointmentToQueueItem = (apt) => ({
  id: apt.id || apt._id,
  patientUserId: apt.patient?.id || null,
  patient: apt.patient?.name || apt.patientName || 'Patient',
  concern: apt.notes || 'Video consultation',
  time: `${apt.date} at ${apt.start}`,
  status: apt.status || 'CONFIRMED',
  roomId: apt.id || apt._id,
});

const flattenWeeklyToSlots = (weekly = []) => {
  const list = [];
  weekly.forEach((day) => {
    (day.ranges || []).forEach((r) => {
      list.push({
        key: `${day.dayOfWeek}-${r.start}-${r.end}`,
        dayOfWeek: day.dayOfWeek,
        start: r.start,
        end: r.end,
        label: `${DAY_NAMES[day.dayOfWeek]} ${r.start}-${r.end}`,
      });
    });
  });
  return list;
};

const DoctorDashboard = () => {
  const { user, isLoading: isAuthLoading } = useAuth();
  const navigate = useNavigate();
  const { totalUnread } = useChatThreads();
  const inFlightLoadRef = useRef(null);
  const loadedUserRef = useRef(null);
  const [activeTab, setActiveTab] = useState('schedule');

  const [appointments, setAppointments] = useState([]);
  const [weekly, setWeekly] = useState([]);
  const [newSlotTime, setNewSlotTime] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const loadWorkspace = useCallback(async () => {
    if (isAuthLoading || user?.role !== 'DOCTOR') {
      setLoading(false);
      return;
    }
    if (inFlightLoadRef.current) {
      return inFlightLoadRef.current;
    }
    if (loadedUserRef.current === user.id) {
      return;
    }

    setLoading(true);
    setErrorMsg('');
    const req = Promise.all([
      getAppointments(),
      getMyAvailability(),
    ])
      .then(([apptsRes, availRes]) => {
        loadedUserRef.current = user.id;
        const rawAppts = apptsRes?.appointments || apptsRes?.items || [];
        setAppointments(rawAppts);
        setWeekly(availRes?.weekly || []);
      })
      .catch((err) => {
        loadedUserRef.current = user.id;
        setErrorMsg(err?.message || 'Unable to load doctor workspace.');
      })
      .finally(() => {
        inFlightLoadRef.current = null;
        setLoading(false);
      });

    inFlightLoadRef.current = req;
    return req;
  }, [isAuthLoading, user?.id, user?.role]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const queueItems = appointments
    .filter((a) => a.status === 'CONFIRMED' || a.status === 'HELD')
    .map(mapAppointmentToQueueItem);

  const completedHistory = appointments
    .filter((a) => a.status === 'COMPLETED')
    .map((a) => ({
      id: a.id || a._id,
      patientUserId: a.patient?.id || null,
      patient: a.patient?.name || a.patientName || 'Patient',
      date: `${a.date} at ${a.start}`,
      outcome: a.notes || 'Consultation completed',
    }));

  const slotsList = flattenWeeklyToSlots(weekly);

  const handleAddSlot = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmed = newSlotTime.trim();
    const match = /^(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})$/.exec(trimmed) || /^(\d{2}:\d{2})$/.exec(trimmed);
    if (!match) {
      setErrorMsg('Enter 24-hour time range (e.g. 09:00-17:00 or 14:00).');
      return;
    }

    const start = match[1];
    const end = match[2] || `${String(Math.min(23, Number(start.slice(0, 2)) + 1)).padStart(2, '0')}:${start.slice(3)}`;
    const targetDay = new Date().getDay();

    const nextWeekly = [...weekly];
    const idx = nextWeekly.findIndex((d) => d.dayOfWeek === targetDay);
    if (idx >= 0) {
      nextWeekly[idx] = {
        ...nextWeekly[idx],
        ranges: [...(nextWeekly[idx].ranges || []), { start, end }],
      };
    } else {
      nextWeekly.push({ dayOfWeek: targetDay, ranges: [{ start, end }] });
    }

    try {
      const res = await updateMyAvailability(nextWeekly);
      setWeekly(res?.weekly || nextWeekly);
      setNewSlotTime('');
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to update availability.');
    }
  };

  const handleRemoveSlot = async (slotItem) => {
    setErrorMsg('');
    const nextWeekly = weekly
      .map((d) =>
        d.dayOfWeek === slotItem.dayOfWeek
          ? {
              ...d,
              ranges: (d.ranges || []).filter(
                (r) => !(r.start === slotItem.start && r.end === slotItem.end),
              ),
            }
          : d,
      )
      .filter((d) => (d.ranges || []).length > 0);

    try {
      const res = await updateMyAvailability(nextWeekly);
      setWeekly(res?.weekly || nextWeekly);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to remove slot.');
    }
  };

  return (
    <div className="doc-dash-page">
      <div className="doc-dash-container">
        {/* Hero */}
        <div className="doc-dash-hero">
          <div>
            <Badge variant="sage" className="doc-dash-badge">
              CLINICIAN WORKSPACE &bull; {(user?.name || 'DOCTOR').toUpperCase()}
            </Badge>
            <h1 className="doc-dash-title text-display">Consultation Command Center</h1>
            <p className="doc-dash-subtitle">
              Manage patient video consultations, adjust slot availability, and review diagnostic longitudinal records.
            </p>
          </div>

          <div className="doc-metrics-row">
            <div className="doc-metric-tile">
              <span className="metric-num">{queueItems.length}</span>
              <span className="metric-lbl">Active Queue</span>
            </div>
            <div className="doc-metric-tile">
              <span className="metric-num">{slotsList.length}</span>
              <span className="metric-lbl">Active Slots</span>
            </div>
            <div className="doc-metric-tile">
              <span className="metric-num">{completedHistory.length}</span>
              <span className="metric-lbl">Total Consults</span>
            </div>
          </div>
        </div>

        {/* Tab Selector */}
        <div className="doc-dash-tabs">
          <button
            type="button"
            className={`doc-tab-btn${activeTab === 'schedule' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('schedule')}
          >
            Today's Patient Queue ({queueItems.length})
          </button>
          <button
            type="button"
            className={`doc-tab-btn${activeTab === 'availability' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('availability')}
          >
            Availability Builder ({slotsList.length} slots)
          </button>
          <button
            type="button"
            className={`doc-tab-btn${activeTab === 'history' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('history')}
          >
            Clinical History ({completedHistory.length})
          </button>
          <Link to="/doctor/messages" className="doc-tab-btn" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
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
          <div className="doc-tab-content">
            <div className="queue-card">Loading workspace...</div>
          </div>
        ) : (
          <>
            {/* Tab 1: Today's Schedule Queue */}
            {activeTab === 'schedule' && (
              <div className="doc-tab-content">
                {queueItems.length === 0 ? (
                  <div className="queue-card">
                    <div className="queue-left">
                      <h3 className="queue-patient-name text-display">No appointments yet</h3>
                      <p className="queue-patient-concern">
                        Patients who book your available slots will appear in your queue.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="queue-list">
                    {queueItems.map((item) => (
                      <div key={item.id} className="queue-card">
                        <div className="queue-left">
                          <div className="queue-status-chip">
                            <span className="queue-dot" />
                            <span>{item.status}</span>
                          </div>
                          <h3 className="queue-patient-name text-display">{item.patient}</h3>
                          <p className="queue-patient-concern">{item.concern}</p>
                          <div className="queue-time-tag">
                            <Clock size={13} />
                            <span>{item.time}</span>
                          </div>
                        </div>

                        <div className="queue-right" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          {item.patientUserId && (
                            <button
                              type="button"
                              className="doc-tab-btn"
                              onClick={async () => {
                                try {
                                  const res = await createOrGetChatThread({ patientUserId: item.patientUserId });
                                  const threadId = res?.thread?.id;
                                  navigate(threadId ? `/doctor/messages?threadId=${threadId}` : '/doctor/messages');
                                } catch (err) {
                                  setErrorMsg(err?.message || 'Unable to open chat.');
                                }
                              }}
                            >
                              <MessageSquare size={15} />
                              <span>Message</span>
                            </button>
                          )}
                          <Link to={`/consult/${item.roomId}`} className="queue-start-btn">
                            <Video size={16} />
                            <span>Start Video Consult</span>
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Availability Builder */}
            {activeTab === 'availability' && (
              <div className="doc-tab-content">
                <div className="builder-card">
                  <div className="builder-header">
                    <div>
                      <h3 className="builder-title">Slot Availability Builder</h3>
                      <p className="builder-sub">
                        Patients can immediately book available slots for online video consultations.
                      </p>
                    </div>

                    <form onSubmit={handleAddSlot} className="add-slot-form">
                      <input
                        type="text"
                        placeholder="e.g. 09:00-17:00"
                        className="add-slot-input"
                        value={newSlotTime}
                        onChange={(e) => setNewSlotTime(e.target.value)}
                      />
                      <button type="submit" className="add-slot-btn">
                        <Plus size={15} />
                        <span>Add Slot</span>
                      </button>
                    </form>
                  </div>

                  {slotsList.length === 0 ? (
                    <p className="builder-sub">No availability ranges configured yet.</p>
                  ) : (
                    <div className="slots-editor-grid">
                      {slotsList.map((slot) => (
                        <div key={slot.key} className="slot-editor-pill">
                          <span className="slot-pill-time">{slot.label}</span>
                          <button
                            type="button"
                            className="slot-delete-btn"
                            onClick={() => handleRemoveSlot(slot)}
                            title="Remove Slot"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tab 3: History */}
            {activeTab === 'history' && (
              <div className="doc-tab-content">
                <div className="history-table-card">
                  <h3 className="history-title">Recent Clinical Consultations</h3>
                  {completedHistory.length === 0 ? (
                    <p className="builder-sub">No completed consultations yet.</p>
                  ) : (
                    <div className="history-rows">
                      {completedHistory.map((row) => (
                        <div key={row.id} className="history-row">
                          <div>
                            <h4 className="history-patient">{row.patient}</h4>
                            <span className="history-date">{row.date}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            <span className="history-outcome">{row.outcome}</span>
                            {row.patientUserId && (
                              <button
                                type="button"
                                className="doc-tab-btn"
                                onClick={async () => {
                                  try {
                                    const res = await createOrGetChatThread({ patientUserId: row.patientUserId });
                                    const threadId = res?.thread?.id;
                                    navigate(threadId ? `/doctor/messages?threadId=${threadId}` : '/doctor/messages');
                                  } catch (err) {
                                    setErrorMsg(err?.message || 'Unable to open chat.');
                                  }
                                }}
                              >
                                <MessageSquare size={14} />
                                <span>Message</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default DoctorDashboard;
