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
