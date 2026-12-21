import { S3Client } from "@aws-sdk/client-s3";
import { env } from "./env.js";

let s3Client = null;

export const isS3Configured = () => {
  return Boolean(
    env.AWS_REGION &&
    env.AWS_S3_BUCKET
  );
};

export const getS3Client = () => {
  if (!isS3Configured()) {
    const error = new Error(
      "Document storage is not configured."
    );

    error.statusCode = 503;

    throw error;
  }

  if (!s3Client) {
    const config = {
      region: env.AWS_REGION,
    };

    // Explicit credentials are optional.
    // AWS SDK can also use its default credential provider chain.
    if (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
      config.credentials = {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
        ...(env.AWS_SESSION_TOKEN && {
          sessionToken: env.AWS_SESSION_TOKEN,
        }),
      };
    }

    s3Client = new S3Client(config);
  }

  return s3Client;
};

export const getS3BucketName = () => {
  return env.AWS_S3_BUCKET;
};