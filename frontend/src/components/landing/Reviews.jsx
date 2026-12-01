import React, { useState } from 'react';
import { Star, MessageSquarePlus } from 'lucide-react';
import './Reviews.css';

const Reviews = () => {
  const [formData, setFormData] = useState({
    name: '',
    specialty: '',
    rating: 5,
    text: '',
  });
  const [notice, setNotice] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    setNotice('Patient reviews endpoint is coming soon.');
  };

  return (
    <div className="reviews-wrapper">
      {/* LEFT: Submit Review Form */}
      <div className="review-form-card">
        <div className="review-form-header">
          <div className="review-form-title-row">
            <MessageSquarePlus size={16} className="review-form-icon" />
            <h3 className="review-form-title">Submit Patient Review</h3>
          </div>
          <p className="review-form-subtitle">
            Share your clinical or consultation experience to help potential patients understand our telemedicine approach.
          </p>
        </div>

        <form className="review-form" onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Consultation Rating</label>
            <div className="star-picker" role="radiogroup" aria-label="Select rating">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  className={`star-picker-btn${star <= formData.rating ? ' is-active' : ''}`}
                  onClick={() => setFormData({ ...formData, rating: star })}
                  aria-label={`${star} star`}
                >
                  <Star size={18} fill={star <= formData.rating ? '#df9e38' : 'none'} />
                </button>
              ))}
              <span className="star-picker-count">{formData.rating} of 5 Stars</span>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label" htmlFor="review-name">Your Full Name</label>
              <input
                id="review-name"
                type="text"
                placeholder="Your name"
                className="form-input"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="review-specialty">Consultation Specialty</label>
              <input
                id="review-specialty"
                type="text"
                placeholder="e.g. Cardiology Consult"
                className="form-input"
                value={formData.specialty}
                onChange={(e) => setFormData({ ...formData, specialty: e.target.value })}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="review-text">Your Clinical Feedback</label>
            <textarea
              id="review-text"
              rows={3}
              placeholder="Describe your care experience, doctor communication, and results..."
              className="form-textarea"
              value={formData.text}
              onChange={(e) => setFormData({ ...formData, text: e.target.value })}
            />
          </div>

          {notice && <p className="review-form-subtitle">{notice}</p>}

          <button type="submit" className="review-submit-btn">
            Publish Patient Feedback
          </button>
        </form>
      </div>

      {/* RIGHT: Active Patient Testimonials */}
      <div className="testimonials-card">
        <h3 className="testimonials-title">Active Patient Testimonials</h3>
        <div className="testimonials-list">
          <div className="testimonial-row">
            <p className="testimonial-quote">
              No verified patient reviews yet. Reviews will appear here once review submissions are enabled.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Reviews;
