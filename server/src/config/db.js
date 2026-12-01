import dns from 'dns';
import mongoose from 'mongoose';

/**
 * Connect to MongoDB using the configured URI.
 * Never logs the raw connection string to avoid exposing credentials.
 */
export const connectDB = async (uri) => {
  if (!uri) {
    throw new Error('MongoDB connection URI is required.');
  }

  // Some local/hotspot DNS resolvers reject SRV lookups used by mongodb+srv:// URIs.
  if (uri.startsWith('mongodb+srv://')) {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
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
