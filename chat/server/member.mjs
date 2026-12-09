/* ============================================================
   member.mjs — backend proxy for the main-site member login
   ============================================================
   All Supabase auth flows run server-side: the browser never
   holds the URL/key and never posts raw credentials to a
   third-party origin. Rate limiting + strict validation +
   generic errors + locked CORS are applied on these routes.
   ============================================================ */
import { Router } from 'express';
import dotenv from 'dotenv';

dotenv.config();

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || '';

const router = Router();

/* ---------- security helpers ---------- */
const SITE_ORIGINS = ['https://bytea-code.ir', 'https://www.bytea-code.ir', 'http://bytea-code.ir'];
router.use((req, res, next) => {
    const origin = req.headers.origin || '';
    const allowed = SITE_ORIGINS.includes(origin) || /^https?:\/\/localhost(:\d+)?$/.test(origin) || /^https?:\/\/127\.0\.0\.1(:\d+)?$/.test(origin);
    if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Vary', 'Origin');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
});

// simple in-memory rate limiter: key -> { n, reset }
const buckets = new Map();
function rateLimit(key, max, windowMs) {
    const now = Date.now();
    const b = buckets.get(key);
    if (!b || b.reset <= now) { buckets.set(key, { n: 1, reset: now + windowMs }); return true; }
    b.n++;
    return b.n <= max;
}
setInterval(() => {
    const now = Date.now();
    for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
}, 5 * 60 * 1000).unref();

const clientIp = req => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || 'unknown';
const isEmail = s => typeof s === 'string' && s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

async function sb(path, { method = 'POST', body, bearer } = {}) {
    const headers = { 'Content-Type': 'application/json', apikey: SUPABASE_KEY };
    headers.Authorization = 'Bearer ' + (bearer || SUPABASE_KEY);
    const res = await fetch(SUPABASE_URL + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let data = null;
    try { data = await res.json(); } catch (e) { data = {}; }
    return { ok: res.ok, status: res.status, data };
}

/* ---------- routes ---------- */

// GET /member/config — Supabase client config for the dashboard layer.
// The publishable (anon) key is public by design; RLS enforces access.
// The service_role key is NEVER used or exposed anywhere.
router.get('/config', (req, res) => {
    if (!SUPABASE_URL || !SUPABASE_KEY) return res.status(500).json({ error: 'backend not configured' });
    res.json({ url: SUPABASE_URL, key: SUPABASE_KEY });
});

// POST /member/login — password login -> Supabase session
router.post('/login', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!isEmail(email) || !password || password.length > 200) return res.status(400).json({ error: 'invalid-input' });
    if (!rateLimit('login:' + clientIp(req) + ':' + email, 8, 10 * 60 * 1000)) {
        return res.status(429).json({ error: 'too-many-attempts' });
    }
    try {
        const { ok, status, data } = await sb('/auth/v1/token?grant_type=password', { body: { email, password } });
        if (!ok) return res.status(401).json({ error: 'bad-credentials' }); // never echo Supabase error text
        res.json({
            session: { access_token: data.access_token, refresh_token: data.refresh_token },
            user: { id: data.user?.id, email: data.user?.email }
        });
    } catch (e) {
        res.status(502).json({ error: 'auth-unreachable' });
    }
});

// POST /member/otp-send — email one-time code
router.post('/otp-send', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!isEmail(email)) return res.status(400).json({ error: 'invalid-input' });
    if (!rateLimit('otp:' + clientIp(req), 5, 15 * 60 * 1000) || !rateLimit('otpE:' + email, 5, 15 * 60 * 1000)) {
        return res.status(429).json({ error: 'too-many-attempts' });
    }
    try {
        const r = await sb('/auth/v1/otp', { body: { email, create_user: false } });
        if (!r.ok) {
            if (process.env.DIAG_MEM === '1') console.log('[member] otp upstream:', JSON.stringify(r.data));
            const code = r.data?.error_code || '';
            // unknown email under create_user:false -> tell the client clearly
            if (r.status === 422 || code === 'otp_disabled') return res.status(400).json({ error: 'email-not-registered' });
            if (r.status === 429) return res.status(429).json({ error: 'too-many-attempts' });
            return res.status(502).json({ error: 'auth-unreachable' });
        }
        res.json({ ok: true });
    } catch (e) {
        res.status(502).json({ error: 'auth-unreachable' });
    }
});

// POST /member/otp-verify — confirm the code -> Supabase session
router.post('/otp-verify', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const token = String(req.body?.token || '').trim();
    if (!isEmail(email) || !/^\d{6}$/.test(token)) return res.status(400).json({ error: 'invalid-input' });
    if (!rateLimit('otpv:' + clientIp(req) + ':' + email, 10, 15 * 60 * 1000)) {
        return res.status(429).json({ error: 'too-many-attempts' });
    }
    try {
        const { ok, data } = await sb('/auth/v1/verify', { body: { email, token, type: 'email' } });
        if (!ok || !data?.access_token) return res.status(401).json({ error: 'bad-code' });
        res.json({
            session: { access_token: data.access_token, refresh_token: data.refresh_token },
            user: { id: data.user?.id, email: data.user?.email }
        });
    } catch (e) {
        res.status(502).json({ error: 'auth-unreachable' });
    }
});

// POST /member/password-change — self-service, needs the caller's access token
router.post('/password-change', async (req, res) => {
    const accessToken = String(req.body?.accessToken || '');
    const newPassword = String(req.body?.newPassword || '');
    if (!accessToken || accessToken.length > 4000) return res.status(400).json({ error: 'invalid-input' });
    if (newPassword.length < 6 || newPassword.length > 200) return res.status(400).json({ error: 'weak-password' });
    if (!rateLimit('pwc:' + clientIp(req), 6, 15 * 60 * 1000)) return res.status(429).json({ error: 'too-many-attempts' });
    try {
        const { ok, data } = await sb('/auth/v1/user', { method: 'PATCH', bearer: accessToken, body: { password: newPassword } });
        if (!ok) return res.status(401).json({ error: 'session-invalid' });
        // Supabase returns a fresh session after a password change
        const session = data?.session ? { access_token: data.session.access_token, refresh_token: data.session.refresh_token } : null;
        res.json({ ok: true, session });
    } catch (e) {
        res.status(502).json({ error: 'auth-unreachable' });
    }
});

// POST /member/admin-create-user — create a member account.
// Caller must currently be an admin; enforced by reading their own
// profile through PostgREST with their token (RLS decides).
router.post('/admin-create-user', async (req, res) => {
    const accessToken = String(req.body?.accessToken || '');
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const username = String(req.body?.username || '').trim();
    const role = req.body?.role === 'admin' ? 'admin' : 'member';
    const jobTitle = String(req.body?.job_title || '').trim().slice(0, 120);
    if (!accessToken || !isEmail(email) || password.length < 6 || password.length > 200 || !username || username.length > 60) {
        return res.status(400).json({ error: 'invalid-input' });
    }
    if (!rateLimit('acu:' + clientIp(req), 10, 60 * 60 * 1000)) return res.status(429).json({ error: 'too-many-attempts' });
    try {
        const me = await sb('/auth/v1/user', { method: 'GET', bearer: accessToken });
        if (!me.ok || !me.data?.id) return res.status(401).json({ error: 'session-invalid' });
        const prof = await sb(`/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(me.data.id)}`, { method: 'GET', bearer: accessToken });
        const rows = Array.isArray(prof.data) ? prof.data : [];
        if (!prof.ok || rows.length !== 1 || rows[0].role !== 'admin') return res.status(403).json({ error: 'admin-only' });

        const created = await sb('/auth/v1/signup', { bearer: accessToken, body: { email, password, data: { username, role, job_title: jobTitle || null } } });
        if (!created.ok || !created.data?.id) return res.status(422).json({ error: 'create-failed' });
        // profile row through the caller's token so RLS still applies
        await sb('/rest/v1/profiles', { method: 'POST', bearer: accessToken, body: [{ id: created.data.id, username, role, job_title: jobTitle || null }] });
        res.json({ ok: true, id: created.data.id });
    } catch (e) {
        res.status(502).json({ error: 'auth-unreachable' });
    }
});

export default router;
