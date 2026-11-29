import { randomUUID } from 'crypto';
import { ApiError } from '../../utils/ApiError.js';
import BookingLock from './bookingLock.model.js';

const LOCK_TTL_MS = 10 * 1000;
const WAIT_TIMEOUT_MS = 3000;
const RETRY_DELAY_MS = 25;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tryAcquire = async (doctorId, owner) => {
  const now = new Date();
  const lock = await BookingLock.findOneAndUpdate(
    {
      doctorId,
      $or: [{ lockedUntil: { $lte: now } }, { lockedUntil: null }],
    },
    {
      $set: {
        owner,
        lockedUntil: new Date(now.getTime() + LOCK_TTL_MS),
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  return Boolean(lock && lock.owner === owner);
};

/**
 * Serialize booking-critical work for a single doctor.
 *
 * The lock is acquired with an atomic findOneAndUpdate on a unique key, so
 * concurrent requests (even from multiple Node processes) cannot both pass the
 * overlap check. Stale locks expire after LOCK_TTL_MS and are cleaned by TTL.
 */
export const withDoctorBookingLock = async (doctorId, work) => {
  const owner = randomUUID();
  const startedAt = Date.now();
  let acquired = false;

  while (!acquired && Date.now() - startedAt < WAIT_TIMEOUT_MS) {
    try {
      acquired = await tryAcquire(doctorId, owner);
    } catch (err) {
      if (err.code !== 11000) {
        throw err;
      }
    }

    if (!acquired) {
      await sleep(RETRY_DELAY_MS);
    }
  }

  if (!acquired) {
    throw new ApiError(
      409,
      'Another booking for this doctor is in progress. Please try again.',
      'BOOKING_IN_PROGRESS',
    );
  }

  try {
    return await work();
  } finally {
    await BookingLock.deleteOne({ doctorId, owner }).catch(() => {});
  }
};
