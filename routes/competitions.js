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

// Configure multer for competition images
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, "../../frontend/public/competitions");
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, "competition-" + uniqueSuffix + path.extname(file.originalname));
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

// Helper function untuk generate slug
const generateSlug = (title) => {
  return title
    .toLowerCase()
    .replace(/[^\w ]+/g, "")
    .replace(/ +/g, "-")
    .replace(/-+/g, "-")
    .substring(0, 100);
};

// GET all competitions (public - NO AUTH REQUIRED)
router.get("/", async (req, res) => {
  try {
    const { show_on_homepage, status = "active" } = req.query;

    let query = "SELECT * FROM competitions WHERE status = ?";
    let params = [status];

    // HAPUS: featured parameter
    if (show_on_homepage !== undefined) {
      query += " AND show_on_homepage = ?";
      params.push(show_on_homepage === "true");
    }

    query += " ORDER BY event_date DESC, created_at DESC";

    const [competitions] = await pool.execute(query, params);

    // Parse JSON fields for response
    const parsedCompetitions = competitions.map((comp) => ({
      ...comp,
      categories: comp.categories ? JSON.parse(comp.categories) : [],
      age_groups: comp.age_groups ? JSON.parse(comp.age_groups) : [],
      prizes: comp.prizes ? JSON.parse(comp.prizes) : [],
    }));

    res.json({ success: true, competitions: parsedCompetitions });
  } catch (error) {
    console.error("Get competitions error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET competition by slug (public - NO AUTH REQUIRED)
router.get("/slug/:slug", async (req, res) => {
  try {
    const { slug } = req.params;
    console.log("Fetching competition by slug:", slug);

    const [competitions] = await pool.execute(
      "SELECT * FROM competitions WHERE slug = ?",
      [slug]
    );

    if (competitions.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Kompetisi tidak ditemukan",
      });
    }

    const competition = competitions[0];

    // Parse JSON fields for response
    const parsedCompetition = {
      ...competition,
      categories: competition.categories
        ? JSON.parse(competition.categories)
        : [],
      age_groups: competition.age_groups
        ? JSON.parse(competition.age_groups)
        : [],
      prizes: competition.prizes ? JSON.parse(competition.prizes) : [],
    };

    res.json({
      success: true,
      data: parsedCompetition,
    });
  } catch (error) {
    console.error("Get competition by slug error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: error.message,
    });
  }
});

// GET competitions for homepage (public - NO AUTH REQUIRED)
router.get("/homepage/display", async (req, res) => {
  try {
    console.log("Fetching homepage competitions...");

    const [competitions] = await pool.execute(
      `SELECT * FROM competitions 
       WHERE show_on_homepage = TRUE 
       AND status = 'active'
       ORDER BY event_date ASC 
       LIMIT 3`
    );

    console.log(`Found ${competitions.length} competitions for homepage`);

    // Parse JSON fields for response - FIXED VERSION
    const parsedCompetitions = competitions.map((comp) => {
      // Safely parse JSON fields
      let categories = [];
      let age_groups = [];
      let prizes = [];

      try {
        categories = comp.categories ? JSON.parse(comp.categories) : [];
      } catch (e) {
        console.error("Error parsing categories for competition", comp.id, e);
        categories = [];
      }

      try {
        age_groups = comp.age_groups ? JSON.parse(comp.age_groups) : [];
      } catch (e) {
        console.error("Error parsing age_groups for competition", comp.id, e);
        age_groups = [];
      }

      try {
        prizes = comp.prizes ? JSON.parse(comp.prizes) : [];
      } catch (e) {
        console.error("Error parsing prizes for competition", comp.id, e);
        prizes = [];
      }

      return {
        ...comp,
        categories: Array.isArray(categories) ? categories : [],
        age_groups: Array.isArray(age_groups) ? age_groups : [],
        prizes: Array.isArray(prizes) ? prizes : [],
      };
    });

    res.json({
      success: true,
      data: parsedCompetitions, // PERBAIKAN: gunakan 'data' bukan 'competitions'
      count: parsedCompetitions.length,
    });
  } catch (error) {
    console.error("Get homepage competitions error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: error.message,
    });
  }
});

// CREATE competition (protected) - PERBAIKAN: HAPUS featured field
router.post("/", authMiddleware, upload.single("image"), async (req, res) => {
  try {
    const {
      title,
      slug,
      description,
      excerpt,
      event_date,
      event_time,
      location,
      categories,
      age_groups,
      registration_info,
      prizes,
      terms_conditions,
      show_on_homepage = false,
      status = "active",
    } = req.body;

    console.log("Received competition data:", {
      title,
      slug,
      event_date,
      location,
      show_on_homepage,
      hasImage: !!req.file,
    });

    let image = "";
    if (req.file) {
      image = `/competitions/${req.file.filename}`;
      console.log("Image saved:", image);
    }

    // Validation
    if (!title || !description || !event_date || !location || !slug) {
      return res.status(400).json({
        success: false,
        message: "Field wajib harus diisi (termasuk slug)",
      });
    }

    // Check if slug already exists
    const [existingSlug] = await pool.execute(
      "SELECT id FROM competitions WHERE slug = ?",
      [slug]
    );

    if (existingSlug.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Slug sudah digunakan, gunakan slug yang berbeda",
      });
    }

    // PERBAIKAN: HAPUS featured field dari INSERT query
    const [result] = await pool.execute(
      `INSERT INTO competitions 
       (title, slug, description, excerpt, image, event_date, event_time, location, 
        categories, age_groups, registration_info, prizes, terms_conditions,
        show_on_homepage, status) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title,
        slug,
        description,
        excerpt || "",
        image,
        event_date,
        event_time || "",
        location,
        categories ? JSON.stringify(categories) : null,
        age_groups ? JSON.stringify(age_groups) : null,
        registration_info || "",
        prizes ? JSON.stringify(prizes) : null,
        terms_conditions || "",
        show_on_homepage === "true" || show_on_homepage === true,
        status,
      ]
    );

    const [newCompetition] = await pool.execute(
      "SELECT * FROM competitions WHERE id = ?",
      [result.insertId]
    );

    // Parse JSON fields for response
    const parsedCompetition = {
      ...newCompetition[0],
      categories: newCompetition[0].categories
        ? JSON.parse(newCompetition[0].categories)
        : [],
      age_groups: newCompetition[0].age_groups
        ? JSON.parse(newCompetition[0].age_groups)
        : [],
      prizes: newCompetition[0].prizes
        ? JSON.parse(newCompetition[0].prizes)
        : [],
    };

    res.status(201).json({
      success: true,
      message: "Kompetisi berhasil dibuat",
      competition: parsedCompetition,
    });
  } catch (error) {
    console.error("Create competition error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal membuat kompetisi: " + error.message,
    });
  }
});

// Di routes/competitions.js - UPDATE competition
router.put("/:id", authMiddleware, upload.single("image"), async (req, res) => {
  try {
    const competitionId = req.params.id;

    // Check if competition exists
    const [existingCompetitions] = await pool.execute(
      "SELECT * FROM competitions WHERE id = ?",
      [competitionId]
    );

    if (existingCompetitions.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Kompetisi tidak ditemukan",
      });
    }

    let image = existingCompetitions[0].image;
    if (req.file) {
      image = `/competitions/${req.file.filename}`;
    }

    const {
      title,
      slug,
      description,
      excerpt,
      event_date,
      event_time,
      location,
      categories,
      age_groups,
      registration_info,
      prizes,
      terms_conditions,
      show_on_homepage,
      status,
    } = req.body;

    console.log("Updating competition:", {
      id: competitionId,
      title,
      slug,
      show_on_homepage,
      status,
    });

    // Jika hanya update show_on_homepage (dari toggle)
    if (
      Object.keys(req.body).length === 1 &&
      req.body.show_on_homepage !== undefined
    ) {
      console.log("🔄 Quick update - hanya show_on_homepage");

      const [result] = await pool.execute(
        `UPDATE competitions SET show_on_homepage = ? WHERE id = ?`,
        [
          show_on_homepage === "true" || show_on_homepage === true,
          competitionId,
        ]
      );

      const [updatedCompetition] = await pool.execute(
        "SELECT * FROM competitions WHERE id = ?",
        [competitionId]
      );

      // Parse JSON fields for response
      const parsedCompetition = {
        ...updatedCompetition[0],
        categories: updatedCompetition[0].categories
          ? JSON.parse(updatedCompetition[0].categories)
          : [],
        age_groups: updatedCompetition[0].age_groups
          ? JSON.parse(updatedCompetition[0].age_groups)
          : [],
        prizes: updatedCompetition[0].prizes
          ? JSON.parse(updatedCompetition[0].prizes)
          : [],
      };

      return res.json({
        success: true,
        message: "Status homepage berhasil diupdate",
        competition: parsedCompetition,
      });
    }

    // Check if slug already exists (for other competitions)
    if (slug) {
      const [existingSlug] = await pool.execute(
        "SELECT id FROM competitions WHERE slug = ? AND id != ?",
        [slug, competitionId]
      );

      if (existingSlug.length > 0) {
        return res.status(400).json({
          success: false,
          message: "Slug sudah digunakan oleh kompetisi lain",
        });
      }
    }

    // Full update
    const [result] = await pool.execute(
      `UPDATE competitions SET 
       title = ?, slug = ?, description = ?, excerpt = ?, image = ?, event_date = ?, event_time = ?, 
       location = ?, categories = ?, age_groups = ?, registration_info = ?, prizes = ?, 
       terms_conditions = ?, show_on_homepage = ?, status = ?
       WHERE id = ?`,
      [
        title,
        slug || existingCompetitions[0].slug,
        description,
        excerpt,
        image,
        event_date,
        event_time,
        location,
        categories ? JSON.stringify(categories) : null,
        age_groups ? JSON.stringify(age_groups) : null,
        registration_info,
        prizes ? JSON.stringify(prizes) : null,
        terms_conditions,
        show_on_homepage === "true" || show_on_homepage === true,
        status,
        competitionId,
      ]
    );

    const [updatedCompetition] = await pool.execute(
      "SELECT * FROM competitions WHERE id = ?",
      [competitionId]
    );

    // Parse JSON fields for response
    const parsedCompetition = {
      ...updatedCompetition[0],
      categories: updatedCompetition[0].categories
        ? JSON.parse(updatedCompetition[0].categories)
        : [],
      age_groups: updatedCompetition[0].age_groups
        ? JSON.parse(updatedCompetition[0].age_groups)
        : [],
      prizes: updatedCompetition[0].prizes
        ? JSON.parse(updatedCompetition[0].prizes)
        : [],
    };

    res.json({
      success: true,
      message: "Kompetisi berhasil diupdate",
      competition: parsedCompetition,
    });
  } catch (error) {
    console.error("Update competition error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal mengupdate kompetisi: " + error.message,
    });
  }
});

// DELETE competition (protected)
router.delete("/:id", authMiddleware, async (req, res) => {
  try {
    const competitionId = req.params.id;

    const [result] = await pool.execute(
      "DELETE FROM competitions WHERE id = ?",
      [competitionId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Kompetisi tidak ditemukan",
      });
    }

    res.json({
      success: true,
      message: "Kompetisi berhasil dihapus",
    });
  } catch (error) {
    console.error("Delete competition error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal menghapus kompetisi: " + error.message,
    });
  }
});

export default router;
