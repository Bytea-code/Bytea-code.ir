/* ============================================================
   auth.mjs — signup/login/verify/reset + JWT session
   ============================================================
   - Signup: email + password (min 6 chars) -> verify code by email -> account created
   - Login: email + password -> JWT in httpOnly cookie
   - Forgot: email -> reset code -> new password
   ============================================================ */
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from './db.mjs';
import { sendCode } from './mail.mjs';
import dotenv from 'dotenv';

dotenv.config();

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-secret-change-me';
const COOKIE_NAME = 'bytea_chat_token';

const genCode = () => String(Math.floor(100000 + Math.random() * 900000)); // 6-digit code
const CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export function setSession(res, userId) {
    const token = jwt.sign({ uid: userId }, JWT_SECRET, { expiresIn: '30d' });
    res.cookie(COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.COOKIE_SECURE === 'true',
        maxAge: 30 * 24 * 3600 * 1000
    });
}

export function authRequired(req, res, next) {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) return res.status(401).json({ error: 'not signed in' });
    try {
        const payload = jwt.verify(token, JWT_SECRET);
        req.userId = payload.uid;
        next();
    } catch (e) {
        res.status(401).json({ error: 'session expired' });
    }
}

// GET /auth/me — restore session from cookie
router.get('/me', authRequired, async (req, res) => {
    const [rows] = await pool.query('SELECT id, email, name, google_id FROM users WHERE id = ?', [req.userId]);
    if (!rows.length) return res.status(401).json({ error: 'user not found' });
    res.json({ user: rows[0] });
});

// POST /auth/signup — send verify code (account created after code verified)
router.post('/signup', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'ایمیل معتبر وارد کن' });
    if (password.length < 6) return res.status(400).json({ error: 'رمز عبور باید حداقل ۶ کاراکتر باشد' });

    const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length) return res.status(409).json({ error: 'این ایمیل قبلاً ثبت شده؛ وارد شو' });

    await pool.query('DELETE FROM codes WHERE email = ? AND purpose = ?', [email, 'verify']);
    const code = genCode();
    const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();
    await pool.query(
        'INSERT INTO codes (email, code, purpose, expires_at) VALUES (?, ?, ?, ?)',
        [email, code, 'verify', expiresAt]
    );
    await sendCode(email, code, 'verify');
    res.json({ ok: true, hint: 'کد تأیید به ایمیلت فرستاده شد' });
});

// POST /auth/verify — check the code, create the account
router.post('/verify', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();
    const password = String(req.body.password || '');
    if (password.length < 6) return res.status(400).json({ error: 'رمز عبور باید حداقل ۶ کاراکتر باشد' });

    const [rows] = await pool.query(
        'SELECT code, expires_at FROM codes WHERE email = ? AND purpose = ? AND used = 0 ORDER BY id DESC LIMIT 1',
        [email, 'verify']
    );
    const latest = rows[0];
    if (!latest || latest.code !== code || new Date(latest.expires_at).getTime() < Date.now()) {
        return res.status(400).json({ error: 'کد اشتباه است یا منقضی شده' });
    }

    await pool.query('UPDATE codes SET used = 1 WHERE email = ? AND purpose = ?', [email, 'verify']);
    const hash = await bcrypt.hash(password, 10);
    const [ins] = await pool.query('INSERT INTO users (email, password_hash, name) VALUES (?, ?, ?)', [email, hash, email.split('@')[0]]);
    setSession(res, ins.insertId);
    res.json({ ok: true, user: { id: ins.insertId, email } });
});

// POST /auth/login — email + password
router.post('/login', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const [rows] = await pool.query('SELECT id, email, password_hash FROM users WHERE email = ?', [email]);
    if (!rows.length || !rows[0].password_hash) return res.status(401).json({ error: 'ایمیل یا رمز اشتباه است' });
    const ok = await bcrypt.compare(password, rows[0].password_hash);
    if (!ok) return res.status(401).json({ error: 'ایمیل یا رمز اشتباه است' });
    setSession(res, rows[0].id);
    res.json({ ok: true, user: { id: rows[0].id, email: rows[0].email } });
});

// POST /auth/forgot — send reset code
router.post('/forgot', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const [rows] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    if (!rows.length) return res.status(404).json({ error: 'این ایمیل ثبت نشده' });
    await pool.query('DELETE FROM codes WHERE email = ? AND purpose = ?', [email, 'reset']);
    const code = genCode();
    const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();
    await pool.query(
        'INSERT INTO codes (email, code, purpose, expires_at) VALUES (?, ?, ?, ?)',
        [email, code, 'reset', expiresAt]
    );
    await sendCode(email, code, 'reset');
    res.json({ ok: true, hint: 'کد بازیابی به ایمیلت فرستاده شد' });
});

// POST /auth/reset — code + new password
router.post('/reset', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();
    const newPassword = String(req.body.newPassword || '');
    if (newPassword.length < 6) return res.status(400).json({ error: 'رمز عبور باید حداقل ۶ کاراکتر باشد' });
    const [rows] = await pool.query(
        'SELECT code, expires_at FROM codes WHERE email = ? AND purpose = ? AND used = 0 ORDER BY id DESC LIMIT 1',
        [email, 'reset']
    );
    const latest = rows[0];
    if (!latest || latest.code !== code || new Date(latest.expires_at).getTime() < Date.now()) {
        return res.status(400).json({ error: 'کد اشتباه است یا منقضی شده' });
    }
    await pool.query('UPDATE codes SET used = 1 WHERE email = ? AND purpose = ?', [email, 'reset']);
    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password_hash = ? WHERE email = ?', [hash, email]);
    res.json({ ok: true });
});

// POST /auth/logout
router.post('/logout', (req, res) => {
    res.clearCookie(COOKIE_NAME);
    res.json({ ok: true });
});

export { router, COOKIE_NAME };
