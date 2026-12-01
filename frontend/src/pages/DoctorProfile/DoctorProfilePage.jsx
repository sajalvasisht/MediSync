import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { Calendar, Clock, Video, ShieldCheck, MapPin, Globe, Award, CheckCircle2, ArrowLeft } from 'lucide-react';
import { getDoctor, getDoctorSlots } from '../../services/endpoints';
import Badge from '../../components/common/Badge';
import Rating from '../../components/common/Rating';
import './DoctorProfilePage.css';

const getUpcomingDates = (days = 7) => {
  const result = [];
  const base = new Date();
  for (let i = 0; i < days; i += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    result.push(`${yyyy}-${mm}-${dd}`);
  }
  return result;
};

const DoctorProfilePage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const availableDates = useMemo(() => getUpcomingDates(7), []);

  const [doctor, setDoctor] = useState(null);
  const [loadingDoctor, setLoadingDoctor] = useState(true);
  const [doctorError, setDoctorError] = useState('');

  const [selectedDate, setSelectedDate] = useState(availableDates[0]);
  const [slots, setSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedTime, setSelectedTime] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadingDoctor(true);
    setDoctorError('');
    getDoctor(id)
      .then((doc) => {
        if (active) setDoctor(doc);
      })
      .catch((err) => {
        if (active) setDoctorError(err?.message || 'Doctor not found.');
      })
      .finally(() => {
        if (active) setLoadingDoctor(false);
      });
    return () => { active = false; };
  }, [id]);

  useEffect(() => {
    if (!id || !selectedDate) return undefined;
    let active = true;
    setLoadingSlots(true);
    setSelectedTime('');
    getDoctorSlots(id, { date: selectedDate })
      .then((data) => {
        if (!active) return;
        const rawSlots = data?.days?.[0]?.slots || data?.slots || [];
        const available = rawSlots.filter((s) => s.available !== false);
        setSlots(available);
        setSelectedTime(available[0]?.start || '');
      })
      .catch(() => {
        if (active) setSlots([]);
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });
    return () => { active = false; };
  }, [id, selectedDate]);

  const handleDateChange = (date) => {
    setSelectedDate(date);
  };

  const handleProceedBooking = () => {
    if (!selectedTime || !doctor) return;
    navigate(`/book/${doctor.id}?date=${selectedDate}&time=${encodeURIComponent(selectedTime)}`);
  };

  if (loadingDoctor) {
    return (
      <div className="doc-profile-page">
        <div className="doc-profile-container">
          <div className="profile-section-card">Loading specialist profile...</div>
        </div>
      </div>
    );
  }

  if (doctorError || !doctor) {
    return (
      <div className="doc-profile-page">
        <div className="doc-profile-container">
          <Link to="/doctors" className="doc-back-link">
            <ArrowLeft size={15} />
            <span>Back to Specialists</span>
          </Link>
          <div className="profile-section-card">
            <h2 className="section-card-title">Specialist Unavailable</h2>
            <p className="section-card-text">{doctorError || 'Doctor not found.'}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="doc-profile-page">
      <div className="doc-profile-container">
        {/* Back navigation */}
        <Link to="/doctors" className="doc-back-link">
          <ArrowLeft size={15} />
          <span>Back to Specialists</span>
        </Link>

        <div className="doc-profile-grid">
          {/* Left Column: Doctor Bio & Credentials */}
          <div className="doc-profile-main">
            <div className="doc-profile-hero-card">
              <div className="profile-hero-top">
                <div className="profile-avatar">
                  {doctor.avatar && !imgFailed ? (
                    <img
                      src={doctor.avatar}
                      alt={doctor.name}
                      className="profile-avatar-img"
                      onError={() => setImgFailed(true)}
                    />
                  ) : (
                    <span>{doctor.name.split(' ').map(n => n[0]).join('').slice(0, 2)}</span>
                  )}
                </div>
                <div className="profile-hero-meta">
                  <Badge variant="sage" className="profile-spec-badge">
                    {doctor.specialty}
                  </Badge>
                  <h1 className="profile-name text-display">{doctor.name}</h1>
                  <p className="profile-hosp">{doctor.hospital}</p>
                  <div className="profile-rating-row">
                    <Rating value={doctor.rating} size="md" showValue />
                    <span className="profile-reviews-count">({doctor.reviewCount} verified consults)</span>
                  </div>
                </div>
              </div>

              <div className="profile-quick-stats">
                <div className="quick-stat">
                  <Award size={18} className="stat-icon" />
                  <div>
                    <span className="stat-val">{doctor.yearsExp}+ Years</span>
                    <span className="stat-label">Experience</span>
                  </div>
                </div>
                <div className="quick-stat">
                  <MapPin size={18} className="stat-icon" />
                  <div>
                    <span className="stat-val">{doctor.city}</span>
                    <span className="stat-label">Practice Node</span>
                  </div>
                </div>
                <div className="quick-stat">
                  <Globe size={18} className="stat-icon" />
                  <div>
                    <span className="stat-val">{doctor.language.join(', ')}</span>
                    <span className="stat-label">Languages</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Detailed sections */}
            <div className="profile-section-card">
              <h2 className="section-card-title">Clinical Biography</h2>
              <p className="section-card-text">{doctor.bio}</p>

              <h2 className="section-card-title" style={{ marginTop: '1.5rem' }}>Medical Education &amp; Fellowship</h2>
              <p className="section-card-text">{doctor.education}</p>

              <div className="consult-guarantee">
                <ShieldCheck size={20} className="guarantee-icon" />
                <div>
                  <h3 className="guarantee-title">Encrypted Telemedicine Guarantee</h3>
                  <p className="guarantee-desc">
                    All audio/video consultation streams are end-to-end encrypted. Electronic prescriptions are signed and valid at all registered pharmacies nationwide.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Slot Picker Card */}
          <aside className="doc-slot-sidebar">
            <div className="slot-picker-card">
              <div className="slot-picker-header">
                <h2 className="slot-picker-title">Book Video Consultation</h2>
                <div className="slot-fee-pill">
                  <span>Fee:</span>
                  <strong>₹{doctor.fee}</strong>
                </div>
              </div>

              {/* Step 1: Select Date */}
              <div className="picker-step">
                <label className="picker-label">
                  <Calendar size={14} />
                  <span>1. Select Date</span>
                </label>
                <div className="date-chips-row">
                  {availableDates.map((date) => {
                    const isSelected = date === selectedDate;
                    const dateObj = new Date(date);
                    const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
                    const dayNum = dateObj.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });

                    return (
                      <button
                        key={date}
                        type="button"
                        className={`date-chip${isSelected ? ' date-chip--active' : ''}`}
                        onClick={() => handleDateChange(date)}
                      >
                        <span className="date-chip-day">{dayName}</span>
                        <span className="date-chip-num">{dayNum}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Select Time Slot */}
              <div className="picker-step">
                <label className="picker-label">
                  <Clock size={14} />
                  <span>2. Select Consultation Time</span>
                </label>
                <div className="time-slots-grid">
                  {loadingSlots ? (
                    <span className="section-card-text">Loading slots...</span>
                  ) : slots.length === 0 ? (
                    <span className="section-card-text">No slots available for this date.</span>
                  ) : (
                    slots.map((slot) => {
                      const isSelected = slot.start === selectedTime;
                      return (
                        <button
                          key={slot.start}
                          type="button"
                          className={`time-slot-tile${isSelected ? ' time-slot-tile--active' : ''}`}
                          onClick={() => setSelectedTime(slot.start)}
                        >
                          {slot.start}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Selected summary */}
              {selectedTime && (
                <div className="slot-selection-summary">
                  <CheckCircle2 size={16} className="summary-check" />
                  <span>
                    Selected: <strong>{selectedDate}</strong> at <strong>{selectedTime}</strong>
                  </span>
                </div>
              )}

              {/* Proceed CTA */}
              <button
                type="button"
                className="proceed-book-btn"
                disabled={!selectedTime}
                onClick={handleProceedBooking}
              >
                <Video size={16} />
                <span>Confirm Slot &amp; Proceed</span>
              </button>

              <span className="slot-instant-note">
                ⚡ Instant confirmation &bull; Free cancellation up to 2 hrs before
              </span>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

export default DoctorProfilePage;
