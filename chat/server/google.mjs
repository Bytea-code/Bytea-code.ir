/* ============================================================
   google.mjs — "Sign in with Google" OAuth (no extra dependency)
   ============================================================ */
import { Router } from 'express';
import { pool } from './db.mjs';
import { setSession } from './auth.mjs';
import dotenv from 'dotenv';

dotenv.config();

const router = Router();
const CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || '';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const INFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';

// GET /auth/google — start the OAuth flow
router.get('/', (req, res) => {
    const params = new URLSearchParams({
        client_id: CLIENT_ID,
        redirect_uri: REDIRECT_URI,
        response_type: 'code',
        scope: 'openid email profile',
        access_type: 'online',
        prompt: 'select_account'
    });
    res.redirect(AUTH_URL + '?' + params.toString());
});

// GET /auth/google/callback — exchange code, find-or-create user, log in
router.get('/callback', async (req, res) => {
    const code = req.query.code;
    const err = req.query.error;
    if (err || !code) return res.redirect('/#auth?err=google-cancelled');

    try {
        const tokenRes = await fetch(TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                code,
                client_id: CLIENT_ID,
                client_secret: CLIENT_SECRET,
                redirect_uri: REDIRECT_URI,
                grant_type: 'authorization_code'
            })
        });
        if (!tokenRes.ok) return res.redirect('/#auth?err=google-token');
        const { access_token } = await tokenRes.json();

        const infoRes = await fetch(INFO_URL, {
            headers: { Authorization: 'Bearer ' + access_token }
        });
        if (!infoRes.ok) return res.redirect('/#auth?err=google-info');
        const info = await infoRes.json(); // { id, email, name, picture }

        const email = String(info.email || '').trim().toLowerCase();
        if (!email) return res.redirect('/#auth?err=google-no-email');

        // find by google_id first, then by email
        const [byGoogle] = await pool.query('SELECT id FROM users WHERE google_id = ?', [String(info.id)]);
        let user = byGoogle[0];
        if (!user) {
            const [byEmail] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
            if (byEmail[0]) {
                // link google_id to the existing email account
                await pool.query('UPDATE users SET google_id = ? WHERE id = ?', [String(info.id), byEmail[0].id]);
                user = { id: byEmail[0].id };
            } else {
                const [ins] = await pool.query(
                    'INSERT INTO users (email, google_id, name) VALUES (?, ?, ?)',
                    [email, String(info.id), info.name || email.split('@')[0]]
                );
                user = { id: ins.insertId };
            }
        }
        setSession(res, user.id);
        res.redirect('/');
    } catch (e) {
        res.redirect('/#auth?err=google-failed');
    }
});

export default router;
