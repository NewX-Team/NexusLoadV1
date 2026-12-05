import readline from "node:readline";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import { closeDatabasePool, getDatabasePool } from "../config/database.js";

dotenv.config({ quiet: true });

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BCRYPT_SALT_ROUNDS = 12;

function promptText(rl, question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer));
  });
}

function promptPassword(question) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error("Interactive terminal (TTY) is required to enter password securely."));
      return;
    }

    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(question);

    let password = "";
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    function cleanup() {
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
      stdin.removeListener("data", onData);
    }

    function onData(chunk) {
      for (const ch of chunk) {
        if (ch === "\n" || ch === "\r" || ch === "\u0004") {
          cleanup();
          stdout.write("\n");
          resolve(password);
          return;
        }
        if (ch === "\u0003") {
          cleanup();
          stdout.write("\n");
          reject(new Error("Operation cancelled by user."));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (password.length > 0) {
            password = password.slice(0, -1);
          }
          continue;
        }
        password += ch;
      }
    }

    stdin.on("data", onData);
  });
}

async function run() {
  if (!process.stdin.isTTY) {
    console.error("Error: create-super-admin must be run interactively in a terminal.");
    process.exitCode = 1;
    return;
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let username = "";
  let email = "";
  let password = "";

  try {
    console.log("=== Nexus Load: Initialize Super Admin Account ===");
    username = (await promptText(rl, "Username (min 3 chars): ")).trim();
    email = (await promptText(rl, "Email: ")).trim().toLowerCase();
  } finally {
    rl.close();
  }

  if (username.length < 3 || username.length > 50 || /\s/.test(username)) {
    console.error("Error: Username must be 3-50 characters with no whitespace.");
    process.exitCode = 1;
    return;
  }

  if (!EMAIL_REGEX.test(email) || email.length > 255) {
    console.error("Error: Please enter a valid email address.");
    process.exitCode = 1;
    return;
  }

  try {
    password = await promptPassword("Password (min 8 chars, hidden): ");
    const confirmPassword = await promptPassword("Confirm Password (hidden): ");

    if (password.length < 8 || password.length > 128) {
      console.error("Error: Password must be between 8 and 128 characters.");
      process.exitCode = 1;
      return;
    }

    if (password !== confirmPassword) {
      console.error("Error: Password confirmation does not match.");
      process.exitCode = 1;
      return;
    }

    const pool = getDatabasePool();

    const duplicateCheck = await pool.query(
      `SELECT id
       FROM users
       WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2)
       LIMIT 1`,
      [username, email]
    );

    if (duplicateCheck.rows.length > 0) {
      console.error("Error: An account with that username or email already exists.");
      process.exitCode = 1;
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

    const insertResult = await pool.query(
      `INSERT INTO users (username, email, password_hash, account_type)
       VALUES ($1, $2, $3, 'super_admin')
       RETURNING id, username, email, account_type, is_active, created_at`,
      [username, email, passwordHash]
    );

    const created = insertResult.rows[0];
    console.log("Super Admin account created successfully:");
    console.log(`- ID: ${created.id}`);
    console.log(`- Username: ${created.username}`);
    console.log(`- Email: ${created.email}`);
    console.log(`- Role: ${created.account_type}`);
  } catch (error) {
    if (error?.code === "23505") {
      console.error("Error: An account with that username or email already exists.");
    } else {
      console.error("Error creating Super Admin:", error?.message || "Unknown error");
    }
    process.exitCode = 1;
  } finally {
    password = "";
    await closeDatabasePool();
  }
}

await run();
