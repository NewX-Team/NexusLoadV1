import {
  CompanyError,
  createCompanyProfile,
  getCompanyProfileByUserId,
} from "../services/companyService.js";

function handleCompanyError(res, error, fallbackMessage) {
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
 * GET /api/company/profile
 */
export async function getProfile(req, res) {
  try {
    const profile = await getCompanyProfileByUserId(req.user.id);

    if (!profile) {
      return res.status(200).json({
        success: true,
        data: {
          company: null,
          membership: null,
          profile_completed: false,
          profile_status: "company_profile_incomplete",
          profile_message: "Company profile has not been completed yet",
        },
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        company: profile.company,
        membership: profile.membership,
        profile_completed: true,
        profile_status: "completed",
      },
    });
  } catch (error) {
    return handleCompanyError(res, error, "Failed to load company profile");
  }
}

/**
 * POST /api/company/profile
 */
export async function createProfile(req, res) {
  try {
    const created = await createCompanyProfile(req.user.id, req.body);

    return res.status(201).json({
      success: true,
      message: "Company profile created successfully",
      data: {
        company: created.company,
        membership: created.membership,
        profile_completed: true,
        profile_status: "completed",
      },
    });
  } catch (error) {
    return handleCompanyError(res, error, "Failed to create company profile");
  }
}
