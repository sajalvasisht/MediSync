# MediSync — Setup Guide

## Prerequisites

- **Node.js**: v18.0.0 or higher (tested with v24.11.1)
- **npm**: v9.0.0 or higher
- **MongoDB**: Local MongoDB Community Server (v7+/8+) or MongoDB Atlas connection string

---

## Backend Setup (`server/`)

1. Navigate to the backend directory and install dependencies:
   ```bash
   cd server
   npm install
   ```

2. Create your environment file from the template:
   ```bash
   cp .env.example .env
   ```
   Update `.env` with strong random secrets for `JWT_SECRET` and `JWT_REFRESH_SECRET`, and configure `MONGODB_URI`.
   Booking holds default to 10 minutes; override with `BOOKING_HOLD_MINUTES` (minimum 1).

3. Ensure MongoDB is running, then optionally seed an admin account and sample verified doctors:
   ```bash
   npm run seed
   ```

4. Start the development server:
   ```bash
   npm run dev
   ```
   The API will listen on `http://localhost:5000` (check `GET http://localhost:5000/api/health`).

5. Run the automated API test suite. No local MongoDB is required: tests start an
   in-memory MongoDB (`mongodb-memory-server`) unless `MONGODB_URI_TEST` is set to a
   disposable test database. `NODE_ENV=test` is applied by the npm script.
   ```bash
   npm test
   ```
   To use an existing test database instead:
   ```bash
   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/medisync_test npm test
   ```

   Test groups cover availability, validation, exceptions, slot generation, timezone/DST,
   past filtering, holds, booking, concurrent double-booking, cancel/reschedule/history,
   status transitions, authorization, and error responses.

---

## Frontend Setup (`frontend/`)

```bash
cd frontend
npm install
npm run dev
```
The frontend dev server runs at `http://localhost:5173`.
