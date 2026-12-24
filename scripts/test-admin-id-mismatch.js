import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";

// Use an isolated temporary database on the configured MongoDB cluster.
const testDatabaseName = `admin_id_test_${Date.now()}_${Math.floor(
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

  const { connectDatabase, getDatabase, closeDatabase } =
    databaseModule;

  const { COLLECTIONS } = await import(
    "../src/database/collection-names.js"
  );

  const { createApp } = await import("../src/app.js");

  const database = await connectDatabase();
  connected = true;

  const now = new Date();

  const adminUserId = new ObjectId();
  const pendingCandidateUserId = new ObjectId();
  const rejectCandidateUserId = new ObjectId();
  const approvedDoctorUserId = new ObjectId();
  const eligibleDoctorUserId = new ObjectId();
  const ineligibleDoctorUserId = new ObjectId();
  const departmentId = new ObjectId();

  const pendingProfileId = new ObjectId();
  const rejectProfileId = new ObjectId();
  const approvedProfileId = new ObjectId();
  const eligibleProfileId = new ObjectId();
  const ineligibleProfileId = new ObjectId();

  const users = [
    {
      _id: adminUserId,
      name: "Admin User",
      email: "admin@test.local",
      role: "ADMIN",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: pendingCandidateUserId,
      name: "Pending Doctor",
      email: "pending@test.local",
      role: "USER",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: rejectCandidateUserId,
      name: "Reject Doctor",
      email: "reject@test.local",
      role: "USER",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: approvedDoctorUserId,
      name: "Approved Doctor",
      email: "approved@test.local",
      role: "OPERATOR",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: eligibleDoctorUserId,
      name: "Eligible Doctor",
      email: "eligible@test.local",
      role: "USER",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: ineligibleDoctorUserId,
      name: "Ineligible Doctor",
      email: "ineligible@test.local",
      role: "USER",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    },
  ];

  await database.collection("user").insertMany(users);

  await database.collection(COLLECTIONS.DEPARTMENTS).insertOne({
    _id: departmentId,
    name: "Cardiology",
    slug: "cardiology",
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });

  // BetterAuth users use ObjectId _id; doctorProfiles.userId is stored as a
  // string. This reproduces the PC-01/PC-06 ID mismatch.
  await database
    .collection(COLLECTIONS.DOCTOR_PROFILES)
    .insertMany([
      {
        _id: pendingProfileId,
        userId: pendingCandidateUserId.toString(),
        professionalTitle: "Cardiologist",
        specialization: "Interventional Cardiology",
        departmentId,
        verificationStatus: "PENDING",
        accountStatus: "ACTIVE",
        isVerified: false,
        verificationDocuments: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: rejectProfileId,
        userId: rejectCandidateUserId.toString(),
        professionalTitle: "Cardiologist",
        specialization: "General Cardiology",
        departmentId,
        verificationStatus: "PENDING",
        accountStatus: "ACTIVE",
        isVerified: false,
        verificationDocuments: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: approvedProfileId,
        userId: approvedDoctorUserId.toString(),
        professionalTitle: "Cardiologist",
        specialization: "Heart Failure",
        departmentId,
        verificationStatus: "APPROVED",
        accountStatus: "ACTIVE",
        isVerified: true,
        verificationDocuments: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: eligibleProfileId,
        userId: eligibleDoctorUserId.toString(),
        professionalTitle: "Cardiologist",
        specialization: "Electrophysiology",
        departmentId,
        verificationStatus: "APPROVED",
        accountStatus: "ACTIVE",
        isVerified: true,
        verificationDocuments: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: ineligibleProfileId,
        userId: ineligibleDoctorUserId.toString(),
        professionalTitle: "Cardiologist",
        specialization: "Preventive Cardiology",
        departmentId,
        verificationStatus: "PENDING",
        accountStatus: "ACTIVE",
        isVerified: false,
        verificationDocuments: [],
        createdAt: now,
        updatedAt: now,
      },
    ]);

  const sessions = new Map();

  sessions.set("admin", createSessionUser(users[0]));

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

  const getUser = (userId) =>
    database.collection("user").findOne({ _id: userId });

  const getProfile = (profileId) =>
    database
      .collection(COLLECTIONS.DOCTOR_PROFILES)
      .findOne({ _id: profileId });

  const getAuditLog = ({ action, targetType, targetId }) =>
    database.collection(COLLECTIONS.ADMIN_AUDIT_LOGS).findOne({
      action,
      targetType,
      targetId,
    });

  // PC-01: Admin can retrieve doctor verification details.
  let response = await request(
    `/api/v1/admin/doctors/${pendingProfileId.toString()}`,
    "admin"
  );
  expectStatus(response, 200, "PC-01 get doctor verification details");
  assert.equal(response.body.data.user._id, pendingCandidateUserId.toString());
  assert.equal(response.body.data.user.email, "pending@test.local");
  assert.equal(response.body.data.profile._id, pendingProfileId.toString());
  assert.equal(response.body.data.department.name, "Cardiology");

  console.log("PASS: PC-01 admin retrieves doctor verification details");

  // PC-01: Approve.
  response = await request(
    `/api/v1/admin/doctors/${pendingProfileId.toString()}/approve`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(response, 200, "PC-01 approve doctor");
  assert.equal(response.body.data.verificationStatus, "APPROVED");
  assert.equal(response.body.data.role, "OPERATOR");
  assert.equal(response.body.data.userStatus, "ACTIVE");

  let user = await getUser(pendingCandidateUserId);
  let profile = await getProfile(pendingProfileId);
  assert.equal(user.role, "OPERATOR");
  assert.equal(user.status, "ACTIVE");
  assert.equal(profile.verificationStatus, "APPROVED");
  assert.equal(profile.isVerified, true);
  assert.equal(String(profile.reviewedBy), adminUserId.toString());

  let auditLog = await getAuditLog({
    action: "DOCTOR_APPROVED",
    targetType: "DOCTOR_PROFILE",
    targetId: pendingProfileId,
  });
  assert.ok(auditLog, "PC-01 approve audit log must exist");
  assert.equal(String(auditLog.adminId), adminUserId.toString());
  assert.equal(auditLog.before.role, "USER");
  assert.equal(auditLog.after.role, "OPERATOR");

  // Invalid approve transition still fails.
  response = await request(
    `/api/v1/admin/doctors/${pendingProfileId.toString()}/approve`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(response, 409, "PC-01 approve already approved doctor");

  console.log("PASS: PC-01 approve doctor and audit log");

  // PC-01: Reject requires a reason, then succeeds.
  response = await request(
    `/api/v1/admin/doctors/${rejectProfileId.toString()}/reject`,
    "admin",
    { method: "PATCH", body: {} }
  );
  expectStatus(response, 400, "PC-01 reject doctor without reason");

  profile = await getProfile(rejectProfileId);
  assert.equal(profile.verificationStatus, "PENDING");

  response = await request(
    `/api/v1/admin/doctors/${rejectProfileId.toString()}/reject`,
    "admin",
    { method: "PATCH", body: { reason: "Documents are unreadable" } }
  );
  expectStatus(response, 200, "PC-01 reject doctor");
  assert.equal(response.body.data.verificationStatus, "REJECTED");

  user = await getUser(rejectCandidateUserId);
  profile = await getProfile(rejectProfileId);
  assert.equal(user.role, "USER");
  assert.equal(profile.verificationStatus, "REJECTED");
  assert.equal(profile.isVerified, false);
  assert.equal(profile.rejectionReason, "Documents are unreadable");

  auditLog = await getAuditLog({
    action: "DOCTOR_REJECTED",
    targetType: "DOCTOR_PROFILE",
    targetId: rejectProfileId,
  });
  assert.ok(auditLog, "PC-01 reject audit log must exist");
  assert.equal(auditLog.reason, "Documents are unreadable");

  console.log("PASS: PC-01 reject doctor and audit log");

  // PC-01: Suspend then reactivate.
  response = await request(
    `/api/v1/admin/doctors/${approvedProfileId.toString()}/suspend`,
    "admin",
    { method: "PATCH", body: { reason: "Policy violation" } }
  );
  expectStatus(response, 200, "PC-01 suspend doctor");
  assert.equal(response.body.data.accountStatus, "SUSPENDED");
  assert.equal(response.body.data.userStatus, "SUSPENDED");

  user = await getUser(approvedDoctorUserId);
  profile = await getProfile(approvedProfileId);
  assert.equal(user.status, "SUSPENDED");
  assert.equal(profile.accountStatus, "SUSPENDED");
  assert.equal(profile.suspensionReason, "Policy violation");

  auditLog = await getAuditLog({
    action: "DOCTOR_SUSPENDED",
    targetType: "DOCTOR_PROFILE",
    targetId: approvedProfileId,
  });
  assert.ok(auditLog, "PC-01 suspend audit log must exist");
  assert.equal(auditLog.before.userStatus, "ACTIVE");
  assert.equal(auditLog.after.userStatus, "SUSPENDED");

  response = await request(
    `/api/v1/admin/doctors/${approvedProfileId.toString()}/reactivate`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(response, 200, "PC-01 reactivate doctor");
  assert.equal(response.body.data.accountStatus, "ACTIVE");
  assert.equal(response.body.data.userStatus, "ACTIVE");

  user = await getUser(approvedDoctorUserId);
  profile = await getProfile(approvedProfileId);
  assert.equal(user.status, "ACTIVE");
  assert.equal(profile.accountStatus, "ACTIVE");
  assert.equal(profile.suspensionReason, null);

  auditLog = await getAuditLog({
    action: "DOCTOR_REACTIVATED",
    targetType: "DOCTOR_PROFILE",
    targetId: approvedProfileId,
  });
  assert.ok(auditLog, "PC-01 reactivate audit log must exist");
  assert.equal(auditLog.before.userStatus, "SUSPENDED");
  assert.equal(auditLog.after.userStatus, "ACTIVE");

  // Invalid reactivate transition still fails.
  response = await request(
    `/api/v1/admin/doctors/${approvedProfileId.toString()}/reactivate`,
    "admin",
    { method: "PATCH" }
  );
  expectStatus(response, 409, "PC-01 reactivate active doctor");

  console.log("PASS: PC-01 suspend/reactivate and audit logs");

  // PC-06: Admin user details include associated doctor profile.
  response = await request(
    `/api/v1/admin/users/${eligibleDoctorUserId.toString()}`,
    "admin"
  );
  expectStatus(response, 200, "PC-06 get admin user details");
  assert.equal(response.body.data.user.id, eligibleDoctorUserId.toString());
  assert.ok(
    response.body.data.doctorProfile,
    "PC-06 doctor profile must be included"
  );
  assert.equal(response.body.data.doctorProfile.verificationStatus, "APPROVED");
  assert.equal(response.body.data.doctorProfile.accountStatus, "ACTIVE");
  assert.equal(
    response.body.data.doctorProfile.professionalTitle,
    "Cardiologist"
  );

  console.log("PASS: PC-06 admin user details include doctor profile");

  // PC-06: Eligible doctor promotion succeeds.
  response = await request(
    `/api/v1/admin/users/${eligibleDoctorUserId.toString()}/role`,
    "admin",
    {
      method: "PATCH",
      body: { role: "OPERATOR", reason: "Verified doctor" },
    }
  );
  expectStatus(response, 200, "PC-06 promote eligible doctor");
  assert.equal(response.body.data.userId, eligibleDoctorUserId.toString());
  assert.equal(response.body.data.role, "OPERATOR");

  user = await getUser(eligibleDoctorUserId);
  assert.equal(user.role, "OPERATOR");

  auditLog = await getAuditLog({
    action: "USER_ROLE_UPDATED",
    targetType: "USER",
    targetId: eligibleDoctorUserId,
  });
  assert.ok(auditLog, "PC-06 role update audit log must exist");
  assert.equal(String(auditLog.adminId), adminUserId.toString());
  assert.equal(auditLog.before.role, "USER");
  assert.equal(auditLog.after.role, "OPERATOR");
  assert.equal(auditLog.reason, "Verified doctor");

  console.log("PASS: PC-06 eligible doctor promotion and audit log");

  // PC-06: Ineligible doctor promotion returns intended error.
  response = await request(
    `/api/v1/admin/users/${ineligibleDoctorUserId.toString()}/role`,
    "admin",
    {
      method: "PATCH",
      body: { role: "OPERATOR", reason: "Attempted promotion" },
    }
  );
  expectStatus(response, 409, "PC-06 reject ineligible doctor promotion");
  assert.equal(
    response.body.message,
    "Only users with an approved and active doctor profile can become operators."
  );

  user = await getUser(ineligibleDoctorUserId);
  assert.equal(user.role, "USER");

  auditLog = await getAuditLog({
    action: "USER_ROLE_UPDATED",
    targetType: "USER",
    targetId: ineligibleDoctorUserId,
  });
  assert.equal(
    auditLog,
    null,
    "PC-06 failed promotion must not create an audit log"
  );

  // Existing role validation is preserved.
  response = await request(
    `/api/v1/admin/users/${ineligibleDoctorUserId.toString()}/role`,
    "admin",
    {
      method: "PATCH",
      body: { role: "INVALID_ROLE" },
    }
  );
  expectStatus(response, 400, "PC-06 invalid role value");

  console.log("PASS: PC-06 invalid doctor promotion and role validation");
  console.log("All admin ID mismatch regression tests passed.");
};

try {
  await run();
} catch (error) {
  console.error("Admin ID mismatch test failed:", error);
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
