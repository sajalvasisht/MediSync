# MediSync — Backend & System Architecture

## Overview

MediSync follows a **modular monolithic** backend architecture built with Node.js, Express.js (ES modules), and MongoDB/Mongoose, paired with the React 18 + Vite frontend under `frontend/`.

```
MediSync/
├── frontend/                  # React 18 + Vite UI prototype
├── server/                    # Express.js modular monolithic backend
│   ├── src/
│   │   ├── config/            # Environment validation & MongoDB connection
│   │   ├── middleware/        # Auth, RBAC, Zod validation, error handling, rate limit
│   │   ├── modules/
│   │   │   ├── auth/          # Registration, login, JWT access & refresh rotation, logout
│   │   │   ├── users/         # User, PatientProfile, DoctorProfile, Admin verification
│   │   │   ├── doctors/       # Public & filtered doctor discovery
│   │   │   └── audit/         # AuditLog persistence for security-sensitive actions
│   │   ├── seeds/             # Development seed script
│   │   ├── utils/             # ApiError, apiResponse, asyncHandler, JWT helpers
│   │   ├── app.js             # Express app wiring
│   │   └── server.js          # Process startup & graceful shutdown
│   └── tests/                 # Automated API integration tests (node:test + supertest)
└── docs/                      # Architecture, API contracts, schema, and setup guides
```

## Module Conventions

Each feature module under `server/src/modules/<moduleName>/` separates concerns into:
- `*.model.js` — Mongoose schemas, validation, and indexes
- `*.validation.js` — Zod request schemas (`params`, `query`, `body`)
- `*.service.js` — Business logic and database operations
- `*.controller.js` — Thin HTTP request/response handlers
- `*.routes.js` — Route definitions with authentication, authorization, and validation middleware

## Authentication & Authorization Flow

1. **Passwords** are hashed with `bcrypt` (`BCRYPT_SALT_ROUNDS`, minimum 10, default 12). `User.passwordHash` has `select: false` and is stripped in `toJSON`.
2. **Access tokens** are short-lived JWTs (`JWT_ACCESS_EXPIRES_IN`, default `15m`) sent via `Authorization: Bearer <token>`.
3. **Refresh tokens** are JWTs containing a unique `jti` whose SHA-256 hash is stored in `RefreshToken` with a MongoDB TTL index on `expiresAt`.
4. **Refresh rotation & reuse detection**: `POST /api/auth/refresh` issues a new token pair and revokes the previous refresh token. Presenting an already-revoked refresh token revokes all active refresh tokens for that user (`TOKEN_REUSE_DETECTED`).
5. **RBAC**:
   - Roles: `PATIENT`, `DOCTOR`, `ADMIN`.
   - Public registration (`POST /api/auth/register`) only permits `PATIENT` and `DOCTOR`.
   - `authenticate` verifies the JWT, loads the `User` record, checks `isActive`, and rejects tokens issued prior to `passwordChangedAt`.
   - `authorizeRoles(...roles)` and `authorizeOwnerOrRoles(getOwnerId, ...roles)` enforce backend authorization.

## Handoff Notes for Subsequent Members

- **Member 2 (Availability, Slots & Appointments)**:
  - Reuse `authenticate` and `authorizeRoles(ROLES.DOCTOR, ROLES.PATIENT, ROLES.ADMIN)` from `server/src/middleware/auth.middleware.js`.
  - Reference `DoctorProfile._id` (or `User._id` via `DoctorProfile.userId`) and note `DoctorProfile` already includes `timezone`, `consultationDurationMinutes`, and `bufferMinutes`.
  - Only doctors with `verificationStatus === 'VERIFIED'` and active `User` accounts appear in public discovery.
- **Member 3 (Consultations, Records, Prescriptions, Payments, Notifications)**:
  - Reuse `recordAuditEvent` from `server/src/modules/audit/audit.service.js` for sensitive medical record access and payment events.
- **Member 4 (Frontend Integration)**:
  - `GET /api/doctors` returns fields aligned with `frontend/src/data/doctors.js` (`id`, `userId`, `name`, `specialty`, `city`, `language`, `fee`, `rating`, `reviewCount`, `bio`, `yearsExp`, `education`, `hospital`, `avatar`, `consultType`, `isAvailable`).

## Scheduling & Appointment Architecture (Member 2)

```
server/src/modules/
├── scheduling/                       # Weekly availability, exceptions, slots
│   ├── availability.model.js         # One weekly pattern per doctor
│   ├── scheduleException.model.js    # One exception per doctor/date
│   ├── range.schema.js               # Shared minute-range subdocument
│   ├── schedule.utils.js             # Range normalization, subtraction, conflict checks
│   ├── availability.service.js       # Read/update availability with conflict protection
│   ├── exceptions.service.js         # Leave, partial blocks, custom days
│   ├── slots.service.js              # Timezone-aware future slot generation
│   ├── scheduling.validation.js      # Zod schemas
│   ├── availability.controller.js
│   └── availability.routes.js
└── appointments/
    ├── appointment.model.js          # Lifecycle, status transitions, indexes
    ├── bookingLock.model.js          # Per-doctor mutex with TTL
    ├── bookingLock.service.js        # Acquire/release around booking and rescheduling
    ├── appointment.service.js        # Holds, confirmation, cancel, reschedule, history
    ├── appointments.validation.js
    ├── appointments.controller.js
    └── appointments.routes.js

server/src/utils/time.js              # Intl-based timezone/DST helpers (no date library)
server/src/config/indexes.js          # Explicit critical index creation at startup
```

### Timezone and slot model
- All recurring availability and exceptions are stored as minute offsets from midnight in `DoctorProfile.timezone`.
- Appointments store both the doctor-local calendar representation (`date`, `startMinutes`, `endMinutes`) and absolute UTC instants (`startAt`, `endAt`). The UTC pair is used for overlap checks, reminders, and reminders in later members.
- `utils/time.js` converts wall-clock time to UTC using `Intl.DateTimeFormat`, so DST offsets are handled without a dependency. Nonexistent local times during the spring-forward gap return `null` and are skipped rather than silently shifted.
- Slots are generated at `consultationDurationMinutes + bufferMinutes` intervals, only in the future, and only where the whole consultation fits inside an effective availability range.

### Double-booking prevention
1. **Unique partial index** on `(doctorId, startAt)` for `HELD`/`CONFIRMED` catches identical starts at the database layer.
2. **Per-doctor `BookingLock`** serializes the interval-overlap check plus insert, so overlapping intervals that start at different times (for example 09:10–09:40 vs 09:00–09:30) cannot both be created. A stale lock expires after 10 seconds (TTL index), so a crashed request cannot block a doctor permanently.
3. **Overlap queries**, not equality checks, determine whether a candidate slot is occupied; slot generation also removes any slot that overlaps a live appointment.
4. No transactions are required, so the module works on standalone MongoDB as well as replica sets.

### Schedule-change safety
Confirmed future appointments block availability updates and exceptions that would remove their time from the schedule (`409 SCHEDULE_CONFLICT` with the conflicting appointments in `details`). Nothing is silently invalidated: the doctor must reschedule or cancel first.


## Consultations, Medical Records, Prescriptions, Payments & Security (Member 3)

```
server/src/
├── sockets/index.js                  # Socket.io JWT auth + WebRTC signalling
├── middleware/upload.middleware.js   # Multer memory upload + magic-byte validation
├── utils/encryption.js               # AES-256-GCM text/buffer encryption & signed download tokens
└── modules/
    ├── consultations/                # Room tokens, waiting room, session lifecycle
    ├── records/                      # Encrypted private medical document storage & timeline
    ├── prescriptions/                # Encrypted prescriptions, PDFKit export & verification
    ├── payments/                     # Razorpay order creation, HMAC verification, refunds
    └── notifications/                # Deduplicated SMTP email notifications (no PHI in emails)
```

### Security & Privacy Design
- **Field & File Encryption**: `utils/encryption.js` encrypts sensitive clinical text (`MedicalRecord.description`, `Prescription.diagnosis`, `Prescription.advice`, `Consultation.clinicalSummary`) and uploaded medical documents at rest using AES-256-GCM (`ENCRYPTION_KEY`).
- **Private Storage**: Uploaded documents are stored outside any static web root (`STORAGE_DIR`) and retrieved either via authenticated ownership-checked endpoints or short-lived HMAC-signed download tokens (`SIGNED_URL_TTL_SECONDS`).
- **Doctor-Patient Relationship Enforcement**: Doctors can only access a patient's medical records if they have a `CONFIRMED` or `COMPLETED` appointment with that patient.
- **Audit Logging**: Record creation/access/downloads, prescription creation/access/PDF exports, consultation joins/endings, and payment events are persisted in `AuditLog` without logging clinical content.
