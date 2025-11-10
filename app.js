import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

// Handle deprecation warnings
process.removeAllListeners("warning");
process.on("warning", (warning) => {
  if (
    warning.name === "DeprecationWarning" &&
    warning.message.includes("util._extend")
  ) {
    return; // Ignore this specific deprecation warning
  }
  console.warn(warning.name, warning.message);
});

// Load environment variables
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// CORS configuration - ALLOW ALL FOR DEVELOPMENT
app.use(
  cors({
    origin: function (origin, callback) {
      // Allow requests with no origin (like mobile apps or curl requests)
      if (!origin) return callback(null, true);

      // Allow all origins in development
      if (process.env.NODE_ENV === "development") {
        return callback(null, true);
      }

      // In production, you can specify allowed origins
      callback(null, true);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  })
);

// Middleware untuk handle preflight requests
app.options("*", cors());

// Middleware - INCREASE LIMIT FOR FILE UPLOADS
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Serve static files from uploads directories
app.use("/uploads", express.static(path.join(__dirname, "uploads")));
app.use(
  "/artikel",
  express.static(path.join(__dirname, "../frontend/public/uploads/articles"))
);
app.use(
  "/webinar",
  express.static(path.join(__dirname, "../frontend/public/webinar"))
);
app.use(
  "/popup",
  express.static(path.join(__dirname, "../frontend/public/popup"))
);
app.use(
  "/competitions",
  express.static(path.join(__dirname, "../frontend/public/competitions"))
);

// Serve static files from frontend public directory
app.use(express.static(path.join(__dirname, "../frontend/public")));

// Import routes
import adminRoutes from "./routes/admin.js";
import articleRoutes from "./routes/articles.js";
import webinarRoutes from "./routes/webinars.js";
import popupRoutes from "./routes/popups.js";
import competitionRoutes from "./routes/competitions.js";
import tutorRoutes from "./routes/tutor.js";

// API Routes
console.log("🔄 Registering routes...");

// Test endpoint untuk debug
app.get("/api/test", (req, res) => {
  console.log("✅ Test endpoint called");
  res.json({
    success: true,
    message: "API is working!",
    timestamp: new Date().toISOString(),
    routes: [
      "/api/tutor",
      "/api/admin",
      "/api/articles",
      "/api/webinars",
      "/api/popups",
      "/api/competitions",
    ],
  });
});

// Register routes dengan error handling
try {
  app.use("/api/tutor", tutorRoutes);
  console.log("✅ Tutor routes registered at /api/tutor");
} catch (error) {
  console.error("❌ Failed to register tutor routes:", error);
}

try {
  app.use("/api/admin", adminRoutes);
  console.log("✅ Admin routes registered");
} catch (error) {
  console.error("❌ Failed to register admin routes:", error);
}

try {
  app.use("/api/articles", articleRoutes);
  console.log("✅ Article routes registered");
} catch (error) {
  console.error("❌ Failed to register article routes:", error);
}

try {
  app.use("/api/webinars", webinarRoutes);
  console.log("✅ Webinar routes registered");
} catch (error) {
  console.error("❌ Failed to register webinar routes:", error);
}

try {
  app.use("/api/popups", popupRoutes);
  console.log("✅ Popup routes registered");
} catch (error) {
  console.error("❌ Failed to register popup routes:", error);
}

try {
  app.use("/api/competitions", competitionRoutes);
  console.log("✅ Competition routes registered");
} catch (error) {
  console.error("❌ Failed to register competition routes:", error);
}

// Health check endpoint
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Cakrawala EduCentre API is running!",
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV,
    port: process.env.PORT,
  });
});

// Test tutor endpoint
app.get("/api/tutor/test", (req, res) => {
  console.log("📝 Tutor test endpoint called");
  res.json({
    success: true,
    message: "Tutor endpoint is working!",
    timestamp: new Date().toISOString(),
  });
});

// Test tutor list endpoint
app.get("/api/tutor", async (req, res) => {
  try {
    console.log("🔍 Fetching tutors list...");
    const pool = await import("./config/database.js").then(
      (mod) => mod.default
    );
    const [tutors] = await pool.execute(
      "SELECT id, username, email, full_name, phone, status, created_at FROM tutors ORDER BY created_at DESC"
    );

    console.log(`📊 Found ${tutors.length} tutors`);

    res.json({
      success: true,
      tutors: tutors,
      total: tutors.length,
      message: `Found ${tutors.length} tutors`,
    });
  } catch (error) {
    console.error("❌ Get tutors error:", error);
    res.status(500).json({
      success: false,
      message: "Error getting tutors: " + error.message,
    });
  }
});

// Test students endpoint
app.get("/api/tutor/students/all", async (req, res) => {
  try {
    console.log("🔍 Fetching all students...");
    const pool = await import("./config/database.js").then(
      (mod) => mod.default
    );

    const [students] = await pool.execute(
      `SELECT s.*, 
              t.full_name as tutor_name,
              t.username as tutor_username
       FROM students s 
       JOIN tutors t ON s.tutor_id = t.id
       WHERE s.status = 'active'
       ORDER BY s.name`
    );

    console.log(`📊 Found ${students.length} students`);

    res.json({
      success: true,
      students: students,
      total: students.length,
    });
  } catch (error) {
    console.error("❌ Get students error:", error);
    res.status(500).json({
      success: false,
      message: "Error getting students: " + error.message,
    });
  }
});

// Test payment reports endpoint
app.get("/api/tutor/payment-reports/all", async (req, res) => {
  try {
    console.log("🔍 Fetching payment reports...");
    const pool = await import("./config/database.js").then(
      (mod) => mod.default
    );

    const [reports] = await pool.execute(
      `SELECT pr.*, 
              s.name as student_name, s.fee_per_session,
              t.full_name as tutor_name, t.username as tutor_username
       FROM payment_reports pr
       JOIN students s ON pr.student_id = s.id
       JOIN tutors t ON pr.tutor_id = t.id
       ORDER BY pr.created_at DESC`
    );

    console.log(`📊 Found ${reports.length} payment reports`);

    res.json({
      success: true,
      reports: reports,
      total: reports.length,
    });
  } catch (error) {
    console.error("❌ Get payment reports error:", error);
    res.status(500).json({
      success: false,
      message: "Error getting payment reports: " + error.message,
    });
  }
});

// Test competition endpoint
app.get("/api/test-competitions", async (req, res) => {
  try {
    const pool = await import("./config/database.js").then(
      (mod) => mod.default
    );
    const [competitions] = await pool.execute(
      "SELECT id, title, show_on_homepage, status FROM competitions ORDER BY created_at DESC"
    );

    res.json({
      success: true,
      competitions: competitions,
      total: competitions.length,
      message: `Found ${competitions.length} competitions`,
    });
  } catch (error) {
    console.error("Test competitions error:", error);
    res.status(500).json({
      success: false,
      message: "Error testing competitions: " + error.message,
    });
  }
});

// Debug routes endpoint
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
          const routePath = middleware.regexp
            .toString()
            .replace(/^\//, "")
            .replace(/\\\//g, "/")
            .replace(/\?\(\?=\/\|\)\$/g, "")
            .replace(/\/\^/g, "")
            .replace(/\/\$/g, "")
            .replace(/\\/g, "");

          routes.push({
            path: "/" + routePath + handler.route.path,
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

// Error handling middleware
app.use((error, req, res, next) => {
  console.error("Global Error Handler:", error);

  if (error.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({
      success: false,
      message: "File terlalu besar. Maksimal 10MB.",
    });
  }

  if (error.message.includes("Hanya file gambar yang diizinkan")) {
    return res.status(400).json({
      success: false,
      message: "Hanya file gambar yang diizinkan (JPG, PNG, GIF)",
    });
  }

  res.status(500).json({
    success: false,
    message: "Terjadi kesalahan server",
    error: process.env.NODE_ENV === "development" ? error.message : undefined,
  });
});

// 404 handler for API routes
app.use("/api/*", (req, res) => {
  console.log(`❌ 404: ${req.method} ${req.originalUrl}`);
  res.status(404).json({
    success: false,
    message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan`,
  });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Server berjalan di http://0.0.0.0:${PORT}`);
  console.log(`📊 Environment: ${process.env.NODE_ENV}`);
  console.log(`🌐 Frontend URL: ${process.env.FRONTEND_URL}`);
  console.log(`🗄️ Database: ${process.env.DB_NAME}`);
  console.log(`🔑 Admin: ${process.env.ADMIN_USERNAME}`);
  console.log(`✅ API Health: http://localhost:${PORT}/api/health`);
  console.log(`🧪 API Test: http://localhost:${PORT}/api/test`);
  console.log(`🎯 Tutor Test: http://localhost:${PORT}/api/tutor/test`);
  console.log(`👨‍🏫 Tutor List: http://localhost:${PORT}/api/tutor`);
  console.log(
    `👥 Students List: http://localhost:${PORT}/api/tutor/students/all`
  );
  console.log(
    `💰 Payment Reports: http://localhost:${PORT}/api/tutor/payment-reports/all`
  );
  console.log(`🐛 Debug Routes: http://localhost:${PORT}/api/debug/routes`);
  console.log(
    `🧪 Test Competitions: http://localhost:${PORT}/api/test-competitions`
  );
});
