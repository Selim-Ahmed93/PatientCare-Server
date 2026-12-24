import { getDatabase } from "../config/database.js";
import { COLLECTIONS } from "./collection-names.js";

const migrateAvailabilitySlotIndexes = async (db) => {
  const collection = db.collection(COLLECTIONS.AVAILABILITY_SLOTS);

  const legacyIndexes = [
    "doctorId_1_date_1_startTime_1",
    "status_1_date_1",
    "doctorId_1_date_1_status_1",
    "holdExpiresAt_1",
  ];

  const existingIndexes = await collection.listIndexes().toArray();

  const existingIndexNames = new Set(
    existingIndexes.map((index) => index.name)
  );

  const indexesToRemove = legacyIndexes.filter((name) =>
    existingIndexNames.has(name)
  );

  if (indexesToRemove.length === 0) {
    return;
  }

  const documentCount = await collection.countDocuments();

  if (documentCount > 0) {
    throw new Error(
      "Legacy availability slot indexes found with existing documents. " +
        "A manual data migration is required."
    );
  }

  for (const indexName of indexesToRemove) {
    await collection.dropIndex(indexName);
    console.log(`Legacy slot index removed: ${indexName}`);
  }

  console.log("Availability slot index migration completed.");
};

const migrateAvailabilitySlotUniqueIndex = async (db) => {
  const collection = db.collection(COLLECTIONS.AVAILABILITY_SLOTS);

  const indexName = "doctorId_1_dateKey_1_startAt_1";

  const existingIndexes = await collection.listIndexes().toArray();

  const existingIndex = existingIndexes.find(
    (index) => index.name === indexName
  );

  if (!existingIndex) {
    return;
  }

  const expectedKey = {
    doctorId: 1,
    dateKey: 1,
    startAt: 1,
  };

  if (
    JSON.stringify(existingIndex.key) !== JSON.stringify(expectedKey)
  ) {
    throw new Error(
      "Unexpected availability slot unique index definition."
    );
  }

  const expectedStatuses = ["AVAILABLE", "HELD", "BOOKED"];

  const existingStatuses =
    existingIndex.partialFilterExpression?.status?.$in;

  const isAlreadyMigrated =
    existingIndex.unique === true &&
    Array.isArray(existingStatuses) &&
    expectedStatuses.every((status) =>
      existingStatuses.includes(status)
    ) &&
    existingStatuses.length === expectedStatuses.length;

  if (isAlreadyMigrated) {
    return;
  }

  await collection.dropIndex(indexName);

  console.log("Old availability slot unique index removed.");
};

const migrateAppointmentUniqueIndex = async (db) => {
  const collection = db.collection(COLLECTIONS.APPOINTMENTS);

  const indexName = "slotId_1";

  const existingIndexes = await collection.listIndexes().toArray();

  const existingIndex = existingIndexes.find(
    (index) => index.name === indexName
  );

  if (!existingIndex) {
    return;
  }

  const expectedKey = { slotId: 1 };

  if (
    JSON.stringify(existingIndex.key) !== JSON.stringify(expectedKey)
  ) {
    throw new Error(
      "Unexpected appointment slot unique index key. " +
        "Manual database inspection is required."
    );
  }

  const expectedStatuses = [
    "PENDING_PAYMENT",
    "CONFIRMED",
    "IN_PROGRESS",
    "COMPLETED",
  ];

  const existingStatuses =
    existingIndex.partialFilterExpression?.status?.$in;

  const isAlreadyMigrated =
    existingIndex.unique === true &&
    Array.isArray(existingStatuses) &&
    expectedStatuses.every((status) =>
      existingStatuses.includes(status)
    ) &&
    existingStatuses.length === expectedStatuses.length;

  if (isAlreadyMigrated) {
    return;
  }

  const documentCount = await collection.countDocuments();

  if (documentCount > 0) {
    throw new Error(
      "Appointment slot unique index requires migration, " +
        "but appointment documents already exist. " +
        "A manual data migration is required."
    );
  }

  await collection.dropIndex(indexName);

  console.log("Old appointment slot unique index removed.");
};

export const createDatabaseIndexes = async () => {
  const db = getDatabase();

  // Index migrations must run before index creation.
  await migrateAvailabilitySlotIndexes(db);
  await migrateAvailabilitySlotUniqueIndex(db);
  await migrateAppointmentUniqueIndex(db);

  const indexDefinitions = [
    {
      collection: COLLECTIONS.DOCTOR_PROFILES,
      indexes: [
        { key: { userId: 1 }, options: { unique: true } },
        { key: { departmentId: 1 } },
        { key: { verificationStatus: 1, createdAt: -1 } },
        { key: { location: 1 } },
        { key: { consultationFee: 1 } },
      ],
    },
    {
      collection: COLLECTIONS.DEPARTMENTS,
      indexes: [
        { key: { slug: 1 }, options: { unique: true } },
        { key: { isActive: 1 } },
      ],
    },
    {
      collection: COLLECTIONS.AVAILABILITY_SLOTS,
      indexes: [
        {
          key: { doctorId: 1, dateKey: 1, startAt: 1 },
          options: {
            unique: true,
            partialFilterExpression: {
              status: {
                $in: ["AVAILABLE", "HELD", "BOOKED"],
              },
            },
          },
        },
        { key: { doctorId: 1, dateKey: 1, status: 1, startAt: 1 } },
        { key: { status: 1, startAt: 1 } },
        { key: { status: 1, dateKey: 1, startAt: 1 } },
      ],
    },
    {
      collection: COLLECTIONS.APPOINTMENTS,
      indexes: [
  { key: { patientId: 1, createdAt: -1 } },
  { key: { patientId: 1, status: 1, startAt: 1 } },
  { key: { doctorId: 1, appointmentDate: 1 } },
        {
          key: { slotId: 1 },
          options: {
            unique: true,
            partialFilterExpression: {
              status: {
                $in: [
                  "PENDING_PAYMENT",
                  "CONFIRMED",
                  "IN_PROGRESS",
                  "COMPLETED",
                ],
              },
            },
          },
        },
        { key: { status: 1, createdAt: -1 } },
        { key: { paymentStatus: 1 } },
        { key: { holdExpiresAt: 1 } },
      ],
    },
    {
      collection: COLLECTIONS.PAYMENTS,
      indexes: [
        {
          key: { checkoutSessionId: 1 },
          options: { unique: true, sparse: true },
        },
        {
          key: { paymentIntentId: 1 },
          options: { unique: true, sparse: true },
        },
        { key: { appointmentId: 1, createdAt: -1 } },
        { key: { patientId: 1, createdAt: -1 } },
        { key: { createdAt: -1 } },
        { key: { status: 1 } },
        { key: { status: 1, paidAt: -1 } },
        { key: { doctorId: 1, status: 1, paidAt: -1 } },
      ],
    },
    {
      collection: COLLECTIONS.STRIPE_WEBHOOK_EVENTS,
      indexes: [
        { key: { eventId: 1 }, options: { unique: true } },
        { key: { processed: 1, createdAt: 1 } },
      ],
    },
    {
      collection: COLLECTIONS.PRESCRIPTIONS,
      indexes: [
        { key: { appointmentId: 1 }, options: { unique: true } },
        { key: { patientId: 1, createdAt: -1 } },
        { key: { doctorId: 1, createdAt: -1 } },
      ],
    },
    {
      collection: COLLECTIONS.RATINGS,
      indexes: [
        { key: { appointmentId: 1 }, options: { unique: true } },
        { key: { doctorId: 1, createdAt: -1 } },
      ],
    },
    {
      collection: COLLECTIONS.SUPPORT_TICKETS,
      indexes: [
        { key: { userId: 1, createdAt: -1 } },
        { key: { status: 1, createdAt: -1 } },
      ],
    },
    {
      collection: COLLECTIONS.ADMIN_AUDIT_LOGS,
      indexes: [
        { key: { adminId: 1, createdAt: -1 } },
        { key: { targetType: 1, targetId: 1 } },
      ],
    },
  ];

  for (const definition of indexDefinitions) {
    const collection = db.collection(definition.collection);

    for (const index of definition.indexes) {
      await collection.createIndex(index.key, index.options || {});
    }

    console.log(`Indexes created: ${definition.collection}`);
  }

  console.log("PatientCare database indexes initialized successfully.");
};