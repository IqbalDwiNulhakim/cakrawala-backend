// competitions.js - PERBAIKAN: Tambah kolom untuk laporan perkembangan
import mysql from "mysql2/promise";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";

dotenv.config();

// Create MySQL connection pool
const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "cakrawala_db",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

// Test database connection
const testConnection = async () => {
  try {
    const connection = await pool.getConnection();
    console.log("✅ Database connected successfully");
    connection.release();
    await initializeTables();
  } catch (error) {
    console.error("❌ Database connection failed:", error.message);
    console.log("💡 Pastikan:");
    console.log("   - MySQL/XAMPP running");
    console.log('   - Database "cakrawala_db" exists');
    console.log("   - Username/password correct");
    process.exit(1);
  }
};

// Initialize database tables
const initializeTables = async () => {
  try {
    // Admin users table
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS admin_users (
        id INT PRIMARY KEY AUTO_INCREMENT,
        username VARCHAR(255) UNIQUE NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        role ENUM('admin', 'superadmin') DEFAULT 'admin',
        is_active BOOLEAN DEFAULT TRUE,
        last_login TIMESTAMP NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    // Articles table - PERBAIKAN: Tambah kolom untuk image gallery
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS articles (
        id INT PRIMARY KEY AUTO_INCREMENT,
        title VARCHAR(255) NOT NULL,
        slug VARCHAR(255) UNIQUE NOT NULL,
        excerpt TEXT,
        content LONGTEXT,
        image VARCHAR(500),
        image_gallery JSON,
        category VARCHAR(100),
        author VARCHAR(100) DEFAULT 'Tim Edukasi Cakrawala EduCentre',
        read_time VARCHAR(50),
        featured BOOLEAN DEFAULT FALSE,
        status ENUM('draft', 'published') DEFAULT 'published',
        views INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_status (status),
        INDEX idx_category (category),
        INDEX idx_featured (featured),
        INDEX idx_created_at (created_at)
      )
    `);

    // Tutors table
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS tutors (
        id INT PRIMARY KEY AUTO_INCREMENT,
        username VARCHAR(255) UNIQUE NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        full_name VARCHAR(255),
        phone VARCHAR(20),
        address TEXT,
        religion VARCHAR(50),
        education VARCHAR(255),
        bank_account VARCHAR(100),
        bank_name VARCHAR(100),
        profile_image VARCHAR(500),
        status ENUM('active', 'inactive') DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_status (status),
        INDEX idx_username (username)
      )
    `);

    // Students table
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS students (
        id INT PRIMARY KEY AUTO_INCREMENT,
        tutor_id INT NOT NULL,
        name VARCHAR(255) NOT NULL,
        age INT,
        grade VARCHAR(100),
        parent_name VARCHAR(255),
        parent_phone VARCHAR(20),
        parent_address TEXT,
        parent_job VARCHAR(100),
        parent_religion VARCHAR(50),
        school_name VARCHAR(255),
        curriculum VARCHAR(100),
        class_level VARCHAR(100),
        class_type VARCHAR(100),
        subject VARCHAR(255),
        day_schedule JSON,
        time_schedule VARCHAR(50),
        duration INT,
        fee_per_session DECIMAL(10,2) DEFAULT 0,
        notes TEXT,
        status ENUM('active', 'inactive') DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (tutor_id) REFERENCES tutors(id) ON DELETE CASCADE,
        INDEX idx_tutor_id (tutor_id),
        INDEX idx_status (status)
      )
    `);

    // Attendance table
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS attendance (
        id INT PRIMARY KEY AUTO_INCREMENT,
        tutor_id INT NOT NULL,
        student_id INT NOT NULL,
        session_number INT NOT NULL,
        session_date DATE NOT NULL,
        session_time VARCHAR(50),
        teaching_photo VARCHAR(500),
        signature_data TEXT,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (tutor_id) REFERENCES tutors(id) ON DELETE CASCADE,
        FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
        INDEX idx_tutor_id (tutor_id),
        INDEX idx_student_id (student_id),
        INDEX idx_session_date (session_date),
        UNIQUE KEY unique_session (tutor_id, student_id, session_number)
      )
    `);

    // Session reports table dengan struktur lengkap
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS session_reports (
        id INT PRIMARY KEY AUTO_INCREMENT,
        tutor_id INT NOT NULL,
        student_id INT NOT NULL,
        period VARCHAR(100) NOT NULL,
        total_sessions INT NOT NULL,
        start_date DATE,
        end_date DATE,
        
        -- BIODATA ORANG TUA (diisi dari form)
        parent_name VARCHAR(255),
        parent_address TEXT,
        parent_phone VARCHAR(20),
        parent_job VARCHAR(100),
        parent_religion VARCHAR(50),
        
        -- BIODATA SISWA (diisi dari form)
        student_name VARCHAR(255),
        student_phone VARCHAR(20),
        student_school VARCHAR(255),
        student_curriculum VARCHAR(100),
        student_grade VARCHAR(100),
        student_age INT,
        
        -- BIODATA TUTOR (diisi dari form)
        tutor_full_name VARCHAR(255),
        tutor_phone VARCHAR(20),
        
        -- DETAIL KELAS (diisi dari form)
        class_type VARCHAR(100),
        subject VARCHAR(255),
        class_days JSON,
        class_time VARCHAR(50),
        duration INT,
        
        -- LAPORAN PERKEMBANGAN (7 ASPEK - diisi dari form)
        interview_observation TEXT,
        difficult_materials TEXT,
        student_progress TEXT,
        next_month_materials TEXT,
        learning_strategy TEXT,
        suggestions_expectations TEXT,
        feedback_educentre TEXT,
        
        signature_data TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (tutor_id) REFERENCES tutors(id) ON DELETE CASCADE,
        FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
        INDEX idx_tutor_id (tutor_id),
        INDEX idx_student_id (student_id),
        INDEX idx_period (period)
      )
    `);

    // Payment reports table
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS payment_reports (
        id INT PRIMARY KEY AUTO_INCREMENT,
        tutor_id INT NOT NULL,
        student_id INT NOT NULL,
        period VARCHAR(100) NOT NULL,
        total_sessions INT NOT NULL,
        fee_per_session DECIMAL(10,2) NOT NULL,
        total_payment DECIMAL(10,2) NOT NULL,
        report_date DATE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (tutor_id) REFERENCES tutors(id) ON DELETE CASCADE,
        FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
        INDEX idx_tutor_id (tutor_id),
        INDEX idx_student_id (student_id)
      )
    `);

    // Competitions table
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS competitions (
        id INT PRIMARY KEY AUTO_INCREMENT,
        title VARCHAR(255) NOT NULL,
        slug VARCHAR(255) UNIQUE NOT NULL,
        description TEXT,
        excerpt TEXT,
        image VARCHAR(500),
        event_date DATE,
        event_time VARCHAR(50),
        location VARCHAR(255),
        categories JSON,
        age_groups JSON,
        registration_info TEXT,
        prizes JSON,
        terms_conditions TEXT,
        featured BOOLEAN DEFAULT FALSE,
        show_on_homepage BOOLEAN DEFAULT FALSE,
        status ENUM('active', 'completed', 'cancelled') DEFAULT 'active',
        views INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_status (status),
        INDEX idx_featured (featured),
        INDEX idx_show_on_homepage (show_on_homepage),
        INDEX idx_event_date (event_date),
        INDEX idx_slug (slug)
      )
    `);

    // Create default admin user
    const [adminRows] = await pool.execute(
      "SELECT * FROM admin_users WHERE username = ?",
      [process.env.ADMIN_USERNAME]
    );

    if (adminRows.length === 0) {
      const hashedPassword = await bcrypt.hash("adminadmin12310", 10);
      await pool.execute(
        "INSERT INTO admin_users (username, email, password, role) VALUES (?, ?, ?, ?)",
        [
          process.env.ADMIN_USERNAME,
          process.env.ADMIN_EMAIL,
          hashedPassword,
          "admin",
        ]
      );
      console.log("✅ Default admin user created");
    }

    console.log("✅ Database tables initialized");
  } catch (error) {
    console.error("❌ Database initialization failed:", error.message);
  }
};

testConnection();

export default pool;
