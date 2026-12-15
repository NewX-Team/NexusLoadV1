import { pipeStoredFileToResponse } from "../config/storage.js";
import { CompanyError } from "../services/companyService.js";
import {
  getAuthorizedCompanyDocumentFile,
  listCompanyDocuments,
  uploadCompanyDocument,
} from "../services/companyDocumentService.js";

function handleDocumentError(res, error, fallbackMessage) {
  if (error instanceof CompanyError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
      error: {
        code: error.code,
      },
    });
  }

  return res.status(500).json({
    success: false,
    message: fallbackMessage,
    error: {
      code: "INTERNAL_SERVER_ERROR",
    },
  });
}

/**
 * GET /api/company/documents
 */
export async function getDocuments(req, res) {
  try {
    const data = await listCompanyDocuments(req.user.id);

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleDocumentError(res, error, "Failed to load company documents");
  }
}

/**
 * POST /api/company/documents
 */
export async function createDocument(req, res) {
  try {
    const result = await uploadCompanyDocument(req.user.id, {
      documentType: req.body?.document_type,
      file: req.file,
    });

    return res.status(201).json({
      success: true,
      message: "Company document uploaded successfully",
      data: result,
    });
  } catch (error) {
    return handleDocumentError(res, error, "Failed to upload company document");
  }
}

/**
 * GET /api/company/documents/:documentId/file
 * GET /api/admin/documents/:documentId/file
 */
export async function downloadDocument(req, res) {
  try {
    const fileInfo = await getAuthorizedCompanyDocumentFile(
      req.user,
      req.params.documentId
    );

    const disposition = req.query.download === "1" ? "attachment" : "inline";
    return pipeStoredFileToResponse(
      res,
      {
        stream: fileInfo.stream,
        contentType: fileInfo.contentType,
        disposition,
        downloadFilename: fileInfo.downloadFilename,
      },
      (streamError) =>
        handleDocumentError(res, streamError, "Failed to retrieve document file")
    );
  } catch (error) {
    return handleDocumentError(res, error, "Failed to retrieve document file");
  }
}
