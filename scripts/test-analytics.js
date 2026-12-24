import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";

// Use an isolated temporary database on the configured MongoDB cluster.
const testDatabaseName = `analytics_test_${Date.now()}_${Math.floor(
  Math.random() * 10000
)}`;

process.env.DB_NAME = testDatabaseName;

let server = null;
let connected = false;
let databaseModule = null;
let collections = null;

const createSessionUser = (user) => ({
  user: {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
  },
  session: {
    id: randomUUID(),
  },
});

const expectStatus = (response, expectedStatus, label) => {
  assert.equal(
    response.status,
    expectedStatus,
    `${label}: expected ${expectedStatus}, received ${response.status} (${JSON.stringify(
      response.body
    )})`
  );
};

const run = async () => {
  const {
    connectDatabase,
    getDatabase,
    closeDatabase,
  } = await import("../src/config/database.js");

  databaseModule = { getDatabase, closeDatabase };

  const { COLLECTIONS } = await import(
    "../src/database/collection-names.js"
  );

  collections = COLLECTIONS;

  const { createApp } = await import("../src/app.js");

  const database = await connectDatabase();
  connected = true;

  const now = new Date();

  // Seed isolated analytics data.
  const adminId = new ObjectId();
  const operatorAUserId = new ObjectId();
  const operatorBUserId = new ObjectId();
  const operatorCUserId = new ObjectId();
  const patientAId = new ObjectId();
  const patientBId = new ObjectId();
  const suspendedUserId = new ObjectId();

  const users = [
    {
      _id: adminId,
      name: "Admin",
      email: "admin@test.local",
      role: "ADMIN",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: operatorAUserId,
      name: "Doctor A",
      email: "doctor-a@test.local",
      role: "OPERATOR",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: operatorBUserId,
      name: "Doctor B",
      email: "doctor-b@test.local",
      role: "OPERATOR",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: operatorCUserId,
      name: "Doctor C",
      email: "doctor-c@test.local",
      role: "OPERATOR",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: patientAId,
      name: "Patient A",
      email: "patient-a@test.local",
      role: "USER",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: patientBId,
      name: "Patient B",
      email: "patient-b@test.local",
      role: "USER",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: suspendedUserId,
      name: "Suspended Patient",
      email: "suspended@test.local",
      role: "USER",
      status: "SUSPENDED",
      createdAt: now,
      updatedAt: now,
    },
  ];

  await database.collection("user").insertMany(users);

  const departmentCardiologyId = new ObjectId();
  const departmentNeurologyId = new ObjectId();
  const departmentDermatologyId = new ObjectId();

  await database.collection(COLLECTIONS.DEPARTMENTS).insertMany([
    {
      _id: departmentCardiologyId,
      name: "Cardiology",
      slug: "cardiology",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: departmentNeurologyId,
      name: "Neurology",
      slug: "neurology",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: departmentDermatologyId,
      name: "Dermatology",
      slug: "dermatology",
      isActive: false,
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const doctorAId = new ObjectId();
  const doctorBId = new ObjectId();
  const doctorCId = new ObjectId();
  const doctorPendingId = new ObjectId();

  await database
    .collection(COLLECTIONS.DOCTOR_PROFILES)
    .insertMany([
      {
        _id: doctorAId,
        userId: operatorAUserId.toString(),
        professionalTitle: "Cardiologist",
        specialization: "Interventional Cardiology",
        departmentId: departmentCardiologyId,
        consultationFee: 500,
        verificationStatus: "APPROVED",
        accountStatus: "ACTIVE",
        isVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: doctorBId,
        userId: operatorBUserId.toString(),
        professionalTitle: "Neurologist",
        specialization: "Clinical Neurology",
        departmentId: departmentNeurologyId,
        consultationFee: 800,
        verificationStatus: "APPROVED",
        accountStatus: "ACTIVE",
        isVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: doctorCId,
        userId: operatorCUserId.toString(),
        professionalTitle: "Cardiologist",
        specialization: "Preventive Cardiology",
        departmentId: departmentCardiologyId,
        consultationFee: 300,
        verificationStatus: "APPROVED",
        accountStatus: "ACTIVE",
        isVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: doctorPendingId,
        userId: new ObjectId().toString(),
        professionalTitle: "Neurologist",
        specialization: "Neurology",
        departmentId: departmentNeurologyId,
        consultationFee: 600,
        verificationStatus: "PENDING",
        accountStatus: "ACTIVE",
        isVerified: false,
        createdAt: now,
        updatedAt: now,
      },
    ]);

  const appointmentDate = (isoDate) => new Date(isoDate);

  const appointment = ({
    patientId = patientAId.toString(),
    doctorId,
    date,
    status,
    timeZone = "UTC",
  }) => ({
    _id: new ObjectId(),
    patientId,
    doctorId,
    slotId: new ObjectId(),
    appointmentDate: appointmentDate(date),
    startAt: appointmentDate(date),
    endAt: new Date(appointmentDate(date).getTime() + 30 * 60 * 1000),
    timeZone,
    consultationMode: "ONLINE",
    consultationFee: 500,
    status,
    createdAt: appointmentDate(date),
    updatedAt: appointmentDate(date),
  });

  const appointments = [
    appointment({
      doctorId: doctorAId,
      date: "2026-01-10T10:00:00.000Z",
      status: "PENDING_PAYMENT",
    }),
    appointment({
      doctorId: doctorAId,
      date: "2026-01-15T10:00:00.000Z",
      status: "CONFIRMED",
    }),
    appointment({
      doctorId: doctorAId,
      date: "2026-02-05T10:00:00.000Z",
      status: "COMPLETED",
    }),
    appointment({
      doctorId: doctorAId,
      date: "2026-02-20T10:00:00.000Z",
      status: "COMPLETED",
    }),
    appointment({
      doctorId: doctorAId,
      date: "2026-03-01T10:00:00.000Z",
      status: "CANCELLED",
    }),
    appointment({
      patientId: patientBId.toString(),
      doctorId: doctorBId,
      date: "2026-01-12T10:00:00.000Z",
      status: "CONFIRMED",
    }),
    appointment({
      patientId: patientBId.toString(),
      doctorId: doctorBId,
      date: "2026-02-14T10:00:00.000Z",
      status: "COMPLETED",
    }),
  ];

  await database
    .collection(COLLECTIONS.APPOINTMENTS)
    .insertMany(appointments);

  const payment = ({
    patientId = patientAId.toString(),
    doctorId,
    amount,
    status,
    createdAt,
    paidAt = null,
  }) => ({
    _id: new ObjectId(),
    appointmentId: new ObjectId(),
    patientId,
    doctorId,
    amount,
    currency: "bdt",
    status,
    provider: "STRIPE",
    createdAt: appointmentDate(createdAt),
    updatedAt: appointmentDate(createdAt),
    paidAt: paidAt ? appointmentDate(paidAt) : null,
    refundedAt: status === "REFUNDED" ? appointmentDate(createdAt) : null,
  });

  const payments = [
    payment({
      doctorId: doctorAId,
      amount: 10000,
      status: "PAID",
      createdAt: "2026-01-10T10:05:00.000Z",
      paidAt: "2026-01-10T10:05:00.000Z",
    }),
    payment({
      doctorId: doctorAId,
      amount: 20000,
      status: "PAID",
      createdAt: "2026-02-05T10:05:00.000Z",
      paidAt: "2026-02-05T10:05:00.000Z",
    }),
    payment({
      doctorId: doctorAId,
      amount: 15000,
      status: "PENDING",
      createdAt: "2026-02-10T10:05:00.000Z",
    }),
    payment({
      doctorId: doctorAId,
      amount: 12000,
      status: "FAILED",
      createdAt: "2026-02-11T10:05:00.000Z",
    }),
    payment({
      doctorId: doctorAId,
      amount: 5000,
      status: "REFUNDED",
      createdAt: "2026-03-01T10:05:00.000Z",
      paidAt: "2026-03-01T10:05:00.000Z",
    }),
    payment({
      patientId: patientBId.toString(),
      doctorId: doctorBId,
      amount: 50000,
      status: "PAID",
      createdAt: "2026-02-14T10:05:00.000Z",
      paidAt: "2026-02-14T10:05:00.000Z",
    }),
    payment({
      patientId: patientBId.toString(),
      doctorId: doctorBId,
      amount: 8000,
      status: "PENDING",
      createdAt: "2026-02-15T10:05:00.000Z",
    }),
  ];

  await database
    .collection(COLLECTIONS.PAYMENTS)
    .insertMany(payments);

  await database.collection(COLLECTIONS.RATINGS).insertMany([
    {
      _id: new ObjectId(),
      appointmentId: appointments[2]._id,
      patientId: patientAId.toString(),
      doctorId: doctorAId,
      rating: 5,
      feedback: "Excellent care",
      createdAt: appointmentDate("2026-02-21T10:00:00.000Z"),
      updatedAt: now,
    },
    {
      _id: new ObjectId(),
      appointmentId: appointments[3]._id,
      patientId: patientAId.toString(),
      doctorId: doctorAId,
      rating: 4,
      feedback: "",
      createdAt: appointmentDate("2026-02-22T10:00:00.000Z"),
      updatedAt: now,
    },
    {
      _id: new ObjectId(),
      appointmentId: appointments[1]._id,
      patientId: patientAId.toString(),
      doctorId: doctorAId,
      rating: 3,
      feedback: "Good",
      createdAt: appointmentDate("2026-02-23T10:00:00.000Z"),
      updatedAt: now,
    },
    {
      _id: new ObjectId(),
      appointmentId: appointments[6]._id,
      patientId: patientBId.toString(),
      doctorId: doctorBId,
      rating: 5,
      feedback: "Very helpful",
      createdAt: appointmentDate("2026-02-15T10:00:00.000Z"),
      updatedAt: now,
    },
  ]);

  // Fake BetterAuth only for session resolution; authorization middleware is real.
  const sessions = new Map();

  const registerSession = (token, user) => {
    sessions.set(token, createSessionUser(user));
  };

  registerSession("admin", users[0]);
  registerSession("operatorA", users[1]);
  registerSession("operatorB", users[2]);
  registerSession("operatorC", users[3]);
  registerSession("patient", users[4]);
  registerSession("suspended", users[6]);

  const fakeAuth = {
    api: {
      getSession: async ({ headers }) => {
        const token = headers.get("x-test-session");
        return sessions.get(token) ?? null;
      },
    },
    handler: async () =>
      new Response(JSON.stringify({ success: false }), {
        status: 404,
        headers: { "content-type": "application/json" },
      }),
  };

  const app = createApp(fakeAuth);

  server = app.listen(0, "127.0.0.1");

  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const request = async (path, token, options = {}) => {
    const headers = { ...(options.headers || {}) };

    if (token) {
      headers["x-test-session"] = token;
    }

    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body,
    });

    let body = null;

    try {
      body = await response.json();
    } catch {
      body = null;
    }

    return { status: response.status, body };
  };

  // 1. Authorization tests.
  let response = await request("/api/v1/operators/analytics");
  expectStatus(response, 401, "Unauthenticated operator analytics");

  response = await request("/api/v1/admin/analytics");
  expectStatus(response, 401, "Unauthenticated admin analytics");

  response = await request("/api/v1/operators/analytics", "patient");
  expectStatus(response, 403, "Patient operator analytics");

  response = await request("/api/v1/admin/analytics", "patient");
  expectStatus(response, 403, "Patient admin analytics");

  response = await request("/api/v1/admin/analytics", "operatorA");
  expectStatus(response, 403, "Operator admin analytics");

  response = await request("/api/v1/operators/analytics", "admin");
  expectStatus(response, 403, "Admin operator analytics");

  response = await request("/api/v1/operators/analytics", "suspended");
  expectStatus(response, 403, "Suspended account operator analytics");

  console.log("PASS: Authorization enforcement");

  // 2. Operator A analytics accuracy.
  response = await request(
    "/api/v1/operators/analytics",
    "operatorA"
  );
  expectStatus(response, 200, "Operator A analytics");
  assert.equal(response.body.success, true);
  assert.equal(
    response.body.message,
    "Analytics retrieved successfully."
  );

  let operatorAnalytics = response.body.data;

  assert.equal(
    operatorAnalytics.doctor.id,
    doctorAId.toString(),
    "Operator analytics must resolve own doctor profile"
  );
  assert.deepEqual(operatorAnalytics.appointments, {
    total: 5,
    byStatus: {
      PENDING_PAYMENT: 1,
      CONFIRMED: 1,
      IN_PROGRESS: 0,
      COMPLETED: 2,
      CANCELLED: 1,
      EXPIRED: 0,
    },
    monthlyVolume: [
      { month: "2026-01", count: 2 },
      { month: "2026-02", count: 2 },
      { month: "2026-03", count: 1 },
    ],
  });
  assert.deepEqual(operatorAnalytics.revenue, {
    total: 300,
    paidPayments: 2,
    currency: "bdt",
    monthly: [
      { month: "2026-01", revenue: 100, payments: 1 },
      { month: "2026-02", revenue: 200, payments: 1 },
    ],
  });
  assert.deepEqual(operatorAnalytics.ratings, {
    average: 4,
    total: 3,
    withFeedback: 2,
    distribution: {
      1: 0,
      2: 0,
      3: 1,
      4: 1,
      5: 1,
    },
  });

  // Operator B sees only its own profile and records.
  response = await request(
    "/api/v1/operators/analytics",
    "operatorB"
  );
  expectStatus(response, 200, "Operator B analytics");

  const operatorBAnalytics = response.body.data;

  assert.equal(
    operatorBAnalytics.doctor.id,
    doctorBId.toString()
  );
  assert.equal(operatorBAnalytics.appointments.total, 2);
  assert.equal(operatorBAnalytics.revenue.total, 500);
  assert.equal(operatorBAnalytics.revenue.paidPayments, 1);
  assert.equal(operatorBAnalytics.ratings.average, 5);
  assert.equal(operatorBAnalytics.ratings.total, 1);

  // Operator A cannot target another doctor via query parameter.
  response = await request(
    `/api/v1/operators/analytics?doctorId=${doctorBId.toString()}`,
    "operatorA"
  );
  expectStatus(
    response,
    400,
    "Operator analytics arbitrary doctorId rejected"
  );

  console.log("PASS: Operator analytics accuracy and ownership");

  // 3. Operator with no records returns zero values.
  response = await request(
    "/api/v1/operators/analytics",
    "operatorC"
  );
  expectStatus(response, 200, "Operator C empty analytics");

  const emptyOperatorAnalytics = response.body.data;

  assert.equal(emptyOperatorAnalytics.appointments.total, 0);
  assert.deepEqual(emptyOperatorAnalytics.appointments.byStatus, {
    PENDING_PAYMENT: 0,
    CONFIRMED: 0,
    IN_PROGRESS: 0,
    COMPLETED: 0,
    CANCELLED: 0,
    EXPIRED: 0,
  });
  assert.deepEqual(emptyOperatorAnalytics.appointments.monthlyVolume, []);
  assert.deepEqual(emptyOperatorAnalytics.revenue, {
    total: 0,
    paidPayments: 0,
    currency: "bdt",
    monthly: [],
  });
  assert.deepEqual(emptyOperatorAnalytics.ratings, {
    average: 0,
    total: 0,
    withFeedback: 0,
    distribution: {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
    },
  });

  console.log("PASS: Empty operator dataset returns zero values");

  // 4. Admin global analytics accuracy.
  response = await request("/api/v1/admin/analytics", "admin");
  expectStatus(response, 200, "Admin analytics");
  assert.equal(response.body.success, true);
  assert.equal(
    response.body.message,
    "Analytics retrieved successfully."
  );

  const adminAnalytics = response.body.data;

  assert.deepEqual(adminAnalytics.users, {
    total: 7,
    byRole: {
      USER: 3,
      OPERATOR: 3,
      ADMIN: 1,
    },
    active: 6,
    suspended: 1,
  });

  assert.deepEqual(adminAnalytics.doctors, {
    total: 4,
    approvedActive: 3,
    verification: {
      PENDING: 1,
      APPROVED: 3,
      REJECTED: 0,
    },
    account: {
      ACTIVE: 4,
      SUSPENDED: 0,
    },
  });

  assert.deepEqual(adminAnalytics.appointments, {
    total: 7,
    byStatus: {
      PENDING_PAYMENT: 1,
      CONFIRMED: 2,
      IN_PROGRESS: 0,
      COMPLETED: 3,
      CANCELLED: 1,
      EXPIRED: 0,
    },
    monthlyVolume: [
      {
        month: "2026-01",
        count: 3,
        completed: 0,
        cancelled: 0,
      },
      {
        month: "2026-02",
        count: 3,
        completed: 3,
        cancelled: 0,
      },
      {
        month: "2026-03",
        count: 1,
        completed: 0,
        cancelled: 1,
      },
    ],
  });

  assert.deepEqual(adminAnalytics.payments, {
    total: 7,
    successful: 3,
    totalRevenue: 800,
    currency: "bdt",
    byStatus: {
      PENDING: { count: 2, amount: 230 },
      PAID: { count: 3, amount: 800 },
      FAILED: { count: 1, amount: 120 },
      REFUNDED: { count: 1, amount: 50 },
    },
    monthlyRevenue: [
      { month: "2026-01", revenue: 100, payments: 1 },
      { month: "2026-02", revenue: 700, payments: 2 },
    ],
  });

  assert.equal(adminAnalytics.departments.total, 3);
  assert.equal(adminAnalytics.departments.active, 2);
  assert.equal(adminAnalytics.departments.top.length, 2);

  assert.deepEqual(adminAnalytics.departments.top[0], {
    departmentId: departmentCardiologyId.toString(),
    name: "Cardiology",
    slug: "cardiology",
    isActive: true,
    doctorCount: 2,
    approvedDoctorCount: 2,
    activeApprovedDoctorCount: 2,
    appointmentCount: 5,
    completedAppointments: 2,
    paidPayments: 2,
    totalRevenue: 300,
  });

  assert.deepEqual(adminAnalytics.departments.top[1], {
    departmentId: departmentNeurologyId.toString(),
    name: "Neurology",
    slug: "neurology",
    isActive: true,
    doctorCount: 2,
    approvedDoctorCount: 1,
    activeApprovedDoctorCount: 1,
    appointmentCount: 2,
    completedAppointments: 1,
    paidPayments: 1,
    totalRevenue: 500,
  });

  assert.deepEqual(adminAnalytics.ratings, {
    average: 4.25,
    total: 4,
    withFeedback: 3,
    distribution: {
      1: 0,
      2: 0,
      3: 1,
      4: 1,
      5: 2,
    },
  });

  console.log("PASS: Admin analytics accuracy");

  // 5. Date range validation and filtering.
  response = await request(
    "/api/v1/operators/analytics?startDate=2026-02-01&endDate=2026-02-28",
    "operatorA"
  );
  expectStatus(response, 200, "Operator analytics February range");

  operatorAnalytics = response.body.data;
  assert.equal(operatorAnalytics.appointments.total, 2);
  assert.equal(operatorAnalytics.appointments.byStatus.COMPLETED, 2);
  assert.equal(operatorAnalytics.revenue.total, 200);
  assert.equal(operatorAnalytics.revenue.paidPayments, 1);
  assert.equal(operatorAnalytics.ratings.total, 3);

  response = await request(
    "/api/v1/admin/analytics?startDate=2026-02-01&endDate=2026-02-28",
    "admin"
  );
  expectStatus(response, 200, "Admin analytics February range");

  const februaryAdmin = response.body.data;

  assert.equal(februaryAdmin.appointments.total, 3);
  assert.equal(februaryAdmin.payments.total, 5);
  assert.equal(februaryAdmin.payments.successful, 2);
  assert.equal(februaryAdmin.payments.totalRevenue, 700);
  assert.deepEqual(februaryAdmin.payments.byStatus, {
    PENDING: { count: 2, amount: 230 },
    PAID: { count: 2, amount: 700 },
    FAILED: { count: 1, amount: 120 },
    REFUNDED: { count: 0, amount: 0 },
  });
  assert.equal(februaryAdmin.departments.top[0].appointmentCount, 2);
  assert.equal(februaryAdmin.departments.top[0].totalRevenue, 200);

  const invalidRangeQueries = [
    "startDate=2026-03-01&endDate=2026-02-01",
    "startDate=2026-13-01&endDate=2026-12-31",
    "startDate=2026-02-30&endDate=2026-03-01",
    "startDate=2026-02-30T00:00:00.000Z&endDate=2026-03-01",
    "startDate=2026-02-01T25:00:00.000Z&endDate=2026-03-01",
    "startDate=2026-02-01T00:00:00+25:00&endDate=2026-03-01",
    "startDate=2026-02-01",
    "endDate=2026-02-28",
    "startDate=2025-01-01&endDate=2026-12-31",
    "startDate=not-a-date&endDate=2026-02-28",
    "startDate=2026-02-01&endDate=2026-02-28&extra=1",
    "startDate=2026-02-01T00:00:00.000Z&endDate=2026-02-28T00:00:00.000Z&foo=bar",
    "startDate[]=2026-02-01&endDate=2026-02-28",
  ];

  for (const query of invalidRangeQueries) {
    response = await request(
      `/api/v1/operators/analytics?${query}`,
      "operatorA"
    );
    expectStatus(
      response,
      400,
      `Operator invalid analytics query: ${query}`
    );

    response = await request(
      `/api/v1/admin/analytics?${query}`,
      "admin"
    );
    expectStatus(
      response,
      400,
      `Admin invalid analytics query: ${query}`
    );
  }

  console.log("PASS: Date range and query validation");

  // 6. Existing endpoint regression checks.
  response = await request("/api/v1/admin/stats", "admin");
  expectStatus(response, 200, "Existing admin stats");
  assert.equal(response.body.success, true);

  response = await request(
    "/api/v1/operators/dashboard",
    "operatorA"
  );
  expectStatus(response, 200, "Existing operator dashboard");
  assert.equal(response.body.success, true);

  response = await request(
    "/api/v1/admin/appointments",
    "admin"
  );
  expectStatus(response, 200, "Existing admin appointments");
  assert.equal(response.body.data.pagination.total, 7);

  response = await request("/api/v1/appointments/me", "patient");
  expectStatus(response, 200, "Existing patient appointments");
  assert.equal(response.body.success, true);

  response = await request("/api/v1/payments/me", "patient");
  expectStatus(response, 200, "Existing patient payments");
  assert.equal(response.body.success, true);

  response = await request(
    "/api/v1/patients/dashboard",
    "patient"
  );
  expectStatus(response, 200, "Existing patient dashboard");
  assert.equal(response.body.success, true);

  console.log("PASS: Existing endpoint regression checks");

  // 7. Empty platform dataset returns valid zero values.
  for (const collectionName of [
    "user",
    COLLECTIONS.DOCTOR_PROFILES,
    COLLECTIONS.DEPARTMENTS,
    COLLECTIONS.APPOINTMENTS,
    COLLECTIONS.PAYMENTS,
    COLLECTIONS.RATINGS,
  ]) {
    await database.collection(collectionName).deleteMany({});
  }

  response = await request("/api/v1/admin/analytics", "admin");
  expectStatus(response, 200, "Admin analytics on empty dataset");

  const emptyAdminAnalytics = response.body.data;

  assert.deepEqual(emptyAdminAnalytics.users, {
    total: 0,
    byRole: {
      USER: 0,
      OPERATOR: 0,
      ADMIN: 0,
    },
    active: 0,
    suspended: 0,
  });
  assert.deepEqual(emptyAdminAnalytics.doctors, {
    total: 0,
    approvedActive: 0,
    verification: {
      PENDING: 0,
      APPROVED: 0,
      REJECTED: 0,
    },
    account: {
      ACTIVE: 0,
      SUSPENDED: 0,
    },
  });
  assert.deepEqual(emptyAdminAnalytics.appointments, {
    total: 0,
    byStatus: {
      PENDING_PAYMENT: 0,
      CONFIRMED: 0,
      IN_PROGRESS: 0,
      COMPLETED: 0,
      CANCELLED: 0,
      EXPIRED: 0,
    },
    monthlyVolume: [],
  });
  assert.deepEqual(emptyAdminAnalytics.payments, {
    total: 0,
    successful: 0,
    totalRevenue: 0,
    currency: "bdt",
    byStatus: {
      PENDING: { count: 0, amount: 0 },
      PAID: { count: 0, amount: 0 },
      FAILED: { count: 0, amount: 0 },
      REFUNDED: { count: 0, amount: 0 },
    },
    monthlyRevenue: [],
  });
  assert.deepEqual(emptyAdminAnalytics.departments, {
    total: 0,
    active: 0,
    top: [],
  });
  assert.deepEqual(emptyAdminAnalytics.ratings, {
    average: 0,
    total: 0,
    withFeedback: 0,
    distribution: {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
    },
  });

  console.log("PASS: Empty admin dataset returns zero values");

  // 8. Admin ID compatibility regressions (PC-01 and PC-06).
  const regressionNow = new Date();
  const regressionDepartmentId = new ObjectId();

  await database.collection(COLLECTIONS.DEPARTMENTS).insertOne({
    _id: regressionDepartmentId,
    name: "Regression Medicine",
    slug: "regression-medicine",
    isActive: true,
    createdAt: regressionNow,
    updatedAt: regressionNow,
  });

  const pendingDoctorUserId = new ObjectId();
  const rejectDoctorUserId = new ObjectId();
  const orphanDoctorProfileUserId = new ObjectId();
  const approvedPromotionUserId = new ObjectId();
  const pendingPromotionUserId = new ObjectId();
  const noProfileUserId = new ObjectId();

  const regressionUser = (id, name, email) => ({
    _id: id,
    name,
    email,
    role: "USER",
    status: "ACTIVE",
    createdAt: regressionNow,
    updatedAt: regressionNow,
  });

  await database.collection("user").insertMany([
    regressionUser(
      pendingDoctorUserId,
      "Pending Doctor",
      "pending-doctor@test.local"
    ),
    regressionUser(
      rejectDoctorUserId,
      "Reject Doctor",
      "reject-doctor@test.local"
    ),
    regressionUser(
      approvedPromotionUserId,
      "Promotable Doctor",
      "promotable-doctor@test.local"
    ),
    regressionUser(
      pendingPromotionUserId,
      "Pending Promotion Doctor",
      "pending-promotion@test.local"
    ),
    regressionUser(
      noProfileUserId,
      "User Without Profile",
      "no-profile@test.local"
    ),
  ]);

  const regressionDoctorProfile = ({
    userId,
    title,
    verificationStatus = "PENDING",
    accountStatus = "ACTIVE",
  }) => ({
    _id: new ObjectId(),
    userId,
    professionalTitle: title,
    specialization: "Regression Medicine",
    departmentId: regressionDepartmentId,
    verificationStatus,
    accountStatus,
    isVerified: verificationStatus === "APPROVED",
    verificationDocuments: [],
    createdAt: regressionNow,
    updatedAt: regressionNow,
  });

  const pendingDoctorProfile = regressionDoctorProfile({
    userId: pendingDoctorUserId.toString(),
    title: "Pending Physician",
  });
  const rejectDoctorProfile = regressionDoctorProfile({
    userId: rejectDoctorUserId.toString(),
    title: "Rejected Physician",
  });
  const orphanDoctorProfile = regressionDoctorProfile({
    userId: orphanDoctorProfileUserId.toString(),
    title: "Orphan Physician",
  });
  const approvedPromotionProfile = regressionDoctorProfile({
    userId: approvedPromotionUserId.toString(),
    title: "Promotable Physician",
    verificationStatus: "APPROVED",
  });
  const pendingPromotionProfile = regressionDoctorProfile({
    userId: pendingPromotionUserId.toString(),
    title: "Pending Promotable Physician",
  });

  await database
    .collection(COLLECTIONS.DOCTOR_PROFILES)
    .insertMany([
      pendingDoctorProfile,
      rejectDoctorProfile,
      orphanDoctorProfile,
      approvedPromotionProfile,
      pendingPromotionProfile,
    ]);

  // PC-01 success: details resolve the ObjectId user from a string profile userId.
  response = await request(
    `/api/v1/admin/doctors/${pendingDoctorProfile._id.toString()}`,
    "admin"
  );
  expectStatus(
    response,
    200,
    "Doctor verification details with string profile userId"
  );
  assert.equal(
    response.body.data.user._id,
    pendingDoctorUserId.toString()
  );
  assert.equal(response.body.data.user.email, "pending-doctor@test.local");
  assert.equal(
    response.body.data.profile._id,
    pendingDoctorProfile._id.toString()
  );

  // PC-01 success: approve, suspend, and reactivate update the ObjectId user.
  response = await request(
    `/api/v1/admin/doctors/${pendingDoctorProfile._id.toString()}/approve`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(response, 200, "Approve doctor with string profile userId");
  assert.equal(response.body.data.verificationStatus, "APPROVED");
  assert.equal(response.body.data.role, "OPERATOR");

  let updatedUser = await database
    .collection("user")
    .findOne({ _id: pendingDoctorUserId });
  assert.equal(updatedUser.role, "OPERATOR");
  assert.equal(updatedUser.status, "ACTIVE");

  response = await request(
    `/api/v1/admin/doctors/${pendingDoctorProfile._id.toString()}/suspend`,
    "admin",
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "Regression suspension" }),
    }
  );
  expectStatus(response, 200, "Suspend doctor with string profile userId");
  assert.equal(response.body.data.accountStatus, "SUSPENDED");
  assert.equal(response.body.data.userStatus, "SUSPENDED");

  updatedUser = await database
    .collection("user")
    .findOne({ _id: pendingDoctorUserId });
  assert.equal(updatedUser.status, "SUSPENDED");

  response = await request(
    `/api/v1/admin/doctors/${pendingDoctorProfile._id.toString()}/reactivate`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(response, 200, "Reactivate doctor with string profile userId");
  assert.equal(response.body.data.accountStatus, "ACTIVE");
  assert.equal(response.body.data.userStatus, "ACTIVE");

  updatedUser = await database
    .collection("user")
    .findOne({ _id: pendingDoctorUserId });
  assert.equal(updatedUser.status, "ACTIVE");

  // PC-01 success: reject still updates the ObjectId user through the transaction.
  response = await request(
    `/api/v1/admin/doctors/${rejectDoctorProfile._id.toString()}/reject`,
    "admin",
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "Incomplete credentials" }),
    }
  );
  expectStatus(response, 200, "Reject doctor with string profile userId");
  assert.equal(response.body.data.verificationStatus, "REJECTED");
  assert.equal(response.body.data.userStatus, "ACTIVE");

  updatedUser = await database
    .collection("user")
    .findOne({ _id: rejectDoctorUserId });
  assert.equal(updatedUser.role, "USER");
  assert.equal(updatedUser.status, "ACTIVE");

  // PC-01 invalid cases: malformed, missing, and orphaned references.
  response = await request(
    "/api/v1/admin/doctors/not-an-object-id",
    "admin"
  );
  expectStatus(response, 400, "Invalid doctor ID format");

  response = await request(
    `/api/v1/admin/doctors/${new ObjectId().toString()}`,
    "admin"
  );
  expectStatus(response, 404, "Missing doctor profile");

  response = await request(
    `/api/v1/admin/doctors/${orphanDoctorProfile._id.toString()}`,
    "admin"
  );
  expectStatus(response, 404, "Doctor profile with missing user account");
  assert.equal(response.body.message, "Associated user account not found.");

  response = await request(
    `/api/v1/admin/doctors/${orphanDoctorProfile._id.toString()}/approve`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(
    response,
    404,
    "Approve doctor with missing user account"
  );
  assert.equal(response.body.message, "Associated user account not found.");

  const orphanAfterFailure = await database
    .collection(COLLECTIONS.DOCTOR_PROFILES)
    .findOne({ _id: orphanDoctorProfile._id });
  assert.equal(orphanAfterFailure.verificationStatus, "PENDING");

  // PC-06 success: user details resolve a string profile userId.
  response = await request(
    `/api/v1/admin/users/${approvedPromotionUserId.toString()}`,
    "admin"
  );
  expectStatus(
    response,
    200,
    "Admin user details with string profile userId"
  );
  assert.equal(response.body.data.user.id, approvedPromotionUserId.toString());
  assert.equal(
    response.body.data.doctorProfile.verificationStatus,
    "APPROVED"
  );
  assert.equal(
    response.body.data.doctorProfile.professionalTitle,
    "Promotable Physician"
  );

  response = await request(
    `/api/v1/admin/users/${noProfileUserId.toString()}`,
    "admin"
  );
  expectStatus(response, 200, "Admin user details without doctor profile");
  assert.equal(response.body.data.user.id, noProfileUserId.toString());
  assert.equal(response.body.data.doctorProfile, null);

  // PC-06 success: promote a user with an approved active string-linked profile.
  response = await request(
    `/api/v1/admin/users/${approvedPromotionUserId.toString()}/role`,
    "admin",
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        role: "OPERATOR",
        reason: "Approved doctor promotion",
      }),
    }
  );
  expectStatus(
    response,
    200,
    "Promote approved doctor with string profile userId"
  );
  assert.equal(
    response.body.data.userId,
    approvedPromotionUserId.toString()
  );
  assert.equal(response.body.data.role, "OPERATOR");

  updatedUser = await database
    .collection("user")
    .findOne({ _id: approvedPromotionUserId });
  assert.equal(updatedUser.role, "OPERATOR");

  const promotionAuditLog = await database
    .collection(COLLECTIONS.ADMIN_AUDIT_LOGS)
    .findOne({
      action: "USER_ROLE_UPDATED",
      targetId: approvedPromotionUserId,
    });
  assert.ok(promotionAuditLog, "Promotion must write an audit log");

  // PC-06 invalid cases: bad IDs, missing user, and ineligible profile.
  response = await request(
    "/api/v1/admin/users/not-an-object-id",
    "admin"
  );
  expectStatus(response, 400, "Invalid admin user ID format");

  response = await request(
    `/api/v1/admin/users/${new ObjectId().toString()}`,
    "admin"
  );
  expectStatus(response, 404, "Missing admin user");

  response = await request(
    `/api/v1/admin/users/${pendingPromotionUserId.toString()}/role`,
    "admin",
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: "OPERATOR" }),
    }
  );
  expectStatus(
    response,
    409,
    "Promote user without approved active doctor profile"
  );
  assert.equal(
    response.body.message,
    "Only users with an approved and active doctor profile can become operators."
  );

  updatedUser = await database
    .collection("user")
    .findOne({ _id: pendingPromotionUserId });
  assert.equal(updatedUser.role, "USER");

  console.log(
    "PASS: Admin ID compatibility regressions (PC-01 and PC-06)"
  );
  console.log("All analytics and admin ID compatibility tests passed.");
};

try {
  await run();
} catch (error) {
  console.error("Analytics test failed:", error);
  process.exitCode = 1;
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  if (connected && databaseModule) {
    try {
      await databaseModule.getDatabase().dropDatabase();
    } catch (error) {
      console.error(
        "Failed to drop temporary test database:",
        error.message
      );
    }

    await databaseModule.closeDatabase();
  }
}
