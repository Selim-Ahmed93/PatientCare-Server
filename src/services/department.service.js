import { ObjectId } from "mongodb";

import { getDatabase } from "../config/database.js";
import { COLLECTIONS } from "../database/collection-names.js";

const getDepartmentCollection = () => {
  return getDatabase().collection(COLLECTIONS.DEPARTMENTS);
};

export const getActiveDepartments = async () => {
  return getDepartmentCollection()
    .find({ isActive: true })
    .sort({ name: 1 })
    .toArray();
};

export const getActiveDepartmentById = async (departmentId) => {
  return getDepartmentCollection().findOne({
    _id: new ObjectId(departmentId),
    isActive: true,
  });
};

export const createDepartment = async (departmentData) => {
  const now = new Date();

  const department = {
    ...departmentData,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };

  const result = await getDepartmentCollection().insertOne(department);

  return getDepartmentCollection().findOne({
    _id: result.insertedId,
  });
};

export const updateDepartment = async (departmentId, updates) => {
  const result = await getDepartmentCollection().updateOne(
    { _id: new ObjectId(departmentId) },
    {
      $set: {
        ...updates,
        updatedAt: new Date(),
      },
    }
  );

  if (result.matchedCount === 0) {
    return null;
  }

  return getDepartmentCollection().findOne({
    _id: new ObjectId(departmentId),
  });
};

export const deactivateDepartment = async (departmentId) => {
  const result = await getDepartmentCollection().updateOne(
    { _id: new ObjectId(departmentId) },
    {
      $set: {
        isActive: false,
        updatedAt: new Date(),
      },
    }
  );

  if (result.matchedCount === 0) {
    return null;
  }

  return getDepartmentCollection().findOne({
    _id: new ObjectId(departmentId),
  });
};