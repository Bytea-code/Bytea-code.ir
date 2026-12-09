/* ============================================================
   index.mjs — bytea-chat server (test version, not linked to the site)
   ============================================================ */
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { pool, initSchema } from './db.mjs';
import { router as authRouter, authRequired } from './auth.mjs';
import googleRouter from './google.mjs';
import { chatCompletion, generateTitle } from './ai.mjs';
import memberRouter from './member.mjs';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 8788);

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(express.static('public'));

app.use('/auth', authRouter);
app.use('/auth/google', googleRouter);
app.use('/member', memberRouter);

// GET /api/me — current session user (or guest)
app.get('/api/me', async (req, res) => {
    const token = req.cookies?.bytea_chat_token;
    if (!token) return res.json({ user: null });
    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET || 'dev-only-secret-change-me');
        const [rows] = await pool.query('SELECT id, email, name, google_id FROM users WHERE id = ?', [payload.uid]);
        if (!rows.length) return res.json({ user: null });
        res.json({ user: rows[0] });
    } catch (e) {
        res.json({ user: null });
    }
});

// GET /api/config — public model capabilities (no secrets)
app.get('/api/config', (req, res) => {
    res.json({
        model: process.env.AI_MODEL || '',
        supportsVision: process.env.AI_SUPPORTS_VISION === 'true',
        supportsFiles: process.env.AI_SUPPORTS_FILES === 'true',
        supportsThinking: process.env.AI_SUPPORTS_THINKING === 'true',
        guestEnabled: true
    });
});

// Support widget endpoint — called from the main bytea site (cross-origin).
// CORS is opened for the site origins only; no session/history involved.
const SUPPORT_ORIGINS = ['https://bytea-code.ir', 'https://www.bytea-code.ir', 'http://bytea-code.ir', 'http://localhost:8091', 'http://127.0.0.1:8091'];
app.use('/api/support', (req, res, next) => {
    const origin = req.headers.origin || '';
    if (SUPPORT_ORIGINS.includes(origin) || /^https?:\/\/localhost(:\d+)?$/.test(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
});

// POST /api/support — { messages:[{role,content}] } ; ?stream=1 for SSE
app.post('/api/support', async (req, res) => {
    const messages = Array.isArray(req.body.messages)
        ? req.body.messages
            .filter(m => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
            .slice(-12)
        : [];
    if (!messages.length || messages[messages.length - 1].role !== 'user') {
        return res.status(400).json({ error: 'no user message' });
    }

    const wantStream = req.query.stream === '1';
    if (!wantStream) {
        try {
            const { text } = await chatCompletion('support', messages);
            res.json({ reply: text });
        } catch (e) {
            res.status(502).json({ error: 'خطا در ارتباط با مدل', detail: e.message });
        }
        return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    let full = '';
    try {
        await chatCompletion('support', messages, {
            stream: true,
            onChunk: (delta) => { full += delta; res.write(`data: ${JSON.stringify({ delta })}\n\n`); }
        });
    } catch (e) {
        res.write(`data: ${JSON.stringify({ error: 'خطا در ارتباط با مدل' })}\n\n`);
    }
    res.write('data: [DONE]\n\n');
    res.end();
});

// POST /api/chat — send a message; signed-in users get history saved
// body: { mode:'general'|'learn', message, chatId?, reasoningEffort?,
//         image? (data URL), fileName?, fileText? }
// If ?stream=1 the reply streams as SSE.
app.post('/api/chat', async (req, res) => {
    const mode = req.body.mode === 'learn' ? 'learn' : 'general';
    const message = String(req.body.message || '').trim();
    const chatId = req.body.chatId ? Number(req.body.chatId) : null;
    const reasoningEffort = ['low', 'medium', 'high'].includes(req.body.reasoningEffort) ? req.body.reasoningEffort : null;
    const image = typeof req.body.image === 'string' ? req.body.image.slice(0, 4_000_000) : null; // data URL
    const fileName = typeof req.body.fileName === 'string' ? req.body.fileName.slice(0, 200) : null;
    const fileText = typeof req.body.fileText === 'string' ? req.body.fileText.slice(0, 60_000) : null;
    if (!message && !image && !fileText) return res.status(400).json({ error: 'پیام خالی است' });

    let userId = null;
    const token = req.cookies?.bytea_chat_token;
    if (token) {
        try {
            const payload = jwt.verify(token, process.env.JWT_SECRET || 'dev-only-secret-change-me');
            const [rows] = await pool.query('SELECT id FROM users WHERE id = ?', [payload.uid]);
            if (rows.length) userId = payload.uid;
        } catch (e) { /* guest */ }
    }

    const wantStream = req.query.stream === '1';

    // Build the current user message content (text + optional image/file).
    const contentParts = [];
    if (message) contentParts.push({ type: 'text', text: message });
    if (image && process.env.AI_SUPPORTS_VISION === 'true') contentParts.push({ type: 'image_url', image_url: { url: image } });
    if (fileText && process.env.AI_SUPPORTS_FILES === 'true') {
        contentParts.push({ type: 'text', text: `[فایل پیوست: ${fileName || 'file'}]\n${fileText}` });
    }
    const userContent = contentParts.length === 1 ? contentParts[0].text : contentParts;

    // Resolve/create the chat row for signed-in users.
    let resolvedChatId = null;
    let isNewChat = false;
    if (userId) {
        if (chatId) {
            const [owns] = await pool.query('SELECT id FROM chats WHERE id = ? AND user_id = ?', [chatId, userId]);
            if (owns.length) resolvedChatId = chatId;
        }
        if (!resolvedChatId) {
            // Meaningful title is generated by the AI after the first reply.
            const [ins] = await pool.query('INSERT INTO chats (user_id, title, mode) VALUES (?, ?, ?)', [userId, 'گفتگوی جدید', mode]);
            resolvedChatId = ins.insertId;
            isNewChat = true;
        }
        const storeContent = message || (image ? '[تصویر]' : '') || (fileText ? '[فایل]' : '');
        await pool.query('INSERT INTO messages (chat_id, role, content) VALUES (?, ?, ?)', [resolvedChatId, 'user', storeContent]);
    }

    const history = [];
    if (userId && resolvedChatId) {
        const [rows] = await pool.query(
            'SELECT role, content FROM messages WHERE chat_id = ? ORDER BY id ASC LIMIT 40',
            [resolvedChatId]
        );
        history.push(...rows);
    } else {
        // Guest: send only the current message (no history).
        history.push({ role: 'user', content: userContent });
    }

    const replyDone = async reply => {
        if (userId && resolvedChatId && reply) {
            await pool.query('INSERT INTO messages (chat_id, role, content) VALUES (?, ?, ?)', [resolvedChatId, 'assistant', reply]);
            if (isNewChat) {
                const title = await generateTitle(message || fileText || 'گفتگوی جدید');
                await pool.query('UPDATE chats SET title = ? WHERE id = ?', [title, resolvedChatId]);
            }
        }
    };

    if (!wantStream) {
        try {
            const { text } = await chatCompletion(mode, history, { reasoningEffort });
            await replyDone(text);
            res.json({ chatId: resolvedChatId, reply: text });
        } catch (e) {
            res.status(502).json({ error: 'خطا در ارتباط با مدل', detail: e.message });
        }
        return;
    }

    // SSE streaming
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ chatId: resolvedChatId })}\n\n`);

    let full = '';
    try {
        await chatCompletion(mode, history, {
            stream: true,
            reasoningEffort,
            onChunk: (delta, out) => {
                full = out;
                res.write(`data: ${JSON.stringify({ delta })}\n\n`);
            }
        });
    } catch (e) {
        res.write(`data: ${JSON.stringify({ error: 'خطا در ارتباط با مدل' })}\n\n`);
    }
    await replyDone(full);
    res.write('data: [DONE]\n\n');
    res.end();
});

// GET /api/chats — list signed-in user's chats (newest first)
app.get('/api/chats', authRequired, async (req, res) => {
    const [rows] = await pool.query(
        'SELECT id, title, mode, created_at FROM chats WHERE user_id = ? ORDER BY id DESC LIMIT 50',
        [req.userId]
    );
    res.json({ chats: rows });
});

// GET /api/chats/:id — load one chat's messages
app.get('/api/chats/:id', authRequired, async (req, res) => {
    const id = Number(req.params.id);
    const [owns] = await pool.query('SELECT id, title, mode FROM chats WHERE id = ? AND user_id = ?', [id, req.userId]);
    if (!owns.length) return res.status(404).json({ error: 'not found' });
    const [rows] = await pool.query(
        'SELECT role, content, created_at FROM messages WHERE chat_id = ? ORDER BY id ASC',
        [id]
    );
    res.json({ chat: { id, title: owns[0].title, mode: owns[0].mode, messages: rows } });
});

// DELETE /api/chats/:id — delete a chat and its messages
app.delete('/api/chats/:id', authRequired, async (req, res) => {
    const id = Number(req.params.id);
    const [owns] = await pool.query('SELECT id FROM chats WHERE id = ? AND user_id = ?', [id, req.userId]);
    if (!owns.length) return res.status(404).json({ error: 'not found' });
    await pool.query('DELETE FROM messages WHERE chat_id = ?', [id]);
    await pool.query('DELETE FROM chats WHERE id = ?', [id]);
    res.json({ ok: true });
});

// 404 for unknown API routes
app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));

await initSchema();
app.listen(PORT, () => console.log('bytea-chat ready on http://localhost:' + PORT));
