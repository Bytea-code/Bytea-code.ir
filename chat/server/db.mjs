/* ============================================================
   db.mjs — dual-driver database layer
   - DB_DRIVER=mysql  -> MySQL (production on cPanel)
   - DB_DRIVER=sqlite -> SQLite file (local dev/testing, no install)
   Same schema in both. All queries use '?' placeholders.
   ============================================================ */
import dotenv from 'dotenv';
dotenv.config();

const DRIVER = process.env.DB_DRIVER || 'mysql';

let pool; // unified .query(sql, params) -> [rows]

if (DRIVER === 'sqlite') {
    const { DatabaseSync } = await import('node:sqlite');
    const dbPath = process.env.SQLITE_PATH || 'bytea-chat.db';
    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL');
    pool = {
        async query(sql, params = []) {
            const stmt = db.prepare(sql);
            if (/^\s*(INSERT|UPDATE|DELETE|CREATE)/i.test(sql)) {
                const r = stmt.run(...params);
                return [{ insertId: Number(r.lastInsertRowid), affectedRows: r.changes }];
            }
            return [stmt.all(...params)];
        },
        async getConnection() {
            return { async query(sql, params = []) { return pool.query(sql, params); }, release() { } };
        }
    };
} else {
    const mysql = await import('mysql2/promise');
    pool = mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER || '',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || '',
        waitForConnections: true,
        connectionLimit: 10,
        namedPlaceholders: false
    });
}

export { pool };

export async function initSchema() {
    const conn = await pool.getConnection();
    try {
        if (DRIVER === 'sqlite') {
            conn.query(`CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT,
                google_id TEXT,
                name TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )`);
            conn.query(`CREATE TABLE IF NOT EXISTS chats (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                title TEXT,
                mode TEXT NOT NULL DEFAULT 'general',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )`);
            conn.query(`CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                chat_id INTEGER NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )`);
            conn.query(`CREATE TABLE IF NOT EXISTS codes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL,
                code TEXT NOT NULL,
                purpose TEXT NOT NULL,
                expires_at DATETIME NOT NULL,
                used INTEGER NOT NULL DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )`);
            conn.query('CREATE INDEX IF NOT EXISTS idx_chats_user ON chats (user_id)');
            conn.query('CREATE INDEX IF NOT EXISTS idx_msgs_chat ON messages (chat_id)');
            conn.query('CREATE INDEX IF NOT EXISTS idx_codes_email ON codes (email, purpose)');
        } else {
            await conn.query(`CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                email VARCHAR(255) NOT NULL UNIQUE,
                password_hash VARCHAR(255) NULL,
                google_id VARCHAR(255) NULL,
                name VARCHAR(120) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
            await conn.query(`CREATE TABLE IF NOT EXISTS chats (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_id INT NOT NULL,
                title VARCHAR(255) NULL,
                mode ENUM('general','learn') NOT NULL DEFAULT 'general',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_user (user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
            await conn.query(`CREATE TABLE IF NOT EXISTS messages (
                id INT AUTO_INCREMENT PRIMARY KEY,
                chat_id INT NOT NULL,
                role ENUM('user','assistant') NOT NULL,
                content MEDIUMTEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_chat (chat_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
            await conn.query(`CREATE TABLE IF NOT EXISTS codes (
                id INT AUTO_INCREMENT PRIMARY KEY,
                email VARCHAR(255) NOT NULL,
                code VARCHAR(10) NOT NULL,
                purpose ENUM('verify','reset') NOT NULL,
                expires_at DATETIME NOT NULL,
                used TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_email_purpose (email, purpose)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
        }
    } finally {
        conn.release();
    }
}
