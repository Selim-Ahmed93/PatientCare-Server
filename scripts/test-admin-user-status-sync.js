import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";

// Use an isolated temporary database on the configured MongoDB cluster.
const testDatabaseName = `pc02_test_${Date.now()}_${Math.floor(
  Math.random() * 10000
)}`;

process.env.DB_NAME = testDatabaseName;

let server = null;
let connected = false;
let databaseModule = null;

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
  databaseModule = await import("../src/config/database.js");

  const { connectDatabase, getDatabase } = databaseModule;

  const { COLLECTIONS } = await import(
    "../src/database/collection-names.js"
  );

  const { createApp } = await import("../src/app.js");

  const database = await connectDatabase();
  connected = true;

  const users = database.collection("user");
  const doctorProfiles = database.collection(
    COLLECTIONS.DOCTOR_PROFILES
  );
  const slots = database.collection(COLLECTIONS.AVAILABILITY_SLOTS);
  const appointments = database.collection(
    COLLECTIONS.APPOINTMENTS
  );
  const auditLogs = database.collection(
    COLLECTIONS.ADMIN_AUDIT_LOGS
  );

  const now = new Date();

  const adminUserId = new ObjectId();
  const patientUserId = new ObjectId();
  const ordinaryUserId = new ObjectId();
  const approvedDoctorUserId = new ObjectId();
  const pendingDoctorUserId = new ObjectId();
  const rejectedDoctorUserId = new ObjectId();
  const doctorSpecificUserId = new ObjectId();
  const precedenceDoctorUserId = new ObjectId();
  const eligibleDoctorUserId = new ObjectId();
  const legacyDoctorUserId = new ObjectId();
  const legacyMissingUserAuditDoctorUserId = new ObjectId();
  const blockedDoctorUserId = new ObjectId();
  const rollbackDoctorUserId = new ObjectId();
  const departmentId = new ObjectId();

  const approvedProfileId = new ObjectId();
  const pendingProfileId = new ObjectId();
  const rejectedProfileId = new ObjectId();
  const doctorSpecificProfileId = new ObjectId();
  const precedenceProfileId = new ObjectId();
  const eligibleProfileId = new ObjectId();
  const legacyProfileId = new ObjectId();
  const legacyMissingUserAuditProfileId = new ObjectId();
  const blockedProfileId = new ObjectId();
  const rollbackProfileId = new ObjectId();
  const legacySuspendedAt = new Date(now.getTime() - 5 * 60 * 1000);
  const legacyMissingUserAuditSuspendedAt = new Date(
    now.getTime() - 10 * 60 * 1000
  );

  const baseUser = (id, name, email, role = "USER") => ({
    _id: id,
    name,
    email,
    role,
    status: "ACTIVE",
    createdAt: now,
    updatedAt: now,
  });

  await users.insertMany([
    baseUser(adminUserId, "Admin User", "admin@test.local", "ADMIN"),
    baseUser(patientUserId, "Patient User", "patient@test.local"),
    baseUser(ordinaryUserId, "Ordinary User", "ordinary@test.local"),
    baseUser(
      approvedDoctorUserId,
      "Approved Doctor",
      "approved@test.local"
    ),
    baseUser(
      pendingDoctorUserId,
      "Pending Doctor",
      "pending@test.local"
    ),
    baseUser(
      rejectedDoctorUserId,
      "Rejected Doctor",
      "rejected@test.local"
    ),
    baseUser(
      doctorSpecificUserId,
      "Doctor Specific",
      "doctor-specific@test.local",
      "OPERATOR"
    ),
    baseUser(
      precedenceDoctorUserId,
      "Precedence Doctor",
      "precedence@test.local",
      "OPERATOR"
    ),
    baseUser(
      eligibleDoctorUserId,
      "Eligible Doctor",
      "eligible@test.local",
      "OPERATOR"
    ),
    {
      ...baseUser(
        legacyDoctorUserId,
        "Legacy Doctor",
        "legacy@test.local",
        "OPERATOR"
      ),
      status: "SUSPENDED",
    },
    {
      ...baseUser(
        legacyMissingUserAuditDoctorUserId,
        "Legacy Missing User Audit Doctor",
        "legacy-missing-user-audit@test.local",
        "OPERATOR"
      ),
      status: "SUSPENDED",
    },
    {
      ...baseUser(
        blockedDoctorUserId,
        "Blocked Doctor",
        "blocked@test.local",
        "OPERATOR"
      ),
      status: "SUSPENDED",
    },
    baseUser(
      rollbackDoctorUserId,
      "Rollback Doctor",
      "rollback@test.local",
      "OPERATOR"
    ),
  ]);

  await database.collection(COLLECTIONS.DEPARTMENTS).insertOne({
    _id: departmentId,
    name: "Cardiology",
    slug: "cardiology",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });

  const baseProfile = ({
    _id,
    userId,
    verificationStatus = "APPROVED",
    accountStatus = "ACTIVE",
  }) => ({
    _id,
    userId: userId.toString(),
    professionalTitle: "Cardiologist",
    specialization: "General Cardiology",
    departmentId,
    consultationFee: 500,
    consultationModes: ["ONLINE", "IN_PERSON"],
    verificationStatus,
    accountStatus,
    isVerified: verificationStatus === "APPROVED",
    verificationDocuments: [],
    slotWriteVersion: 0,
    createdAt: now,
    updatedAt: now,
  });

  await doctorProfiles.insertMany([
    baseProfile({
      _id: approvedProfileId,
      userId: approvedDoctorUserId,
    }),
    baseProfile({
      _id: pendingProfileId,
      userId: pendingDoctorUserId,
      verificationStatus: "PENDING",
    }),
    baseProfile({
      _id: rejectedProfileId,
      userId: rejectedDoctorUserId,
      verificationStatus: "REJECTED",
    }),
    baseProfile({
      _id: doctorSpecificProfileId,
      userId: doctorSpecificUserId,
    }),
    baseProfile({
      _id: precedenceProfileId,
      userId: precedenceDoctorUserId,
    }),
    baseProfile({
      _id: eligibleProfileId,
      userId: eligibleDoctorUserId,
    }),
    {
      ...baseProfile({
        _id: legacyProfileId,
        userId: legacyDoctorUserId,
        accountStatus: "SUSPENDED",
      }),
      suspensionReason: "Legacy audited clinical suspension",
      suspendedBy: adminUserId.toString(),
      suspendedAt: legacySuspendedAt,
      userStatusSuspended: false,
    },
    {
      ...baseProfile({
        _id: legacyMissingUserAuditProfileId,
        userId: legacyMissingUserAuditDoctorUserId,
        accountStatus: "SUSPENDED",
      }),
      suspensionReason: "Legacy suspension without user audit",
      suspendedBy: adminUserId.toString(),
      suspendedAt: legacyMissingUserAuditSuspendedAt,
      userStatusSuspended: false,
    },
    {
      ...baseProfile({
        _id: blockedProfileId,
        userId: blockedDoctorUserId,
        accountStatus: "SUSPENDED",
      }),
      suspensionReason: "Pre-existing doctor suspension",
      suspendedBy: adminUserId,
      suspendedAt: now,
      userStatusSuspended: false,
    },
    baseProfile({
      _id: rollbackProfileId,
      userId: rollbackDoctorUserId,
    }),
  ]);

  await auditLogs.insertMany([
    {
      adminId: adminUserId.toString(),
      action: "USER_STATUS_UPDATED",
      targetType: "USER",
      targetId: legacyDoctorUserId,
      before: { status: "SUSPENDED" },
      after: { status: "ACTIVE" },
      reason: "Legacy account activation",
      createdAt: new Date(legacySuspendedAt.getTime() - 60 * 1000),
    },
    {
      adminId: adminUserId.toString(),
      action: "DOCTOR_SUSPENDED",
      targetType: "DOCTOR_PROFILE",
      targetId: legacyProfileId,
      before: {
        verificationStatus: "APPROVED",
        accountStatus: "ACTIVE",
        role: "OPERATOR",
        userStatus: "ACTIVE",
      },
      after: {
        verificationStatus: "APPROVED",
        accountStatus: "SUSPENDED",
        role: "OPERATOR",
        userStatus: "SUSPENDED",
      },
      reason: "Legacy audited clinical suspension",
      createdAt: legacySuspendedAt,
    },
    {
      adminId: adminUserId.toString(),
      action: "DOCTOR_SUSPENDED",
      targetType: "DOCTOR_PROFILE",
      targetId: legacyMissingUserAuditProfileId,
      before: {
        verificationStatus: "APPROVED",
        accountStatus: "ACTIVE",
        role: "OPERATOR",
        userStatus: "ACTIVE",
      },
      after: {
        verificationStatus: "APPROVED",
        accountStatus: "SUSPENDED",
        role: "OPERATOR",
        userStatus: "SUSPENDED",
      },
      reason: "Legacy suspension without user audit",
      createdAt: legacyMissingUserAuditSuspendedAt,
    },
  ]);

  const futureStart = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
  futureStart.setUTCHours(9, 0, 0, 0);

  const approvedSlotId = new ObjectId();
  const precedenceSlotId = new ObjectId();
  const eligibleSlotId = new ObjectId();

  const makeSlot = (slotId, doctorId) => ({
    _id: slotId,
    doctorId,
    dateKey: futureStart.toISOString().slice(0, 10),
    timeZone: "UTC",
    startAt: futureStart,
    endAt: new Date(futureStart.getTime() + 60 * 60 * 1000),
    consultationFee: 500,
    consultationMode: "ONLINE",
    status: "AVAILABLE",
    createdAt: now,
    updatedAt: now,
  });

  await slots.insertMany([
    makeSlot(approvedSlotId, approvedProfileId),
    makeSlot(precedenceSlotId, precedenceProfileId),
    makeSlot(eligibleSlotId, eligibleProfileId),
  ]);

  const sessions = new Map();
  sessions.set(
    "admin",
    createSessionUser({
      _id: adminUserId,
      name: "Admin User",
      email: "admin@test.local",
      role: "ADMIN",
      status: "ACTIVE",
    })
  );
  sessions.set(
    "patient",
    createSessionUser({
      _id: patientUserId,
      name: "Patient User",
      email: "patient@test.local",
      role: "USER",
      status: "ACTIVE",
    })
  );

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

    let body;

    if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method || "GET",
      headers,
      body,
    });

    let parsedBody = null;

    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = null;
    }

    return { status: response.status, body: parsedBody };
  };

  const getUser = (userId) => users.findOne({ _id: userId });
  const getProfile = (profileId) =>
    doctorProfiles.findOne({ _id: profileId });

  const publicSlotCount = async (profileId) => {
    const response = await request(
      `/api/v1/slots/available?doctorId=${profileId.toString()}`
    );
    expectStatus(response, 200, "Public slot discovery");
    return response.body.data.pagination.total;
  };

  // Validation remains intact.
  let response = await request(
    `/api/v1/admin/users/${ordinaryUserId.toString()}/status`,
    "admin",
    { method: "PATCH", body: { status: "INVALID_STATUS" } }
  );
  expectStatus(response, 400, "Invalid user status");

  // 1. Suspending an ordinary user without a doctor profile.
  response = await request(
    `/api/v1/admin/users/${ordinaryUserId.toString()}/status`,
    "admin",
    {
      method: "PATCH",
      body: { status: "SUSPENDED", reason: "Abuse investigation" },
    }
  );
  expectStatus(response, 200, "Suspend ordinary user");

  let ordinaryUser = await getUser(ordinaryUserId);
  assert.equal(ordinaryUser.status, "SUSPENDED");

  const ordinaryProfile = await doctorProfiles.findOne({
    $or: [
      { userId: ordinaryUserId },
      { userId: ordinaryUserId.toString() },
    ],
  });
  assert.equal(ordinaryProfile, null);

  const ordinaryAudit = await auditLogs.findOne({
    action: "USER_STATUS_UPDATED",
    targetType: "USER",
    targetId: ordinaryUserId,
  });
  assert.ok(ordinaryAudit, "Ordinary user suspension audit log missing");

  console.log("PASS: Suspend ordinary user without doctor profile");

  // Doctor is initially publicly discoverable.
  assert.equal(
    await publicSlotCount(approvedProfileId),
    1,
    "Approved active doctor's slot should be publicly discoverable"
  );

  // 2. Suspending an approved doctor synchronizes profile status.
  response = await request(
    `/api/v1/admin/users/${approvedDoctorUserId.toString()}/status`,
    "admin",
    {
      method: "PATCH",
      body: { status: "SUSPENDED", reason: "Payment abuse" },
    }
  );
  expectStatus(response, 200, "Suspend approved doctor");

  let approvedUser = await getUser(approvedDoctorUserId);
  let approvedProfile = await getProfile(approvedProfileId);
  assert.equal(approvedUser.status, "SUSPENDED");
  assert.equal(approvedProfile.accountStatus, "SUSPENDED");
  assert.equal(approvedProfile.userStatusSuspended, true);
  assert.equal(approvedProfile.verificationStatus, "APPROVED");

  console.log("PASS: Suspend approved doctor synchronizes profile");

  // 3. Suspended doctors are excluded from public slot discovery.
  assert.equal(
    await publicSlotCount(approvedProfileId),
    0,
    "Suspended doctor must be excluded from public slot discovery"
  );

  response = await request(
    `/api/v1/slots/doctor/${approvedProfileId.toString()}`
  );
  expectStatus(
    response,
    404,
    "Suspended doctor-specific public slot route"
  );

  console.log("PASS: Suspended doctor excluded from public slot discovery");

  // 4. New appointment booking rejects suspended doctors.
  response = await request("/api/v1/appointments", "patient", {
    method: "POST",
    body: { slotId: approvedSlotId.toString() },
  });
  expectStatus(response, 403, "Book appointment with suspended doctor");
  assert.equal(response.body.message, "Doctor is not approved or active.");

  const slotAfterRejectedBooking = await slots.findOne({
    _id: approvedSlotId,
  });
  assert.equal(slotAfterRejectedBooking.status, "AVAILABLE");

  const appointmentCount = await appointments.countDocuments({
    doctorId: approvedProfileId,
  });
  assert.equal(appointmentCount, 0);

  console.log("PASS: Appointment booking rejects suspended doctor");

  // 5. Reactivating an eligible doctor restores availability.
  response = await request(
    `/api/v1/admin/users/${approvedDoctorUserId.toString()}/status`,
    "admin",
    {
      method: "PATCH",
      body: { status: "ACTIVE", reason: "Investigation cleared" },
    }
  );
  expectStatus(response, 200, "Reactivate eligible doctor");

  approvedUser = await getUser(approvedDoctorUserId);
  approvedProfile = await getProfile(approvedProfileId);
  assert.equal(approvedUser.status, "ACTIVE");
  assert.equal(approvedProfile.accountStatus, "ACTIVE");
  assert.equal(approvedProfile.userStatusSuspended, false);
  assert.equal(
    await publicSlotCount(approvedProfileId),
    1,
    "Reactivated doctor's slot should be publicly discoverable again"
  );

  console.log("PASS: Reactivate eligible doctor restores availability");

  // 6. PENDING and REJECTED doctors must not become active through
  // general user reactivation.
  for (const scenario of [
    {
      label: "PENDING",
      userId: pendingDoctorUserId,
      profileId: pendingProfileId,
    },
    {
      label: "REJECTED",
      userId: rejectedDoctorUserId,
      profileId: rejectedProfileId,
    },
  ]) {
    response = await request(
      `/api/v1/admin/users/${scenario.userId.toString()}/status`,
      "admin",
      {
        method: "PATCH",
        body: { status: "SUSPENDED", reason: "General suspension" },
      }
    );
    expectStatus(
      response,
      200,
      `Suspend ${scenario.label} doctor user`
    );

    let profile = await getProfile(scenario.profileId);
    assert.equal(profile.accountStatus, "SUSPENDED");

    response = await request(
      `/api/v1/admin/users/${scenario.userId.toString()}/status`,
      "admin",
      {
        method: "PATCH",
        body: { status: "ACTIVE", reason: "General reactivation" },
      }
    );
    expectStatus(
      response,
      200,
      `Reactivate ${scenario.label} doctor user`
    );

    const user = await getUser(scenario.userId);
    profile = await getProfile(scenario.profileId);
    assert.equal(user.status, "ACTIVE");
    assert.equal(
      profile.accountStatus,
      "SUSPENDED",
      `${scenario.label} doctor profile must remain suspended`
    );
    assert.equal(profile.verificationStatus, scenario.label);
  }

  console.log(
    "PASS: PENDING and REJECTED doctors stay suspended after user reactivation"
  );

  // 7. Doctor-specific suspension is preserved by general user reactivation.
  response = await request(
    `/api/v1/admin/doctors/${doctorSpecificProfileId.toString()}/suspend`,
    "admin",
    {
      method: "PATCH",
      body: { reason: "Clinical policy suspension" },
    }
  );
  expectStatus(response, 200, "Doctor-specific suspension");

  let doctorSpecificProfile = await getProfile(
    doctorSpecificProfileId
  );
  assert.equal(doctorSpecificProfile.accountStatus, "SUSPENDED");
  assert.equal(
    doctorSpecificProfile.suspensionReason,
    "Clinical policy suspension"
  );
  assert.equal(doctorSpecificProfile.userStatusSuspended, false);
  assert.equal(doctorSpecificProfile.doctorStatusSuspended, true);

  response = await request(
    `/api/v1/admin/users/${doctorSpecificUserId.toString()}/status`,
    "admin",
    {
      method: "PATCH",
      body: { status: "ACTIVE", reason: "General account reactivation" },
    }
  );
  expectStatus(
    response,
    200,
    "Reactivate user with doctor-specific suspension"
  );

  const doctorSpecificUser = await getUser(doctorSpecificUserId);
  doctorSpecificProfile = await getProfile(doctorSpecificProfileId);
  assert.equal(doctorSpecificUser.status, "ACTIVE");
  assert.equal(
    doctorSpecificProfile.accountStatus,
    "SUSPENDED",
    "Doctor-specific suspension must not be removed"
  );
  assert.equal(doctorSpecificProfile.doctorStatusSuspended, true);
  assert.equal(
    doctorSpecificProfile.suspensionReason,
    "Clinical policy suspension"
  );

  // General suspend/reactivate must also not clear an existing
  // doctor-specific suspension.
  response = await request(
    `/api/v1/admin/users/${doctorSpecificUserId.toString()}/status`,
    "admin",
    {
      method: "PATCH",
      body: { status: "SUSPENDED", reason: "General suspension" },
    }
  );
  expectStatus(response, 200, "General suspend of doctor-specific case");

  doctorSpecificProfile = await getProfile(doctorSpecificProfileId);
  assert.equal(doctorSpecificProfile.accountStatus, "SUSPENDED");
  assert.equal(doctorSpecificProfile.userStatusSuspended, true);
  assert.equal(doctorSpecificProfile.doctorStatusSuspended, true);
  assert.equal(
    doctorSpecificProfile.suspensionReason,
    "Clinical policy suspension"
  );

  response = await request(
    `/api/v1/admin/users/${doctorSpecificUserId.toString()}/status`,
    "admin",
    {
      method: "PATCH",
      body: { status: "ACTIVE", reason: "General reactivation" },
    }
  );
  expectStatus(response, 200, "General reactivate of doctor-specific case");

  doctorSpecificProfile = await getProfile(doctorSpecificProfileId);
  assert.equal(
    doctorSpecificProfile.accountStatus,
    "SUSPENDED",
    "Existing doctor-specific suspension must remain preserved"
  );
  assert.equal(doctorSpecificProfile.userStatusSuspended, false);
  assert.equal(doctorSpecificProfile.doctorStatusSuspended, true);
  assert.equal(
    doctorSpecificProfile.suspensionReason,
    "Clinical policy suspension"
  );

  console.log("PASS: Doctor-specific suspension preserved");

  // 8. General user suspension takes precedence over doctor-specific
  // reactivation and later doctor-specific transitions.
  response = await request(
    `/api/v1/admin/users/${precedenceDoctorUserId.toString()}/status`,
    "admin",
    {
      method: "PATCH",
      body: {
        status: "SUSPENDED",
        reason: "General account suspension",
      },
    }
  );
  expectStatus(
    response,
    200,
    "General suspend of precedence doctor user"
  );

  let precedenceUser = await getUser(precedenceDoctorUserId);
  let precedenceProfile = await getProfile(precedenceProfileId);
  assert.equal(precedenceUser.status, "SUSPENDED");
  assert.equal(precedenceProfile.accountStatus, "SUSPENDED");
  assert.equal(precedenceProfile.userStatusSuspended, true);
  assert.equal(precedenceProfile.verificationStatus, "APPROVED");
  assert.equal(await publicSlotCount(precedenceProfileId), 0);

  response = await request(
    `/api/v1/admin/doctors/${precedenceProfileId.toString()}/reactivate`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(
    response,
    409,
    "Doctor-specific reactivation after general suspension"
  );
  assert.equal(
    response.body.message,
    "Cannot reactivate doctor while the associated user account is suspended."
  );

  precedenceUser = await getUser(precedenceDoctorUserId);
  precedenceProfile = await getProfile(precedenceProfileId);
  assert.equal(precedenceUser.status, "SUSPENDED");
  assert.equal(precedenceProfile.accountStatus, "SUSPENDED");
  assert.equal(precedenceProfile.userStatusSuspended, true);
  assert.equal(await publicSlotCount(precedenceProfileId), 0);

  response = await request("/api/v1/appointments", "patient", {
    method: "POST",
    body: { slotId: precedenceSlotId.toString() },
  });
  expectStatus(
    response,
    403,
    "Booking after blocked doctor-specific reactivation"
  );
  assert.equal(response.body.message, "Doctor is not approved or active.");

  response = await request(
    `/api/v1/admin/doctors/${precedenceProfileId.toString()}/suspend`,
    "admin",
    {
      method: "PATCH",
      body: { reason: "Doctor-specific suspension attempt" },
    }
  );
  expectStatus(
    response,
    409,
    "Doctor-specific suspension after general suspension"
  );
  assert.equal(
    response.body.message,
    "Only active approved doctors can be suspended."
  );

  response = await request(
    `/api/v1/admin/doctors/${precedenceProfileId.toString()}/reactivate`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(
    response,
    409,
    "Doctor-specific reactivation after blocked suspension"
  );

  precedenceUser = await getUser(precedenceDoctorUserId);
  precedenceProfile = await getProfile(precedenceProfileId);
  assert.equal(precedenceUser.status, "SUSPENDED");
  assert.equal(precedenceProfile.accountStatus, "SUSPENDED");
  assert.equal(precedenceProfile.userStatusSuspended, true);
  assert.equal(await publicSlotCount(precedenceProfileId), 0);
  assert.equal(
    await appointments.countDocuments({ doctorId: precedenceProfileId }),
    0
  );
  assert.equal(
    (await slots.findOne({ _id: precedenceSlotId })).status,
    "AVAILABLE"
  );
  assert.equal(
    await auditLogs.countDocuments({
      action: "DOCTOR_REACTIVATED",
      targetId: precedenceProfileId,
    }),
    0,
    "Blocked doctor-specific reactivation must not create an audit log"
  );
  assert.equal(
    await auditLogs.countDocuments({
      action: "DOCTOR_SUSPENDED",
      targetId: precedenceProfileId,
    }),
    0,
    "Blocked doctor-specific suspension must not create an audit log"
  );

  console.log(
    "PASS: General user suspension takes precedence over doctor-specific reactivation"
  );

  // 9. Doctor-specific suspension remains independent after general user
  // reactivation, and eligible doctor-specific reactivation succeeds.
  response = await request(
    `/api/v1/admin/doctors/${eligibleProfileId.toString()}/suspend`,
    "admin",
    {
      method: "PATCH",
      body: { reason: "Independent clinical suspension" },
    }
  );
  expectStatus(
    response,
    200,
    "Doctor-specific suspension of eligible doctor"
  );

  let eligibleUser = await getUser(eligibleDoctorUserId);
  let eligibleProfile = await getProfile(eligibleProfileId);
  assert.equal(eligibleUser.status, "SUSPENDED");
  assert.equal(eligibleProfile.accountStatus, "SUSPENDED");
  assert.equal(eligibleProfile.userStatusSuspended, false);
  assert.equal(await publicSlotCount(eligibleProfileId), 0);

  response = await request(
    `/api/v1/admin/users/${eligibleDoctorUserId.toString()}/status`,
    "admin",
    {
      method: "PATCH",
      body: {
        status: "ACTIVE",
        reason: "General user reactivation",
      },
    }
  );
  expectStatus(
    response,
    200,
    "General user reactivation of doctor-specific case"
  );

  eligibleUser = await getUser(eligibleDoctorUserId);
  eligibleProfile = await getProfile(eligibleProfileId);
  assert.equal(eligibleUser.status, "ACTIVE");
  assert.equal(eligibleProfile.accountStatus, "SUSPENDED");
  assert.equal(eligibleProfile.userStatusSuspended, false);
  assert.equal(
    eligibleProfile.suspensionReason,
    "Independent clinical suspension"
  );
  assert.equal(await publicSlotCount(eligibleProfileId), 0);

  response = await request("/api/v1/appointments", "patient", {
    method: "POST",
    body: { slotId: eligibleSlotId.toString() },
  });
  expectStatus(
    response,
    403,
    "Booking with doctor-specific suspended doctor"
  );
  assert.equal(
    (await slots.findOne({ _id: eligibleSlotId })).status,
    "AVAILABLE"
  );

  response = await request(
    `/api/v1/admin/doctors/${eligibleProfileId.toString()}/reactivate`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(response, 200, "Eligible doctor-specific reactivation");
  assert.equal(response.body.data.accountStatus, "ACTIVE");
  assert.equal(response.body.data.userStatus, "ACTIVE");

  eligibleUser = await getUser(eligibleDoctorUserId);
  eligibleProfile = await getProfile(eligibleProfileId);
  assert.equal(eligibleUser.status, "ACTIVE");
  assert.equal(eligibleProfile.accountStatus, "ACTIVE");
  assert.equal(eligibleProfile.userStatusSuspended, false);
  assert.equal(eligibleProfile.verificationStatus, "APPROVED");
  assert.equal(await publicSlotCount(eligibleProfileId), 1);

  const eligibleReactivateAudit = await auditLogs.findOne({
    action: "DOCTOR_REACTIVATED",
    targetId: eligibleProfileId,
  });
  assert.ok(
    eligibleReactivateAudit,
    "Doctor reactivation audit log must exist"
  );
  assert.equal(
    eligibleReactivateAudit.before?.accountStatus,
    "SUSPENDED"
  );
  assert.equal(eligibleReactivateAudit.after?.accountStatus, "ACTIVE");
  assert.equal(
    await auditLogs.countDocuments({
      action: "DOCTOR_REACTIVATED",
      targetId: eligibleProfileId,
    }),
    1
  );

  console.log(
    "PASS: Eligible doctor-specific reactivation restores availability"
  );

  // 10. Legacy doctor-specific suspensions with matching profile metadata
  // and the latest doctor audit event can be safely reactivated.
  const legacyUserBefore = await getUser(legacyDoctorUserId);
  const legacyProfileBefore = await getProfile(legacyProfileId);
  assert.equal(legacyUserBefore.status, "SUSPENDED");
  assert.equal(legacyProfileBefore.accountStatus, "SUSPENDED");
  assert.equal(legacyProfileBefore.userStatusSuspended, false);
  assert.equal(legacyProfileBefore.doctorStatusSuspended, undefined);

  response = await request(
    `/api/v1/admin/doctors/${legacyProfileId.toString()}/reactivate`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(
    response,
    200,
    "Reactivate audited legacy doctor suspension"
  );
  assert.equal(response.body.data.accountStatus, "ACTIVE");
  assert.equal(response.body.data.userStatus, "ACTIVE");

  const legacyUser = await getUser(legacyDoctorUserId);
  const legacyProfile = await getProfile(legacyProfileId);
  assert.equal(legacyUser.status, "ACTIVE");
  assert.equal(legacyProfile.accountStatus, "ACTIVE");
  assert.equal(legacyProfile.verificationStatus, "APPROVED");
  assert.equal(legacyProfile.doctorStatusSuspended, false);
  assert.equal(legacyProfile.userStatusSuspended, false);

  const legacyReactivateAudit = await auditLogs.findOne({
    action: "DOCTOR_REACTIVATED",
    targetId: legacyProfileId,
  });
  assert.ok(
    legacyReactivateAudit,
    "Legacy doctor reactivation audit log must exist"
  );
  assert.equal(
    legacyReactivateAudit.before?.accountStatus,
    "SUSPENDED"
  );
  assert.equal(legacyReactivateAudit.after?.accountStatus, "ACTIVE");

  console.log(
    "PASS: Audited legacy doctor suspension reactivates safely"
  );

  // 11. Legacy doctor suspensions without matching user-status audit history
  // must fail closed.
  const missingUserAuditBefore = await getUser(
    legacyMissingUserAuditDoctorUserId
  );
  const missingUserAuditProfileBefore = await getProfile(
    legacyMissingUserAuditProfileId
  );
  assert.equal(missingUserAuditBefore.status, "SUSPENDED");
  assert.equal(
    missingUserAuditProfileBefore.accountStatus,
    "SUSPENDED"
  );
  assert.equal(
    missingUserAuditProfileBefore.userStatusSuspended,
    false
  );
  assert.equal(
    missingUserAuditProfileBefore.doctorStatusSuspended,
    undefined
  );

  response = await request(
    `/api/v1/admin/doctors/${legacyMissingUserAuditProfileId.toString()}/reactivate`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(
    response,
    409,
    "Reactivate legacy doctor without user-status audit"
  );
  assert.equal(
    response.body.message,
    "Cannot reactivate doctor while the associated user account is suspended."
  );

  assert.deepEqual(
    await getUser(legacyMissingUserAuditDoctorUserId),
    missingUserAuditBefore,
    "Blocked legacy reactivation must not modify the associated user"
  );
  assert.deepEqual(
    await getProfile(legacyMissingUserAuditProfileId),
    missingUserAuditProfileBefore,
    "Blocked legacy reactivation must not modify the doctor profile"
  );
  assert.equal(
    await auditLogs.countDocuments({
      action: "DOCTOR_REACTIVATED",
      targetId: legacyMissingUserAuditProfileId,
    }),
    0,
    "Blocked legacy reactivation must not create a DOCTOR_REACTIVATED audit log"
  );

  console.log(
    "PASS: Legacy doctor reactivation fails closed without user audit history"
  );

  // 12. An independently suspended user blocks doctor-specific reactivation
  // even when the profile suspension marker is false.
  const blockedUserBefore = await getUser(blockedDoctorUserId);
  const blockedProfileBefore = await getProfile(blockedProfileId);
  assert.equal(blockedUserBefore.status, "SUSPENDED");
  assert.equal(blockedProfileBefore.accountStatus, "SUSPENDED");
  assert.equal(blockedProfileBefore.userStatusSuspended, false);
  assert.notEqual(blockedProfileBefore.doctorStatusSuspended, true);

  response = await request(
    `/api/v1/admin/doctors/${blockedProfileId.toString()}/reactivate`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(
    response,
    409,
    "Reactivate with suspended user and marker false"
  );
  assert.equal(
    response.body.message,
    "Cannot reactivate doctor while the associated user account is suspended."
  );

  assert.deepEqual(
    await getUser(blockedDoctorUserId),
    blockedUserBefore,
    "Blocked reactivation must not modify the associated user"
  );
  assert.deepEqual(
    await getProfile(blockedProfileId),
    blockedProfileBefore,
    "Blocked reactivation must not modify the doctor profile"
  );
  assert.equal(
    await auditLogs.countDocuments({
      action: "DOCTOR_REACTIVATED",
      targetId: blockedProfileId,
    }),
    0,
    "Blocked reactivation must not create a DOCTOR_REACTIVATED audit log"
  );

  console.log(
    "PASS: Suspended user blocks doctor reactivation when marker is false"
  );

  // 13. Transaction rollback leaves both user and doctor profile unchanged.
  await auditLogs.createIndex(
    { action: 1, targetId: 1, reason: 1 },
    { unique: true }
  );

  await auditLogs.insertOne({
    adminId: adminUserId,
    action: "USER_STATUS_UPDATED",
    targetType: "USER",
    targetId: rollbackDoctorUserId,
    before: { status: "ACTIVE" },
    after: { status: "SUSPENDED" },
    reason: "Should roll back",
    createdAt: now,
  });

  response = await request(
    `/api/v1/admin/users/${rollbackDoctorUserId.toString()}/status`,
    "admin",
    {
      method: "PATCH",
      body: { status: "SUSPENDED", reason: "Should roll back" },
    }
  );
  expectStatus(response, 500, "Failed audit insert rolls back transaction");

  const rollbackUser = await getUser(rollbackDoctorUserId);
  const rollbackProfile = await getProfile(rollbackProfileId);
  assert.equal(rollbackUser.status, "ACTIVE");
  assert.equal(rollbackProfile.accountStatus, "ACTIVE");
  assert.notEqual(rollbackProfile.userStatusSuspended, true);

  const rollbackAuditCount = await auditLogs.countDocuments({
    action: "USER_STATUS_UPDATED",
    targetType: "USER",
    targetId: rollbackDoctorUserId,
  });
  assert.equal(rollbackAuditCount, 1);

  console.log("PASS: Transaction rollback keeps user and doctor consistent");
  console.log("All PC-02 user/doctor status sync tests passed.");
};

try {
  await run();
} catch (error) {
  console.error("PC-02 status sync test failed:", error);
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
