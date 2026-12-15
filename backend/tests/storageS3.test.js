import { after, afterEach, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import dotenv from "dotenv";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { createApp } from "../src/app.js";
import { closeDatabasePool, getDatabasePool } from "../src/config/database.js";
import {
  StorageConfigError,
  deleteStoredFile,
  pipeStoredFileToResponse,
  readStoredFile,
  resetStorageClientForTests,
  resolveStorageConfig,
  saveCompanyDocumentFile,
  saveTripReportPhoto,
  setS3ClientFactoryForTests,
} from "../src/config/storage.js";
import { uploadCompanyDocument } from "../src/services/companyDocumentService.js";
import {
  assertSafeDatabaseTargetForExecute,
  inspectDatabaseTarget,
  loadMigrationEnv,
  runLocalUploadsMigration,
} from "../scripts/migrate-local-uploads-to-s3.js";

dotenv.config({ quiet: true });

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
}

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

const S3_ENV_KEYS = [
  "NODE_ENV",
  "UPLOAD_STORAGE_DIR",
  "S3_BUCKET_NAME",
  "AWS_ENDPOINT_URL_S3",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_REGION",
];

const originalEnv = Object.fromEntries(
  S3_ENV_KEYS.map((key) => [key, process.env[key]])
);

function restoreStorageEnv() {
  for (const key of S3_ENV_KEYS) {
    const val = originalEnv[key];
    if (val === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = val;
    }
  }
  resetStorageClientForTests();
}

function setValidS3Env() {
  process.env.S3_BUCKET_NAME = "nexus-load-uploads";
  process.env.AWS_ENDPOINT_URL_S3 = "https://storage.example-neon.test";
  process.env.AWS_ACCESS_KEY_ID = "test_access_key";
  process.env.AWS_SECRET_ACCESS_KEY = "test_secret_key";
  process.env.AWS_REGION = "ap-southeast-1";
}

function createInMemoryMockS3() {
  const objects = new Map();
  const calls = [];
  let forceNextGetError = null;
  let forceNextPutError = null;

  const client = {
    async send(command) {
      if (command instanceof PutObjectCommand) {
        calls.push({ type: "PutObject", input: command.input });
        if (forceNextPutError) {
          const err = forceNextPutError;
          forceNextPutError = null;
          throw err;
        }
        const bodyBuf = Buffer.isBuffer(command.input.Body)
          ? Buffer.from(command.input.Body)
          : Buffer.from(command.input.Body);
        objects.set(`${command.input.Bucket}/${command.input.Key}`, {
          Body: bodyBuf,
          ContentType: command.input.ContentType,
          ContentLength: bodyBuf.length,
          Metadata: { ...(command.input.Metadata || {}) },
        });
        return { ETag: '"mock-etag"' };
      }

      if (command instanceof GetObjectCommand) {
        calls.push({ type: "GetObject", input: command.input });
        if (forceNextGetError) {
          const err = forceNextGetError;
          forceNextGetError = null;
          throw err;
        }
        const item = objects.get(`${command.input.Bucket}/${command.input.Key}`);
        if (!item) {
          const err = new Error("The specified key does not exist.");
          err.name = "NoSuchKey";
          err.$metadata = { httpStatusCode: 404 };
          throw err;
        }
        return {
          Body: Readable.from([item.Body]),
          ContentType: item.ContentType,
          ContentLength: item.ContentLength,
        };
      }

      if (command instanceof HeadObjectCommand) {
        calls.push({ type: "HeadObject", input: command.input });
        const item = objects.get(`${command.input.Bucket}/${command.input.Key}`);
        if (!item) {
          const err = new Error("NotFound");
          err.name = "NotFound";
          err.$metadata = { httpStatusCode: 404 };
          throw err;
        }
        return {
          ContentLength: item.ContentLength,
          ContentType: item.ContentType,
          Metadata: item.Metadata,
        };
      }

      if (command instanceof DeleteObjectCommand) {
        calls.push({ type: "DeleteObject", input: command.input });
        objects.delete(`${command.input.Bucket}/${command.input.Key}`);
        return {};
      }

      throw new Error(`Unexpected command: ${command?.constructor?.name}`);
    },
  };

  return {
    client,
    objects,
    calls,
    setForceNextGetError(err) {
      forceNextGetError = err;
    },
    setForceNextPutError(err) {
      forceNextPutError = err;
    },
  };
}

async function streamToBuffer(readable) {
  const chunks = [];
  for await (const chunk of readable) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

describe("Nexus Load Dual-Mode Storage & Neon Object Storage (Mock S3)", () => {
  const tempDirs = [];

  afterEach(() => {
    restoreStorageEnv();
  });

  after(async () => {
    restoreStorageEnv();
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("1. Mode local tetap bekerja (simpan, baca stream, dan hapus file di filesystem lokal)", async () => {
    delete process.env.NODE_ENV;
    for (const key of S3_ENV_KEYS) {
      if (key !== "NODE_ENV") delete process.env[key];
    }

    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nxl-local-store-"));
    tempDirs.push(tmpRoot);
    process.env.UPLOAD_STORAGE_DIR = tmpRoot;

    const cfg = resolveStorageConfig();
    assert.equal(cfg.mode, "local");

    const key = await saveCompanyDocumentFile(
      "11111111-1111-4111-8111-111111111111",
      { buffer: VALID_PDF },
      ".pdf",
      "application/pdf"
    );
    assert.match(key, /^company-documents\/11111111-1111-4111-8111-111111111111\/.*\.pdf$/);

    const readResult = await readStoredFile(key);
    assert.ok(readResult);
    assert.equal(readResult.mode, "local");
    assert.equal(readResult.contentType, "application/pdf");
    const content = await streamToBuffer(readResult.stream);
    assert.deepEqual(content, VALID_PDF);

    await deleteStoredFile(key);
    const missingAfterDelete = await readStoredFile(key);
    assert.equal(missingAfterDelete, null);
  });

  it("2. Mode production (NODE_ENV=production) menolak konfigurasi S3 tidak lengkap tanpa fallback lokal", () => {
    process.env.NODE_ENV = "production";
    delete process.env.S3_BUCKET_NAME;
    delete process.env.AWS_ENDPOINT_URL_S3;
    delete process.env.AWS_ACCESS_KEY_ID;
    delete process.env.AWS_SECRET_ACCESS_KEY;
    delete process.env.AWS_REGION;

    assert.throws(
      () => resolveStorageConfig(),
      (err) => {
        assert.ok(err instanceof StorageConfigError);
        assert.match(err.message, /incomplete for production/i);
        assert.match(err.message, /S3_BUCKET_NAME/);
        return true;
      }
    );
  });

  it("3. Partial S3 configuration di development/test menghasilkan StorageConfigError", () => {
    process.env.NODE_ENV = "test";
    process.env.S3_BUCKET_NAME = "nexus-load-uploads";
    process.env.AWS_REGION = "ap-southeast-1";
    delete process.env.AWS_ENDPOINT_URL_S3;
    delete process.env.AWS_ACCESS_KEY_ID;
    delete process.env.AWS_SECRET_ACCESS_KEY;

    assert.throws(
      () => resolveStorageConfig(),
      (err) => {
        assert.ok(err instanceof StorageConfigError);
        assert.match(err.message, /Partial S3/i);
        assert.match(err.message, /AWS_ENDPOINT_URL_S3/);
        return true;
      }
    );
  });

  it("4, 5 & 6. PutObject, GetObject stream, NoSuchKey -> null, dan error S3 non-404 tetap error operasional", async () => {
    setValidS3Env();
    const mockS3 = createInMemoryMockS3();
    setS3ClientFactoryForTests((cfg) => {
      assert.equal(cfg.forcePathStyle, true);
      assert.equal(cfg.region, "ap-southeast-1");
      assert.equal(cfg.bucket, "nexus-load-uploads");
      return mockS3.client;
    });

    const docKey = await saveCompanyDocumentFile(
      "comp-abc",
      { buffer: VALID_PDF },
      ".pdf",
      "application/pdf"
    );
    const photoKey = await saveTripReportPhoto(
      "trip-xyz",
      { buffer: VALID_PNG },
      ".png",
      "image/png"
    );

    const putCalls = mockS3.calls.filter((c) => c.type === "PutObject");
    assert.equal(putCalls.length, 2);
    assert.equal(putCalls[0].input.Bucket, "nexus-load-uploads");
    assert.equal(putCalls[0].input.Key, docKey);
    assert.equal(putCalls[0].input.ContentType, "application/pdf");
    assert.deepEqual(putCalls[0].input.Body, VALID_PDF);

    assert.equal(putCalls[1].input.Key, photoKey);
    assert.equal(putCalls[1].input.ContentType, "image/png");
    assert.deepEqual(putCalls[1].input.Body, VALID_PNG);

    // GetObject -> Readable stream
    const docRead = await readStoredFile(docKey);
    assert.equal(docRead.mode, "s3");
    assert.equal(docRead.contentType, "application/pdf");
    assert.deepEqual(await streamToBuffer(docRead.stream), VALID_PDF);

    // NoSuchKey -> mapped cleanly to null
    const missing = await readStoredFile("company-documents/missing/file.pdf");
    assert.equal(missing, null);

    // Operational S3 failure (500 AccessDenied) is NOT mapped to 404/null
    const accessDenied = new Error("AccessDenied");
    accessDenied.name = "AccessDenied";
    accessDenied.$metadata = { httpStatusCode: 403 };
    mockS3.setForceNextGetError(accessDenied);
    await assert.rejects(
      () => readStoredFile(docKey),
      (err) => err.code === "STORAGE_READ_FAILED" && err.statusCode === 502
    );
  });

  it("8. Error stream (sebelum & sesudah header terkirim) tidak menyebabkan response JSON ganda", async () => {
    // Case A: stream error before first chunk (headers not sent yet -> single JSON 502)
    const appPre = createApp();
    appPre.get("/test-stream-pre-err", (req, res) => {
      const brokenStream = new Readable({
        read() {
          process.nextTick(() => this.destroy(new Error("Pre-header stream failure")));
        },
      });
      pipeStoredFileToResponse(
        res,
        {
          stream: brokenStream,
          contentType: "application/pdf",
          disposition: "inline",
          downloadFilename: "doc.pdf",
        },
        () => {
          res.status(502).json({ success: false, error: { code: "STREAM_FAILED" } });
        }
      );
    });

    const serverPre = http.createServer(appPre);
    await new Promise((resolve) => serverPre.listen(0, "127.0.0.1", resolve));
    try {
      const port = serverPre.address().port;
      const res = await fetch(`http://127.0.0.1:${port}/test-stream-pre-err`);
      assert.equal(res.status, 502);
      const body = await res.json();
      assert.equal(body.error.code, "STREAM_FAILED");
    } finally {
      await new Promise((resolve) => serverPre.close(resolve));
    }

    // Case B: stream error AFTER header & first chunk already flushed (must NOT try res.json -> zero crash / no double JSON)
    let preHeaderHandlerCalledAfterFlush = false;
    const appMid = createApp();
    appMid.get("/test-stream-mid-err", (req, res) => {
      let pushed = false;
      const midBrokenStream = new Readable({
        read() {
          if (!pushed) {
            pushed = true;
            this.push(Buffer.from("%PDF-1.7\n"));
            setTimeout(() => {
              this.destroy(new Error("Mid-stream reset"));
            }, 25);
          }
        },
      });
      pipeStoredFileToResponse(
        res,
        {
          stream: midBrokenStream,
          contentType: "application/pdf",
          disposition: "inline",
          downloadFilename: "doc.pdf",
        },
        () => {
          preHeaderHandlerCalledAfterFlush = true;
          res.status(502).json({ success: false });
        }
      );
    });

    const serverMid = http.createServer(appMid);
    await new Promise((resolve) => serverMid.listen(0, "127.0.0.1", resolve));
    try {
      const port = serverMid.address().port;
      const midRes = await fetch(`http://127.0.0.1:${port}/test-stream-mid-err`);
      assert.equal(midRes.status, 200);
      await assert.rejects(() => midRes.arrayBuffer());
      assert.equal(preHeaderHandlerCalledAfterFlush, false);
    } finally {
      await new Promise((resolve) => serverMid.close(resolve));
    }
  });

  it("12. Migration utility dry-run tidak memanggil S3, execute skip existing, upload + verifikasi HeadObject SHA-256, dan abaikan file yatim", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nxl-mig-"));
    tempDirs.push(tmpRoot);
    process.env.UPLOAD_STORAGE_DIR = tmpRoot;
    delete process.env.S3_BUCKET_NAME;

    const docKey = "company-documents/comp-1/doc1.pdf";
    const existingS3Key = "trip-reports/trip-1/existing.png";
    const orphanKey = "company-documents/comp-1/orphan.png";

    await fs.mkdir(path.join(tmpRoot, "company-documents/comp-1"), {
      recursive: true,
    });
    await fs.mkdir(path.join(tmpRoot, "trip-reports/trip-1"), {
      recursive: true,
    });
    await fs.writeFile(path.join(tmpRoot, docKey), VALID_PDF);
    await fs.writeFile(path.join(tmpRoot, existingS3Key), VALID_PNG);
    await fs.writeFile(path.join(tmpRoot, orphanKey), VALID_PNG);

    const fakePool = {
      async query(sql) {
        if (sql.includes("FROM company_documents")) {
          return {
            rows: [
              {
                id: "doc-row-1",
                company_id: "comp-1",
                document_type: "NIB",
                file_url: docKey,
              },
            ],
          };
        }
        return {
          rows: [
            {
              id: "rep-row-1",
              trip_id: "trip-1",
              report_type: "departure",
              photo_url: existingS3Key,
            },
          ],
        };
      },
    };

    // Dry-run: must make ZERO S3 calls
    const dryRes = await runLocalUploadsMigration({
      execute: false,
      pool: fakePool,
    });
    assert.equal(dryRes.summary.mode, "dry-run");
    assert.equal(dryRes.summary.total_db_records, 2);
    assert.equal(dryRes.summary.ready_or_uploaded, 2);
    assert.equal(
      dryRes.summary.total_bytes,
      VALID_PDF.length + VALID_PNG.length
    );

    // Execute mode against mock S3:
    // - docKey does not exist -> PutObject + GetObject read-back SHA-256 verification
    // - existingS3Key seeded with IDENTICAL VALID_PNG -> verified via GetObject & skipped without overwrite
    const mockS3 = createInMemoryMockS3();
    mockS3.objects.set(`nexus-load-uploads/${existingS3Key}`, {
      Body: VALID_PNG,
      ContentType: "image/png",
      ContentLength: VALID_PNG.length,
      Metadata: {},
    });

    let beforeExecuteInfo = null;
    const execRes = await runLocalUploadsMigration({
      execute: true,
      overwrite: false,
      pool: fakePool,
      s3Client: mockS3.client,
      s3Config: { mode: "s3", bucket: "nexus-load-uploads" },
      onBeforeExecute: (info) => {
        beforeExecuteInfo = info;
      },
    });

    assert.equal(execRes.summary.mode, "execute");
    assert.equal(execRes.summary.ready_or_uploaded, 1);
    assert.equal(execRes.summary.skipped_existing, 1);
    assert.equal(execRes.summary.conflicts, 0);
    assert.equal(execRes.summary.failed, 0);
    assert.ok(beforeExecuteInfo?.databaseTarget?.masked);
    assert.equal(beforeExecuteInfo.bucket, "nexus-load-uploads");

    // Verify docKey uploaded with ContentType and verified via GetObject read-back
    const uploadedDoc = mockS3.objects.get(`nexus-load-uploads/${docKey}`);
    assert.ok(uploadedDoc);
    assert.equal(uploadedDoc.ContentType, "application/pdf");
    const expectedPdfSha = crypto
      .createHash("sha256")
      .update(VALID_PDF)
      .digest("hex");
    assert.equal(uploadedDoc.Metadata["source-sha256"], expectedPdfSha);
    assert.equal(
      execRes.items.find((i) => i.storageKey === docKey)?.status,
      "UPLOADED_VERIFIED"
    );
    assert.equal(
      execRes.items.find((i) => i.storageKey === docKey)?.remoteSha256,
      expectedPdfSha
    );
    assert.equal(
      execRes.items.find((i) => i.storageKey === existingS3Key)?.status,
      "SKIPPED_EXISTING_VERIFIED"
    );
    // Ensure GetObject was used for both upload read-back and existing object verification, and only 1 PutObject ran
    assert.equal(
      mockS3.calls.filter((c) => c.type === "PutObject").length,
      1
    );
    assert.equal(
      mockS3.calls.filter((c) => c.type === "GetObject").length,
      2
    );
    assert.deepEqual(
      mockS3.objects.get(`nexus-load-uploads/${existingS3Key}`).Body,
      VALID_PNG
    );
    assert.equal(mockS3.objects.has(`nexus-load-uploads/${orphanKey}`), false);
    // Local files remain untouched
    assert.deepEqual(await fs.readFile(path.join(tmpRoot, docKey)), VALID_PDF);
  });

  it("13. Verifikasi read-back SHA-256: mismatch pasca-upload, objek eksisting berbeda (conflict tanpa overwrite), GetObject error, dan ignoransi ETag", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nxl-mig-vrf-"));
    tempDirs.push(tmpRoot);
    process.env.UPLOAD_STORAGE_DIR = tmpRoot;
    delete process.env.S3_BUCKET_NAME;

    const matchKey = "company-documents/comp-2/match.pdf";
    const corruptUploadKey = "company-documents/comp-2/corrupt.pdf";
    const conflictKey = "trip-reports/trip-2/conflict.png";
    const getErrKey = "trip-reports/trip-2/get-err.png";

    await fs.mkdir(path.join(tmpRoot, "company-documents/comp-2"), {
      recursive: true,
    });
    await fs.mkdir(path.join(tmpRoot, "trip-reports/trip-2"), {
      recursive: true,
    });
    await fs.writeFile(path.join(tmpRoot, matchKey), VALID_PDF);
    await fs.writeFile(path.join(tmpRoot, corruptUploadKey), VALID_PDF);
    await fs.writeFile(path.join(tmpRoot, conflictKey), VALID_PNG);
    await fs.writeFile(path.join(tmpRoot, getErrKey), VALID_PNG);

    const makeSinglePool = (table, key) => ({
      async query(sql) {
        if (table === "company_documents" && sql.includes("FROM company_documents")) {
          return {
            rows: [
              {
                id: "doc-1",
                company_id: "comp-2",
                document_type: "SIUP",
                file_url: key,
              },
            ],
          };
        }
        if (table === "trip_reports" && sql.includes("FROM trip_reports")) {
          return {
            rows: [
              {
                id: "rep-1",
                trip_id: "trip-2",
                report_type: "arrival",
                photo_url: key,
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    // A) Hash cocok walau ETag S3 bukan SHA-256 (ETag diabaikan)
    const mockMatch = createInMemoryMockS3();
    const resMatch = await runLocalUploadsMigration({
      execute: true,
      pool: makeSinglePool("company_documents", matchKey),
      s3Client: mockMatch.client,
      s3Config: { mode: "s3", bucket: "nexus-load-uploads" },
    });
    assert.equal(resMatch.summary.ready_or_uploaded, 1);
    assert.equal(resMatch.summary.failed, 0);
    assert.equal(resMatch.items[0].status, "UPLOADED_VERIFIED");
    assert.equal(resMatch.items[0].integrityVerified, true);

    // B) Hash tidak cocok setelah PutObject -> FAILED
    const mockCorrupt = {
      async send(command) {
        if (command instanceof HeadObjectCommand) {
          const err = new Error("NotFound");
          err.name = "NotFound";
          err.$metadata = { httpStatusCode: 404 };
          throw err;
        }
        if (command instanceof PutObjectCommand) {
          return { ETag: '"fake-etag"' };
        }
        if (command instanceof GetObjectCommand) {
          // Body dimodifikasi saat read-back meski panjang sama
          const altered = Buffer.from(VALID_PDF);
          altered[altered.length - 2] = 0x58; // 'X'
          return {
            Body: Readable.from([altered]),
            ContentType: "application/pdf",
            ContentLength: altered.length,
          };
        }
        throw new Error("Unexpected command");
      },
    };
    const resCorrupt = await runLocalUploadsMigration({
      execute: true,
      pool: makeSinglePool("company_documents", corruptUploadKey),
      s3Client: mockCorrupt,
      s3Config: { mode: "s3", bucket: "nexus-load-uploads" },
    });
    assert.equal(resCorrupt.summary.ready_or_uploaded, 0);
    assert.equal(resCorrupt.summary.failed, 1);
    assert.equal(resCorrupt.items[0].status, "FAILED");
    assert.equal(resCorrupt.items[0].integrityVerified, false);
    assert.match(resCorrupt.items[0].error, /SHA-256 mismatch/);

    // C) Objek sudah ada tetapi isinya berbeda -> CONFLICT_EXISTING_MISMATCH, tidak ada PutObject otomatis
    const mockConflict = createInMemoryMockS3();
    const differentBytes = Buffer.from(VALID_PNG);
    differentBytes[differentBytes.length - 1] ^= 0xff;
    mockConflict.objects.set(`nexus-load-uploads/${conflictKey}`, {
      Body: differentBytes,
      ContentType: "image/png",
      ContentLength: differentBytes.length,
      Metadata: {
        // Metadata sengaja disamakan untuk membuktikan cek bukan sekadar baca metadata
        "source-sha256": crypto.createHash("sha256").update(VALID_PNG).digest("hex"),
      },
    });
    const resConflict = await runLocalUploadsMigration({
      execute: true,
      overwrite: false,
      pool: makeSinglePool("trip_reports", conflictKey),
      s3Client: mockConflict.client,
      s3Config: { mode: "s3", bucket: "nexus-load-uploads" },
    });
    assert.equal(resConflict.summary.skipped_existing, 0);
    assert.equal(resConflict.summary.conflicts, 1);
    assert.equal(resConflict.summary.failed, 1);
    assert.equal(resConflict.items[0].status, "CONFLICT_EXISTING_MISMATCH");
    assert.equal(
      mockConflict.calls.filter((c) => c.type === "PutObject").length,
      0
    );
    assert.deepEqual(
      mockConflict.objects.get(`nexus-load-uploads/${conflictKey}`).Body,
      differentBytes
    );

    // D) GetObject error saat memverifikasi objek eksisting -> FAILED, tidak skip, tidak overwrite
    const mockGetErr = createInMemoryMockS3();
    mockGetErr.objects.set(`nexus-load-uploads/${getErrKey}`, {
      Body: VALID_PNG,
      ContentType: "image/png",
      ContentLength: VALID_PNG.length,
      Metadata: {},
    });
    mockGetErr.setForceNextGetError(new Error("S3 read-back network timeout"));
    const resGetErr = await runLocalUploadsMigration({
      execute: true,
      overwrite: false,
      pool: makeSinglePool("trip_reports", getErrKey),
      s3Client: mockGetErr.client,
      s3Config: { mode: "s3", bucket: "nexus-load-uploads" },
    });
    assert.equal(resGetErr.summary.skipped_existing, 0);
    assert.equal(resGetErr.summary.failed, 1);
    assert.equal(resGetErr.items[0].status, "FAILED");
    assert.match(resGetErr.items[0].error, /S3 read-back network timeout/);
    assert.equal(
      mockGetErr.calls.filter((c) => c.type === "PutObject").length,
      0
    );
  });

  it("14. Precedence DATABASE_URL shell atas .env, redaksi target DB aman, dan guard --execute menolak target lokal atau tidak jelas", async () => {
    const dbEnvKeys = [
      "DATABASE_URL",
      "DB_HOST",
      "DB_PORT",
      "DB_NAME",
      "DB_USER",
      "DB_PASSWORD",
      "DB_SSL",
    ];
    const saved = Object.fromEntries(dbEnvKeys.map((k) => [k, process.env[k]]));

    try {
      const tmpEnvDir = await fs.mkdtemp(path.join(os.tmpdir(), "nxl-dotenv-"));
      tempDirs.push(tmpEnvDir);
      const fakeDotEnv = path.join(tmpEnvDir, ".env");
      await fs.writeFile(
        fakeDotEnv,
        [
          "DB_HOST=127.0.0.1",
          "DB_PORT=5432",
          "DB_NAME=nexus_load",
          "DB_USER=local_user",
          "DB_PASSWORD=local_secret_pw",
          "DATABASE_URL=postgresql://dotenv_user:dotenv_secret@127.0.0.1:5432/nexus_load",
        ].join("\n")
      );

      for (const k of dbEnvKeys) delete process.env[k];
      process.env.DATABASE_URL =
        "postgresql://neon_secret_user:neon_secret_pw@ep-calm-meadow.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";

      // Shell env MUST NOT be overwritten by .env
      loadMigrationEnv(fakeDotEnv);
      const target = inspectDatabaseTarget();

      assert.equal(target.source, "DATABASE_URL");
      assert.equal(target.host, "ep-calm-meadow.ap-southeast-1.aws.neon.tech");
      assert.equal(target.database, "neondb");
      assert.equal(target.scope, "remote");
      assert.equal(target.ssl, true);
      assert.equal(target.isClearTarget, true);
      // Redacted output must NEVER leak username/password
      assert.equal(JSON.stringify(target).includes("neon_secret_user"), false);
      assert.equal(JSON.stringify(target).includes("neon_secret_pw"), false);
      assert.equal(JSON.stringify(target).includes("local_secret_pw"), false);

      // Guard menolak --execute pada target DB lokal tanpa membuat panggilan S3 sama sekali
      delete process.env.DATABASE_URL;
      process.env.DB_HOST = "127.0.0.1";
      process.env.DB_PORT = "5432";
      process.env.DB_NAME = "nexus_load";
      process.env.DB_USER = "nexus_admin";
      process.env.DB_PASSWORD = "pw";

      const localTarget = inspectDatabaseTarget();
      assert.equal(localTarget.scope, "local");
      assert.throws(
        () => assertSafeDatabaseTargetForExecute(localTarget),
        /Refusing --execute against local database target/
      );

      // Guard menolak target DATABASE_URL tanpa nama database
      process.env.DATABASE_URL =
        "postgresql://u:p@ep-calm-meadow.ap-southeast-1.aws.neon.tech";
      const unclearTarget = inspectDatabaseTarget();
      assert.equal(unclearTarget.isClearTarget, false);
      assert.throws(
        () => assertSafeDatabaseTargetForExecute(unclearTarget),
        /incomplete or unclear/
      );

      // runLocalUploadsMigration dengan enforceDatabaseGuard: true memblokir sebelum S3 dipanggil
      process.env.DATABASE_URL =
        "postgresql://u:p@127.0.0.1:5432/nexus_load";
      setValidS3Env();
      const mockGuardS3 = createInMemoryMockS3();
      await assert.rejects(
        () =>
          runLocalUploadsMigration({
            execute: true,
            enforceDatabaseGuard: true,
            s3Client: mockGuardS3.client,
            s3Config: { mode: "s3", bucket: "nexus-load-uploads" },
          }),
        /Refusing --execute against local database target/
      );
      assert.equal(mockGuardS3.calls.length, 0);
    } finally {
      for (const k of dbEnvKeys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });
});

describe("Nexus Load End-to-End S3 Auth, Headers & Rollback Verification (Mock S3 + DB)", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const createdUserIds = [];
  const createdCompanyIds = [];
  const createdVehicleIds = [];
  const createdTripIds = [];

  let server;
  let baseUrl;
  let companyACookie;
  let companyBCookie;
  let adminCookie;
  let driverCookie;
  let otherDriverCookie;
  let companyAId;
  let tripAId;
  let mockS3;

  before(async () => {
    setValidS3Env();
    mockS3 = createInMemoryMockS3();
    setS3ClientFactoryForTests(() => mockS3.client);

    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const pool = getDatabasePool();

    // Super admin
    const adminRes = await pool.query(
      `INSERT INTO users (username, email, password_hash, account_type, is_active)
       VALUES ($1, $2, 'hash_placeholder', 'super_admin', TRUE) RETURNING id`,
      [`adm_${runId}`, `adm_${runId}@test.local`]
    );
    createdUserIds.push(adminRes.rows[0].id);

    // Register & login Company A, Company B via HTTP API
    async function registerAndLoginCompany(suffix) {
      const reg = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: `u_${suffix}_${runId}`,
          email: `u_${suffix}_${runId}@test.local`,
          password: "Password123!",
        }),
      });
      const regBody = await reg.json();
      createdUserIds.push(regBody.data.user.id);

      const login = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: `u_${suffix}_${runId}@test.local`,
          password: "Password123!",
        }),
      });
      const cookie = login.headers.get("set-cookie").split(";")[0];

      const onb = await fetch(`${baseUrl}/api/company/profile`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: JSON.stringify({
          name: `PT ${suffix} ${runId}`,
          industry_category: "Logistik",
          address: "Jl. Test Storage No. 1",
        }),
      });
      const onbBody = await onb.json();
      createdCompanyIds.push(onbBody.data.company.id);
      return { cookie, companyId: onbBody.data.company.id, userId: regBody.data.user.id };
    }

    const compA = await registerAndLoginCompany("ca");
    companyACookie = compA.cookie;
    companyAId = compA.companyId;
    const compB = await registerAndLoginCompany("cb");
    companyBCookie = compB.cookie;

    // Seed verified status + admin password hash & login
    const bcryptMod = (await import("bcryptjs")).default;
    const hash = await bcryptMod.hash("Password123!", 10);
    await pool.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [
      hash,
      adminRes.rows[0].id,
    ]);
    const admLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `adm_${runId}@test.local`,
        password: "Password123!",
      }),
    });
    adminCookie = admLogin.headers.get("set-cookie").split(";")[0];

    await pool.query(
      `UPDATE companies SET verification_status = 'verified' WHERE id = $1`,
      [companyAId]
    );

    // Create Driver 1 (for Company A) & Driver 2 (for Company B)
    async function createDriver(cookie, idx) {
      const res = await fetch(`${baseUrl}/api/drivers`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          username: `drv${idx}_${runId}`,
          email: `drv${idx}_${runId}@test.local`,
          initial_password: "Password123!",
          full_name: `Driver ${idx}`,
          phone_number: "0812345678",
          license_number: `SIM-${idx}-${runId}`,
          license_type: "B1_UMUM",
          license_expires_at: "2030-01-01",
        }),
      });
      const body = await res.json();
      assert.equal(res.status, 201, JSON.stringify(body));
      const drvUserId = body.data.driver.user_id;
      createdUserIds.push(drvUserId);

      const drvLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: `drv${idx}_${runId}@test.local`,
          password: "Password123!",
        }),
      });
      return {
        userId: drvUserId,
        cookie: drvLogin.headers.get("set-cookie").split(";")[0],
      };
    }

    await pool.query(
      `UPDATE companies SET verification_status = 'verified' WHERE id = $1`,
      [compB.companyId]
    );

    const drvA = await createDriver(companyACookie, "1");
    driverCookie = drvA.cookie;
    const drvB = await createDriver(companyBCookie, "2");
    otherDriverCookie = drvB.cookie;

    // Vehicle + Scheduled Trip for Company A assigned to drvA
    const vehRes = await fetch(`${baseUrl}/api/vehicles`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: companyACookie },
      body: JSON.stringify({
        plate_number: `S3 ${runId}`,
        vehicle_type: "Box",
        max_weight_kg: 5000,
        max_volume_m3: 20,
      }),
    });
    const vehBody = await vehRes.json();
    assert.equal(vehRes.status, 201, JSON.stringify(vehBody));
    const vehId = vehBody.data.vehicle.id;
    createdVehicleIds.push(vehId);

    const depAt = new Date(Date.now() + 86400_000).toISOString();
    const arrAt = new Date(Date.now() + 2 * 86400_000).toISOString();
    const tripRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: companyACookie },
      body: JSON.stringify({
        vehicle_id: vehId,
        driver_user_id: drvA.userId,
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        planned_departure_at: depAt,
        planned_arrival_at: arrAt,
        offered_weight_kg: 4000,
        offered_volume_m3: 18,
      }),
    });
    const tripBody = await tripRes.json();
    assert.equal(tripRes.status, 201, JSON.stringify(tripBody));
    tripAId = tripBody.data.trip.id;
    createdTripIds.push(tripAId);

    const pubRes = await fetch(`${baseUrl}/api/trips/${tripAId}/publish`, {
      method: "POST",
      headers: { Cookie: companyACookie },
    });
    assert.equal(pubRes.status, 200);
  });

  after(async () => {
    const pool = getDatabasePool();
    if (createdTripIds.length > 0) {
      await pool.query(`DELETE FROM trip_reports WHERE trip_id = ANY($1::uuid[])`, [
        createdTripIds,
      ]);
      await pool.query(`DELETE FROM trips WHERE id = ANY($1::uuid[])`, [
        createdTripIds,
      ]);
    }
    if (createdVehicleIds.length > 0) {
      await pool.query(`DELETE FROM vehicles WHERE id = ANY($1::uuid[])`, [
        createdVehicleIds,
      ]);
    }
    if (createdCompanyIds.length > 0) {
      await pool.query(
        `DELETE FROM company_documents WHERE company_id = ANY($1::uuid[])`,
        [createdCompanyIds]
      );
      await pool.query(
        `DELETE FROM driver_profiles WHERE company_id = ANY($1::uuid[])`,
        [createdCompanyIds]
      );
      await pool.query(
        `DELETE FROM company_members WHERE company_id = ANY($1::uuid[])`,
        [createdCompanyIds]
      );
      await pool.query(
        `DELETE FROM notifications WHERE user_id = ANY($1::uuid[])`,
        [createdUserIds]
      );
      await pool.query(`DELETE FROM companies WHERE id = ANY($1::uuid[])`, [
        createdCompanyIds,
      ]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    restoreStorageEnv();
    await closeDatabasePool();
  });

  it("7. DeleteObject dipanggil saat rollback transaksi database uploadCompanyDocument gagal", async () => {
    const pool = getDatabasePool();
    // Simulate DB suspension guard rollback AFTER S3 upload succeeded
    await pool.query(
      `UPDATE companies SET verification_status = 'suspended' WHERE id = $1`,
      [companyAId]
    );

    const callsBefore = mockS3.calls.length;
    const ownerRow = await pool.query(
      `SELECT user_id FROM company_members WHERE company_id = $1 LIMIT 1`,
      [companyAId]
    );

    try {
      await assert.rejects(
        () =>
          uploadCompanyDocument(ownerRow.rows[0].user_id, {
            documentType: "NIB",
            file: {
              originalname: "nib.pdf",
              mimetype: "application/pdf",
              buffer: VALID_PDF,
            },
          }),
        (err) => err.code === "COMPANY_SUSPENDED"
      );

      const recentCalls = mockS3.calls.slice(callsBefore);
      const putCall = recentCalls.find((c) => c.type === "PutObject");
      const deleteCall = recentCalls.find((c) => c.type === "DeleteObject");
      assert.ok(putCall, "PutObject must run before DB guard rollback");
      assert.ok(deleteCall, "DeleteObject must run during rollback");
      assert.equal(deleteCall.input.Key, putCall.input.Key);
      assert.equal(
        mockS3.objects.has(`nexus-load-uploads/${putCall.input.Key}`),
        false
      );
    } finally {
      await pool.query(
        `UPDATE companies SET verification_status = 'verified' WHERE id = $1`,
        [companyAId]
      );
    }
  });

  it("9 & 11. Dokumen perusahaan S3 mempertahankan otorisasi Company/Admin dan header preview/download", async () => {
    const form = new FormData();
    form.append("document_type", "NIB");
    form.append(
      "file",
      new Blob([VALID_PDF], { type: "application/pdf" }),
      "nib.pdf"
    );

    const upRes = await fetch(`${baseUrl}/api/company/documents`, {
      method: "POST",
      headers: { Cookie: companyACookie },
      body: form,
    });
    assert.equal(upRes.status, 201);
    const docId = (await upRes.json()).data.document.id;

    // Owner company inline preview
    const previewRes = await fetch(
      `${baseUrl}/api/company/documents/${docId}/file`,
      { headers: { Cookie: companyACookie } }
    );
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.headers.get("content-type"), "application/pdf");
    assert.match(previewRes.headers.get("content-disposition"), /^inline;/);
    assert.equal(previewRes.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(
      Buffer.from(await previewRes.arrayBuffer()),
      VALID_PDF
    );

    // Super Admin download (?download=1)
    const adminDownloadRes = await fetch(
      `${baseUrl}/api/admin/documents/${docId}/file?download=1`,
      { headers: { Cookie: adminCookie } }
    );
    assert.equal(adminDownloadRes.status, 200);
    assert.match(
      adminDownloadRes.headers.get("content-disposition"),
      /^attachment;/
    );

    // Other company rejected (404), Driver rejected (403)
    const otherRes = await fetch(
      `${baseUrl}/api/company/documents/${docId}/file`,
      { headers: { Cookie: companyBCookie } }
    );
    assert.equal(otherRes.status, 404);

    const drvRes = await fetch(
      `${baseUrl}/api/company/documents/${docId}/file`,
      { headers: { Cookie: driverCookie } }
    );
    assert.equal(drvRes.status, 403);
  });

  it("10 & 11. Foto laporan driver S3 mempertahankan otorisasi Driver/Company dan header preview/download", async () => {
    const form = new FormData();
    form.append("report_type", "departure");
    form.append("reported_location", "Pool Cakung");
    form.append(
      "photo",
      new Blob([VALID_PNG], { type: "image/png" }),
      "departure.png"
    );

    const upRes = await fetch(`${baseUrl}/api/driver/trips/${tripAId}/reports`, {
      method: "POST",
      headers: { Cookie: driverCookie },
      body: form,
    });
    assert.equal(upRes.status, 201);
    const reportId = (await upRes.json()).data.report.id;

    // Assigned driver preview
    const drvPreview = await fetch(
      `${baseUrl}/api/driver/trips/${tripAId}/reports/${reportId}/photo`,
      { headers: { Cookie: driverCookie } }
    );
    assert.equal(drvPreview.status, 200);
    assert.equal(drvPreview.headers.get("content-type"), "image/png");
    assert.match(drvPreview.headers.get("content-disposition"), /^inline;/);
    assert.equal(drvPreview.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(Buffer.from(await drvPreview.arrayBuffer()), VALID_PNG);

    // Owner company download (?download=1)
    const compDownload = await fetch(
      `${baseUrl}/api/trips/${tripAId}/reports/${reportId}/photo?download=1`,
      { headers: { Cookie: companyACookie } }
    );
    assert.equal(compDownload.status, 200);
    assert.match(
      compDownload.headers.get("content-disposition"),
      /^attachment;/
    );

    // Other company (404), Other driver (404), Super Admin (403)
    const otherCompRes = await fetch(
      `${baseUrl}/api/trips/${tripAId}/reports/${reportId}/photo`,
      { headers: { Cookie: companyBCookie } }
    );
    assert.equal(otherCompRes.status, 404);

    const otherDrvRes = await fetch(
      `${baseUrl}/api/driver/trips/${tripAId}/reports/${reportId}/photo`,
      { headers: { Cookie: otherDriverCookie } }
    );
    assert.equal(otherDrvRes.status, 404);

    const adminRes = await fetch(
      `${baseUrl}/api/trips/${tripAId}/reports/${reportId}/photo`,
      { headers: { Cookie: adminCookie } }
    );
    assert.equal(adminRes.status, 403);
  });
});
