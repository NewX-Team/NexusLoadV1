import {
  NotificationError,
  listUserNotifications,
  markAllUserNotificationsAsRead,
  markNotificationAsRead,
} from "../services/notificationService.js";

function handleNotificationError(res, error, fallbackMessage) {
  if (error instanceof NotificationError) {
    return res.status(error.statusCode).json({
      success: false,
      error: error.code,
      message: error.message,
    });
  }

  if (error?.code === "22P02") {
    return res.status(400).json({
      success: false,
      error: "INVALID_UUID",
      message: "Format parameter tidak valid.",
    });
  }

  console.error(fallbackMessage, error);
  return res.status(500).json({
    success: false,
    error: "INTERNAL_ERROR",
    message: fallbackMessage,
  });
}

export async function listNotifications(req, res) {
  try {
    const result = await listUserNotifications(req.user.id, req.query || {});
    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleNotificationError(
      res,
      error,
      "Gagal memuat daftar notifikasi."
    );
  }
}

export async function markNotificationRead(req, res) {
  try {
    const result = await markNotificationAsRead(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleNotificationError(
      res,
      error,
      "Gagal menandai notifikasi sebagai telah dibaca."
    );
  }
}

export async function markAllNotificationsRead(req, res) {
  try {
    const result = await markAllUserNotificationsAsRead(req.user.id);
    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    return handleNotificationError(
      res,
      error,
      "Gagal menandai semua notifikasi sebagai telah dibaca."
    );
  }
}
