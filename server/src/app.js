import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import authRoutes from './modules/auth/auth.routes.js';
import doctorsRoutes from './modules/doctors/doctors.routes.js';
import usersRoutes from './modules/users/users.routes.js';
import availabilityRoutes from './modules/scheduling/availability.routes.js';
import appointmentsRoutes from './modules/appointments/appointments.routes.js';
import consultationsRoutes from './modules/consultations/consultations.routes.js';
import recordsRoutes from './modules/records/records.routes.js';
import prescriptionsRoutes from './modules/prescriptions/prescriptions.routes.js';
import paymentsRoutes from './modules/payments/payments.routes.js';
import auditRoutes from './modules/audit/audit.routes.js';
import chatRoutes from './modules/chat/chat.routes.js';
import { sendSuccess } from './utils/apiResponse.js';

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.clientUrl.split(',').map((origin) => origin.trim()),
    credentials: true,
  }),
);
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

app.get('/api/health', (_req, res) => {
  const dbStatus = mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
  return sendSuccess(res, {
    statusCode: 200,
    message: 'MediSync API is healthy',
    data: {
      status: 'ok',
      db: dbStatus,
      environment: env.nodeEnv,
      timestamp: new Date().toISOString(),
    },
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
// Availability routes must be registered before the doctor discovery router so
// that /api/doctors/me/* is not captured by /api/doctors/:id.
app.use('/api/doctors', availabilityRoutes);
app.use('/api/doctors', doctorsRoutes);
app.use('/api/appointments', appointmentsRoutes);
app.use('/api/consults', consultationsRoutes);
app.use('/api/records', recordsRoutes);
app.use('/api/prescriptions', prescriptionsRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/chats', chatRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
