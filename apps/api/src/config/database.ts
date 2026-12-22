import mongoose from "mongoose";

let connectionPromise: Promise<void> | undefined;

export async function connectToDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    return;
  }

  if (connectionPromise) {
    return connectionPromise;
  }

  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error("MONGODB_URI is required");
  }

  connectionPromise = mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10_000,
  }).then(() => {
    // Connection established successfully
  }).catch((error) => {
    connectionPromise = undefined;
    throw error;
  });

  return connectionPromise;
}

export async function disconnectFromDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    await mongoose.disconnect();
    connectionPromise = undefined;
  }
}
