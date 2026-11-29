/**
 * api.js — frontend-only service layer.
 * All data comes from local mock datasets; there is no backend.
 */
import mockDoctors from '../data/doctors';
import initialTestimonials from '../data/testimonials';
import mockSlots from '../data/slots';

// In-memory local stores
let localAppointments = [
  {
    id: 'APT-8921',
    doctor: 'Dr. Priya Sharma',
    doctorId: '1',
    specialty: 'Cardiology',
    date: 'Today, 2:30 PM',
    status: 'Ready to Join',
    roomId: 'room-priya-live',
    hospital: 'Kokilaben Dhirubhai Ambani Hospital',
  },
  {
    id: 'APT-7412',
    doctor: 'Dr. Arjun Mehta',
    doctorId: '2',
    specialty: 'Dermatology',
    date: 'Nov 3, 2026 at 11:00 AM',
    status: 'Scheduled',
    roomId: 'room-arjun-nov3',
    hospital: 'Sir Ganga Ram Hospital',
  },
];

let localReviews = [...initialTestimonials];
let localSlots = { ...mockSlots };

/**
 * Get doctors list with optional filters.
 */
export const getDoctors = async (filters = {}) => {
  let result = [...mockDoctors];
  if (filters.specialty && filters.specialty !== 'All') result = result.filter(d => d.specialty === filters.specialty);
  if (filters.city && filters.city !== 'All') result = result.filter(d => d.city === filters.city);
  if (filters.language && filters.language !== 'All') result = result.filter(d => d.language.includes(filters.language));
  if (filters.maxFee) result = result.filter(d => d.fee <= Number(filters.maxFee));
  if (filters.minRating) result = result.filter(d => d.rating >= Number(filters.minRating));
  return result;
};

/**
 * Get single doctor by ID.
 */
export const getDoctor = async (id) => {
  const doc = mockDoctors.find(d => d.id === id);
  if (!doc) throw new Error('Doctor not found');
  return doc;
};

/**
 * Health check.
 */
export const getHealth = async () => ({
  status: 'ok',
  uptime: 0,
  timestamp: new Date().toISOString(),
});

/**
 * Get list of patient appointments.
 */
export const getAppointments = async () => {
  return [...localAppointments];
};

/**
 * Create a new appointment.
 */
export const createAppointment = async (appointmentData) => {
  const newApt = {
    id: `APT-${Math.floor(1000 + Math.random() * 9000)}`,
    roomId: `room-${Math.random().toString(36).substring(2, 9)}`,
    status: 'Scheduled',
    date: 'Today, 2:30 PM',
    ...appointmentData,
  };
  localAppointments = [newApt, ...localAppointments];
  return newApt;
};

/**
 * Get patient reviews.
 */
export const getReviews = async () => {
  return [...localReviews];
};

/**
 * Submit a patient review.
 */
export const submitReview = async (reviewData) => {
  const newRev = {
    id: Date.now(),
    date: new Date().toISOString().split('T')[0],
    location: 'Verified Patient',
    ...reviewData,
  };
  localReviews = [newRev, ...localReviews];
  return newRev;
};

/**
 * Get slots for a doctor.
 */
export const getDoctorSlots = async (doctorId, date) => {
  const docSlots = localSlots[doctorId] || localSlots['1'] || {};
  if (date) return docSlots[date] || [];
  return docSlots;
};

/**
 * Book/remove a doctor's slot.
 */
export const bookDoctorSlot = async (doctorId, { date, slot }) => {
  if (localSlots[doctorId] && localSlots[doctorId][date]) {
    localSlots[doctorId][date] = localSlots[doctorId][date].filter(s => s !== slot);
  }
  return { success: true, doctorId, date, bookedSlot: slot };
};
