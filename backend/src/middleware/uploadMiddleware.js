import multer from "multer";
import { MAX_DOCUMENT_FILE_SIZE_BYTES } from "../config/storage.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_DOCUMENT_FILE_SIZE_BYTES,
    files: 1,
  },
});

/**
 * Middleware factory untuk upload satu file dengan penanganan error ukuran/multipart yang bersih.
 */
function createSingleFileUploadMiddleware(fieldName) {
  return (req, res, next) => {
    upload.single(fieldName)(req, res, (error) => {
      if (!error) {
        return next();
      }

      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({
            success: false,
            message: "Uploaded file size exceeds the 10 MB limit",
            error: { code: "FILE_TOO_LARGE" },
          });
        }

        return res.status(400).json({
          success: false,
          message: `File upload error: ${error.message}`,
          error: { code: "INVALID_UPLOAD_REQUEST" },
        });
      }

      return res.status(400).json({
        success: false,
        message: "Failed to process uploaded file",
        error: { code: "UPLOAD_PROCESSING_ERROR" },
      });
    });
  };
}

export const uploadSingleCompanyDocument =
  createSingleFileUploadMiddleware("file");

export const uploadOptionalTripReportPhoto =
  createSingleFileUploadMiddleware("photo");
