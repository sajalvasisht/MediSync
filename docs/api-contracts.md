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
