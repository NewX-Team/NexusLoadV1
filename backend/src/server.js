import dotenv from "dotenv";
import { createApp } from "./app.js";
import { closeDatabasePool } from "./config/database.js";

dotenv.config();

const app = createApp();
const PORT = process.env.PORT || 5000;

// Menjalankan server
const server = app.listen(PORT, () => {
  console.log(`Nexus Load Backend running on http://localhost:${PORT}`);
});

// Penutupan koneksi server dan database pool secara bersih
let isShuttingDown = false;

async function handleShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`\nReceived ${signal}. Closing backend server and database pool...`);

  server.close(async () => {
    try {
      await closeDatabasePool();
      console.log("Database pool closed cleanly.");
      process.exit(0);
    } catch (error) {
      console.error("Error while closing database pool:", error?.message || "Unknown error");
      process.exit(1);
    }
  });
}

process.on("SIGINT", () => handleShutdown("SIGINT"));
process.on("SIGTERM", () => handleShutdown("SIGTERM"));
