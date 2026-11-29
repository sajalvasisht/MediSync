import mongoose from 'mongoose';

/**
 * Short-lived per-doctor mutex used to serialize booking and rescheduling.
 *
 * MongoDB can enforce uniqueness for identical start instants with an index, but
 * it cannot express "no overlapping intervals" as a constraint. Taking this lock
 * around the overlap check plus insert gives us that guarantee on standalone
 * MongoDB, without requiring replica-set transactions.
 *
 * A stale lock (crashed process) expires automatically via lockedUntil and the
 * TTL index, so a failed request cannot block a doctor permanently.
 */
const bookingLockSchema = new mongoose.Schema(
  {
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DoctorProfile',
      required: true,
      unique: true,
      index: true,
    },
    owner: {
      type: String,
      required: true,
    },
    lockedUntil: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true },
);

// Expire abandoned locks automatically. Kept as a separate index so it can be
// removed in MongoDB deployments that disable TTL indexes.
bookingLockSchema.index({ lockedUntil: 1 }, { expireAfterSeconds: 0, name: 'lock_ttl' });

const BookingLock = mongoose.model('BookingLock', bookingLockSchema);

export default BookingLock;
