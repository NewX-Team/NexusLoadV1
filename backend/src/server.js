import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import aiRoutes from "./routes/aiRoutes.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors({
  origin: "http://localhost:3000"
}));

app.use(express.json());

// Route utama
app.get("/", (req, res) => {
  res.json({
    message: "Welcome to Nexus Load Backend!",
    status: "Running"
  });
});

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Nexus Load Backend is healthy"
  });
});

// Integrasi AI Engine
app.use("/api/ai", aiRoutes);

// Menjalankan server
app.listen(PORT, () => {
  console.log(`Nexus Load Backend running on http://localhost:${PORT}`);
});
