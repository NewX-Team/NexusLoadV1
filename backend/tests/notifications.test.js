import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import dotenv from "dotenv";
import { createApp } from "../src/app.js";
import { closeDatabasePool, getDatabasePool } from "../src/config/database.js";
import { insertCompanyNotifications } from "../src/services/notificationService.js";

dotenv.config({ quiet: true });

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
}

const runId = crypto.randomUUID().slice(0, 8);
const createdUserIds = [];
const createdCompanyIds = [];

let server;
let baseUrl;
let userACookie = "";
let userAId = "";
let userBCookie = "";
let userBId = "";
let companyAId = "";
let companyBId = "";

function extractCookie(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
  return setCookies[0].split(";")[0];
}

async function setupUserAndCompany(suffix, companyName) {
  const username = `notif_${suffix}_${runId}`;
  const email = `notif_${suffix}_${runId}@example.com`;
  const password = "StrongPassword123!";

  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, email, password }),
  });
  const regBody = await regRes.json();
  assert.equal(regRes.status, 201);
  const userId = regBody.data.user.id;
  createdUserIds.push(userId);

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: email, password }),
  });
  assert.equal(loginRes.status, 200);
  const cookie = extractCookie(loginRes);

  const onboardRes = await fetch(`${baseUrl}/api/company/profile`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
    },
    body: JSON.stringify({
      name: companyName,
      industry_category: "Logistik & Distribusi",
      address: `Jl. Notifikasi ${suffix} No. 1, Jakarta`,
    }),
  });
  const onboardBody = await onboardRes.json();
  assert.equal(onboardRes.status, 201);
  const companyId = onboardBody.data.company.id;
  createdCompanyIds.push(companyId);

  return { userId, cookie, companyId };
}

describe("Nexus Load Notifications API", () => {
  let notifA1Id = "";
  let notifA2Id = "";
  let notifB1Id = "";

  before(async () => {
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const userA = await setupUserAndCompany("a", `PT Notif A ${runId}`);
    userAId = userA.userId;
    userACookie = userA.cookie;
    companyAId = userA.companyId;

    const userB = await setupUserAndCompany("b", `PT Notif B ${runId}`);
    userBId = userB.userId;
    userBCookie = userB.cookie;
    companyBId = userB.companyId;

    const pool = getDatabasePool();
    await insertCompanyNotifications(pool, companyAId, {
      notificationType: "ai_backhaul_interest",
      title: "Minat Pertama",
      message: "Pesan pertama untuk User A",
      metadata: { seq: 1 },
    });
    await pool.query("SELECT pg_sleep(0.02)");
    await insertCompanyNotifications(pool, companyAId, {
      notificationType: "ai_backhaul_interest",
      title: "Minat Kedua",
      message: "Pesan kedua untuk User A",
      metadata: { seq: 2 },
    });
    await insertCompanyNotifications(pool, companyBId, {
      notificationType: "booking_request",
      title: "Notifikasi Milik B",
      message: "Pesan khusus User B",
      metadata: { seq: 3 },
    });

    const resA = await pool.query(
      "SELECT id, title FROM notifications WHERE user_id = $1 ORDER BY created_at ASC",
      [userAId]
    );
    notifA1Id = resA.rows[0].id;
    notifA2Id = resA.rows[1].id;

    const resB = await pool.query(
      "SELECT id FROM notifications WHERE user_id = $1 LIMIT 1",
      [userBId]
    );
    notifB1Id = resB.rows[0].id;
  });

  after(async () => {
    const pool = getDatabasePool();
    if (createdCompanyIds.length > 0) {
      await pool.query("DELETE FROM companies WHERE id = ANY($1::uuid[])", [
        createdCompanyIds,
      ]);
    }
    if (createdUserIds.length > 0) {
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
        createdUserIds,
      ]);
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await closeDatabasePool();
  });

  it("1. Request tanpa autentikasi ditolak dengan HTTP 401", async () => {
    const res = await fetch(`${baseUrl}/api/notifications`);
    assert.equal(res.status, 401);
  });

  it("2. GET /api/notifications mengembalikan notifikasi milik user terurut terbaru dan unread_count akurat", async () => {
    const res = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Cookie: userACookie },
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.unread_count, 2);
    assert.equal(body.notifications.length, 2);
    assert.equal(body.notifications[0].id, notifA2Id);
    assert.equal(body.notifications[1].id, notifA1Id);
    assert.equal(body.notifications[0].is_read, false);
    assert.equal(body.pagination.total, 2);

    // Filter unread_only=true & pagination limit=1
    const pageRes = await fetch(
      `${baseUrl}/api/notifications?unread_only=true&limit=1&page=1`,
      { headers: { Cookie: userACookie } }
    );
    const pageBody = await pageRes.json();
    assert.equal(pageRes.status, 200);
    assert.equal(pageBody.notifications.length, 1);
    assert.equal(pageBody.unread_count, 2);
    assert.equal(pageBody.pagination.total, 2);
    assert.equal(pageBody.pagination.total_pages, 2);
  });

  it("3. Isolasi user: User A tidak melihat notifikasi milik User B", async () => {
    const res = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Cookie: userACookie },
    });
    const body = await res.json();
    const returnedIds = body.notifications.map((item) => item.id);
    assert.equal(returnedIds.includes(notifB1Id), false);
  });

  it("4. PATCH /api/notifications/:id/read menolak UUID invalid (400) dan notifikasi milik user lain (404)", async () => {
    const invalidRes = await fetch(
      `${baseUrl}/api/notifications/not-a-uuid/read`,
      {
        method: "PATCH",
        headers: { Cookie: userACookie },
      }
    );
    assert.equal(invalidRes.status, 400);

    const foreignRes = await fetch(
      `${baseUrl}/api/notifications/${notifB1Id}/read`,
      {
        method: "PATCH",
        headers: { Cookie: userACookie },
      }
    );
    assert.equal(foreignRes.status, 404);
  });

  it("5. PATCH /api/notifications/:id/read menandai satu notifikasi sebagai read dan menurunkan unread_count", async () => {
    const res = await fetch(
      `${baseUrl}/api/notifications/${notifA2Id}/read`,
      {
        method: "PATCH",
        headers: { Cookie: userACookie },
      }
    );
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.notification.id, notifA2Id);
    assert.equal(body.notification.is_read, true);
    assert.ok(body.notification.read_at);
    assert.equal(body.unread_count, 1);

    const unreadOnlyRes = await fetch(
      `${baseUrl}/api/notifications?unread_only=true`,
      { headers: { Cookie: userACookie } }
    );
    const unreadOnlyBody = await unreadOnlyRes.json();
    assert.equal(unreadOnlyBody.notifications.length, 1);
    assert.equal(unreadOnlyBody.notifications[0].id, notifA1Id);
    assert.equal(unreadOnlyBody.unread_count, 1);
  });

  it("6. PATCH /api/notifications/read-all hanya menandai notifikasi user yang login dan tidak memengaruhi user lain", async () => {
    const res = await fetch(`${baseUrl}/api/notifications/read-all`, {
      method: "PATCH",
      headers: { Cookie: userACookie },
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.updated_count, 1);
    assert.equal(body.unread_count, 0);

    // Pastikan notifikasi User B masih unread
    const resB = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Cookie: userBCookie },
    });
    const bodyB = await resB.json();
    assert.equal(bodyB.unread_count, 1);
    assert.equal(bodyB.notifications[0].is_read, false);
  });
});
