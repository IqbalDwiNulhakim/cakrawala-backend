import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "path";
import { fileURLToPath } from "url";

// Import routes - URUTAN SANGAT PENTING!
import tutorRoutes from "./routes/tutor.js"; // HARUS PERTAMA!
import adminRoutes from "./routes/admin.js";
import articleRoutes from "./routes/articles.js";
import webinarRoutes from "./routes/webinars.js";
import popupRoutes from "./routes/popups.js";

// Database connection test
import { testConnection } from "./config/database.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(helmet());
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    credentials: true,
  })
);

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
});
app.use(limiter);

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// Test database connection
testConnection();

// ✅ ROUTES - TUTOR HARUS SEBELUM ADMIN!
console.log("🔄 Registering routes...");
app.use("/api/tutor", tutorRoutes);
console.log("✅ Tutor routes registered at /api/tutor");

app.use("/api/admin", adminRoutes);
console.log("✅ Admin routes registered at /api/admin");

app.use("/api/articles", articleRoutes);
console.log("✅ Article routes registered at /api/articles");

app.use("/api/webinars", webinarRoutes);
console.log("✅ Webinar routes registered at /api/webinars");

app.use("/api/popups", popupRoutes);
console.log("✅ Popup routes registered at /api/popups");

// Test endpoint untuk tutor - HARUS SETELAH ROUTES
app.get("/api/tutor/test", (req, res) => {
  console.log("📝 Tutor test endpoint called");
  res.json({
    success: true,
    message: "Tutor endpoint is working!",
    timestamp: new Date().toISOString(),
  });
});

// Test endpoint untuk admin
app.get("/api/admin/test", (req, res) => {
  console.log("📝 Admin test endpoint called");
  res.json({
    success: true,
    message: "Admin endpoint is working!",
    timestamp: new Date().toISOString(),
  });
});

// Health Check
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Cakrawala EduCentre API is running!",
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV,
    port: PORT,
  });
});

// List all registered routes (debug)
app.get("/api/debug/routes", (req, res) => {
  const routes = [];

  app._router.stack.forEach((middleware) => {
    if (middleware.route) {
      // Routes registered directly on app
      routes.push({
        path: middleware.route.path,
        methods: Object.keys(middleware.route.methods),
      });
    } else if (middleware.name === "router") {
      // Router middleware
      middleware.handle.stack.forEach((handler) => {
        if (handler.route) {
          routes.push({
            path:
              middleware.regexp.toString().replace(/^\/\^\\|\\\/\?\/\$/g, "") +
              handler.route.path,
            methods: Object.keys(handler.route.methods),
          });
        }
      });
    }
  });

  res.json({
    success: true,
    routes: routes,
    total: routes.length,
  });
});

// Serve static files from React build in production
if (process.env.NODE_ENV === "production") {
  app.use(express.static(path.join(__dirname, "../frontend/build")));
  app.get("*", (req, res) => {
    res.sendFile(path.join(__dirname, "../frontend/build", "index.html"));
  });
}

// 404 Handler - HARUS DI AKHIR SETELAH SEMUA ROUTES
app.use("/api/*", (req, res) => {
  console.log(`❌ 404: ${req.method} ${req.originalUrl}`);
  res.status(404).json({
    success: false,
    message: `API endpoint ${req.method} ${req.originalUrl} not found`,
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("💥 Server error:", err);
  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
});

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📊 Database: ${process.env.DB_NAME || "cakrawala_db"}`);
  console.log(`🌐 Environment: ${process.env.NODE_ENV || "development"}`);
  console.log(`🔗 Health check: http://localhost:${PORT}/api/health`);
  console.log(`🔗 Tutor test: http://localhost:${PORT}/api/tutor/test`);
  console.log(`🔗 Admin test: http://localhost:${PORT}/api/admin/test`);
  console.log(`🔗 Debug routes: http://localhost:${PORT}/api/debug/routes`);
});
