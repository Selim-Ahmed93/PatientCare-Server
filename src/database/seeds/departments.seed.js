import { getDatabase } from "../../config/database.js";
import { COLLECTIONS } from "../collection-names.js";

const INITIAL_DEPARTMENTS = [
  {
    name: "Cardiology",
    slug: "cardiology",
    description: "Heart and cardiovascular system specialists.",
    icon: "heart-pulse",
  },
  {
    name: "Neurology",
    slug: "neurology",
    description: "Brain, spinal cord, and nervous system specialists.",
    icon: "brain",
  },
  {
    name: "Pediatrics",
    slug: "pediatrics",
    description: "Healthcare specialists for infants and children.",
    icon: "baby",
  },
  {
    name: "Dermatology",
    slug: "dermatology",
    description: "Skin, hair, and nail health specialists.",
    icon: "scan-face",
  },
  {
    name: "Orthopedics",
    slug: "orthopedics",
    description: "Bone, joint, and musculoskeletal specialists.",
    icon: "bone",
  },
  {
    name: "General Medicine",
    slug: "general-medicine",
    description: "General healthcare and primary care specialists.",
    icon: "stethoscope",
  },
];

export const seedDepartments = async () => {
  const db = getDatabase();

  const collection = db.collection(COLLECTIONS.DEPARTMENTS);

  let insertedCount = 0;

  for (const department of INITIAL_DEPARTMENTS) {
    const now = new Date();

    const result = await collection.updateOne(
      {
        $or: [
          { slug: department.slug },
          { name: department.name },
        ],
      },
      {
        $setOnInsert: {
          ...department,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      },
      {
        upsert: true,
      }
    );

    insertedCount += result.upsertedCount;
  }

  console.log(
    `Department seeding completed: ${insertedCount} new departments inserted.`
  );
};