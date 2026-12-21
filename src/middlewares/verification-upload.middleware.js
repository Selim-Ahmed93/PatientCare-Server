import multer from "multer";
import { fileTypeFromBuffer } from "file-type";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);

const createUploadError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;

  return error;
};

const multerUpload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
    fields: 1,
    parts: 2,
    fieldSize: 1024,
  },

  fileFilter: (req, file, callback) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      return callback(
        createUploadError(
          "Only PDF, JPEG and PNG documents are allowed."
        )
      );
    }

    callback(null, true);
  },
});

export const parseVerificationDocumentUpload = (
  req,
  res,
  next
) => {
  multerUpload.single("document")(
    req,
    res,
    async (uploadError) => {
      if (uploadError) {
        if (uploadError instanceof multer.MulterError) {
          const statusCode =
            uploadError.code === "LIMIT_FILE_SIZE" ? 413 : 400;

          return res.status(statusCode).json({
            success: false,
            message:
              uploadError.code === "LIMIT_FILE_SIZE"
                ? "Document size cannot exceed 5 MB."
                : "Invalid document upload request.",
          });
        }

        return res.status(uploadError.statusCode || 400).json({
          success: false,
          message: uploadError.message || "Document upload failed.",
        });
      }

      try {
        if (!req.file) {
          return res.status(400).json({
            success: false,
            message: "Verification document is required.",
          });
        }

        // Only documentType is accepted as a text field.
        const bodyFields = Object.keys(req.body || {});

        if (
          bodyFields.some((field) => field !== "documentType")
        ) {
          return res.status(400).json({
            success: false,
            message: "Unsupported upload fields.",
          });
        }

        const documentType = req.body?.documentType;

        if (
          typeof documentType !== "string" ||
          documentType.trim().length < 2 ||
          documentType.trim().length > 80
        ) {
          return res.status(400).json({
            success: false,
            message: "A valid documentType is required.",
          });
        }

        // Detect actual file type from its binary signature.
        const detectedType = await fileTypeFromBuffer(
          req.file.buffer
        );

        if (!detectedType) {
          return res.status(400).json({
            success: false,
            message: "Unable to identify the uploaded document.",
          });
        }

        if (!ALLOWED_MIME_TYPES.has(detectedType.mime)) {
          return res.status(400).json({
            success: false,
            message: "Unsupported document format.",
          });
        }

        // Declared MIME must match detected MIME.
        if (
          req.file.mimetype.toLowerCase() !== detectedType.mime
        ) {
          return res.status(400).json({
            success: false,
            message: "Document content does not match its file type.",
          });
        }

        req.verificationUpload = {
          file: req.file,
          documentType: documentType.trim(),
          detectedType,
        };

        return next();
      } catch (error) {
        return next(error);
      }
    }
  );
};