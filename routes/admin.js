import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pool from "../config/database.js";

const router = express.Router();

// Admin login
router.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    console.log("Login attempt:", {
      username,
      password: password ? "***" : "empty",
    });

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Username dan password harus diisi",
      });
    }

    // Check admin in database
    const [adminRows] = await pool.execute(
      "SELECT * FROM admin_users WHERE (username = ? OR email = ?) AND is_active = TRUE",
      [username, username]
    );

    console.log("Admin found:", adminRows.length);

    if (adminRows.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Username atau password salah",
      });
    }

    const admin = adminRows[0];
    console.log("Admin data:", {
      id: admin.id,
      username: admin.username,
      hasPassword: !!admin.password,
    });

    // Verify password
    const validPassword = await bcrypt.compare(password, admin.password);
    console.log("Password valid:", validPassword);

    if (!validPassword) {
      return res.status(401).json({
        success: false,
        message: "Username atau password salah",
      });
    }

    // Update last login
    await pool.execute(
      "UPDATE admin_users SET last_login = CURRENT_TIMESTAMP WHERE id = ?",
      [admin.id]
    );

    // Create token
    const token = jwt.sign(
      {
        id: admin.id,
        username: admin.username,
        email: admin.email,
        role: admin.role,
      },
      process.env.JWT_SECRET,
      { expiresIn: "24h" }
    );

    console.log("Login successful for:", admin.username);

    res.json({
      success: true,
      message: "Login berhasil",
      token,
      admin: {
        id: admin.id,
        username: admin.username,
        email: admin.email,
        role: admin.role,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({
      success: false,
      message: "Terjadi kesalahan server: " + error.message,
    });
  }
});

// Verify token middleware (for protected routes)
export const authMiddleware = async (req, res, next) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Token akses diperlukan",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Verify admin exists and is active
    const [adminRows] = await pool.execute(
      "SELECT * FROM admin_users WHERE id = ? AND is_active = TRUE",
      [decoded.id]
    );

    if (adminRows.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Token tidak valid",
      });
    }

    req.admin = adminRows[0];
    next();
  } catch (error) {
    console.error("Auth middleware error:", error);

    if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        message: "Token telah kadaluarsa",
      });
    }

    if (error.name === "JsonWebTokenError") {
      return res.status(401).json({
        success: false,
        message: "Token tidak valid",
      });
    }

    res.status(500).json({
      success: false,
      message: "Terjadi kesalahan server",
    });
  }
};

// Verify token endpoint
router.get("/verify", authMiddleware, (req, res) => {
  res.json({
    success: true,
    message: "Token valid",
    admin: {
      id: req.admin.id,
      username: req.admin.username,
      email: req.admin.email,
      role: req.admin.role,
    },
  });
});

// Get admin profile
router.get("/profile", authMiddleware, (req, res) => {
  res.json({
    success: true,
    admin: {
      id: req.admin.id,
      username: req.admin.username,
      email: req.admin.email,
      role: req.admin.role,
    },
  });
});

// HAPUS SEMUA 404 HANDLER DI BAWAH INI JIKA ADA!
// JANGAN ADA: router.get("/*", ...)
// JANGAN ADA: router.all("/*", ...)
// JANGAN ADA: router.use("/*", ...)

export default router;
