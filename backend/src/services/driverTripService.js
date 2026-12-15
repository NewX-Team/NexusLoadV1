import { getDatabasePool } from "../config/database.js";
import {
  StorageConfigError,
  StorageOperationError,
  deleteStoredFile,
  detectAndValidateImageFormat,
  saveTripReportPhoto,
} from "../config/storage.js";
import {
  assertValidUuid,
  serializeTrip,
  serializeTripReport,
  TripError,
} from "./tripService.js";
import { insertCompanyNotifications } from "./bookingService.js";

export const ALLOWED_REPORT_TYPES = [
  "departure",
  "checkpoint",
  "arrival",
  "incident",
];

/**
 * Menampilkan daftar perjalanan yang ditugaskan kepada pengemudi yang sedang login
 * beserta laporan perjalanan sebelumnya (tidak termasuk trip berstatus 'draft').
 */
export async function listDriverTrips(driverUserId) {
  const pool = getDatabasePool();

  const tripsRes = await pool.query(
    `SELECT
       t.*,
       c.name AS company_name,
       v.plate_number AS vehicle_plate_number,
       v.vehicle_type,
       v.max_weight_kg AS vehicle_max_weight_kg,
       v.max_volume_m3 AS vehicle_max_volume_m3,
       v.status AS vehicle_status,
       v.inspection_status AS vehicle_inspection_status
     FROM trips t
     INNER JOIN companies c ON c.id = t.company_id
     INNER JOIN vehicles v ON v.id = t.vehicle_id
     WHERE t.driver_user_id = $1
       AND t.status <> 'draft'
     ORDER BY
       CASE t.status
         WHEN 'in_transit' THEN 1
         WHEN 'scheduled' THEN 2
         WHEN 'completed' THEN 3
         ELSE 4
       END,
       t.planned_departure_at ASC`,
    [driverUserId]
  );

  const tripIds = tripsRes.rows.map((r) => r.id);
  const reportsByTripId = new Map();

  if (tripIds.length > 0) {
    const reportsRes = await pool.query(
      `SELECT *
       FROM trip_reports
       WHERE trip_id = ANY($1::uuid[])
       ORDER BY reported_at ASC`,
      [tripIds]
    );

    for (const row of reportsRes.rows) {
      const list = reportsByTripId.get(row.trip_id) || [];
      list.push(serializeTripReport(row, "/api/driver/trips"));
      reportsByTripId.set(row.trip_id, list);
    }
  }

  return {
    trips: tripsRes.rows.map((row) => ({
      ...serializeTrip(row),
      company_name: row.company_name,
      reports: reportsByTripId.get(row.id) || [],
    })),
  };
}

/**
 * Menampilkan detail satu perjalanan yang ditugaskan kepada driver yang login.
 */
export async function getDriverTripById(driverUserId, tripId) {
  assertValidUuid(tripId, "trip ID");
  const pool = getDatabasePool();

  const [tripRes, reportsRes] = await Promise.all([
    pool.query(
      `SELECT
         t.*,
         c.name AS company_name,
         v.plate_number AS vehicle_plate_number,
         v.vehicle_type,
         v.max_weight_kg AS vehicle_max_weight_kg,
         v.max_volume_m3 AS vehicle_max_volume_m3,
         v.status AS vehicle_status,
         v.inspection_status AS vehicle_inspection_status
       FROM trips t
       INNER JOIN companies c ON c.id = t.company_id
       INNER JOIN vehicles v ON v.id = t.vehicle_id
       WHERE t.id = $1
         AND t.driver_user_id = $2
         AND t.status <> 'draft'
       LIMIT 1`,
      [tripId, driverUserId]
    ),
    pool.query(
      `SELECT *
       FROM trip_reports
       WHERE trip_id = $1
       ORDER BY reported_at ASC`,
      [tripId]
    ),
  ]);

  const row = tripRes.rows[0];
  if (!row) {
    throw new TripError("Trip not found", {
      statusCode: 404,
      code: "TRIP_NOT_FOUND",
    });
  }

  return {
    trip: {
      ...serializeTrip(row),
      company_name: row.company_name,
    },
    reports: reportsRes.rows.map((r) =>
      serializeTripReport(r, "/api/driver/trips")
    ),
  };
}

/**
 * Mengirim laporan perjalanan oleh pengemudi yang ditugaskan
 * dan memperbarui status/waktu aktual trip dalam satu transaksi PostgreSQL.
 */
export async function createDriverTripReport(
  driverUserId,
  tripId,
  { reportType, reportedLocation, description, photoFile }
) {
  assertValidUuid(tripId, "trip ID");

  const normalizedType =
    typeof reportType === "string" ? reportType.trim().toLowerCase() : "";

  if (!ALLOWED_REPORT_TYPES.includes(normalizedType)) {
    throw new TripError(
      `Invalid report_type. Allowed values: ${ALLOWED_REPORT_TYPES.join(", ")}`,
      {
        statusCode: 400,
        code: "INVALID_REPORT_TYPE",
      }
    );
  }

  if (typeof reportedLocation !== "string") {
    throw new TripError("reported_location is required", {
      statusCode: 400,
      code: "INVALID_REPORTED_LOCATION",
    });
  }

  const trimmedLocation = reportedLocation.trim();
  if (trimmedLocation.length < 2 || trimmedLocation.length > 255) {
    throw new TripError(
      "reported_location must be between 2 and 255 characters",
      {
        statusCode: 400,
        code: "INVALID_REPORTED_LOCATION",
      }
    );
  }

  let normalizedDescription = null;
  if (description !== undefined && description !== null) {
    if (typeof description !== "string") {
      throw new TripError("description must be a valid text", {
        statusCode: 400,
        code: "INVALID_DESCRIPTION",
      });
    }
    const trimmedDesc = description.trim();
    if (trimmedDesc.length > 2000) {
      throw new TripError("description cannot exceed 2000 characters", {
        statusCode: 400,
        code: "INVALID_DESCRIPTION",
      });
    }
    normalizedDescription = trimmedDesc.length > 0 ? trimmedDesc : null;
  }

  if (
    normalizedType === "incident" &&
    (!normalizedDescription || normalizedDescription.length < 3)
  ) {
    throw new TripError(
      "Incident description (min 3 characters) is required for incident reports",
      {
        statusCode: 400,
        code: "INCIDENT_DESCRIPTION_REQUIRED",
      }
    );
  }

  let detectedImage = null;
  if (photoFile) {
    detectedImage = detectAndValidateImageFormat(photoFile);
    if (!detectedImage) {
      throw new TripError(
        "Invalid photo format. Allowed formats: JPG, JPEG, or PNG",
        {
          statusCode: 400,
          code: "INVALID_PHOTO_FORMAT",
        }
      );
    }
  }

  let savedPhotoKey = null;
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const tripRes = await client.query(
      `SELECT *
       FROM trips
       WHERE id = $1
         AND driver_user_id = $2
         AND status <> 'draft'
       FOR UPDATE`,
      [tripId, driverUserId]
    );

    const trip = tripRes.rows[0];
    if (!trip) {
      throw new TripError("Trip not found or not assigned to this driver", {
        statusCode: 404,
        code: "TRIP_NOT_FOUND",
      });
    }

    const serverNowRes = await client.query("SELECT NOW() AS server_now");
    const serverNow = serverNowRes.rows[0].server_now;

    if (normalizedType === "departure") {
      if (trip.status !== "scheduled") {
        throw new TripError(
          `Departure report can only be submitted when trip is 'scheduled' (current: '${trip.status}')`,
          {
            statusCode: 409,
            code: "INVALID_STATUS_TRANSITION",
          }
        );
      }

      await client.query(
        `UPDATE trips
         SET status = 'in_transit',
             actual_departure_at = $1
         WHERE id = $2`,
        [serverNow, tripId]
      );

      // Sinkronisasi booking confirmed -> in_progress & shipment matched -> in_transit
      const transitionedBookingsRes = await client.query(
        `UPDATE bookings
         SET status = 'in_progress'
         WHERE trip_id = $1 AND status = 'confirmed'
         RETURNING id, shipment_request_id, requester_company_id`,
        [tripId]
      );

      if (transitionedBookingsRes.rowCount > 0) {
        const shipmentIds = transitionedBookingsRes.rows.map(
          (b) => b.shipment_request_id
        );
        await client.query(
          `UPDATE shipment_requests
           SET status = 'in_transit'
           WHERE id = ANY($1::uuid[]) AND status = 'matched'`,
          [shipmentIds]
        );

        for (const booking of transitionedBookingsRes.rows) {
          await insertCompanyNotifications(
            client,
            booking.requester_company_id,
            {
              notificationType: "trip_departure",
              title: "Pengiriman Mulai Berjalan (In Transit)",
              message: `Trip untuk booking rute ${trip.origin_location} → ${trip.destination_location} telah memulai keberangkatan di ${trimmedLocation}.`,
              metadata: {
                booking_id: booking.id,
                trip_id: tripId,
                shipment_request_id: booking.shipment_request_id,
              },
            }
          );
        }
      }
    } else if (
      normalizedType === "checkpoint" ||
      normalizedType === "incident"
    ) {
      if (trip.status !== "in_transit") {
        throw new TripError(
          `${normalizedType} report can only be submitted when trip is 'in_transit' (current: '${trip.status}')`,
          {
            statusCode: 409,
            code: "INVALID_STATUS_TRANSITION",
          }
        );
      }
    } else if (normalizedType === "arrival") {
      if (trip.status !== "in_transit") {
        throw new TripError(
          `Arrival report can only be submitted when trip is 'in_transit' (current: '${trip.status}')`,
          {
            statusCode: 409,
            code: "INVALID_STATUS_TRANSITION",
          }
        );
      }

      if (
        trip.actual_departure_at &&
        new Date(serverNow) < new Date(trip.actual_departure_at)
      ) {
        throw new TripError(
          "Actual arrival time cannot be earlier than actual departure time",
          {
            statusCode: 409,
            code: "INVALID_ARRIVAL_TIME",
          }
        );
      }

      await client.query(
        `UPDATE trips
         SET status = 'completed',
             actual_arrival_at = $1
         WHERE id = $2`,
        [serverNow, tripId]
      );

      // Sinkronisasi booking in_progress -> completed & shipment in_transit -> completed
      const completedBookingsRes = await client.query(
        `UPDATE bookings
         SET status = 'completed'
         WHERE trip_id = $1 AND status = 'in_progress'
         RETURNING id, shipment_request_id, requester_company_id`,
        [tripId]
      );

      if (completedBookingsRes.rowCount > 0) {
        const shipmentIds = completedBookingsRes.rows.map(
          (b) => b.shipment_request_id
        );
        await client.query(
          `UPDATE shipment_requests
           SET status = 'completed'
           WHERE id = ANY($1::uuid[]) AND status = 'in_transit'`,
          [shipmentIds]
        );

        for (const booking of completedBookingsRes.rows) {
          await insertCompanyNotifications(
            client,
            booking.requester_company_id,
            {
              notificationType: "trip_arrival",
              title: "Pengiriman Selesai (Completed)",
              message: `Trip untuk booking rute ${trip.origin_location} → ${trip.destination_location} telah tiba di tujuan (${trimmedLocation}).`,
              metadata: {
                booking_id: booking.id,
                trip_id: tripId,
                shipment_request_id: booking.shipment_request_id,
              },
            }
          );
        }
      }
    }

    if (photoFile && detectedImage) {
      try {
        savedPhotoKey = await saveTripReportPhoto(
          tripId,
          photoFile,
          detectedImage.extension,
          detectedImage.contentType
        );
      } catch (error) {
        if (error instanceof StorageConfigError) {
          throw new TripError(error.message, {
            statusCode: 500,
            code: error.code,
          });
        }
        throw new TripError("Failed to store trip report photo file", {
          statusCode:
            error instanceof StorageOperationError ? error.statusCode : 500,
          code: "STORAGE_WRITE_FAILED",
        });
      }
    }

    const reportInsertRes = await client.query(
      `INSERT INTO trip_reports (
         trip_id,
         driver_user_id,
         report_type,
         reported_location,
         description,
         photo_url,
         reported_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        tripId,
        driverUserId,
        normalizedType,
        trimmedLocation,
        normalizedDescription,
        savedPhotoKey,
        serverNow,
      ]
    );

    const reportRow = reportInsertRes.rows[0];

    // Kirim notifikasi ke anggota perusahaan untuk departure, incident, dan arrival
    if (
      normalizedType === "departure" ||
      normalizedType === "incident" ||
      normalizedType === "arrival"
    ) {
      const notifMeta = {
        departure: {
          type: "trip_departure",
          title: "Perjalanan Dimulai (Departure)",
          message: `Pengemudi melaporkan keberangkatan rute ${trip.origin_location} → ${trip.destination_location} di ${trimmedLocation}.`,
        },
        incident: {
          type: "trip_incident",
          title: "Laporan Insiden Perjalanan",
          message: `Pengemudi melaporkan insiden pada rute ${trip.origin_location} → ${trip.destination_location} di ${trimmedLocation}: ${normalizedDescription}`,
        },
        arrival: {
          type: "trip_arrival",
          title: "Perjalanan Selesai (Arrival)",
          message: `Pengemudi melaporkan kedatangan rute ${trip.origin_location} → ${trip.destination_location} di ${trimmedLocation}.`,
        },
      }[normalizedType];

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
          notifMeta.type,
          notifMeta.title,
          notifMeta.message,
          JSON.stringify({
            trip_id: tripId,
            report_id: reportRow.id,
            report_type: normalizedType,
            reported_location: trimmedLocation,
          }),
          trip.company_id,
        ]
      );
    }

    await client.query("COMMIT");

    const updatedDetail = await getDriverTripById(driverUserId, tripId);
    return {
      report: serializeTripReport(reportRow, "/api/driver/trips"),
      trip: updatedDetail.trip,
      reports: updatedDetail.reports,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    if (savedPhotoKey) {
      await deleteStoredFile(savedPhotoKey);
    }
    throw error;
  } finally {
    client.release();
  }
}
