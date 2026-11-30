# MediSync — Database Schema (Member 1)

Database: **MongoDB** with **Mongoose** (`strictQuery: true`).

## Collections

### 1. `users` (`User`)
- `name`: `String` (required, 2–100 chars)
- `email`: `String` (required, unique, lowercase, trimmed)
- `passwordHash`: `String` (required, `select: false`)
- `role`: `String` enum `['PATIENT', 'DOCTOR', 'ADMIN']` (default `'PATIENT'`, indexed)
- `isActive`: `Boolean` (default `true`, indexed)
- `isEmailVerified`: `Boolean` (default `false`)
- `lastLoginAt`: `Date | null`
- `passwordChangedAt`: `Date | null`
- `timestamps`: `createdAt`, `updatedAt`

### 2. `patientprofiles` (`PatientProfile`)
- `userId`: `ObjectId` ref `User` (required, unique, indexed)
- `phone`: `String`
- `dateOfBirth`: `Date | null`
- `gender`: `String` enum `['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']`
- `bloodGroup`: `String` enum `['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'UNKNOWN']`
- `city`: `String`
- `timezone`: `String` (default `'Asia/Kolkata'`)
- `allergies`: `[String]`
- `emergencyContact`: `{ name, relation, phone }`
- `timestamps`: `createdAt`, `updatedAt`

### 3. `doctorprofiles` (`DoctorProfile`)
- `userId`: `ObjectId` ref `User` (required, unique, indexed)
- `specialty`: `String` (required, indexed)
- `city`: `String` (indexed)
- `language`: `[String]` (default `['English']`)
- `fee`: `Number` (min 0, default `500`, indexed)
- `rating`: `Number` (0–5, default `0`)
- `reviewCount`: `Number` (min 0, default `0`)
- `bio`, `yearsExp`, `education`, `hospital`, `avatar`
- `consultType`: `[String]` enum `['Video', 'Audio', 'Chat']`
- `licenseNumber`: `String`
- `verificationStatus`: `String` enum `['PENDING', 'VERIFIED', 'REJECTED']` (default `'PENDING'`, indexed)
- `verifiedBy`: `ObjectId` ref `User`
- `verifiedAt`: `Date | null`
- `verificationNote`: `String`
- `isAvailable`: `Boolean` (default `true`, indexed)
- `timezone`: `String` (default `'Asia/Kolkata'`)
- `consultationDurationMinutes`: `Number` (5–120, default `30`)
- `bufferMinutes`: `Number` (0–60, default `5`)
- **Indexes**:
  - `{ verificationStatus: 1, isAvailable: 1, specialty: 1, city: 1, fee: 1 }`
  - `{ rating: -1, reviewCount: -1 }`
- `timestamps`: `createdAt`, `updatedAt`

### 4. `refreshtokens` (`RefreshToken`)
- `userId`: `ObjectId` ref `User` (required, indexed)
- `tokenHash`: `String` (required, unique — SHA-256 of refresh JWT)
- `expiresAt`: `Date` (required, TTL index `expires: 0`)
- `revokedAt`: `Date | null`
- `revokedReason`: `String | null`
- `replacedByTokenHash`: `String | null`
- `ip`: `String`
- `userAgent`: `String`
- `timestamps`: `createdAt`, `updatedAt`

### 5. `auditlogs` (`AuditLog`)
- `actorId`: `ObjectId` ref `User` (indexed)
- `actorRole`: `String | null`
- `action`: `String` (required, indexed)
- `targetType`: `String`
- `targetId`: `String`
- `metadata`: `Mixed` (non-sensitive operational metadata only)
- `ip`: `String`
- `timestamps`: `createdAt`, `updatedAt` (indexed `{ createdAt: -1 }`)

---

# Scheduling & Appointments (Member 2)

### 6. `availabilities` (`Availability`)
One document per doctor holding the recurring weekly pattern.
- `doctorId`: `ObjectId` ref `DoctorProfile` (required, **unique**)
- `weekly`: `[{ dayOfWeek: 0-6, ranges: [{ startMinutes, endMinutes }] }]`
  - Times are minute offsets from midnight **in the doctor's timezone**.
  - Ranges are validated and normalized (sorted, non-overlapping, `start < end`).
- `updatedBy`: `ObjectId` ref `User`
- `timestamps`: `createdAt`, `updatedAt`
- **Indexes**: `{ doctorId: 1 }` unique

### 7. `scheduleexceptions` (`ScheduleException`)
One document per doctor and calendar date.
- `doctorId`: `ObjectId` ref `DoctorProfile` (required, indexed)
- `date`: `String` `YYYY-MM-DD` (required)
- `fullDayLeave`: `Boolean` (default `false`)
- `customRanges`: `[{ startMinutes, endMinutes }]` — replaces the weekly pattern for that date
- `unavailableRanges`: `[{ startMinutes, endMinutes }]` — subtracts from the effective ranges
- `note`: `String` (max 500)
- `createdBy`: `ObjectId` ref `User`
- `timestamps`: `createdAt`, `updatedAt`
- **Indexes**:
  - `{ doctorId: 1, date: 1 }` **unique**
  - `{ doctorId: 1, date: 1, fullDayLeave: 1 }`

### 8. `appointments` (`Appointment`)
- `doctorId`: `ObjectId` ref `DoctorProfile` (required, indexed)
- `doctorUserId`: `ObjectId` ref `User` (required, indexed — doctor-side queries)
- `patientId`: `ObjectId` ref `User` (required, indexed)
- `date`: `String` `YYYY-MM-DD` (doctor-local calendar date)
- `startMinutes` / `endMinutes`: `Number` (doctor-local wall clock)
- `startAt` / `endAt`: `Date` (absolute UTC instants for overlap checks and reminders)
- `timezone`: `String` (snapshot of the doctor timezone)
- `durationMinutes` / `bufferMinutes`: `Number` (snapshot of the doctor's slot settings)
- `status`: `String` enum `['HELD', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW', 'EXPIRED']` (indexed)
- `expiresAt`: `Date | null` (hold expiry)
- `notes`, `cancelReason`, `cancelledAt`, `cancelledBy`, `confirmedAt`, `completedAt`, `expiredAt`
- `rescheduleHistory`: `[{ fromDate, fromStartMinutes, fromStartAt, fromEndAt, toDate, toStartMinutes, toStartAt, toEndAt, rescheduledAt, rescheduledBy }]`
- `createdBy`: `ObjectId` ref `User`
- `timestamps`: `createdAt`, `updatedAt`
- **Indexes**:
  - `{ patientId: 1, startAt: -1 }`
  - `{ doctorUserId: 1, startAt: -1 }`
  - `{ doctorId: 1, date: 1, startAt: 1 }`
  - `{ doctorId: 1, startAt: 1 }` **unique, partial** where `status ∈ {HELD, CONFIRMED}` — database-level guard against two live appointments starting at the same instant
  - `{ status: 1, expiresAt: 1 }` — supports stale-hold sweeps

### 9. `bookinglocks` (`BookingLock`)
Short-lived per-doctor mutex used to serialize the interval-overlap check and booking insert. MongoDB cannot express “no overlapping intervals” as a unique index, so this lock provides the stronger guarantee without transactions.
- `doctorId`: `ObjectId` ref `DoctorProfile` (required, **unique**)
- `owner`: `String` (UUID of the lock holder)
- `lockedUntil`: `Date` (required)
- **Indexes**:
  - `{ doctorId: 1 }` unique
  - `{ lockedUntil: 1 }` TTL (`expireAfterSeconds: 0`) — abandoned locks expire automatically


---

# Consultations, Medical Records, Prescriptions & Payments (Member 3)

### 10. `consultations` (`Consultation`)
- `appointmentId`: `ObjectId` ref `Appointment` (required, **unique**)
- `doctorId`, `doctorUserId`, `patientId`: `ObjectId` refs
- `roomId`: `String` (required, **unique**)
- `status`: `String` enum `['WAITING', 'ACTIVE', 'ENDED', 'CANCELLED']`
- `waitingRoom`: `{ patientWaiting, doctorReady, admittedAt }`
- `participants`: `[{ userId, role, joinedAt, leftAt }]`
- `startedAt`, `endedAt`, `durationSeconds`
- `clinicalSummary`: `String` (AES-256-GCM encrypted at rest)

### 11. `medicalrecords` (`MedicalRecord`)
- `patientId`, `uploadedBy`, `appointmentId`: `ObjectId` refs
- `recordType`: `String` enum `['LAB_REPORT', 'IMAGING', 'PRESCRIPTION', 'MEDICAL_HISTORY', 'ALLERGY', 'CLINICAL_NOTE', 'OTHER']`
- `title`: `String`
- `description`: `String` (AES-256-GCM encrypted at rest)
- `recordedAt`: `Date`
- `allergies`: `[String]`
- `file`: `{ storageKey, originalName, mimeType, sizeBytes, encrypted }` (stored AES-256-GCM encrypted under `STORAGE_DIR`)
- `isDeleted`, `deletedAt`

### 12. `prescriptions` (`Prescription`)
- `appointmentId`: `ObjectId` ref `Appointment` (required, **unique**)
- `consultationId`, `doctorId`, `doctorUserId`, `patientId`: `ObjectId` refs
- `diagnosis`: `String` (AES-256-GCM encrypted at rest)
- `medications`: `[{ name, dosage, frequency, duration, instructions }]`
- `advice`: `String` (AES-256-GCM encrypted at rest)
- `followUpDate`: `Date | null`
- `verificationCode`: `String` (required, **unique**)
- `signatureHash`: `String` (HMAC-SHA256)
- `issuedAt`: `Date`

### 13. `payments` (`Payment`)
- `appointmentId`, `patientId`, `doctorId`, `doctorUserId`: `ObjectId` refs
- `amount`: `Number` (paise), `currency`: `String` (`'INR'`)
- `razorpayOrderId`: `String` (required, **unique**)
- `razorpayPaymentId`: `String | null` (partial unique when string)
- `razorpaySignature`: `String | null` (`select: false`)
- `status`: `String` enum `['CREATED', 'CAPTURED', 'FAILED', 'REFUNDED']`
- `paidAt`, `refundId`, `refundAmount`, `refundedAt`, `failureReason`

### 14. `notificationlogs` (`NotificationLog`)
- `dedupKey`: `String` (required, **unique**)
- `channel`: `String` enum `['EMAIL', 'SMS']`
- `eventType`: `String`
- `recipientUserId`: `ObjectId` ref `User`
- `status`: `String` enum `['SENT', 'SKIPPED', 'FAILED']`
- `sentAt`: `Date`
