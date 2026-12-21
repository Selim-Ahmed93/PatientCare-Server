import {
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

import { randomUUID, createHash } from "node:crypto";

import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import {
  getS3Client,
  getS3BucketName,
  isS3Configured,
} from "../config/s3.js";

export const storeVerificationDocument = async ({
  userId,
  file,
  detectedType,
}) => {
  if (!isS3Configured()) {
    const error = new Error(
      "Verification document storage is not configured."
    );

    error.statusCode = 503;
    throw error;
  }

  const bucket = getS3BucketName();

  // Do not expose the actual user ID in the storage path.
  const userFolder = createHash("sha256")
    .update(userId)
    .digest("hex")
    .slice(0, 24);

  const key = [
    "doctor-verification",
    userFolder,
    `${randomUUID()}.${detectedType.ext}`,
  ].join("/");

  try {
    const s3 = getS3Client();

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: file.buffer,
        ContentLength: file.size,
        ContentType: detectedType.mime,

        // Encryption at rest.
        ServerSideEncryption: "AES256",

        // Keep the document private.
        CacheControl: "private, no-store",
        ContentDisposition: "attachment",
      })
    );

    return {
      bucket,
      key,

      // Internal storage reference, NOT a public URL.
      documentUrl: `s3://${bucket}/${key}`,
    };
  } catch (cause) {
    const error = new Error(
      "Unable to store verification document."
    );

    error.statusCode = 502;
    error.cause = cause;

    throw error;
  }
};

export const removeVerificationDocument = async ({
  bucket,
  key,
}) => {
  if (!bucket || !key || !key.startsWith("doctor-verification/")) {
    throw new Error("Invalid verification document reference.");
  }

  const s3 = getS3Client();

  await s3.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    })
  );
};

export const createVerificationDocumentViewUrl = async (
  documentUrl
) => {
  if (!isS3Configured()) {
    const error = new Error("Private document storage is not configured.");
    error.statusCode = 503;
    throw error;
  }

  if (typeof documentUrl !== "string") {
    throw new Error("Invalid verification document reference.");
  }

  const prefix = `s3://${getS3BucketName()}/`;

  if (!documentUrl.startsWith(prefix)) {
    throw new Error("Invalid verification document reference.");
  }

  const key = documentUrl.slice(prefix.length);

  if (!key.startsWith("doctor-verification/")) {
    throw new Error("Invalid verification document path.");
  }

  const command = new GetObjectCommand({
    Bucket: getS3BucketName(),
    Key: key,
  });

  return getSignedUrl(getS3Client(), command, {
    expiresIn: 300,
  });
};