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

// Configure multer for file uploads - ARTIKEL dengan multiple files
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    // Create directory if it doesn't exist
    const dir = path.join(__dirname, "../../frontend/public/uploads/articles");
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, "article-" + uniqueSuffix + path.extname(file.originalname));
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Hanya file gambar yang diizinkan"), false);
    }
  },
});

// GET all articles (public - NO AUTH REQUIRED)
router.get("/", async (req, res) => {
  try {
    const {
      category,
      featured,
      status = "published",
      page = 1,
      limit = 10,
    } = req.query;

    let query = "SELECT * FROM articles WHERE status = ?";
    let params = [status];

    if (category) {
      query += " AND category = ?";
      params.push(category);
    }

    if (featured !== undefined) {
      query += " AND featured = ?";
      params.push(featured === "true");
    }

    const offset = (page - 1) * limit;
    query += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
    params.push(parseInt(limit), offset);

    const [articles] = await pool.execute(query, params);

    // Get total count without pagination for the same filters
    let countQuery = "SELECT COUNT(*) as total FROM articles WHERE status = ?";
    let countParams = [status];

    if (category) {
      countQuery += " AND category = ?";
      countParams.push(category);
    }

    if (featured !== undefined) {
      countQuery += " AND featured = ?";
      countParams.push(featured === "true");
    }

    const [countResult] = await pool.execute(countQuery, countParams);

    res.json({
      success: true,
      articles,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: countResult[0].total,
        totalPages: Math.ceil(countResult[0].total / limit),
      },
    });
  } catch (error) {
    console.error("Get articles error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET article by slug (public - NO AUTH REQUIRED)
router.get("/:slug", async (req, res) => {
  try {
    const [articles] = await pool.execute(
      'SELECT * FROM articles WHERE slug = ? AND status = "published"',
      [req.params.slug]
    );

    if (articles.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Artikel tidak ditemukan" });
    }

    // Increment views
    await pool.execute("UPDATE articles SET views = views + 1 WHERE id = ?", [
      articles[0].id,
    ]);

    res.json({ success: true, article: articles[0] });
  } catch (error) {
    console.error("Get article error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET featured articles (public - NO AUTH REQUIRED)
router.get("/featured/articles", async (req, res) => {
  try {
    const [articles] = await pool.execute(
      'SELECT * FROM articles WHERE featured = TRUE AND status = "published" ORDER BY created_at DESC LIMIT 6'
    );

    res.json({ success: true, articles });
  } catch (error) {
    console.error("Get featured articles error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// GET articles count for dashboard
router.get("/stats/count", authMiddleware, async (req, res) => {
  try {
    const [totalResult] = await pool.execute(
      "SELECT COUNT(*) as total FROM articles"
    );
    const [publishedResult] = await pool.execute(
      'SELECT COUNT(*) as published FROM articles WHERE status = "published"'
    );
    const [draftResult] = await pool.execute(
      'SELECT COUNT(*) as draft FROM articles WHERE status = "draft"'
    );
    const [featuredResult] = await pool.execute(
      "SELECT COUNT(*) as featured FROM articles WHERE featured = TRUE"
    );

    res.json({
      success: true,
      stats: {
        total: totalResult[0].total,
        published: publishedResult[0].published,
        draft: draftResult[0].draft,
        featured: featuredResult[0].featured,
      },
    });
  } catch (error) {
    console.error("Get articles stats error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// CREATE article (protected) - PERBAIKAN: Support multiple image uploads
router.post(
  "/",
  authMiddleware,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "gallery", maxCount: 10 },
  ]),
  async (req, res) => {
    try {
      const {
        title,
        slug,
        excerpt,
        content,
        category,
        author,
        readTime,
        featured = false,
        status = "published",
      } = req.body;

      console.log("Received article data:", {
        title,
        slug,
        excerpt,
        category,
        author,
        readTime,
        featured,
        status,
        hasMainImage: !!req.files?.image,
        galleryCount: req.files?.gallery?.length || 0,
      });

      let imagePath = "";
      if (req.files?.image) {
        imagePath = `/uploads/articles/${req.files.image[0].filename}`;
        console.log("Main image uploaded:", imagePath);
      } else if (req.body.image) {
        // If image is passed as base64 or URL, use it directly
        imagePath = req.body.image;
      }

      // Handle gallery images
      let imageGallery = [];
      if (req.files?.gallery) {
        imageGallery = req.files.gallery.map(
          (file) => `/uploads/articles/${file.filename}`
        );
        console.log("Gallery images uploaded:", imageGallery);
      }

      // Validation
      if (!title || !slug || !excerpt || !content || !category || !readTime) {
        return res.status(400).json({
          success: false,
          message: "Semua field wajib diisi kecuali gambar",
        });
      }

      const [result] = await pool.execute(
        `INSERT INTO articles 
       (title, slug, excerpt, content, image, image_gallery, category, author, read_time, featured, status) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          title,
          slug,
          excerpt,
          content,
          imagePath,
          JSON.stringify(imageGallery),
          category,
          author || "Tim Edukasi Cakrawala EduCentre",
          readTime,
          featured === "true" || featured === true,
          status,
        ]
      );

      const [newArticle] = await pool.execute(
        "SELECT * FROM articles WHERE id = ?",
        [result.insertId]
      );

      res.status(201).json({
        success: true,
        message: "Artikel berhasil dibuat",
        article: newArticle[0],
      });
    } catch (error) {
      console.error("Create article error:", error);

      if (error.code === "ER_DUP_ENTRY") {
        return res.status(400).json({
          success: false,
          message: "Slug sudah digunakan",
        });
      }

      res.status(500).json({
        success: false,
        message: "Gagal membuat artikel: " + error.message,
      });
    }
  }
);

// UPDATE article (protected) - PERBAIKAN: Support multiple image uploads
router.put(
  "/:id",
  authMiddleware,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "gallery", maxCount: 10 },
  ]),
  async (req, res) => {
    try {
      const articleId = req.params.id;
      const {
        title,
        slug,
        excerpt,
        content,
        category,
        author,
        readTime,
        featured,
        status,
        existing_gallery,
      } = req.body;

      console.log("Updating article:", articleId, req.body);

      // Check if article exists
      const [existingArticles] = await pool.execute(
        "SELECT * FROM articles WHERE id = ?",
        [articleId]
      );

      if (existingArticles.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Artikel tidak ditemukan",
        });
      }

      let imagePath = existingArticles[0].image;
      if (req.files?.image) {
        imagePath = `/uploads/articles/${req.files.image[0].filename}`;
      }

      // Handle gallery images - combine existing and new
      let imageGallery = [];
      try {
        if (existing_gallery) {
          imageGallery = Array.isArray(existing_gallery)
            ? existing_gallery
            : JSON.parse(existing_gallery);
        } else if (existingArticles[0].image_gallery) {
          imageGallery = JSON.parse(existingArticles[0].image_gallery);
        }
      } catch (e) {
        console.warn("Error parsing existing gallery:", e);
      }

      if (req.files?.gallery) {
        const newGalleryImages = req.files.gallery.map(
          (file) => `/uploads/articles/${file.filename}`
        );
        imageGallery = [...imageGallery, ...newGalleryImages];
      }

      const [result] = await pool.execute(
        `UPDATE articles SET 
       title = ?, slug = ?, excerpt = ?, content = ?, image = ?, image_gallery = ?, category = ?, author = ?, 
       read_time = ?, featured = ?, status = ?
       WHERE id = ?`,
        [
          title,
          slug,
          excerpt,
          content,
          imagePath,
          JSON.stringify(imageGallery),
          category,
          author,
          readTime,
          featured === "true" || featured === true,
          status,
          articleId,
        ]
      );

      const [updatedArticle] = await pool.execute(
        "SELECT * FROM articles WHERE id = ?",
        [articleId]
      );

      res.json({
        success: true,
        message: "Artikel berhasil diupdate",
        article: updatedArticle[0],
      });
    } catch (error) {
      console.error("Update article error:", error);
      res.status(500).json({
        success: false,
        message: "Gagal mengupdate artikel: " + error.message,
      });
    }
  }
);

// DELETE article (protected)
router.delete("/:id", authMiddleware, async (req, res) => {
  try {
    const articleId = req.params.id;

    const [result] = await pool.execute("DELETE FROM articles WHERE id = ?", [
      articleId,
    ]);

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Artikel tidak ditemukan",
      });
    }

    res.json({
      success: true,
      message: "Artikel berhasil dihapus",
    });
  } catch (error) {
    console.error("Delete article error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal menghapus artikel: " + error.message,
    });
  }
});

// UPLOAD image for editor (protected)
router.post(
  "/upload/image",
  authMiddleware,
  upload.single("image"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "Tidak ada file yang diupload",
        });
      }

      const imageUrl = `/uploads/articles/${req.file.filename}`;

      res.json({
        success: true,
        imageUrl: imageUrl,
        message: "Gambar berhasil diupload",
      });
    } catch (error) {
      console.error("Upload image error:", error);
      res.status(500).json({
        success: false,
        message: "Gagal mengupload gambar",
      });
    }
  }
);

export default router;
