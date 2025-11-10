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

// Configure multer for popup images - POPUP
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, "../../frontend/public/popup");
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, "popup-" + uniqueSuffix + path.extname(file.originalname));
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

// GET active popups (public - NO AUTH REQUIRED)
router.get("/active", async (req, res) => {
  try {
    const [popups] = await pool.execute(
      `SELECT * FROM popups 
       WHERE is_active = TRUE 
       AND (start_date IS NULL OR start_date <= CURDATE())
       AND (end_date IS NULL OR end_date >= CURDATE())
       ORDER BY created_at DESC`
    );

    res.json({ success: true, popups });
  } catch (error) {
    console.error("Get active popups error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET all popups (protected)
router.get("/", authMiddleware, async (req, res) => {
  try {
    const [popups] = await pool.execute(
      "SELECT * FROM popups ORDER BY created_at DESC"
    );
    res.json({ success: true, popups });
  } catch (error) {
    console.error("Get popups error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// CREATE popup (protected)
router.post("/", authMiddleware, upload.single("image"), async (req, res) => {
  try {
    const { title, link, start_date, end_date, is_active = true } = req.body;

    console.log("Received popup data:", {
      title,
      link,
      start_date,
      end_date,
      is_active,
    });

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Gambar popup harus diupload",
      });
    }

    const image = `/popup/${req.file.filename}`;

    if (!title) {
      return res.status(400).json({
        success: false,
        message: "Judul popup harus diisi",
      });
    }

    const [result] = await pool.execute(
      `INSERT INTO popups (title, image, link, start_date, end_date, is_active) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        title,
        image,
        link || null,
        start_date || null,
        end_date || null,
        is_active === "true" || is_active === true,
      ]
    );

    const [newPopup] = await pool.execute("SELECT * FROM popups WHERE id = ?", [
      result.insertId,
    ]);

    res.status(201).json({
      success: true,
      message: "Popup berhasil dibuat",
      popup: newPopup[0],
    });
  } catch (error) {
    console.error("Create popup error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal membuat popup: " + error.message,
    });
  }
});

// UPDATE popup (protected)
router.put("/:id", authMiddleware, upload.single("image"), async (req, res) => {
  try {
    const popupId = req.params.id;

    // Check if popup exists
    const [existingPopups] = await pool.execute(
      "SELECT * FROM popups WHERE id = ?",
      [popupId]
    );

    if (existingPopups.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Popup tidak ditemukan",
      });
    }

    let image = existingPopups[0].image;
    if (req.file) {
      image = `/popup/${req.file.filename}`;
    }

    const { title, link, start_date, end_date, is_active } = req.body;

    const [result] = await pool.execute(
      `UPDATE popups SET 
       title = ?, image = ?, link = ?, start_date = ?, end_date = ?, is_active = ?
       WHERE id = ?`,
      [
        title,
        image,
        link || null,
        start_date || null,
        end_date || null,
        is_active === "true" || is_active === true,
        popupId,
      ]
    );

    const [updatedPopup] = await pool.execute(
      "SELECT * FROM popups WHERE id = ?",
      [popupId]
    );

    res.json({
      success: true,
      message: "Popup berhasil diupdate",
      popup: updatedPopup[0],
    });
  } catch (error) {
    console.error("Update popup error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal mengupdate popup: " + error.message,
    });
  }
});

// DELETE popup (protected)
router.delete("/:id", authMiddleware, async (req, res) => {
  try {
    const popupId = req.params.id;

    const [result] = await pool.execute("DELETE FROM popups WHERE id = ?", [
      popupId,
    ]);

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Popup tidak ditemukan",
      });
    }

    res.json({
      success: true,
      message: "Popup berhasil dihapus",
    });
  } catch (error) {
    console.error("Delete popup error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal menghapus popup: " + error.message,
    });
  }
});

export default router;
