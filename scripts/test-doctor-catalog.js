import assert from "node:assert/strict";
import { ObjectId } from "mongodb";

// Use a short isolated temporary database.
process.env.DB_NAME = `pc_catalog_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

let databaseModule = null;
let connected = false;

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

  await connectDatabase();
  connected = true;

  const database = getDatabase();

  const { getDoctorCatalog } = await import(
    "../src/services/doctor-catalog.service.js"
  );

  const now = new Date();

  const departmentA = new ObjectId();
  const departmentB = new ObjectId();
  const inactiveDepartment = new ObjectId();

  await database.collection(COLLECTIONS.DEPARTMENTS).insertMany([
    {
      _id: departmentA,
      name: "Cardiology",
      slug: "cardiology",
      isActive: true,
    },
    {
      _id: departmentB,
      name: "Neurology",
      slug: "neurology",
      isActive: true,
    },
    {
      _id: inactiveDepartment,
      name: "Inactive Department",
      slug: "inactive-department",
      isActive: false,
    },
  ]);

  const users = [
    {
      _id: new ObjectId(),
      name: "Doctor Alpha",
      email: "alpha@test.local",
      role: "OPERATOR",
      status: "ACTIVE",
    },
    {
      _id: new ObjectId(),
      name: "Doctor Beta",
      email: "beta@test.local",
      role: "OPERATOR",
      status: "ACTIVE",
    },
    {
      _id: new ObjectId(),
      name: "Doctor Gamma",
      email: "gamma@test.local",
      role: "OPERATOR",
      status: "ACTIVE",
    },
    {
      _id: new ObjectId(),
      name: "Doctor Pending",
      email: "pending@test.local",
      role: "USER",
      status: "ACTIVE",
    },
    {
      _id: new ObjectId(),
      name: "Doctor Suspended",
      email: "suspended@test.local",
      role: "OPERATOR",
      status: "SUSPENDED",
    },
    {
      _id: new ObjectId(),
      name: "Doctor Inactive Department",
      email: "inactive-department@test.local",
      role: "OPERATOR",
      status: "ACTIVE",
    },
  ];

  await database.collection("user").insertMany(
    users.map((user) => ({
      ...user,
      createdAt: now,
      updatedAt: now,
    }))
  );

  const doctors = [
    {
      user: users[0],
      departmentId: departmentA,
      fee: 500,
      experience: 5,
      rating: 4.5,
      city: "Dhaka",
      specialization: "Heart Specialist",
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
    },
    {
      user: users[1],
      departmentId: departmentB,
      fee: 1000,
      experience: 10,
      rating: 4.9,
      city: "Chittagong",
      specialization: "Brain Specialist",
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
    },
    {
      user: users[2],
      departmentId: departmentA,
      fee: 750,
      experience: 8,
      rating: 4.7,
      city: "Dhaka",
      specialization: "Cardiac Specialist",
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
    },
    {
      user: users[3],
      departmentId: departmentA,
      fee: 300,
      experience: 2,
      rating: 3.5,
      city: "Dhaka",
      specialization: "Pending Specialist",
      verificationStatus: "PENDING",
      accountStatus: "ACTIVE",
    },
    {
      user: users[4],
      departmentId: departmentA,
      fee: 400,
      experience: 3,
      rating: 3.8,
      city: "Dhaka",
      specialization: "Suspended Specialist",
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
    },
    {
      user: users[5],
      departmentId: inactiveDepartment,
      fee: 600,
      experience: 6,
      rating: 4.2,
      city: "Dhaka",
      specialization: "Inactive Department Specialist",
      verificationStatus: "APPROVED",
      accountStatus: "ACTIVE",
    },
  ];

  // The suspended user has an otherwise approved and active profile.
  const doctorDocuments = doctors.map((doctor) => ({
    userId: doctor.user._id.toString(),
    verificationStatus: doctor.verificationStatus,
    accountStatus: doctor.accountStatus,
    departmentId: doctor.departmentId,
    consultationFee: doctor.fee,
    experienceYears: doctor.experience,
    averageRating: doctor.rating,
    totalRatings: 10,
    professionalTitle: "Consultant",
    specialization: doctor.specialization,
    qualifications: ["MBBS"],
    clinicName: "Test Clinic",
    consultationModes: ["ONLINE"],
    location: {
      city: doctor.city,
      country: "Bangladesh",
    },
    isVerified: doctor.verificationStatus === "APPROVED",
    createdAt: now,
    updatedAt: now,
  }));

  doctorDocuments[4].userId = users[4]._id.toString();

  await database
    .collection(COLLECTIONS.DOCTOR_PROFILES)
    .insertMany(doctorDocuments);

  const defaultResult = await getDoctorCatalog();

  assert.equal(defaultResult.doctors.length, 3);
  assert.equal(defaultResult.pagination.total, 3);
  console.log("PASS: Only approved doctors with active OPERATOR users and active departments are listed.");

  const departmentResult = await getDoctorCatalog({
    departmentId: departmentA.toString(),
  });

  assert.equal(departmentResult.pagination.total, 2);
  assert.ok(
    departmentResult.doctors.every(
      (doctor) => doctor.department.id.toString() === departmentA.toString()
    )
  );
  console.log("PASS: Department filter.");

  const feeResult = await getDoctorCatalog({
    minFee: "600",
    maxFee: "800",
  });

  assert.equal(feeResult.pagination.total, 1);
  assert.equal(feeResult.doctors[0].consultationFee, 750);
  console.log("PASS: Minimum and maximum fee filters.");

  const cityResult = await getDoctorCatalog({
    city: "dhaka",
  });

  assert.equal(cityResult.pagination.total, 2);
  console.log("PASS: Case-insensitive city filter.");

  const countryResult = await getDoctorCatalog({
    country: "bangladesh",
  });

  assert.equal(countryResult.pagination.total, 3);
  console.log("PASS: Country filter.");

  const searchResult = await getDoctorCatalog({
    search: "Heart",
  });

  assert.equal(searchResult.pagination.total, 1);
  assert.equal(searchResult.doctors[0].name, "Doctor Alpha");
  console.log("PASS: Search filter.");

  const feeAscending = await getDoctorCatalog({
    sort: "fee_asc",
  });

  assert.deepEqual(
    feeAscending.doctors.map((doctor) => doctor.consultationFee),
    [500, 750, 1000]
  );
  console.log("PASS: Fee ascending sort.");

  const feeDescending = await getDoctorCatalog({
    sort: "fee_desc",
  });

  assert.deepEqual(
    feeDescending.doctors.map((doctor) => doctor.consultationFee),
    [1000, 750, 500]
  );
  console.log("PASS: Fee descending sort.");

  const ratingResult = await getDoctorCatalog({
    sort: "rating",
  });

  assert.equal(ratingResult.doctors[0].name, "Doctor Beta");
  console.log("PASS: Rating sort.");

  const experienceResult = await getDoctorCatalog({
    sort: "experience",
  });

  assert.equal(experienceResult.doctors[0].name, "Doctor Beta");
  console.log("PASS: Experience sort.");

  const pageResult = await getDoctorCatalog({
    page: 1,
    limit: 2,
    sort: "fee_asc",
  });

  assert.equal(pageResult.doctors.length, 2);
  assert.equal(pageResult.pagination.total, 3);
  assert.equal(pageResult.pagination.totalPages, 2);
  assert.equal(pageResult.pagination.hasNextPage, true);
  assert.equal(pageResult.pagination.hasPreviousPage, false);
  console.log("PASS: First page pagination.");

  const secondPage = await getDoctorCatalog({
    page: 2,
    limit: 2,
    sort: "fee_asc",
  });

  assert.equal(secondPage.doctors.length, 1);
  assert.equal(secondPage.pagination.hasPreviousPage, true);
  assert.equal(secondPage.pagination.hasNextPage, false);
  console.log("PASS: Second page pagination.");

  await assert.rejects(
    () => getDoctorCatalog({ departmentId: "invalid-id" }),
    { statusCode: 400 }
  );
  console.log("PASS: Invalid department ID rejected.");

  await assert.rejects(
    () => getDoctorCatalog({ minFee: "invalid" }),
    { statusCode: 400 }
  );
  console.log("PASS: Invalid minimum fee rejected.");

  await assert.rejects(
    () => getDoctorCatalog({ minFee: 1000, maxFee: 500 }),
    { statusCode: 400 }
  );
  console.log("PASS: Minimum fee greater than maximum rejected.");

  await assert.rejects(
    () => getDoctorCatalog({ sort: "invalid" }),
    { statusCode: 400 }
  );
  console.log("PASS: Invalid sort rejected.");

  await assert.rejects(
    () => getDoctorCatalog({ page: 0 }),
    { statusCode: 400 }
  );
  console.log("PASS: Invalid page rejected.");

  await assert.rejects(
    () => getDoctorCatalog({ limit: 101 }),
    { statusCode: 400 }
  );
  console.log("PASS: Limit above 100 rejected.");

  console.log("\nAll Doctor Catalog tests passed.");
};

try {
  await run();
} catch (error) {
  console.error("\nDoctor Catalog test failed:");
  console.error(error);
  process.exitCode = 1;
} finally {
  if (connected && databaseModule) {
    try {
      await databaseModule.getDatabase().dropDatabase();
      console.log("Temporary test database removed.");
    } catch (error) {
      console.error("Temporary database cleanup failed:", error.message);
      process.exitCode = 1;
    }

    await databaseModule.closeDatabase();
  }
}
