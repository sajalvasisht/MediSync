import { MongoMemoryServer } from 'mongodb-memory-server';

let memoryServer = null;
let memoryUri = null;

/**
 * Mongo URI for the test suite.
 *
 * Uses MONGODB_URI_TEST when provided (e.g. a disposable local database), and
 * otherwise starts an in-memory MongoDB instance. The in-memory server is the
 * default so tests are safe to run on a developer machine without a MongoDB
 * installation and never touch the development database.
 */
export const getTestMongoUri = async () => {
  if (process.env.MONGODB_URI_TEST) {
    return process.env.MONGODB_URI_TEST;
  }

  if (!memoryServer) {
    memoryServer = await MongoMemoryServer.create();
    memoryUri = memoryServer.getUri();
  }

  return memoryUri;
};

export const stopTestMongo = async () => {
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
    memoryUri = null;
  }
};
