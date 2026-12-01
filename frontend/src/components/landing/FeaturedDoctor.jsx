import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, Clock, Calendar, Star, ShieldCheck, ArrowRight } from 'lucide-react';
import Badge from '../common/Badge';
import { getDoctors } from '../../services/endpoints';
import './FeaturedDoctor.css';

const FeaturedDoctor = () => {
  const [featured, setFeatured] = useState(null);
  const [totalDoctors, setTotalDoctors] = useState(0);
  const [loading, setLoading] = useState(true);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    let active = true;
    getDoctors({ limit: 1, sort: 'rating_desc' })
      .then((data) => {
        if (!active) return;
        const list = data?.doctors || [];
        setFeatured(list[0] || null);
        setTotalDoctors(data?.pagination?.total || list.length);
      })
      .catch(() => {
        if (active) setFeatured(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading || !featured) {
    return null;
  }

  const initials = (featured.name || 'DR')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <section className="featured-doc-section" id="doctors" aria-label="Featured Chief Specialist">
      <div className="featured-doc-container">
        <div className="featured-doc-card">
          {/* Left: Doctor Profile and Credentials */}
          <div className="featured-doc-left">
            <Badge variant="sage" className="featured-doc-badge">
              ✦ FEATURED SPECIALIST &bull; {(featured.specialty || 'MEDICINE').toUpperCase()}
            </Badge>

            <h2 className="featured-doc-name text-display">
              {featured.name}
            </h2>

            <p className="featured-doc-lead">
              {featured.bio || `${featured.specialty} specialist available for secure online video consultations.`}
            </p>

            <div className="featured-doc-grid">
              <div className="featured-doc-metric">
                <Award size={18} className="featured-doc-icon" />
                <div>
                  <span className="featured-metric-val">{featured.yearsExp || 0}+ Years</span>
                  <span className="featured-metric-label">Clinical Mastery</span>
                </div>
              </div>
              <div className="featured-doc-metric">
                <Star size={18} className="featured-doc-icon featured-doc-icon--star" />
                <div>
                  <span className="featured-metric-val">{featured.rating || 0} ★★★★★</span>
                  <span className="featured-metric-label">{featured.reviewCount || 0} Verified Consults</span>
                </div>
              </div>
              <div className="featured-doc-metric">
                <ShieldCheck size={18} className="featured-doc-icon" />
                <div>
                  <span className="featured-metric-val">{featured.education || 'Verified MD'}</span>
                  <span className="featured-metric-label">Academic Pedigree</span>
                </div>
              </div>
              <div className="featured-doc-metric">
                <Clock size={18} className="featured-doc-icon" />
                <div>
                  <span className="featured-metric-val">{featured.isAvailable ? 'Available' : 'By Appt'}</span>
                  <span className="featured-metric-label">Instant Video Consult</span>
                </div>
              </div>
            </div>

            <div className="featured-doc-actions">
              <Link to={`/doctors/${featured.id}`} className="featured-doc-cta">
                <Calendar size={15} />
                <span>Book Consult with {featured.name}</span>
              </Link>
              <Link to="/doctors" className="featured-doc-link">
                <span>View All Specialists ({totalDoctors})</span>
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>

          {/* Right: Doctor Visual Glass Frame */}
          <div className="featured-doc-right">
            <div className="featured-doc-portrait">
              <div className="featured-doc-portrait-art">
                {featured.avatar && !imgError ? (
                  <img
                    src={featured.avatar}
                    alt={featured.name}
                    className="featured-doc-img"
                    onError={() => setImgError(true)}
                  />
                ) : (
                  <div className="featured-doc-initials">{initials}</div>
                )}
              </div>

              <div className="featured-doc-float-tag">
                <span className="featured-tag-dot" />
                <span>ACCEPTING NEW PATIENTS</span>
              </div>

              <div className="featured-doc-plate">
                <span className="featured-plate-title">{featured.hospital || 'MediSync Clinic'}</span>
                <span className="featured-plate-sub">{featured.city || 'Online'} &bull; Consult Fee: ₹{featured.fee}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default FeaturedDoctor;
