import express from "express";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import pool from "../config/database.js";
import { authMiddleware } from "./admin.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// Configure multer for webinar images - WEBINAR
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, "../../frontend/public/webinar");
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, "webinar-" + uniqueSuffix + path.extname(file.originalname));
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Hanya file gambar yang diizinkan"), false);
    }
  },
});

// GET all webinars (public - NO AUTH REQUIRED)
router.get("/", async (req, res) => {
  try {
    const { status, featured, show_on_homepage } = req.query;

    let query = "SELECT * FROM webinars WHERE 1=1";
    let params = [];

    if (status) {
      query += " AND status = ?";
      params.push(status);
    }

    if (featured !== undefined) {
      query += " AND featured = ?";
      params.push(featured === "true");
    }

    if (show_on_homepage !== undefined) {
      query += " AND show_on_homepage = ?";
      params.push(show_on_homepage === "true");
    }

    query += " ORDER BY schedule_date DESC, created_at DESC";

    const [webinars] = await pool.execute(query, params);

    res.json({ success: true, webinars });
  } catch (error) {
    console.error("Get webinars error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET webinar by slug (public - NO AUTH REQUIRED)
router.get("/:slug", async (req, res) => {
  try {
    const [webinars] = await pool.execute(
      "SELECT * FROM webinars WHERE slug = ?",
      [req.params.slug]
    );

    if (webinars.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Webinar tidak ditemukan",
      });
    }

    res.json({ success: true, webinar: webinars[0] });
  } catch (error) {
    console.error("Get webinar error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// CREATE webinar (protected)
router.post(
  "/",
  authMiddleware,
  upload.single("poster_image"),
  async (req, res) => {
    try {
      const {
        title,
        slug,
        description,
        excerpt,
        speaker_name,
        speaker_role,
        speaker_bio,
        schedule_date,
        schedule_time,
        duration,
        platform,
        requirements,
        features,
        google_form_id,
        direct_registration = true,
        featured = false,
        status = "upcoming",
        max_participants,
        price = 0,
        show_on_homepage = false,
      } = req.body;

      console.log("Received webinar data:", {
        title,
        slug,
        description,
        speaker_name,
        schedule_date,
      });

      let poster_image = "";
      if (req.file) {
        poster_image = `/webinar/${req.file.filename}`;
      }

      // Basic validation
      if (
        !title ||
        !slug ||
        !description ||
        !speaker_name ||
        !schedule_date ||
        !schedule_time
      ) {
        return res.status(400).json({
          success: false,
          message: "Field wajib harus diisi",
        });
      }

      const [result] = await pool.execute(
        `INSERT INTO webinars 
       (title, slug, description, excerpt, poster_image, speaker_name, speaker_role, speaker_bio,
        schedule_date, schedule_time, duration, platform, requirements, features, google_form_id, 
        direct_registration, featured, status, max_participants, price, show_on_homepage) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          title,
          slug,
          description,
          excerpt || "",
          poster_image,
          speaker_name,
          speaker_role || "",
          speaker_bio || "",
          schedule_date,
          schedule_time,
          duration || "2 jam",
          platform || "Zoom Meeting",
          requirements ? JSON.stringify(requirements) : null,
          features ? JSON.stringify(features) : null,
          google_form_id || "",
          direct_registration === "true" || direct_registration === true,
          featured === "true" || featured === true,
          status,
          max_participants || null,
          price || 0,
          show_on_homepage === "true" || show_on_homepage === true,
        ]
      );

      const [newWebinar] = await pool.execute(
        "SELECT * FROM webinars WHERE id = ?",
        [result.insertId]
      );

      res.status(201).json({
        success: true,
        message: "Webinar berhasil dibuat",
        webinar: newWebinar[0],
      });
    } catch (error) {
      console.error("Create webinar error:", error);

      if (error.code === "ER_DUP_ENTRY") {
        return res.status(400).json({
          success: false,
          message: "Slug sudah digunakan",
        });
      }

      res.status(500).json({
        success: false,
        message: "Gagal membuat webinar: " + error.message,
      });
    }
  }
);

// UPDATE webinar (protected)
router.put(
  "/:id",
  authMiddleware,
  upload.single("poster_image"),
  async (req, res) => {
    try {
      const webinarId = req.params.id;

      // Check if webinar exists
      const [existingWebinars] = await pool.execute(
        "SELECT * FROM webinars WHERE id = ?",
        [webinarId]
      );

      if (existingWebinars.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Webinar tidak ditemukan",
        });
      }

      let poster_image = existingWebinars[0].poster_image;
      if (req.file) {
        poster_image = `/webinar/${req.file.filename}`;
      }

      const {
        title,
        slug,
        description,
        excerpt,
        speaker_name,
        speaker_role,
        speaker_bio,
        speaker_image,
        schedule_date,
        schedule_time,
        duration,
        platform,
        requirements,
        features,
        google_form_id,
        direct_registration,
        featured,
        status,
        max_participants,
        price,
        show_on_homepage,
      } = req.body;

      const [result] = await pool.execute(
        `UPDATE webinars SET 
       title = ?, slug = ?, description = ?, excerpt = ?, poster_image = ?, 
       speaker_name = ?, speaker_role = ?, speaker_bio = ?, speaker_image = ?,
       schedule_date = ?, schedule_time = ?, duration = ?, platform = ?, 
       requirements = ?, features = ?, google_form_id = ?, direct_registration = ?,
       featured = ?, status = ?, max_participants = ?, price = ?, show_on_homepage = ?
       WHERE id = ?`,
        [
          title,
          slug,
          description,
          excerpt,
          poster_image,
          speaker_name,
          speaker_role,
          speaker_bio,
          speaker_image || "",
          schedule_date,
          schedule_time,
          duration,
          platform,
          requirements ? JSON.stringify(requirements) : null,
          features ? JSON.stringify(features) : null,
          google_form_id,
          direct_registration === "true" || direct_registration === true,
          featured === "true" || featured === true,
          status,
          max_participants,
          price,
          show_on_homepage === "true" || show_on_homepage === true,
          webinarId,
        ]
      );

      const [updatedWebinar] = await pool.execute(
        "SELECT * FROM webinars WHERE id = ?",
        [webinarId]
      );

      res.json({
        success: true,
        message: "Webinar berhasil diupdate",
        webinar: updatedWebinar[0],
      });
    } catch (error) {
      console.error("Update webinar error:", error);
      res.status(500).json({
        success: false,
        message: "Gagal mengupdate webinar: " + error.message,
      });
    }
  }
);

// DELETE webinar (protected)
router.delete("/:id", authMiddleware, async (req, res) => {
  try {
    const webinarId = req.params.id;

    const [result] = await pool.execute("DELETE FROM webinars WHERE id = ?", [
      webinarId,
    ]);

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Webinar tidak ditemukan",
      });
    }

    res.json({
      success: true,
      message: "Webinar berhasil dihapus",
    });
  } catch (error) {
    console.error("Delete webinar error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal menghapus webinar: " + error.message,
    });
  }
});

export default router;
