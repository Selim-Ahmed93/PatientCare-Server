import { ObjectId } from "mongodb";

import { getDatabase } from "../config/database.js";
import { COLLECTIONS } from "../database/collection-names.js";

const db = () => getDatabase();

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

export const getPublicDoctorById = async (doctorId) => {
  if (
    typeof doctorId !== "string" ||
    !doctorId.trim() ||
    doctorId.length > 100
  ) {
    throw createError("Invalid doctor ID.", 400);
  }

  const doctorConditions = [
    {
      userId: doctorId,
    },
  ];

  if (ObjectId.isValid(doctorId)) {
    doctorConditions.push({
      _id: new ObjectId(doctorId),
    });
  }

  const pipeline = [
    {
      $match: {
        $or: doctorConditions,
        verificationStatus: "APPROVED",
        accountStatus: "ACTIVE",
      },
    },
    {
      $lookup: {
        from: "user",
        let: {
          doctorUserId: "$userId",
        },
        pipeline: [
          {
            $match: {
              $expr: {
                $eq: [
                  {
                    $toLower: {
                      $toString: "$_id",
                    },
                  },
                  {
                    $toLower: "$$doctorUserId",
                  },
                ],
              },
              status: "ACTIVE",
              role: "OPERATOR",
            },
          },
          {
            $project: {
              name: 1,
              image: 1,
            },
          },
        ],
        as: "user",
      },
    },
    {
      $unwind: "$user",
    },
    {
      $lookup: {
        from: COLLECTIONS.DEPARTMENTS,
        localField: "departmentId",
        foreignField: "_id",
        as: "department",
      },
    },
    {
      $unwind: "$department",
    },
    {
      $match: {
        "department.isActive": true,
      },
    },
    {
      $project: {
        _id: 1,
        userId: 1,
        name: "$user.name",
        image: "$user.image",
        professionalTitle: 1,
        specialization: 1,
        qualifications: 1,
        experienceYears: 1,
        department: {
          id: "$department._id",
          name: "$department.name",
          slug: "$department.slug",
        },
        clinicName: 1,
        consultationFee: 1,
        consultationModes: 1,
        location: 1,
        averageRating: 1,
        totalRatings: 1,
        isVerified: 1,
        createdAt: 1,
      },
    },
    {
      $limit: 1,
    },
  ];

  const [doctor] = await db()
    .collection(COLLECTIONS.DOCTOR_PROFILES)
    .aggregate(pipeline)
    .toArray();

  if (!doctor) {
    throw createError(
      "Doctor not found or not available.",
      404
    );
  }

  return doctor;
};
