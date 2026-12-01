import http from 'http';
import app from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { ensureSchedulingIndexes } from './config/indexes.js';
import { env } from './config/env.js';
import { initSocketServer } from './sockets/index.js';

let server;
let io;

const startServer = async () => {
  try {
    await connectDB(env.mongodbUri);
    await ensureSchedulingIndexes();
    console.log('MongoDB connected');

    server = http.createServer(app);
    io = initSocketServer(server);
    app.set('io', io);

    server.listen(env.port, () => {
      console.log(`MediSync server listening on port ${env.port} (${env.nodeEnv})`);
    });
  } catch (err) {
    console.error(`Failed to start server: ${err.message}`);
    process.exit(1);
  }
};

const shutdown = async (signal) => {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  if (io) {
    await new Promise((resolve) => io.close(resolve));
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
  process.exit(0);
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startServer();
