import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, LayoutDashboard, LogIn, LogOut, Phone, UserPlus } from 'lucide-react';
import brand from '../../config/brand';
import { getDashboardPathForRole, useAuth } from '../../context/AuthContext';
import UnreadBadge from '../../features/chat/components/UnreadBadge';
import { useChatThreads } from '../../features/chat/hooks/useChatThreads';
import navLinks from '../../data/navLinks';
import useScrollSpy from '../../hooks/useScrollSpy';
import './Navbar.css';

const LANDING_SECTION_IDS = navLinks
  .filter((link) => link.href.startsWith('#'))
  .map((link) => link.id);

const getInitials = (name) => {
  if (!name) return 'MS';
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
};

const getShortDisplayName = (name) => {
  if (!name) return 'Account';
  const parts = name.trim().split(/\s+/);
  if (parts[0]?.toLowerCase() === 'dr.' && parts[1]) {
    return `${parts[0]} ${parts[1]}`;
  }
  return parts[0];
};

const Navbar = () => {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, logout } = useAuth();
  const { totalUnread } = useChatThreads();

  const isLanding = location.pathname === '/';
  const activeSectionId = useScrollSpy(isLanding ? LANDING_SECTION_IDS : [], 96);
  const dashboardPath = getDashboardPathForRole(user?.role);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Close mobile menu on navigation and scroll to hash sections on landing page
  useEffect(() => {
    setMenuOpen(false);
    if (isLanding && location.hash) {
      const targetId = location.hash.slice(1);
      const timer = setTimeout(() => {
        const el = document.getElementById(targetId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [isLanding, location.pathname, location.hash]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const activeNavId = useMemo(() => {
    if (isLanding) {
      return activeSectionId || 'home';
    }
    if (location.pathname.startsWith('/doctors') || location.pathname.startsWith('/book')) {
      return 'specialists';
    }
    return null;
  }, [isLanding, activeSectionId, location.pathname]);

  const handleNavClick = (link) => {
    setMenuOpen(false);
    if (link.href.startsWith('#')) {
      const sectionId = link.href.slice(1);
      if (isLanding) {
        const el = document.getElementById(sectionId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else {
        navigate(`/${link.href}`);
      }
      return;
    }
    navigate(link.href);
  };

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate('/');
  };

  return (
    <header className={`navbar${scrolled ? ' navbar--scrolled' : ''}`} role="banner">
      <nav className="navbar__inner" aria-label="Main navigation">
        {/* Logo */}
        <Link to="/" className="navbar__logo" aria-label={`${brand.name} home`}>
          <div className="navbar__logo-mark" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 28 28" fill="none">
              <circle cx="14" cy="14" r="13" stroke="currentColor" strokeWidth="1.5" />
              <path d="M14 7v14M7 14h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <circle cx="14" cy="14" r="3" fill="currentColor" />
            </svg>
          </div>
          <div className="navbar__logo-text">
            <span className="navbar__logo-name">{brand.name}</span>
            <span className="navbar__logo-sub">{brand.subtitle}</span>
          </div>
        </Link>

        {/* Center pill nav with shared layout indicator */}
        <div className="navbar__pill" role="list">
          {navLinks.map((link) => {
            const active = activeNavId === link.id;
            return (
              <div key={link.id} role="listitem" className="navbar__pill-slot">
                <button
                  type="button"
                  className={`navbar__pill-item${active ? ' navbar__pill-item--active' : ''}`}
                  onClick={() => handleNavClick(link)}
                  aria-current={active ? 'page' : undefined}
                >
                  {active && (
                    <motion.span
                      layoutId="navbar-active-pill"
                      className="navbar__pill-indicator"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    />
                  )}
                  <span className="navbar__pill-label">{link.label}</span>
                </button>
              </div>
            );
          })}
        </div>

        {/* Right actions */}
        <div className="navbar__actions">
          <a href={`tel:${brand.phone}`} className="navbar__phone" aria-label={`Call ${brand.phone}`}>
            <Phone size={14} aria-hidden="true" />
            <span>{brand.phone}</span>
          </a>

          {isAuthenticated ? (
            <>
              <Link
                to={dashboardPath}
                className={`navbar__user-pill${
                  location.pathname.startsWith('/dashboard') ? ' navbar__user-pill--active' : ''
                }`}
                title={`Open ${user?.role === 'DOCTOR' ? 'Doctor Workspace' : 'Patient Vault'}`}
              >
                <span className="navbar__user-avatar" aria-hidden="true">
                  {getInitials(user?.name)}
                </span>
                <span className="navbar__user-meta">
                  <span className="navbar__user-name">{getShortDisplayName(user?.name)}</span>
                  <span className="navbar__user-role">{user?.role === 'DOCTOR' ? 'Doctor' : 'Patient'}</span>
                </span>
                <UnreadBadge count={totalUnread} />
              </Link>

              <button
                type="button"
                className="navbar__logout-btn"
                onClick={handleLogout}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={14} aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className={`navbar__signin-link${
                  location.pathname === '/login' || location.pathname === '/register'
                    ? ' navbar__signin-link--active'
                    : ''
                }`}
              >
                <LogIn size={14} aria-hidden="true" />
                <span>Sign In</span>
              </Link>

              <Link to="/register" className="navbar__cta">
                <UserPlus size={14} aria-hidden="true" />
                <span>Register</span>
              </Link>
            </>
          )}
        </div>

        {/* Mobile hamburger */}
        <button
          type="button"
          className={`navbar__hamburger${menuOpen ? ' is-open' : ''}`}
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav-drawer"
          aria-label="Toggle menu"
        >
          <span />
          <span />
          <span />
        </button>
      </nav>

      {/* Mobile menu */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            id="mobile-nav-drawer"
            className="navbar__mobile-menu"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="navbar__mobile-links">
              {navLinks.map((link) => {
                const active = activeNavId === link.id;
                return (
                  <button
                    key={link.id}
                    type="button"
                    className={`navbar__mobile-item${active ? ' navbar__mobile-item--active' : ''}`}
                    onClick={() => handleNavClick(link)}
                  >
                    {link.label}
                  </button>
                );
              })}
            </div>

            <div className="navbar__mobile-divider" />

            {isAuthenticated ? (
              <div className="navbar__mobile-auth">
                <Link
                  to={dashboardPath}
                  className="navbar__mobile-cta"
                  onClick={() => setMenuOpen(false)}
                >
                  <LayoutDashboard size={15} aria-hidden="true" />
                  <span>{user?.role === 'DOCTOR' ? 'Doctor Workspace' : 'Patient Dashboard'}</span>
                </Link>
                <button
                  type="button"
                  className="navbar__mobile-secondary"
                  onClick={handleLogout}
                >
                  <LogOut size={15} aria-hidden="true" />
                  <span>Sign Out ({getShortDisplayName(user?.name)})</span>
                </button>
              </div>
            ) : (
              <div className="navbar__mobile-auth">
                <Link
                  to="/doctors"
                  className="navbar__mobile-cta"
                  onClick={() => setMenuOpen(false)}
                >
                  <Calendar size={15} aria-hidden="true" />
                  <span>Book Consultation</span>
                </Link>
                <div className="navbar__mobile-auth-row">
                  <Link
                    to="/login"
                    className="navbar__mobile-secondary"
                    onClick={() => setMenuOpen(false)}
                  >
                    <LogIn size={15} aria-hidden="true" />
                    <span>Sign In</span>
                  </Link>
                  <Link
                    to="/register"
                    className="navbar__mobile-secondary"
                    onClick={() => setMenuOpen(false)}
                  >
                    <UserPlus size={15} aria-hidden="true" />
                    <span>Create Account</span>
                  </Link>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};

export default Navbar;
