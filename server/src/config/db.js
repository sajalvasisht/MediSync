import mongoose from 'mongoose';

/**
 * Connect to MongoDB using the configured URI.
 * Never logs the raw connection string to avoid exposing credentials.
 */
export const connectDB = async (uri) => {
  if (!uri) {
    throw new Error('MongoDB connection URI is required.');
  }

  mongoose.set('strictQuery', true);
  const connection = await mongoose.connect(uri);
  return connection;
};

/**
 * Close the active MongoDB connection gracefully.
 */
export const disconnectDB = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
};
