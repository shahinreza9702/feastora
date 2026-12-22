import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { connectToDatabase, disconnectFromDatabase } from "./database.ts";

function mockMongooseConnect(handler: () => Promise<unknown>): () => void {
  const originalConnect = mongoose.connect;
  mongoose.connect = handler as any;
  return () => {
    mongoose.connect = originalConnect;
  };
}

test("connectToDatabase returns immediately when already connected", async () => {
  (mongoose.connection as any).readyState = 1;
  let connectCalls = 0;
  const restore = mockMongooseConnect(async () => {
    connectCalls++;
    return {} as any;
  });
  try {
    await connectToDatabase();
    await connectToDatabase();
    assert.equal(connectCalls, 0);
  } finally {
    restore();
    (mongoose.connection as any).readyState = 0;
  }
});

test("connectToDatabase prevents concurrent connection attempts", async () => {
  (mongoose.connection as any).readyState = 0;
  process.env.MONGODB_URI = "mongodb://localhost:27017/test";
  let connectCalls = 0;
  let releaseConnect: (() => void) | undefined;
  const connectLock = new Promise<void>((resolve) => {
    releaseConnect = resolve;
  });
  const restore = mockMongooseConnect(async () => {
    connectCalls++;
    await connectLock;
    return {} as any;
  });
  try {
    const p1 = connectToDatabase();
    const p2 = connectToDatabase();
    releaseConnect?.();
    await Promise.all([p1, p2]);
    assert.equal(connectCalls, 1);
  } finally {
    delete process.env.MONGODB_URI;
    restore();
    (mongoose.connection as any).readyState = 1;
    await disconnectFromDatabase();
    (mongoose.connection as any).readyState = 0;
  }
});

test("connectToDatabase clears cached promise on failure and retries", async () => {
  (mongoose.connection as any).readyState = 0;
  process.env.MONGODB_URI = "mongodb://localhost:27017/test";
  let connectCalls = 0;
  const restore = mockMongooseConnect(async () => {
    connectCalls++;
    if (connectCalls === 1) {
      throw new Error("Connection failed");
    }
    return {} as any;
  });
  try {
    await assert.rejects(() => connectToDatabase(), /Connection failed/);
    assert.equal(connectCalls, 1);
    await connectToDatabase();
    assert.equal(connectCalls, 2);
  } finally {
    delete process.env.MONGODB_URI;
    restore();
    (mongoose.connection as any).readyState = 1;
  }
});

test("disconnectFromDatabase clears connection promise", async () => {
  (mongoose.connection as any).readyState = 1;
  let disconnectCalls = 0;
  const originalDisconnect = mongoose.disconnect;
  mongoose.disconnect = async () => {
    disconnectCalls++;
  };
  try {
    await disconnectFromDatabase();
    assert.equal(disconnectCalls, 1);
  } finally {
    mongoose.disconnect = originalDisconnect;
    (mongoose.connection as any).readyState = 0;
  }
});
