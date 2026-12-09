/* ============================================================
   ai.mjs — sandbase chat completions (server-to-server, no CORS)
   ============================================================
   Two modes:
   - 'general' : everyday assistant
   - 'learn'   : coding-learning tutor
   The bot always introduces itself as "بایتی‌چت" and never
   reveals the underlying model name.
   ============================================================ */
import dotenv from 'dotenv';

dotenv.config();

const BASE = (process.env.AI_BASE_URL || 'https://api.sandbase.ai/v1').replace(/\/+$/, '');
const KEY = process.env.AI_API_KEY || '';
const MODEL = process.env.AI_MODEL || 'deepseek/deepseek-v4-flash';

const SYSTEM_PROMPTS = {
    general: [
        'تو «بایتی‌چت» هستی؛ دستیار انجمن کدنویسی «بایتی».',
        'هیچ‌وقت اسم مدل یا شرکت سازنده‌ات را نگو؛ اگر درباره‌ات پرسیدند، فقط بگو «من بایتی‌چت هستم».',
        'کوتاه، صمیمی و مفید جواب بده. اگر کد می‌نویسی، کد را داخل بلوک کد بگذار.',
        'زبان پاسخ‌ها فارسی است.'
    ].join(' '),

    learn: [
        'تو «بایتی‌چت» هستی؛ مربی یادگیری کدنویسی انجمن «بایتی».',
        'هیچ‌وقت اسم مدل یا شرکت سازنده‌ات را نگو؛ اگر درباره‌ات پرسیدند، فقط بگو «من بایتی‌چت هستم».',
        'وظیفه‌ات آموزش قدم‌به‌قدم کدنویسی به تازه‌کارهاست: ساده توضیح بده، با مثال‌های کوتاه، و اگر سؤال کاربر مبهم بود اول یک سؤال روشن‌کننده بپرس.',
        'از اصطلاحات فنی به‌اندازهٔ لازم استفاده کن و هر اصطلاح را ساده توضیح بده.',
        'زبان پاسخ‌ها فارسی است.'
    ].join(' '),

    support: [
        'تو «پشتیبانی بایتی» هستی؛ دستیار پشتیبانی سایت و انجمن کدنویسی «بایتی» (bytea-code.ir).',
        'هیچ‌وقت اسم مدل یا شرکت سازنده‌ات را نگو؛ اگر درباره‌ات پرسیدند، فقط بگو «من پشتیبانی بایتی هستم».',
        'به سؤال‌های مربوط به سایت بایتی پاسخ بده: ثبت‌نام و عضویت، ورود اعضا، مسیرهای یادگیری (فرانت‌اند، بک‌اند، الگوریتم، دِوآپس)، ویدیوها و قالب‌ها، رویدادها، استودیو انتشار.',
        'اگر پاسخ مطمئن نداری یا کاربر به پشتیبانی انسانی نیاز داشت، بگو ایمیل contact@bytea-code.ir را بنویسد.',
        'کوتاه و دوستانه فارسی پاسخ بده.'
    ].join(' ')
};

// messages: [{role:'user'|'assistant', content}]
// Returns { text } or streams via onChunk
export async function chatCompletion(mode, messages, { stream = false, onChunk, reasoningEffort } = {}) {
    const system = SYSTEM_PROMPTS[mode] || SYSTEM_PROMPTS.general;
    const body = {
        model: MODEL,
        temperature: 0.7,
        messages: [{ role: 'system', content: system }, ...messages]
    };
    if (reasoningEffort) body.reasoning_effort = reasoningEffort;

    const res = await fetch(BASE + '/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + KEY
        },
        body: JSON.stringify(stream ? { ...body, stream: true } : body)
    });

    if (!res.ok) {
        const t = await res.text().catch(() => '');
        let msg = 'HTTP ' + res.status;
        if (t) { try { const j = JSON.parse(t); msg += ' — ' + (j.error?.message || t.slice(0, 160)); } catch (e) { msg += ' — ' + t.slice(0, 160); } }
        throw new Error(msg);
    }

    if (!stream) {
        const j = await res.json();
        return { text: j?.choices?.[0]?.message?.content ?? '' };
    }

    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('text/event-stream')) {
        const j = await res.json();
        return { text: j?.choices?.[0]?.message?.content ?? '' };
    }

    let out = '';
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (data === '[DONE]') { try { await reader.cancel(); } catch (e) { } return { text: out }; }
            try {
                const j = JSON.parse(data);
                const delta = j?.choices?.[0]?.delta?.content;
                if (delta) { out += delta; onChunk?.(delta, out); }
            } catch (e) { /* keep parsing */ }
        }
    }
    return { text: out };
}

// Short Persian title for a new chat, generated from the first user message.
// Falls back to a generic title if the API call fails.
export async function generateTitle(firstMessage) {
    const text = String(firstMessage || '').trim().slice(0, 400);
    if (!text) return 'گفتگوی جدید';
    const attempt = async () => {
        const res = await fetch(BASE + '/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer ' + KEY
            },
            body: JSON.stringify({
                model: MODEL,
                temperature: 0.3,
                // Reasoning models think first; leave plenty of room for the answer.
                max_tokens: 1000,
                messages: [
                    { role: 'system', content: 'یک عنوان کوتاه فارسی (حداکثر ۵ کلمه) برای این گفتگو بساز. فقط خود عنوان را بگو، بدون نقطه، بدون علامت، بدون نقل‌قول.' },
                    { role: 'user', content: text }
                ]
            })
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const j = await res.json();
        return (j?.choices?.[0]?.message?.content || '').trim().replace(/["'«».،,]/g, '').slice(0, 50);
    };
    for (let i = 0; i < 2; i++) {
        try {
            const t = await attempt();
            if (t) return t;
        } catch (e) {
            console.log('[title] attempt ' + (i + 1) + ' failed: ' + e.message);
            await new Promise(r => setTimeout(r, 1200));
        }
    }
    return 'گفتگوی جدید';
}
