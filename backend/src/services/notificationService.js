import { getDatabasePool } from "../config/database.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class NotificationError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.name = "NotificationError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function serializeNotification(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    notification_type: row.notification_type,
    title: row.title,
    message: row.message,
    metadata: row.metadata || {},
    is_read: Boolean(row.read_at),
    read_at: row.read_at || null,
    created_at: row.created_at,
  };
}

/**
 * Mengirim notifikasi ke seluruh anggota perusahaan terkait di dalam transaksi.
 */
export async function insertCompanyNotifications(
  client,
  companyId,
  { notificationType, title, message, metadata }
) {
  await client.query(
    `INSERT INTO notifications (user_id, notification_type, title, message, metadata)
     SELECT
       cm.user_id,
       $1,
       $2,
       $3,
       $4::jsonb
     FROM company_members cm
     WHERE cm.company_id = $5`,
    [
      notificationType,
      title,
      message,
      metadata ? JSON.stringify(metadata) : null,
      companyId,
    ]
  );
}

function parsePositiveInteger(value, defaultValue, fieldName, maxValue = null) {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new NotificationError(
      400,
      "INVALID_PAGINATION",
      `Parameter ${fieldName} harus berupa bilangan bulat positif.`
    );
  }

  if (maxValue !== null && parsed > maxValue) {
    return maxValue;
  }

  return parsed;
}

function parseUnreadOnlyFlag(value) {
  if (value === undefined || value === null || value === "") {
    return false;
  }
  if (value === true || value === "true" || value === "1") {
    return true;
  }
  if (value === false || value === "false" || value === "0") {
    return false;
  }
  throw new NotificationError(
    400,
    "INVALID_FILTER",
    "Parameter unread_only tidak valid."
  );
}

export async function listUserNotifications(userId, query = {}) {
  const page = parsePositiveInteger(query.page, 1, "page");
  const limit = parsePositiveInteger(query.limit, 20, "limit", 100);
  const unreadOnly = parseUnreadOnlyFlag(
    query.unread_only !== undefined ? query.unread_only : query.unreadOnly
  );
  const offset = (page - 1) * limit;
  const pool = getDatabasePool();

  const countsRes = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE read_at IS NULL)::int AS unread_count,
       COUNT(*) FILTER (WHERE ($2::boolean IS FALSE OR read_at IS NULL))::int AS total
     FROM notifications
     WHERE user_id = $1`,
    [userId, unreadOnly]
  );

  const unreadCount = Number(countsRes.rows[0]?.unread_count ?? 0);
  const total = Number(countsRes.rows[0]?.total ?? 0);

  const listRes = await pool.query(
    `SELECT id, user_id, notification_type, title, message, metadata, read_at, created_at
     FROM notifications
     WHERE user_id = $1
       AND ($2::boolean IS FALSE OR read_at IS NULL)
     ORDER BY created_at DESC, id DESC
     LIMIT $3 OFFSET $4`,
    [userId, unreadOnly, limit, offset]
  );

  return {
    notifications: listRes.rows.map(serializeNotification),
    unread_count: unreadCount,
    pagination: {
      page,
      limit,
      total,
      total_pages: total === 0 ? 0 : Math.ceil(total / limit),
    },
  };
}

export async function markNotificationAsRead(userId, notificationId) {
  if (!UUID_REGEX.test(String(notificationId || ""))) {
    throw new NotificationError(
      400,
      "INVALID_UUID",
      "Format ID notifikasi tidak valid."
    );
  }

  const pool = getDatabasePool();
  const updateRes = await pool.query(
    `UPDATE notifications
     SET read_at = COALESCE(read_at, NOW())
     WHERE id = $1 AND user_id = $2
     RETURNING id, user_id, notification_type, title, message, metadata, read_at, created_at`,
    [notificationId, userId]
  );

  if (updateRes.rowCount === 0) {
    throw new NotificationError(
      404,
      "NOTIFICATION_NOT_FOUND",
      "Notifikasi tidak ditemukan."
    );
  }

  const unreadRes = await pool.query(
    `SELECT COUNT(*)::int AS unread_count
     FROM notifications
     WHERE user_id = $1 AND read_at IS NULL`,
    [userId]
  );

  return {
    notification: serializeNotification(updateRes.rows[0]),
    unread_count: Number(unreadRes.rows[0]?.unread_count ?? 0),
  };
}

export async function markAllUserNotificationsAsRead(userId) {
  const pool = getDatabasePool();
  const updateRes = await pool.query(
    `UPDATE notifications
     SET read_at = NOW()
     WHERE user_id = $1 AND read_at IS NULL
     RETURNING id`,
    [userId]
  );

  return {
    updated_count: updateRes.rowCount,
    unread_count: 0,
  };
}
