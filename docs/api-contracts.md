# MediSync — API Contracts (Member 1)

Base path: `/api`

## Standard Response Envelopes

### Success
```json
{
  "success": true,
  "message": "Operation successful",
  "data": {}
}
```

### Error
```json
{
  "success": false,
  "message": "Error description",
  "code": "ERROR_CODE"
}
```

---

## Health

### `GET /api/health`
- **Auth**: Public
- **Response `200`**: `{ status, environment, timestamp }`

---

## Authentication (`/api/auth`)

### `POST /api/auth/register`
- **Auth**: Public (rate-limited)
- **Body**:
  - `name` (string, 2-100)
  - `email` (string, valid email)
  - `password` (string, min 8 chars, at least 1 letter & 1 digit)
  - `role` (`"PATIENT"` | `"DOCTOR"`, default `"PATIENT"`)
  - `patientProfile` (optional object when `PATIENT`: `phone`, `dateOfBirth`, `gender`, `bloodGroup`, `city`, `timezone`)
  - `doctorProfile` (required `specialty` when `DOCTOR`: `specialty`, `city`, `language`, `fee`, `bio`, `yearsExp`, `education`, `hospital`, `licenseNumber`, `consultType`)
- **Response `201`**: `{ user, profile, tokens: { accessToken, refreshToken, tokenType, expiresIn } }`
- **Errors**: `400 VALIDATION_ERROR`, `409 EMAIL_EXISTS`

### `POST /api/auth/login`
- **Auth**: Public (rate-limited)
- **Body**: `{ email, password }`
- **Response `200`**: `{ user, profile, tokens }`
- **Errors**: `401 INVALID_CREDENTIALS`, `403 ACCOUNT_INACTIVE`

### `POST /api/auth/refresh`
- **Auth**: Public (rate-limited)
- **Body**: `{ refreshToken }`
- **Response `200`**: `{ user, tokens }` (rotates refresh token)
- **Errors**: `401 INVALID_REFRESH_TOKEN`, `401 REFRESH_TOKEN_EXPIRED`, `401 TOKEN_REUSE_DETECTED`

### `POST /api/auth/logout`
- **Auth**: Optional Bearer token
- **Body**: `{ refreshToken? }`
- **Response `200`**: `{ revoked: boolean }`

### `POST /api/auth/logout-all`
- **Auth**: Required (`Bearer`)
- **Response `200`**: `{ revokedCount }`

### `GET /api/auth/me`
- **Auth**: Required (`Bearer`)
- **Response `200`**: `{ user, profile }`

### `PATCH /api/auth/change-password`
- **Auth**: Required (`Bearer`)
- **Body**: `{ currentPassword, newPassword }`
- **Response `200`**: `{}` (revokes all active refresh tokens and invalidates prior access tokens)

---

## Users & Profiles (`/api/users`)

All endpoints require `Authorization: Bearer <accessToken>`.

### `GET /api/users/me/profile`
- **Roles**: Any authenticated user
- **Response `200`**: `{ user, profile }`

### `PATCH /api/users/me/profile`
- **Roles**: Any authenticated user
- **Body**: Allowed fields for `name` plus role-specific `PatientProfile` or `DoctorProfile` fields (cannot modify `verificationStatus`, `rating`, `reviewCount`, or `role`).
- **Response `200`**: `{ user, profile }`

### `GET /api/users`
- **Roles**: `ADMIN`
- **Query**: `role`, `isActive` (`true`|`false`), `search`, `page`, `limit`
- **Response `200`**: `{ users, pagination: { total, page, limit, totalPages } }`

### `GET /api/users/:id`
- **Roles**: Resource owner (`req.user.id === id`) or `ADMIN`
- **Response `200`**: `{ user, profile }`

### `PATCH /api/users/:id/status`
- **Roles**: `ADMIN`
- **Body**: `{ isActive: boolean }`
- **Response `200`**: `{ user }` (deactivating revokes active refresh tokens)

### `PATCH /api/users/doctors/:doctorProfileId/verify`
- **Roles**: `ADMIN`
- **Body**: `{ verificationStatus: "VERIFIED" | "REJECTED" | "PENDING", verificationNote? }`
- **Response `200`**: `{ doctorProfile }`

---

## Doctor Discovery (`/api/doctors`)

### `GET /api/doctors`
- **Auth**: Public
- **Behavior**: Returns only active doctors with `verificationStatus === "VERIFIED"`.
- **Query**:
  - `specialty`, `city`, `language`, `consultType` (`Video` | `Audio` | `Chat`)
  - `maxFee` (number), `minRating` (0-5), `available` (`true`|`false`)
  - `search` (matches doctor name, specialty, hospital, or city)
  - `sort` (`rating_desc` | `fee_asc` | `fee_desc` | `exp_desc`)
  - `page` (default `1`), `limit` (default `12`, max `50`)
- **Response `200`**: `{ doctors, pagination: { total, page, limit, totalPages } }`

### `GET /api/doctors/:id`
- **Auth**: Public for verified doctors; `ADMIN` or owning doctor may also view unverified profiles.
- **Response `200`**: `{ doctor }`

---

## Doctor Availability & Slots (Member 2)

Scheduling is expressed in the doctor's `DoctorProfile.timezone`. Request times use
24-hour `HH:mm`; dates use `YYYY-MM-DD`. All generated slots are future-only.

### `GET /api/doctors/me/availability`
- **Roles**: `DOCTOR`
- **Response `200`**: `{ doctorId, timezone, consultationDurationMinutes, bufferMinutes, weekly: [{ dayOfWeek, ranges: [{ start, end }] }], updatedAt }`

### `PUT /api/doctors/me/availability`
- **Roles**: `DOCTOR`
- **Body**: `{ weekly: [{ dayOfWeek: 0-6, ranges: [{ start, end }] }] }`
- **Rules**: one entry per weekday, ranges sorted and non-overlapping, `start < end`.
- **Response `200`**: same shape as above.
- **Errors**: `400 VALIDATION_ERROR`, `400 INVALID_TIME_RANGE`, `400 OVERLAPPING_TIME_RANGES`, `400 INVALID_TIMEZONE`, `409 SCHEDULE_CONFLICT` (a confirmed future appointment would fall outside the new pattern; `details` lists the appointments).

### `GET /api/doctors/:id/availability`
- **Auth**: Public for `VERIFIED` doctors; owner or `ADMIN` may view unverified profiles.
- **Response `200`**: availability shape above.
- **Errors**: `404 DOCTOR_NOT_FOUND`

### `GET /api/doctors/:id/slots`
- **Auth**: Public for `VERIFIED` doctors.
- **Query** (one of):
  - `date=YYYY-MM-DD`
  - `from=YYYY-MM-DD&to=YYYY-MM-DD`
  - `from=YYYY-MM-DD&days=1..31` (defaults to today + 13 days)
- **Response `200`**: `{ doctorId, timezone, consultationDurationMinutes, bufferMinutes, from, to, totalSlots, days: [{ date, slots: [{ start, end, startMinutes, endMinutes, startAt, endAt }] }] }`
- **Behavior**: slots are generated from effective availability (weekly + exception), spaced by `consultationDurationMinutes + bufferMinutes`, skip past times, DST gaps, confirmed appointments and active holds.
- **Errors**: `400 VALIDATION_ERROR`, `400 DATE_RANGE_TOO_LARGE` (>31 days), `404 DOCTOR_NOT_FOUND`

### `GET /api/doctors/me/exceptions`
- **Roles**: `DOCTOR`
- **Query**: `from` (default today), `to` (optional)
- **Response `200`**: `{ exceptions: [{ id, doctorId, date, fullDayLeave, customRanges, unavailableRanges, note, createdAt, updatedAt }] }`

### `POST /api/doctors/me/exceptions`
- **Roles**: `DOCTOR`
- **Body**: `{ date, fullDayLeave?, customRanges?, unavailableRanges?, note? }`
- **Rules**: full-day leave cannot include ranges; otherwise at least one of `customRanges` / `unavailableRanges` is required. At most one exception per doctor and date.
- **Response `201`**: `{ exception }`
- **Errors**: `409 EXCEPTION_EXISTS`, `409 SCHEDULE_CONFLICT`, `400 INVALID_EXCEPTION`

### `PATCH /api/doctors/me/exceptions/:exceptionId`
- **Roles**: `DOCTOR` (own schedule only)
- **Response `200`**: `{ exception }`

### `DELETE /api/doctors/me/exceptions/:exceptionId`
- **Roles**: `DOCTOR` (own schedule only)
- **Response `200`**: `{ id, deleted: true }`

---

## Appointments (`/api/appointments`)

All routes require `Authorization: Bearer <accessToken>`.

Lifecycle: `HELD → CONFIRMED → COMPLETED | NO_SHOW`, with `CANCELLED` from `HELD`/`CONFIRMED` and `EXPIRED` from an abandoned `HELD`. Terminal states cannot transition again.

### `POST /api/appointments`
- **Roles**: `PATIENT`
- **Body**: `{ doctorId, date, start: "HH:mm", notes? }`
- **Behavior**: validates the doctor is verified/active/accepting appointments and that the exact slot is currently free, then creates a `HELD` appointment with `expiresAt = now + BOOKING_HOLD_MINUTES` (default 10).
- **Response `201`**: `{ appointment }`
- **Errors**: `409 DOCTOR_NOT_BOOKABLE`, `409 DOCTOR_UNAVAILABLE`, `409 SLOT_UNAVAILABLE`, `409 BOOKING_IN_PROGRESS`

### `POST /api/appointments/:id/confirm`
- **Roles**: Patient owner, treating doctor, or `ADMIN`
- **Response `200`**: `{ appointment }` with `status: "CONFIRMED"` and `expiresAt: null`
- **Errors**: `409 HOLD_EXPIRED`, `409 INVALID_STATUS_TRANSITION`, `409 APPOINTMENT_STATE_CHANGED`, `403 FORBIDDEN`

### `GET /api/appointments`
- **Roles**: `PATIENT` (own), `DOCTOR` (own patients), `ADMIN` (all)
- **Query**: `status`, `from`, `to`, `doctorId` / `patientId` (admin), `page` (default 1), `limit` (default 20, max 50)
- **Response `200`**: `{ appointments, pagination: { total, page, limit, totalPages } }`
- **Behavior**: expires stale holds before querying; sorted by `startAt` descending.

### `GET /api/appointments/:id`
- **Roles**: Patient owner, treating doctor, or `ADMIN`
- **Response `200`**: `{ appointment }`
- **Errors**: `403 FORBIDDEN`, `404 APPOINTMENT_NOT_FOUND`

### `POST /api/appointments/:id/cancel`
- **Roles**: Patient owner, treating doctor, or `ADMIN`
- **Body**: `{ reason? }`
- **Response `200`**: `{ appointment }` (idempotent for an already `CANCELLED` appointment)
- **Errors**: `409 INVALID_STATUS_TRANSITION` from terminal states.

### `PATCH /api/appointments/:id/reschedule`
- **Roles**: Patient owner, treating doctor, or `ADMIN`
- **Body**: `{ date, start }`
- **Behavior**: revalidates the target against availability and other bookings, keeps the appointment's existing status, and appends an entry to `rescheduleHistory`.
- **Response `200`**: `{ appointment }`
- **Errors**: `400 NO_SCHEDULE_CHANGE`, `409 SLOT_UNAVAILABLE`, `409 INVALID_STATUS_TRANSITION`, `409 HOLD_EXPIRED`

### `PATCH /api/appointments/:id/status`
- **Roles**: Treating doctor or `ADMIN`
- **Body**: `{ status: "COMPLETED" | "NO_SHOW" }`
- **Rules**: only after `startAt`.
- **Response `200`**: `{ appointment }`
- **Errors**: `409 APPOINTMENT_NOT_STARTED`, `409 INVALID_STATUS_TRANSITION`, `403 FORBIDDEN`


---

## Consultations & WebRTC Signalling (Member 3)

All `/api/consults` routes require `Authorization: Bearer <accessToken>` and verify the caller is the patient, treating doctor, or `ADMIN` for the appointment.

### `POST /api/consults/:id/token`
- **Params**: `id` = `appointmentId`
- **Rules**: Appointment must be `CONFIRMED` and consultation must not be `ENDED`.
- **Response `200`**: `{ consultation, roomToken, iceServers }`

### `POST /api/consults/:id/join`
- **Params**: `id` = `appointmentId`
- **Behavior**: Updates waiting room (`patientWaiting` / `doctorReady`) and transitions `WAITING → ACTIVE` when the doctor joins.
- **Response `200`**: `{ consultation, roomId, iceServers }`

### `POST /api/consults/:id/end`
- **Roles**: Treating `DOCTOR` or `ADMIN`
- **Body**: `{ clinicalSummary? }` (encrypted at rest)
- **Response `200`**: `{ consultation }`

### `GET /api/consults/:id`
- **Response `200`**: `{ consultation }`

### Socket.io Signalling Events (`server/src/sockets/index.js`)
Socket connections authenticate via `handshake.auth.token` (or `Authorization: Bearer <token>`).
- **Client → Server**:
  - `consult:join` (`{ appointmentId, roomToken? }`)
  - `consult:leave` (`{ appointmentId, roomId? }`)
  - `webrtc:offer` (`{ roomId, offer }`)
  - `webrtc:answer` (`{ roomId, answer }`)
  - `webrtc:ice-candidate` (`{ roomId, candidate }`)
- **Server → Room**:
  - `consult:joined`
  - `consult:participant-left`
  - `webrtc:offer` / `webrtc:answer` / `webrtc:ice-candidate`

---

## Medical Records (`/api/records`)

### `GET /api/records/me`
- **Roles**: `PATIENT`
- **Query**: `recordType?`, `from?`, `to?`, `page`, `limit`
- **Response `200`**: `{ records, allergies, bloodGroup, pagination }`

### `GET /api/records/patient/:patientId`
- **Roles**: `DOCTOR` (only if the doctor has a `CONFIRMED` or `COMPLETED` appointment with `patientId`) or `ADMIN`
- **Response `200`**: `{ records, allergies, bloodGroup, pagination }`

### `POST /api/records/upload`
- **Content-Type**: `multipart/form-data` (optional `file` field: PDF, JPEG, PNG, WEBP, max 5MB, magic-byte verified)
- **Body**: `{ recordType, title, description?, recordedAt?, appointmentId?, patientId?, allergies? }`
- **Response `201`**: `{ record }` (with short-lived signed `file.downloadUrl`)

### `GET /api/records/:id`
- **Roles**: Patient owner, treating `DOCTOR`, or `ADMIN`
- **Response `200`**: `{ record }`

### `GET /api/records/:id/download`
- **Auth**: Either `Authorization: Bearer <token>` (with ownership check) or short-lived signed `?token=...`
- **Response `200`**: Decrypted binary stream with `Cache-Control: no-store`

### `DELETE /api/records/:id`
- **Roles**: Patient owner or `ADMIN`
- **Response `200`**: `{ id, deleted: true }`

---

## Prescriptions (`/api/prescriptions`)

### `POST /api/prescriptions`
- **Roles**: Treating `DOCTOR` (appointment must be `CONFIRMED` or `COMPLETED`)
- **Body**: `{ appointmentId, diagnosis, medications: [{ name, dosage, frequency, duration, instructions? }], advice?, followUpDate? }`
- **Response `201`**: `{ prescription }` (encrypts `diagnosis` and `advice` at rest, generates `verificationCode`)

### `GET /api/prescriptions/me`
- **Roles**: `PATIENT`, `DOCTOR`, `ADMIN`
- **Response `200`**: `{ prescriptions, pagination }`

### `GET /api/prescriptions/:id`
- **Roles**: Patient owner, issuing `DOCTOR`, or `ADMIN`
- **Response `200`**: `{ prescription }`

### `GET /api/prescriptions/:id/pdf`
- **Roles**: Patient owner, issuing `DOCTOR`, or `ADMIN`
- **Response `200`**: `application/pdf` generated via PDFKit (`Cache-Control: no-store`)

### `GET /api/prescriptions/verify/:code`
- **Auth**: Public (returns non-PHI authenticity metadata only)
- **Response `200`**: `{ verification: { valid, verificationCode, issuedAt, doctor } }`

---

## Payments (`/api/payments`)

### `POST /api/payments/create-order`
- **Roles**: `PATIENT` (appointment owner, `HELD` status)
- **Body**: `{ appointmentId }` (amount derived server-side from `DoctorProfile.fee * 100` paise)
- **Response `201`**: `{ payment, order: { id, amount, currency, keyId } }`

### `POST /api/payments/verify`
- **Roles**: `PATIENT` (owner) or `ADMIN`
- **Body**: `{ appointmentId, razorpayOrderId, razorpayPaymentId, razorpaySignature }`
- **Behavior**: Verifies HMAC-SHA256 signature, captures payment, and confirms the appointment (`HELD → CONFIRMED`).
- **Response `200`**: `{ payment, appointment }`

### `POST /api/payments/webhook`
- **Auth**: Razorpay `x-razorpay-signature` HMAC-SHA256 verification
- **Response `200`**: `{ handled }`

### `GET /api/payments/me`
- **Roles**: `PATIENT` (own payments), `DOCTOR` (consultation earnings), `ADMIN` (all)
- **Response `200`**: `{ payments, pagination }`

### `POST /api/payments/:id/refund`
- **Roles**: Patient owner, treating doctor (on `CANCELLED` appointment), or `ADMIN`
- **Response `200`**: `{ payment }`

---

## Audit Logs (`/api/audit`)

### `GET /api/audit`
- **Roles**: `ADMIN`
- **Query**: `action?`, `targetType?`, `actorId?`, `page`, `limit`
- **Response `200`**: `{ logs, pagination }`
