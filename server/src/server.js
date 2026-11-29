import app from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { ensureSchedulingIndexes } from './config/indexes.js';
import { env } from './config/env.js';

let server;

const startServer = async () => {
  try {
    await connectDB(env.mongodbUri);
    await ensureSchedulingIndexes();
    console.log('Connected to MongoDB');

    server = app.listen(env.port, () => {
      console.log(`MediSync server listening on port ${env.port} (${env.nodeEnv})`);
    });
  } catch (err) {
    console.error(`Failed to start server: ${err.message}`);
    process.exit(1);
  }
};

const shutdown = async (signal) => {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
  process.exit(0);
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startServer();
