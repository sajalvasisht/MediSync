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
