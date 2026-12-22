import {
  connectDatabase,
  getMongoClient,
  closeDatabase,
} from "../src/config/database.js";

let db;

const collectionName = `transaction_smoke_test_${Date.now()}`;

const runTransactionTests = async () => {
  try {
    db = await connectDatabase();

    const client = getMongoClient();

    await db.createCollection(collectionName);

    const collection = db.collection(collectionName);
    const session = client.startSession();

    try {
      // Test 1: Rollback
      session.startTransaction({
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
      });

      await collection.insertOne(
        { testCase: "rollback" },
        { session }
      );

      await session.abortTransaction();

      const rollbackCount = await collection.countDocuments({
        testCase: "rollback",
      });

      if (rollbackCount !== 0) {
        throw new Error("Transaction rollback test failed.");
      }

      console.log("PASS: Transaction rollback");

      // Test 2: Commit
      session.startTransaction({
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
      });

      await collection.insertOne(
        { testCase: "commit" },
        { session }
      );

      await session.commitTransaction();

      const commitCount = await collection.countDocuments({
        testCase: "commit",
      });

      if (commitCount !== 1) {
        throw new Error("Transaction commit test failed.");
      }

      console.log("PASS: Transaction commit");
    } finally {
      await session.endSession();
    }

    console.log("All transaction tests passed.");
  } catch (error) {
    console.error("Transaction test failed:", error.message);
    process.exitCode = 1;
  } finally {
    if (db) {
      await db
        .collection(collectionName)
        .drop()
        .catch(() => {});
    }

    await closeDatabase();
  }
};

runTransactionTests();
