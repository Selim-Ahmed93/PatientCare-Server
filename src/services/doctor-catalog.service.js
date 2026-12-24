import { ObjectId } from "mongodb";

import { getDatabase } from "../config/database.js";
import { COLLECTIONS } from "../database/collection-names.js";

const db = () => getDatabase();

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePositiveNumber = (value, field) => {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed < 0) {
    throw createError(`${field} must be a valid non-negative number.`);
  }

  return parsed;
};

const SORT_OPTIONS = {
  fee_asc: { consultationFee: 1, _id: 1 },
  fee_desc: { consultationFee: -1, _id: 1 },
  rating: { averageRating: -1, totalRatings: -1, _id: 1 },
  experience: { experienceYears: -1, _id: 1 },
  newest: { createdAt: -1, _id: 1 },
};

export const getDoctorCatalog = async ({
  departmentId,
  minFee,
  maxFee,
  city,
  state,
  country,
  search,
  sort = "newest",
  page = 1,
  limit = 12,
} = {}) => {
  const safePage = Number(page);
  const safeLimit = Number(limit);

  if (!Number.isSafeInteger(safePage) || safePage < 1) {
    throw createError("Page must be a positive integer.");
  }

  if (
    !Number.isSafeInteger(safeLimit) ||
    safeLimit < 1 ||
    safeLimit > 100
  ) {
    throw createError("Limit must be between 1 and 100.");
  }

  if (typeof sort !== "string" || !Object.hasOwn(SORT_OPTIONS, sort)) {
    throw createError(
      "Invalid sort option. Use fee_asc, fee_desc, rating, experience or newest."
    );
  }

  const filter = {
    verificationStatus: "APPROVED",
    accountStatus: "ACTIVE",
  };

  if (departmentId !== undefined) {
    if (
      typeof departmentId !== "string" ||
      !/^[a-f\d]{24}$/i.test(departmentId)
    ) {
      throw createError("Invalid department ID.");
    }

    filter.departmentId = new ObjectId(departmentId);
  }

  const feeFilter = {};

  if (minFee !== undefined) {
    feeFilter.$gte = parsePositiveNumber(minFee, "minFee");
  }

  if (maxFee !== undefined) {
    feeFilter.$lte = parsePositiveNumber(maxFee, "maxFee");
  }

  if (
    feeFilter.$gte !== undefined &&
    feeFilter.$lte !== undefined &&
    feeFilter.$gte > feeFilter.$lte
  ) {
    throw createError("minFee cannot exceed maxFee.");
  }

  if (Object.keys(feeFilter).length > 0) {
    filter.consultationFee = feeFilter;
  }

  for (const [field, value] of Object.entries({
    city,
    state,
    country,
  })) {
    if (value !== undefined) {
      if (
        typeof value !== "string" ||
        !value.trim() ||
        value.trim().length > 100
      ) {
        throw createError(`Invalid ${field} filter.`);
      }

      filter[`location.${field}`] = {
        $regex: `^${escapeRegex(value.trim())}$`,
        $options: "i",
      };
    }
  }

  if (search !== undefined) {
    if (
      typeof search !== "string" ||
      search.trim().length < 2 ||
      search.trim().length > 100
    ) {
      throw createError(
        "Search must be between 2 and 100 characters."
      );
    }

    const regex = {
      $regex: escapeRegex(search.trim()),
      $options: "i",
    };

    filter.$or = [
      { professionalTitle: regex },
      { specialization: regex },
      { clinicName: regex },
      { "location.city": regex },
    ];
  }

  const skip = (safePage - 1) * safeLimit;

  if (!Number.isSafeInteger(skip)) {
    throw createError("Requested page is too large.");
  }

  const pipeline = [
    {
      $match: filter,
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
              role: 1,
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
      $facet: {
        metadata: [
          {
            $count: "total",
          },
        ],

        doctors: [
          {
            $sort: SORT_OPTIONS[sort],
          },
          {
            $skip: skip,
          },
          {
            $limit: safeLimit,
          },
        ],
      },
    },
  ];

  const [result] = await db()
    .collection(COLLECTIONS.DOCTOR_PROFILES)
    .aggregate(pipeline)
    .toArray();

  const total = result?.metadata?.[0]?.total ?? 0;

  return {
    doctors: result?.doctors ?? [],

    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
      hasNextPage: safePage * safeLimit < total,
      hasPreviousPage: safePage > 1,
    },
  };
};