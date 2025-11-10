import express from "express";
import bcrypt from "bcrypt";
import pool from "../config/database.js";
import multer from "multer";
import path from "path";
import PDFDocument from "pdfkit";
import fs from "fs";

const router = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    let uploadDir = "uploads/tutor/";

    if (file.fieldname === "teaching_photo") {
      uploadDir = "uploads/tutor/attendance/";
    } else if (file.fieldname === "attendance_photo") {
      uploadDir = "uploads/tutor/reports/";
    }

    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);

    if (file.fieldname === "teaching_photo") {
      cb(null, "teaching-" + uniqueSuffix + ext);
    } else if (file.fieldname === "attendance_photo") {
      cb(null, "attendance-" + uniqueSuffix + ext);
    } else {
      cb(null, file.fieldname + "-" + uniqueSuffix + ext);
    }
  },
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Hanya file gambar yang diizinkan!"), false);
    }
  },
});

// Helper function untuk hash password
const hashPassword = async (password) => {
  const saltRounds = 10;
  return await bcrypt.hash(password, saltRounds);
};

// ========== DASHBOARD & UTILITY ROUTES ==========
router.get("/dashboard/stats", async (req, res) => {
  try {
    console.log("📊 Fetching dashboard stats...");

    const [tutors, students, reports, paymentReports] = await Promise.all([
      pool.execute(
        "SELECT COUNT(*) as count FROM tutors WHERE status = 'active'"
      ),
      pool.execute(
        "SELECT COUNT(*) as count FROM students WHERE status = 'active'"
      ),
      pool.execute("SELECT COUNT(*) as count FROM session_reports"),
      pool.execute(
        "SELECT COUNT(*) as count, COALESCE(SUM(total_payment), 0) as total FROM payment_reports"
      ),
    ]);

    const stats = {
      tutors: tutors[0][0].count,
      students: students[0][0].count,
      reports: reports[0][0].count,
      payments: paymentReports[0][0].count,
      totalRevenue: parseFloat(paymentReports[0][0].total) || 0,
    };

    console.log("✅ Dashboard stats:", stats);

    res.json({
      success: true,
      stats: stats,
    });
  } catch (error) {
    console.error("❌ Get dashboard stats error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal memuat statistik dashboard",
    });
  }
});

// ========== TUTOR MANAGEMENT ROUTES ==========
router.get("/", async (req, res) => {
  try {
    const [tutors] = await pool.execute(
      `SELECT 
        id,
        username,
        email,
        COALESCE(full_name, '-') as full_name,
        COALESCE(phone, '-') as phone,
        COALESCE(address, '-') as address,
        COALESCE(religion, '-') as religion,
        COALESCE(education, '-') as education,
        COALESCE(bank_account, '-') as bank_account,
        COALESCE(bank_name, '-') as bank_name,
        profile_image,
        status,
        created_at,
        updated_at,
        (SELECT COUNT(*) FROM students s WHERE s.tutor_id = tutors.id AND s.status = 'active') as total_students,
        (SELECT COUNT(*) FROM attendance a WHERE a.tutor_id = tutors.id) as total_attendances
       FROM tutors 
       ORDER BY created_at DESC`
    );

    console.log(`📊 Found ${tutors.length} tutors`);

    res.json({
      success: true,
      tutors: tutors,
    });
  } catch (error) {
    console.error("Get tutors error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const tutorId = req.params.id;

    const [tutors] = await pool.execute(
      `SELECT t.*, 
              COUNT(DISTINCT s.id) as total_students,
              COUNT(DISTINCT a.id) as total_attendances
       FROM tutors t
       LEFT JOIN students s ON t.id = s.tutor_id AND s.status = 'active'
       LEFT JOIN attendance a ON t.id = a.tutor_id
       WHERE t.id = ?
       GROUP BY t.id`,
      [tutorId]
    );

    if (tutors.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Tutor tidak ditemukan",
      });
    }

    const { password, ...tutorData } = tutors[0];

    res.json({
      success: true,
      tutor: tutorData,
    });
  } catch (error) {
    console.error("Get tutor error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

// CREATE TUTOR
router.post("/", async (req, res) => {
  try {
    const {
      username,
      email,
      password,
      full_name,
      phone,
      address,
      religion,
      education,
      bank_account,
      bank_name,
    } = req.body;

    console.log("📝 Creating tutor with data:", {
      username,
      email,
      full_name,
      phone,
      address,
      religion,
      education,
      bank_account,
      bank_name,
    });

    if (!username || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Username, email, dan password harus diisi",
      });
    }

    const [existing] = await pool.execute(
      "SELECT id FROM tutors WHERE username = ? OR email = ?",
      [username, email]
    );

    if (existing.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Username atau email sudah digunakan",
      });
    }

    const hashedPassword = await hashPassword(password);

    const [result] = await pool.execute(
      `INSERT INTO tutors 
       (username, email, password, full_name, phone, address, religion, education, bank_account, bank_name) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        username,
        email,
        hashedPassword,
        full_name || null,
        phone || null,
        address || null,
        religion || null,
        education || null,
        bank_account || null,
        bank_name || null,
      ]
    );

    console.log("✅ Tutor created successfully with ID:", result.insertId);

    const [newTutor] = await pool.execute(
      "SELECT id, username, email, full_name, phone, address, religion, education, bank_account, bank_name, status, created_at FROM tutors WHERE id = ?",
      [result.insertId]
    );

    res.status(201).json({
      success: true,
      message: "Tutor berhasil dibuat",
      tutor: newTutor[0],
    });
  } catch (error) {
    console.error("❌ Create tutor error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal membuat tutor: " + error.message,
    });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const tutorId = req.params.id;
    const {
      username,
      email,
      full_name,
      phone,
      address,
      religion,
      education,
      bank_account,
      bank_name,
      status,
    } = req.body;

    console.log("Updating tutor:", tutorId, {
      username,
      email,
      full_name,
      phone,
      address,
      religion,
      education,
      bank_account,
      bank_name,
      status,
    });

    const [existing] = await pool.execute(
      "SELECT id FROM tutors WHERE id = ?",
      [tutorId]
    );

    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Tutor tidak ditemukan",
      });
    }

    const [duplicate] = await pool.execute(
      "SELECT id FROM tutors WHERE (username = ? OR email = ?) AND id != ?",
      [username, email, tutorId]
    );

    if (duplicate.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Username atau email sudah digunakan",
      });
    }

    const [result] = await pool.execute(
      `UPDATE tutors SET 
        username = ?, email = ?, full_name = ?, phone = ?, address = ?, 
        religion = ?, education = ?, bank_account = ?, bank_name = ?, status = ? 
       WHERE id = ?`,
      [
        username,
        email,
        full_name || null,
        phone || null,
        address || null,
        religion || null,
        education || null,
        bank_account || null,
        bank_name || null,
        status,
        tutorId,
      ]
    );

    console.log("Tutor updated successfully");

    res.json({
      success: true,
      message: "Tutor berhasil diupdate",
    });
  } catch (error) {
    console.error("Update tutor error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal mengupdate tutor: " + error.message,
    });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const tutorId = req.params.id;

    const [result] = await pool.execute("DELETE FROM tutors WHERE id = ?", [
      tutorId,
    ]);

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Tutor tidak ditemukan",
      });
    }

    res.json({
      success: true,
      message: "Tutor berhasil dihapus",
    });
  } catch (error) {
    console.error("Delete tutor error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal menghapus tutor",
    });
  }
});

// ========== STUDENT MANAGEMENT ROUTES ==========
router.get("/students/all", async (req, res) => {
  try {
    console.log("📋 Fetching all students via /students/all endpoint...");

    const [students] = await pool.execute(
      `SELECT 
        s.*, 
        COALESCE(t.full_name, t.username) as tutor_name,
        t.username as tutor_username,
        (SELECT COUNT(*) FROM attendance a WHERE a.student_id = s.id) as total_sessions
       FROM students s 
       LEFT JOIN tutors t ON s.tutor_id = t.id
       WHERE s.status = 'active'
       ORDER BY s.name`
    );

    const studentsWithParsedDays = students.map((student) => {
      try {
        if (student.day_schedule) {
          student.day_schedule = JSON.parse(student.day_schedule);
        } else {
          student.day_schedule = [];
        }
      } catch (e) {
        student.day_schedule = [];
      }
      return student;
    });

    console.log(`✅ Found ${students.length} students via /students/all`);

    res.json({
      success: true,
      students: studentsWithParsedDays,
    });
  } catch (error) {
    console.error("❌ Get all students error:", error);
    res.status(500).json({
      success: false,
      message: "Server error: " + error.message,
    });
  }
});

// Add new student dengan multiple days
router.post("/students", async (req, res) => {
  try {
    const {
      tutor_id,
      name,
      age,
      grade,
      parent_name,
      parent_phone,
      parent_address,
      parent_job,
      parent_religion,
      school_name,
      curriculum,
      class_level,
      class_type,
      subject,
      day_schedule,
      time_schedule,
      duration,
      fee_per_session,
      notes,
    } = req.body;

    console.log("Adding student:", {
      name,
      tutor_id,
      class_type,
      subject,
      day_schedule,
      fee_per_session,
    });

    if (!tutor_id || !name) {
      return res.status(400).json({
        success: false,
        message: "Tutor ID dan nama siswa harus diisi",
      });
    }

    const dayScheduleJSON = day_schedule ? JSON.stringify(day_schedule) : null;

    const [result] = await pool.execute(
      `INSERT INTO students 
       (tutor_id, name, age, grade, parent_name, parent_phone, parent_address, parent_job, 
        parent_religion, school_name, curriculum, class_level, class_type, subject, 
        day_schedule, time_schedule, duration, fee_per_session, notes) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tutor_id,
        name,
        age || null,
        grade || null,
        parent_name || null,
        parent_phone || null,
        parent_address || null,
        parent_job || null,
        parent_religion || null,
        school_name || null,
        curriculum || null,
        class_level || null,
        class_type || null,
        subject || null,
        dayScheduleJSON,
        time_schedule || null,
        duration || null,
        fee_per_session || 0,
        notes || null,
      ]
    );

    console.log("Student created successfully with ID:", result.insertId);

    res.status(201).json({
      success: true,
      message: "Siswa berhasil ditambahkan",
      studentId: result.insertId,
    });
  } catch (error) {
    console.error("Add student error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal menambahkan siswa: " + error.message,
    });
  }
});

// Update student dengan multiple days
router.put("/students/:id", async (req, res) => {
  try {
    const studentId = req.params.id;
    const {
      tutor_id,
      name,
      age,
      grade,
      parent_name,
      parent_phone,
      parent_address,
      parent_job,
      parent_religion,
      school_name,
      curriculum,
      class_level,
      class_type,
      subject,
      day_schedule,
      time_schedule,
      duration,
      fee_per_session,
      notes,
      status,
    } = req.body;

    const dayScheduleJSON = day_schedule ? JSON.stringify(day_schedule) : null;

    const [result] = await pool.execute(
      `UPDATE students SET 
        tutor_id = ?, name = ?, age = ?, grade = ?, parent_name = ?, parent_phone = ?, parent_address = ?, 
        parent_job = ?, parent_religion = ?, school_name = ?, curriculum = ?, class_level = ?,
        class_type = ?, subject = ?, day_schedule = ?, time_schedule = ?, duration = ?,
        fee_per_session = ?, notes = ?, status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        tutor_id,
        name,
        age || null,
        grade || null,
        parent_name || null,
        parent_phone || null,
        parent_address || null,
        parent_job || null,
        parent_religion || null,
        school_name || null,
        curriculum || null,
        class_level || null,
        class_type || null,
        subject || null,
        dayScheduleJSON,
        time_schedule || null,
        duration || null,
        fee_per_session || 0,
        notes || null,
        status,
        studentId,
      ]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Siswa tidak ditemukan",
      });
    }

    res.json({
      success: true,
      message: "Siswa berhasil diupdate",
    });
  } catch (error) {
    console.error("Update student error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal mengupdate siswa",
    });
  }
});

// Delete student
router.delete("/students/:id", async (req, res) => {
  try {
    const studentId = req.params.id;

    const [result] = await pool.execute("DELETE FROM students WHERE id = ?", [
      studentId,
    ]);

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Siswa tidak ditemukan",
      });
    }

    res.json({
      success: true,
      message: "Siswa berhasil dihapus",
    });
  } catch (error) {
    console.error("Delete student error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal menghapus siswa",
    });
  }
});

// ========== TUTOR-SPECIFIC ROUTES ==========
router.get("/:tutorId/students", async (req, res) => {
  try {
    const tutorId = req.params.tutorId;
    console.log(`📋 Fetching students for tutor ${tutorId}...`);

    const [students] = await pool.execute(
      `SELECT s.*, 
              (SELECT COUNT(*) FROM attendance a WHERE a.student_id = s.id) as total_sessions,
              (SELECT MAX(session_date) FROM attendance a WHERE a.student_id = s.id) as last_session,
              (SELECT MAX(session_number) FROM attendance a WHERE a.student_id = s.id) as last_session_number
       FROM students s 
       WHERE s.tutor_id = ? AND s.status = 'active'
       ORDER BY s.name`,
      [tutorId]
    );

    const studentsWithParsedDays = students.map((student) => {
      try {
        if (student.day_schedule) {
          student.day_schedule = JSON.parse(student.day_schedule);
        } else {
          student.day_schedule = [];
        }
      } catch (e) {
        student.day_schedule = [];
      }
      return student;
    });

    console.log(`✅ Found ${students.length} students for tutor ${tutorId}`);

    res.json({
      success: true,
      students: studentsWithParsedDays,
    });
  } catch (error) {
    console.error("Get students by tutor error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

// Get reports by tutor
router.get("/:tutorId/reports", async (req, res) => {
  try {
    const tutorId = req.params.tutorId;

    const [reports] = await pool.execute(
      `SELECT sr.*, 
              s.name as student_name, s.grade, s.age,
              t.full_name as tutor_name
       FROM session_reports sr
       JOIN students s ON sr.student_id = s.id
       JOIN tutors t ON sr.tutor_id = t.id
       WHERE sr.tutor_id = ?
       ORDER BY sr.created_at DESC`,
      [tutorId]
    );

    res.json({
      success: true,
      reports: reports,
    });
  } catch (error) {
    console.error("Get tutor reports error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

// Get reports for specific student by tutor
router.get("/:tutorId/students/:studentId/reports", async (req, res) => {
  try {
    const { tutorId, studentId } = req.params;

    const [reports] = await pool.execute(
      `SELECT sr.*, s.name as student_name, t.full_name as tutor_name
       FROM session_reports sr
       JOIN students s ON sr.student_id = s.id
       JOIN tutors t ON sr.tutor_id = t.id
       WHERE sr.tutor_id = ? AND sr.student_id = ?
       ORDER BY sr.created_at DESC`,
      [tutorId, studentId]
    );

    res.json({
      success: true,
      reports: reports,
    });
  } catch (error) {
    console.error("Get reports error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

// Get attendance history for student by tutor
router.get("/:tutorId/students/:studentId/attendance", async (req, res) => {
  try {
    const { tutorId, studentId } = req.params;

    const [attendance] = await pool.execute(
      `SELECT a.*, s.name as student_name, t.full_name as tutor_name
       FROM attendance a
       JOIN students s ON a.student_id = s.id
       JOIN tutors t ON a.tutor_id = t.id
       WHERE a.tutor_id = ? AND a.student_id = ?
       ORDER BY a.session_number DESC`,
      [tutorId, studentId]
    );

    res.json({
      success: true,
      attendance: attendance,
    });
  } catch (error) {
    console.error("Get attendance error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

// ========== AUTHENTICATION ROUTES ==========
router.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    console.log("Tutor login attempt:", username);

    const [tutors] = await pool.execute(
      "SELECT * FROM tutors WHERE username = ? AND status = 'active'",
      [username]
    );

    if (tutors.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Username atau password salah",
      });
    }

    const tutor = tutors[0];
    const isValidPassword = await bcrypt.compare(password, tutor.password);

    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        message: "Username atau password salah",
      });
    }

    const { password: _, ...tutorData } = tutor;

    res.json({
      success: true,
      message: "Login berhasil",
      tutor: tutorData,
    });
  } catch (error) {
    console.error("Tutor login error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

// Get profile dengan data lengkap
router.get("/profile/:id", async (req, res) => {
  try {
    const tutorId = req.params.id;

    const [tutors] = await pool.execute(
      `SELECT t.*, 
              COUNT(DISTINCT s.id) as total_students,
              COUNT(DISTINCT a.id) as total_sessions
       FROM tutors t
       LEFT JOIN students s ON t.id = s.tutor_id AND s.status = 'active'
       LEFT JOIN attendance a ON t.id = a.tutor_id
       WHERE t.id = ?
       GROUP BY t.id`,
      [tutorId]
    );

    if (tutors.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Tutor tidak ditemukan",
      });
    }

    const { password, ...tutorData } = tutors[0];

    res.json({
      success: true,
      tutor: tutorData,
    });
  } catch (error) {
    console.error("Get tutor profile error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

// Update profile dengan data lengkap
router.put("/profile/:id", async (req, res) => {
  try {
    const tutorId = req.params.id;
    const {
      full_name,
      phone,
      email,
      address,
      religion,
      education,
      bank_account,
      bank_name,
    } = req.body;

    const [result] = await pool.execute(
      `UPDATE tutors SET 
        full_name = ?, phone = ?, email = ?, address = ?, religion = ?, 
        education = ?, bank_account = ?, bank_name = ?, updated_at = CURRENT_TIMESTAMP 
       WHERE id = ?`,
      [
        full_name || null,
        phone || null,
        email,
        address || null,
        religion || null,
        education || null,
        bank_account || null,
        bank_name || null,
        tutorId,
      ]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Tutor tidak ditemukan",
      });
    }

    const [updatedTutor] = await pool.execute(
      "SELECT id, username, email, full_name, phone, address, religion, education, bank_account, bank_name, status, created_at FROM tutors WHERE id = ?",
      [tutorId]
    );

    res.json({
      success: true,
      message: "Profil berhasil diupdate",
      tutor: updatedTutor[0],
    });
  } catch (error) {
    console.error("Update tutor profile error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

// ========== ATTENDANCE & REPORTS ROUTES ==========
// PERBAIKAN BESAR: Attendance dengan bukti mengajar dan AUTO DOWNLOAD PDF
router.post(
  "/attendance",
  upload.single("teaching_photo"),
  async (req, res) => {
    try {
      console.log("📝 Processing attendance request...");
      console.log("Request body:", req.body);
      console.log("Request file:", req.file);

      const {
        tutor_id,
        student_id,
        session_number,
        session_date,
        session_time,
        signature_data,
        notes,
      } = req.body;

      if (!tutor_id || !student_id || !session_number || !session_date) {
        console.error("Missing required fields:", {
          tutor_id,
          student_id,
          session_number,
          session_date,
        });
        return res.status(400).json({
          success: false,
          message:
            "Data absensi tidak lengkap. Pastikan tutor, siswa, nomor sesi, dan tanggal diisi.",
        });
      }

      const [existing] = await pool.execute(
        "SELECT id FROM attendance WHERE tutor_id = ? AND student_id = ? AND session_number = ?",
        [tutor_id, student_id, session_number]
      );

      if (existing.length > 0) {
        return res.status(400).json({
          success: false,
          message: "Sesi sudah pernah diabsensi",
        });
      }

      let teaching_photo = null;
      if (req.file) {
        teaching_photo = `/uploads/tutor/attendance/${req.file.filename}`;
        console.log("✅ Teaching photo uploaded:", teaching_photo);
      } else {
        console.log("⚠️ No teaching photo uploaded");
      }

      const [result] = await pool.execute(
        "INSERT INTO attendance (tutor_id, student_id, session_number, session_date, session_time, teaching_photo, signature_data, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
          tutor_id,
          student_id,
          session_number,
          session_date,
          session_time || null,
          teaching_photo,
          signature_data || null,
          notes || null,
        ]
      );

      const attendanceId = result.insertId;
      console.log("✅ Attendance recorded successfully with ID:", attendanceId);

      const [attendanceData] = await pool.execute(
        `SELECT a.*, 
              s.name as student_name, s.grade, s.parent_name, s.parent_phone,
              t.full_name as tutor_name, t.phone as tutor_phone
       FROM attendance a
       JOIN students s ON a.student_id = s.id
       JOIN tutors t ON a.tutor_id = t.id
       WHERE a.id = ?`,
        [attendanceId]
      );

      if (attendanceData.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Data absensi tidak ditemukan",
        });
      }

      const attendance = attendanceData[0];

      const pdfBuffer = await generateAttendancePDF(attendance);

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="bukti-absensi-${attendance.student_name}-sesi-${attendance.session_number}.pdf"`
      );
      res.setHeader("Content-Length", pdfBuffer.length);

      res.send(pdfBuffer);

      console.log("✅ PDF bukti absensi berhasil di-generate dan dikirim");
    } catch (error) {
      console.error("❌ Record attendance error:", error);
      res.status(500).json({
        success: false,
        message: "Gagal mencatat absensi: " + error.message,
      });
    }
  }
);

// PERBAIKAN BESAR: Session reports dengan format baru dan AUTO DOWNLOAD PDF
router.post("/reports", upload.single("attendance_photo"), async (req, res) => {
  try {
    console.log("📊 Processing report submission...");
    console.log("Request body:", req.body);
    console.log("Request file:", req.file);

    // PERBAIKAN: Ambil SEMUA data dari body
    const {
      tutor_id,
      student_id,
      period,
      total_sessions,
      start_date,
      end_date,

      // BIODATA ORANG TUA
      parent_name,
      parent_address,
      parent_phone,
      parent_job,
      parent_religion,

      // BIODATA SISWA
      student_name,
      student_phone,
      student_school,
      student_curriculum,
      student_grade,
      student_age,

      // BIODATA TUTOR
      tutor_full_name,
      tutor_phone,

      // DETAIL KELAS
      class_type,
      subject,
      class_days,
      class_time,
      duration,

      // LAPORAN PERKEMBANGAN (7 ASPEK)
      interview_observation,
      difficult_materials,
      student_progress,
      next_month_materials,
      learning_strategy,
      suggestions_expectations,
      feedback_educentre,

      signature_data,
    } = req.body;

    console.log("📋 Received report data:", {
      tutor_id,
      student_id,
      period,
      total_sessions,
      parent_name,
      student_name,
      tutor_full_name,
      class_type,
      subject,
    });

    // Validasi data wajib
    if (!tutor_id || !student_id || !period || !total_sessions) {
      return res.status(400).json({
        success: false,
        message:
          "Data laporan tidak lengkap. Pastikan tutor, siswa, periode, dan total sesi diisi.",
      });
    }

    // PERBAIKAN: Parse class_days dengan benar
    let classDaysArray = [];
    try {
      if (class_days) {
        if (typeof class_days === "string") {
          classDaysArray = JSON.parse(class_days);
        } else if (Array.isArray(class_days)) {
          classDaysArray = class_days;
        }
      }
    } catch (e) {
      console.error("Error parsing class_days:", e);
    }

    const classDaysJSON = JSON.stringify(classDaysArray);

    // PERBAIKAN: Simpan ke database dengan SEMUA data
    const [result] = await pool.execute(
      `INSERT INTO session_reports 
       (tutor_id, student_id, period, total_sessions, start_date, end_date,
        parent_name, parent_address, parent_phone, parent_job, parent_religion,
        student_name, student_phone, student_school, student_curriculum, student_grade, student_age,
        tutor_full_name, tutor_phone,
        class_type, subject, class_days, class_time, duration,
        interview_observation, difficult_materials, student_progress, next_month_materials,
        learning_strategy, suggestions_expectations, feedback_educentre,
        signature_data) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tutor_id,
        student_id,
        period,
        total_sessions,
        start_date || null,
        end_date || null,
        parent_name || null,
        parent_address || null,
        parent_phone || null,
        parent_job || null,
        parent_religion || null,
        student_name || null,
        student_phone || null,
        student_school || null,
        student_curriculum || null,
        student_grade || null,
        student_age || null,
        tutor_full_name || null,
        tutor_phone || null,
        class_type || null,
        subject || null,
        classDaysJSON,
        class_time || null,
        duration || null,
        interview_observation || null,
        difficult_materials || null,
        student_progress || null,
        next_month_materials || null,
        learning_strategy || null,
        suggestions_expectations || null,
        feedback_educentre || null,
        signature_data || null,
      ]
    );

    const reportId = result.insertId;
    console.log("✅ Report submitted successfully with ID:", reportId);

    // PERBAIKAN: Ambil data lengkap untuk PDF
    const [reportData] = await pool.execute(
      `SELECT sr.*, 
              s.name as original_student_name, s.parent_name as original_parent_name,
              t.full_name as original_tutor_name,
              DATE(sr.created_at) as report_date
       FROM session_reports sr
       JOIN students s ON sr.student_id = s.id
       JOIN tutors t ON sr.tutor_id = t.id
       WHERE sr.id = ?`,
      [reportId]
    );

    if (reportData.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Data laporan tidak ditemukan",
      });
    }

    const report = reportData[0];
    console.log("📄 Report data for PDF:", {
      parent_name: report.parent_name,
      student_name: report.student_name,
      tutor_full_name: report.tutor_full_name,
      interview_observation: report.interview_observation ? "filled" : "empty",
    });

    // PERBAIKAN: Generate PDF dengan data yang benar
    const pdfBuffer = await generateReportPDF(report);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="laporan-perkembangan-${
        report.student_name || report.original_student_name
      }-${report.period}.pdf"`
    );
    res.setHeader("Content-Length", pdfBuffer.length);

    res.send(pdfBuffer);

    console.log("✅ PDF laporan perkembangan berhasil di-generate dan dikirim");
  } catch (error) {
    console.error("❌ Submit report error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal menyimpan laporan: " + error.message,
    });
  }
});

// Payment reports
router.post("/payment-reports", async (req, res) => {
  try {
    const {
      tutor_id,
      student_id,
      period,
      total_sessions,
      fee_per_session,
      total_payment,
      report_date,
    } = req.body;

    console.log("💰 Processing payment report:", {
      tutor_id,
      student_id,
      period,
      total_sessions,
      fee_per_session,
    });

    if (
      !tutor_id ||
      !student_id ||
      !period ||
      !total_sessions ||
      !fee_per_session
    ) {
      return res.status(400).json({
        success: false,
        message: "Data laporan pembayaran tidak lengkap",
      });
    }

    const calculated_total = total_sessions * fee_per_session;

    const [result] = await pool.execute(
      `INSERT INTO payment_reports 
       (tutor_id, student_id, period, total_sessions, fee_per_session, total_payment, report_date) 
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        tutor_id,
        student_id,
        period,
        total_sessions,
        fee_per_session,
        calculated_total,
        report_date || new Date().toISOString().split("T")[0],
      ]
    );

    const reportId = result.insertId;
    console.log("✅ Payment report created with ID:", reportId);

    const [reportData] = await pool.execute(
      `SELECT pr.*, 
              s.name as student_name, s.fee_per_session,
              t.full_name as tutor_name, t.bank_account, t.bank_name,
              DATE(pr.report_date) as report_date
       FROM payment_reports pr
       JOIN students s ON pr.student_id = s.id
       JOIN tutors t ON pr.tutor_id = t.id
       WHERE pr.id = ?`,
      [reportId]
    );

    if (reportData.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Data laporan pembayaran tidak ditemukan",
      });
    }

    const report = reportData[0];

    const pdfBuffer = await generatePaymentPDF(report);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="laporan-pembayaran-${report.student_name}-${report.period}.pdf"`
    );
    res.setHeader("Content-Length", pdfBuffer.length);

    res.send(pdfBuffer);

    console.log("✅ PDF laporan pembayaran berhasil di-generate dan dikirim");
  } catch (error) {
    console.error("❌ Submit payment report error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal menyimpan laporan pembayaran: " + error.message,
    });
  }
});

// ========== HELPER FUNCTIONS UNTUK GENERATE PDF ==========

// Helper function untuk generate PDF Attendance
const generateAttendancePDF = (attendance) => {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument();
      const buffers = [];

      doc.on("data", buffers.push.bind(buffers));
      doc.on("end", () => {
        const pdfData = Buffer.concat(buffers);
        resolve(pdfData);
      });

      // Header
      doc
        .fontSize(20)
        .font("Helvetica-Bold")
        .fillColor("#2c5aa0")
        .text("CAKRAWALA EDUCENTRE", 50, 50, { align: "center" });

      doc
        .fontSize(16)
        .fillColor("#333")
        .text("BUKTI ABSENSI TUTORIAL", 50, 80, { align: "center" });

      // Informasi Absensi
      doc
        .fontSize(12)
        .font("Helvetica-Bold")
        .fillColor("#333")
        .text("INFORMASI ABSENSI", 50, 130);

      doc
        .font("Helvetica")
        .fillColor("#666")
        .text(`Sesi Ke-: ${attendance.session_number}`, 50, 155)
        .text(
          `Tanggal: ${new Date(attendance.session_date).toLocaleDateString(
            "id-ID"
          )}`,
          50,
          170
        )
        .text(`Waktu: ${attendance.session_time || "-"}`, 50, 185)
        .text(`Siswa: ${attendance.student_name}`, 50, 200)
        .text(`Kelas: ${attendance.grade || "-"}`, 50, 215)
        .text(`Tutor: ${attendance.tutor_name}`, 50, 230)
        .text(`Orang Tua: ${attendance.parent_name}`, 50, 245)
        .text(`Kontak: ${attendance.parent_phone}`, 50, 260);

      // Tanda Tangan
      doc.font("Helvetica-Bold").text("TANDA TANGAN TUTOR", 50, 300);

      if (attendance.signature_data) {
        try {
          const signatureBuffer = Buffer.from(
            attendance.signature_data.split(",")[1],
            "base64"
          );
          doc.image(signatureBuffer, 50, 315, { width: 150, height: 60 });
        } catch (error) {
          doc.font("Helvetica").text("(Tanda tangan tersedia)", 50, 315);
        }
      }

      doc.font("Helvetica").text(attendance.tutor_name, 50, 395);

      // Footer
      doc
        .fontSize(8)
        .fillColor("#999")
        .text(
          `Generated on ${new Date().toLocaleDateString(
            "id-ID"
          )} - Cakrawala EduCentre`,
          50,
          doc.page.height - 30,
          { align: "center" }
        );

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
};

// PERBAIKAN BESAR: Helper function untuk generate PDF Report dengan format yang benar
const generateReportPDF = (report) => {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument();
      const buffers = [];

      doc.on("data", buffers.push.bind(buffers));
      doc.on("end", () => {
        const pdfData = Buffer.concat(buffers);
        resolve(pdfData);
      });

      // Parse class_days dari JSON
      let classDays = [];
      try {
        if (report.class_days) {
          classDays = JSON.parse(report.class_days);
        }
      } catch (e) {
        console.error("Error parsing class_days:", e);
      }

      // PERBAIKAN: Gunakan data yang sebenarnya dari database, bukan "-"
      const parentName =
        report.parent_name || report.original_parent_name || "-";
      const studentName =
        report.student_name || report.original_student_name || "-";
      const tutorName =
        report.tutor_full_name || report.original_tutor_name || "-";

      // Add content to PDF
      // Header
      doc
        .fontSize(20)
        .font("Helvetica-Bold")
        .fillColor("#2c5aa0")
        .text("CAKRAWALA EDUCENTRE", 50, 50, { align: "center" });

      doc
        .fontSize(16)
        .fillColor("#333")
        .text("LAPORAN PERKEMBANGAN SISWA", 50, 80, { align: "center" });

      doc.moveDown(2);

      // BIODATA ORANG TUA MURID/WALI
      doc
        .fontSize(14)
        .font("Helvetica-Bold")
        .fillColor("#2c5aa0")
        .text("BIODATA ORANG TUA MURID/WALI", 50, 130);

      doc
        .fontSize(10)
        .font("Helvetica")
        .fillColor("#333")
        .text(`Nama Lengkap : ${parentName}`, 50, 155)
        .text(`Alamat : ${report.parent_address || "-"}`, 50, 170)
        .text(`No. HP : ${report.parent_phone || "-"}`, 50, 185)
        .text(`Pekerjaan : ${report.parent_job || "-"}`, 50, 200)
        .text(`Agama : ${report.parent_religion || "-"}`, 50, 215);

      // BIODATA SISWA
      doc.font("Helvetica-Bold").text("BIODATA SISWA", 50, 245);
      doc
        .font("Helvetica")
        .text(`Nama Lengkap : ${studentName}`, 50, 265)
        .text(`No. HP : ${report.student_phone || "-"}`, 50, 280)
        .text(`Asal Sekolah : ${report.student_school || "-"}`, 50, 295)
        .text(`Kurikulum : ${report.student_curriculum || "-"}`, 50, 310)
        .text(`Kelas : ${report.student_grade || "-"}`, 50, 325)
        .text(`Usia : ${report.student_age || "-"} Tahun`, 50, 340);

      // BIODATA TUTOR
      doc.font("Helvetica-Bold").text("BIODATA TUTOR", 50, 370);
      doc
        .font("Helvetica")
        .text(`Nama Lengkap : ${tutorName}`, 50, 390)
        .text(`No. HP : ${report.tutor_phone || "-"}`, 50, 405);

      // DETAIL KELAS
      doc.font("Helvetica-Bold").text("DETAIL KELAS", 50, 435);
      doc
        .font("Helvetica")
        .text(`Jenis Kelas : ${report.class_type || "-"}`, 50, 455)
        .text(`Mata Pelajaran : ${report.subject || "-"}`, 50, 470)
        .text(`Hari : ${classDays.join(", ") || "-"}`, 50, 485)
        .text(`Pukul : ${report.class_time || "-"}`, 50, 500)
        .text(`Durasi : ${report.duration || "-"} menit`, 50, 515);

      // PERBAIKAN: LAPORAN HASIL PEMBELAJARAN SISWA
      doc.addPage();
      doc
        .fontSize(14)
        .font("Helvetica-Bold")
        .fillColor("#2c5aa0")
        .text("LAPORAN HASIL PEMBELAJARAN SISWA", 50, 50);

      // PERBAIKAN: Tampilkan periode dengan format yang benar
      let periodText = report.period;
      if (report.start_date && report.end_date) {
        const startDate = new Date(report.start_date).toLocaleDateString(
          "id-ID"
        );
        const endDate = new Date(report.end_date).toLocaleDateString("id-ID");
        periodText = `Periode les dari tanggal ${startDate} s/d tanggal ${endDate}`;
      }

      doc
        .fontSize(10)
        .font("Helvetica-Bold")
        .fillColor("#333")
        .text(periodText, 50, 75)
        .text(`Total Sesi: ${report.total_sessions} sesi`, 50, 90)
        .text(
          `Tanggal Laporan: ${new Date(report.report_date).toLocaleDateString(
            "id-ID"
          )}`,
          50,
          105
        );

      // PERBAIKAN: Tabel format untuk 7 aspek penilaian
      const aspects = [
        {
          number: "1",
          title: "Interview dan Observasi Siswa",
          content: report.interview_observation || "Tidak ada data",
        },
        {
          number: "2",
          title:
            "Materi yang menjadi kesulitan pada siswa selama 1 (satu) bulan pembelajaran",
          content: report.difficult_materials || "Tidak ada data",
        },
        {
          number: "3",
          title:
            "Kemajuan siswa yang sudah terlihat selama 1 (satu) bulan pembelajaran",
          content: report.student_progress || "Tidak ada data",
        },
        {
          number: "4",
          title: "Materi yang akan disampaikan pada periode les bulan depan",
          content: report.next_month_materials || "Tidak ada data",
        },
        {
          number: "5",
          title: "Strategi belajar yang telah dilakukan tutor",
          content: report.learning_strategy || "Tidak ada data",
        },
        {
          number: "6",
          title: "Saran dan Harapan tutor",
          content: report.suggestions_expectations || "Tidak ada data",
        },
        {
          number: "7",
          title: "Feedback terhadap Cakrawala EduCentre",
          content: report.feedback_educentre || "Tidak ada data",
        },
      ];

      let currentY = 135;

      aspects.forEach((aspect, index) => {
        // Jika tidak cukup space, buat halaman baru
        if (currentY > 650 && index < aspects.length - 1) {
          doc.addPage();
          currentY = 50;
        }

        // Nomor dan judul aspek
        doc
          .fontSize(10)
          .font("Helvetica-Bold")
          .fillColor("#333")
          .text(`${aspect.number}. ${aspect.title}`, 50, currentY);

        currentY += 15;

        // Konten aspek
        doc
          .fontSize(9)
          .font("Helvetica")
          .fillColor("#555")
          .text(aspect.content, 70, currentY, {
            width: 470,
            align: "justify",
          });

        // Hitung tinggi konten untuk posisi Y berikutnya
        const textHeight = doc.heightOfString(aspect.content, {
          width: 470,
          align: "justify",
        });

        currentY += textHeight + 20;
      });

      // Tanda Tangan
      if (currentY > 600) {
        doc.addPage();
        currentY = 50;
      }

      doc.font("Helvetica-Bold").text("TANDA TANGAN TUTOR", 50, currentY + 20);

      // Add signature image if available
      if (report.signature_data) {
        try {
          const signatureBuffer = Buffer.from(
            report.signature_data.split(",")[1],
            "base64"
          );
          doc.image(signatureBuffer, 50, currentY + 35, {
            width: 150,
            height: 60,
          });
        } catch (error) {
          doc
            .font("Helvetica")
            .text("(Tanda tangan tersedia)", 50, currentY + 35);
        }
      }

      doc.font("Helvetica").text(tutorName, 50, currentY + 110);

      // Footer
      doc
        .fontSize(8)
        .fillColor("#999")
        .text(
          `Generated on ${new Date().toLocaleDateString(
            "id-ID"
          )} - Cakrawala EduCentre`,
          50,
          doc.page.height - 30,
          { align: "center" }
        );

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
};

// Helper function untuk generate PDF Payment
const generatePaymentPDF = (report) => {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument();
      const buffers = [];

      doc.on("data", buffers.push.bind(buffers));
      doc.on("end", () => {
        const pdfData = Buffer.concat(buffers);
        resolve(pdfData);
      });

      // Header
      doc
        .fontSize(20)
        .font("Helvetica-Bold")
        .fillColor("#2c5aa0")
        .text("CAKRAWALA EDUCENTRE", 50, 50, { align: "center" });

      doc
        .fontSize(16)
        .fillColor("#333")
        .text("LAPORAN PEMBAYARAN TUTOR", 50, 80, { align: "center" });

      // Informasi Pembayaran
      doc
        .fontSize(12)
        .font("Helvetica-Bold")
        .fillColor("#333")
        .text("RINCIAN PEMBAYARAN", 50, 130);

      doc
        .font("Helvetica")
        .fillColor("#666")
        .text(`Periode: ${report.period}`, 50, 155)
        .text(
          `Tanggal Laporan: ${new Date(report.report_date).toLocaleDateString(
            "id-ID"
          )}`,
          50,
          170
        )
        .text(`Tutor: ${report.tutor_name}`, 50, 185)
        .text(`Siswa: ${report.student_name}`, 50, 200)
        .text(`Total Sesi: ${report.total_sessions} sesi`, 50, 215)
        .text(
          `Tarif per Sesi: Rp ${report.fee_per_session.toLocaleString(
            "id-ID"
          )}`,
          50,
          230
        );

      // Total Pembayaran
      doc
        .font("Helvetica-Bold")
        .fillColor("#2c5aa0")
        .text(
          `TOTAL PEMBAYARAN: Rp ${report.total_payment.toLocaleString(
            "id-ID"
          )}`,
          50,
          265
        );

      // Informasi Bank
      doc
        .font("Helvetica-Bold")
        .fillColor("#333")
        .text("INFORMASI TRANSFER", 50, 305);

      doc
        .font("Helvetica")
        .fillColor("#666")
        .text(`Bank: ${report.bank_name || "-"}`, 50, 330)
        .text(`No. Rekening: ${report.bank_account || "-"}`, 50, 345)
        .text(`Atas Nama: ${report.tutor_name}`, 50, 360);

      // Keterangan
      doc.font("Helvetica-Bold").fillColor("#333").text("KETERANGAN", 50, 400);

      doc
        .font("Helvetica")
        .fillColor("#666")
        .text(
          "Pembayaran ini merupakan honor mengajar untuk periode yang tercantum di atas.",
          50,
          425,
          {
            width: 500,
          }
        );

      // Footer
      doc
        .fontSize(8)
        .fillColor("#999")
        .text(
          `Generated on ${new Date().toLocaleDateString(
            "id-ID"
          )} - Cakrawala EduCentre`,
          50,
          doc.page.height - 30,
          { align: "center" }
        );

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
};

// ========== GENERAL REPORTS ROUTES ==========
router.get("/reports/all", async (req, res) => {
  try {
    const [reports] = await pool.execute(
      `SELECT sr.*, 
              s.name as student_name, s.grade, s.age,
              t.full_name as tutor_name, t.username as tutor_username,
              DATE(sr.created_at) as report_date
       FROM session_reports sr
       JOIN students s ON sr.student_id = s.id
       JOIN tutors t ON sr.tutor_id = t.id
       ORDER BY sr.created_at DESC`
    );

    res.json({
      success: true,
      reports: reports,
      total: reports.length,
    });
  } catch (error) {
    console.error("Get all reports error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

router.get("/payment-reports/all", async (req, res) => {
  try {
    const [reports] = await pool.execute(
      `SELECT pr.*, 
              s.name as student_name, s.fee_per_session,
              t.full_name as tutor_name, t.username as tutor_username,
              DATE(pr.created_at) as created_date
       FROM payment_reports pr
       JOIN students s ON pr.student_id = s.id
       JOIN tutors t ON pr.tutor_id = t.id
       ORDER BY pr.created_at DESC`
    );

    res.json({
      success: true,
      reports: reports,
      total: reports.length,
    });
  } catch (error) {
    console.error("Get payment reports error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

// Endpoint untuk download PDF manual
router.get("/reports/:reportId/pdf", async (req, res) => {
  try {
    const reportId = req.params.reportId;

    const [reports] = await pool.execute(
      `SELECT sr.*, 
              s.name as original_student_name,
              t.full_name as original_tutor_name,
              DATE(sr.created_at) as report_date
       FROM session_reports sr
       JOIN students s ON sr.student_id = s.id
       JOIN tutors t ON sr.tutor_id = t.id
       WHERE sr.id = ?`,
      [reportId]
    );

    if (reports.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Laporan tidak ditemukan",
      });
    }

    const report = reports[0];
    const pdfBuffer = await generateReportPDF(report);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="laporan-perkembangan-${
        report.student_name || report.original_student_name
      }-${report.period}.pdf"`
    );
    res.setHeader("Content-Length", pdfBuffer.length);

    res.send(pdfBuffer);
  } catch (error) {
    console.error("Generate PDF error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal generate PDF",
    });
  }
});

// Endpoint untuk download PDF attendance manual
router.get("/attendance/:attendanceId/pdf", async (req, res) => {
  try {
    const attendanceId = req.params.attendanceId;

    const [attendances] = await pool.execute(
      `SELECT a.*, 
              s.name as student_name, s.grade, s.parent_name, s.parent_phone,
              t.full_name as tutor_name, t.phone as tutor_phone
       FROM attendance a
       JOIN students s ON a.student_id = s.id
       JOIN tutors t ON a.tutor_id = t.id
       WHERE a.id = ?`,
      [attendanceId]
    );

    if (attendances.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Absensi tidak ditemukan",
      });
    }

    const attendance = attendances[0];
    const pdfBuffer = await generateAttendancePDF(attendance);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="bukti-absensi-${attendance.student_name}-sesi-${attendance.session_number}.pdf"`
    );
    res.setHeader("Content-Length", pdfBuffer.length);

    res.send(pdfBuffer);
  } catch (error) {
    console.error("Generate attendance PDF error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal generate PDF absensi",
    });
  }
});

// Endpoint untuk download PDF payment manual
router.get("/payment-reports/:reportId/pdf", async (req, res) => {
  try {
    const reportId = req.params.reportId;

    const [reports] = await pool.execute(
      `SELECT pr.*, 
              s.name as student_name, s.fee_per_session,
              t.full_name as tutor_name, t.bank_account, t.bank_name,
              DATE(pr.report_date) as report_date
       FROM payment_reports pr
       JOIN students s ON pr.student_id = s.id
       JOIN tutors t ON pr.tutor_id = t.id
       WHERE pr.id = ?`,
      [reportId]
    );

    if (reports.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Laporan pembayaran tidak ditemukan",
      });
    }

    const report = reports[0];
    const pdfBuffer = await generatePaymentPDF(report);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="laporan-pembayaran-${report.student_name}-${report.period}.pdf"`
    );
    res.setHeader("Content-Length", pdfBuffer.length);

    res.send(pdfBuffer);
  } catch (error) {
    console.error("Generate payment PDF error:", error);
    res.status(500).json({
      success: false,
      message: "Gagal generate PDF pembayaran",
    });
  }
});

// Get report detail
router.get("/reports/:reportId", async (req, res) => {
  try {
    const reportId = req.params.reportId;

    const [reports] = await pool.execute(
      `SELECT sr.*, 
              s.name as student_name, s.grade, s.age, s.parent_name, s.parent_phone,
              t.full_name as tutor_name, t.username as tutor_username, t.phone as tutor_phone,
              DATE(sr.created_at) as report_date
       FROM session_reports sr
       JOIN students s ON sr.student_id = s.id
       JOIN tutors t ON sr.tutor_id = t.id
       WHERE sr.id = ?`,
      [reportId]
    );

    if (reports.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Laporan tidak ditemukan",
      });
    }

    res.json({
      success: true,
      report: reports[0],
    });
  } catch (error) {
    console.error("Get report detail error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});

export default router;
