/* ============================================================
   bytea-chat frontend — login-first, two modes, streaming, history
   ============================================================ */

(() => {
    'use strict';

    /* ---------- theme toggle (same morph as the site) ---------- */
    const rootEl = document.documentElement;
    const themeBtn = document.getElementById('theme-toggle');
    themeBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><mask id="tt-cut"><rect width="24" height="24" fill="white"/><circle class="tt-cut" cx="17" cy="7" r="6.5" fill="black"/></mask></defs><g class="tt-rays"><path d="M12 1.5v2.5M12 20v2.5M1.5 12h2.5M20 12h2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M19.4 4.6l-1.8 1.8M6.4 17.6l-1.8 1.8"/></g><circle class="tt-core" cx="12" cy="12" r="7" mask="url(#tt-cut)"/><g class="tt-stars" fill="currentColor"><circle cx="19" cy="8.5" r=".9"/><circle cx="15" cy="3.8" r=".7"/></g></svg>';
    const syncThemeLabel = () => themeBtn.setAttribute('aria-label', rootEl.getAttribute('data-theme') === 'dark' ? 'تغییر به تم روشن' : 'تغییر به تم تاریک');
    themeBtn.addEventListener('click', () => {
        const next = rootEl.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        rootEl.setAttribute('data-theme', next);
        try { localStorage.setItem('bytea-theme', next); } catch (e) { }
        syncThemeLabel();
    });
    syncThemeLabel();

    // keep theme in sync across all open bytea tabs/pages
    window.addEventListener('storage', e => {
        if (e.key === 'bytea-theme' && e.newValue) {
            rootEl.setAttribute('data-theme', e.newValue);
            syncThemeLabel();
        }
    });
    const loginScreen = document.getElementById('login-screen');
    const chatScreen = document.getElementById('chat-screen');
    const bodyEl = document.getElementById('chat-body');
    const formEl = document.getElementById('chat-form');
    const inputEl = document.getElementById('chat-input');
    const sendEl = document.getElementById('chat-send');
    const clearEl = document.getElementById('chat-clear');
    const errorEl = document.getElementById('chat-error');
    const authErr = document.getElementById('auth-err');
    const tabBtns = Array.from(document.querySelectorAll('.mode-tab'));
    const chatTitleEl = document.getElementById('chat-title');
    const chatSubtitleEl = document.getElementById('chat-subtitle');
    const accountBtn = document.getElementById('chat-account');
    const accountNameEl = document.getElementById('chat-account-name');
    const menuBtn = document.getElementById('chat-menu');
    const drawer = document.getElementById('drawer');
    const drawerBackdrop = document.getElementById('drawer-backdrop');
    const drawerBody = document.getElementById('drawer-body');
    const drawerClose = document.getElementById('drawer-close');
    const drawerNew = document.getElementById('drawer-new');
    const drawerAuth = document.getElementById('drawer-auth');
    const thinkingWrap = document.getElementById('thinking-wrap');
    const thinkingSelect = document.getElementById('thinking-select');
    const toastEl = document.getElementById('toast');
    const burger = document.querySelector('.burger');
    const mobileMenu = document.getElementById('mobileMenu');
    const yearEl = document.getElementById('year');
    yearEl.textContent = '۱۴۰۵';

    /* ---------- state ---------- */
    let me = null;
    let mode = 'general';
    let chatId = null;
    let chatTitle = 'گفتگوی جدید';
    let busy = false;
    let caps = { supportsThinking: false, model: '' };

    /* ---------- helpers ---------- */
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const renderText = text => {
        let html = esc(text);
        html = html.replace(/```([\s\S]*?)```/g, (m, code) => '<pre><code>' + code.replace(/\n$/, '') + '</code></pre>');
        html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
        html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
        return html;
    };
    const scrollDown = () => { bodyEl.scrollTop = bodyEl.scrollHeight; };
    const setBusy = on => { busy = on; sendEl.disabled = on; inputEl.disabled = on; };
    const showError = (summary, raw) => {
        errorEl.style.display = 'block';
        errorEl.innerHTML = esc(summary) + (raw ? '<small>' + esc(raw) + '</small>' : '');
        errorEl.scrollIntoView({ behavior: 'instant', block: 'nearest' });
    };
    const hideError = () => { errorEl.style.display = 'none'; errorEl.innerHTML = ''; };
    const showAuthErr = msg => { authErr.textContent = msg; authErr.hidden = false; };
    const hideAuthErr = () => { authErr.hidden = true; authErr.textContent = ''; };
    let toastTimer = null;
    const showToast = msg => {
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
    };

    function addMessage(role, text) {
        const row = document.createElement('div');
        row.className = 'msg ' + (role === 'user' ? 'msg-user' : 'msg-bot');
        const av = document.createElement('div');
        av.className = 'msg-avatar';
        av.textContent = role === 'user' ? 'من' : 'b';
        row.appendChild(av);
        const bubble = document.createElement('div');
        bubble.className = 'msg-bubble';
        bubble.innerHTML = renderText(text);
        row.appendChild(bubble);
        bodyEl.appendChild(row);
        scrollDown();
        return bubble;
    }

    function addTyping() {
        const row = document.createElement('div');
        row.className = 'msg msg-bot';
        row.id = 'chat-typing';
        const av = document.createElement('div');
        av.className = 'msg-avatar';
        av.textContent = 'b';
        const bubble = document.createElement('div');
        bubble.className = 'msg-bubble';
        bubble.innerHTML = '<span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span>';
        row.appendChild(av);
        row.appendChild(bubble);
        bodyEl.appendChild(row);
        scrollDown();
    }
    const removeTyping = () => { const t = document.getElementById('chat-typing'); if (t) t.remove(); };

    const autoGrow = () => {
        inputEl.style.height = 'auto';
        inputEl.style.height = Math.min(inputEl.scrollHeight, 150) + 'px';
    };

    /* ---------- greeting (bot identity: bytea chat, never the model) ---------- */
    const SUGGESTIONS = {
        general: ['بایتی‌چت چیه؟', 'چند ایده پروژه کدنویسی بده', 'API رو ساده توضیح بده'],
        learn: ['HTML رو از صفر شروع کن', 'تفاوت let و const چیه؟', 'یک تمرین CSS بده']
    };
    function greet() {
        const texts = {
            general: 'سلام! من «بایتی‌چت» هستم، دستیار انجمن کدنویسی بایتی.\nهر سؤالی داری بپرس — از کدنویسی تا روزمرگی.',
            learn: 'سلام! من «بایتی‌چت» هستم، مربی یادگیری کدنویسی بایتی.\nاز هر جا که باشی — حتی صفرِ صفر — قدم‌به‌قدم با هم جلو می‌رویم.'
        };
        addMessage('assistant', texts[mode]);
        const row = document.createElement('div');
        row.className = 'chat-suggests';
        row.innerHTML = SUGGESTIONS[mode].map(s => '<button type="button">' + esc(s) + '</button>').join('');
        row.querySelectorAll('button').forEach(b => {
            b.addEventListener('click', () => {
                inputEl.value = b.textContent;
                autoGrow();
                inputEl.focus();
            });
        });
        bodyEl.appendChild(row);
        scrollDown();
    }

    /* ---------- screens ---------- */
    function showLogin() {
        chatScreen.hidden = true;
        loginScreen.hidden = false;
        openAuthView('login');
        window.scrollTo({ top: 0, behavior: 'instant' });
    }
    function showChat() {
        loginScreen.hidden = true;
        chatScreen.hidden = false;
        resetView();
        window.scrollTo({ top: 0, behavior: 'instant' });
    }

    /* ---------- auth views ---------- */
    const viewEls = {
        login: document.getElementById('auth-view-login'),
        signup: document.getElementById('auth-view-signup'),
        verify: document.getElementById('auth-view-verify'),
        forgot: document.getElementById('auth-view-forgot'),
        reset: document.getElementById('auth-view-reset')
    };
    function openAuthView(view) {
        hideAuthErr();
        Object.values(viewEls).forEach(v => { v.hidden = true; });
        viewEls[view].hidden = false;
    }
    document.querySelectorAll('[data-goto]').forEach(btn => {
        btn.addEventListener('click', () => openAuthView(btn.dataset.goto));
    });

    // password visibility toggles (all password fields)
    document.querySelectorAll('.password-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
            const input = btn.closest('.auth-input-wrap').querySelector('input');
            const pressed = btn.getAttribute('aria-pressed') === 'true';
            btn.setAttribute('aria-pressed', String(!pressed));
            input.type = pressed ? 'password' : 'text';
        });
    });

    // login
    document.getElementById('login-form').addEventListener('submit', async e => {
        e.preventDefault();
        hideAuthErr();
        const btn = document.getElementById('btn-login');
        btn.disabled = true;
        const res = await fetch('/auth/login', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: e.target.email.value.trim(), password: e.target.password.value })
        });
        const j = await res.json().catch(() => ({}));
        btn.disabled = false;
        if (!res.ok) return showAuthErr(j.error || 'خطا');
        await refreshMe(true);
        showToast('خوش آمدی!');
    });

    // signup
    document.getElementById('signup-form').addEventListener('submit', async e => {
        e.preventDefault();
        hideAuthErr();
        const email = e.target.email.value.trim();
        const password = e.target.password.value;
        if (password.length < 6) return showAuthErr('رمز عبور باید حداقل ۶ کاراکتر باشد');
        const btn = document.getElementById('btn-signup');
        btn.disabled = true;
        const res = await fetch('/auth/signup', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        const j = await res.json().catch(() => ({}));
        btn.disabled = false;
        if (!res.ok) return showAuthErr(j.error || 'خطا');
        document.getElementById('verify-hint').textContent = 'کد ۶ رقمی به ' + email + ' فرستاده شد.';
        document.getElementById('verify-form').dataset.email = email;
        document.getElementById('verify-form').dataset.password = password;
        openAuthView('verify');
    });

    // verify
    document.getElementById('verify-form').addEventListener('submit', async e => {
        e.preventDefault();
        hideAuthErr();
        const email = e.target.dataset.email;
        const password = e.target.dataset.password;
        const code = e.target.querySelector('#verify-code').value.trim();
        const btn = document.getElementById('btn-verify');
        btn.disabled = true;
        const res = await fetch('/auth/verify', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, code, password })
        });
        const j = await res.json().catch(() => ({}));
        btn.disabled = false;
        if (!res.ok) return showAuthErr(j.error || 'خطا');
        await refreshMe(true);
        showToast('حسابت ساخته شد؛ خوش آمدی!');
    });

    // forgot
    document.getElementById('forgot-form').addEventListener('submit', async e => {
        e.preventDefault();
        hideAuthErr();
        const email = e.target.email.value.trim();
        const btn = document.getElementById('btn-forgot-send');
        btn.disabled = true;
        const res = await fetch('/auth/forgot', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email })
        });
        const j = await res.json().catch(() => ({}));
        btn.disabled = false;
        if (!res.ok) return showAuthErr(j.error || 'خطا');
        document.getElementById('reset-form').dataset.email = email;
        openAuthView('reset');
        showToast('کد بازیابی به ایمیلت فرستاده شد');
    });

    // reset
    document.getElementById('reset-form').addEventListener('submit', async e => {
        e.preventDefault();
        hideAuthErr();
        const email = e.target.dataset.email;
        const code = e.target.querySelector('#reset-code').value.trim();
        const newPassword = e.target.querySelector('#reset-password').value;
        if (newPassword.length < 6) return showAuthErr('رمز عبور باید حداقل ۶ کاراکتر باشد');
        const btn = document.getElementById('btn-reset');
        btn.disabled = true;
        const res = await fetch('/auth/reset', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, code, newPassword })
        });
        const j = await res.json().catch(() => ({}));
        btn.disabled = false;
        if (!res.ok) return showAuthErr(j.error || 'خطا');
        openAuthView('login');
        showToast('رمزت عوض شد؛ با رمز جدید وارد شو');
    });

    // google
    document.getElementById('google-btn').addEventListener('click', () => { location.href = '/auth/google'; });

    // guest entry
    document.getElementById('btn-guest').addEventListener('click', () => {
        me = null;
        showChat();
        showToast('حالت مهمان — سابقهٔ چت ذخیره نمی‌شود');
    });

    /* ---------- chat account (shown above the chat card) ---------- */
    function renderAccount() {
        if (!me) {
            accountNameEl.textContent = 'ورود';
            drawerAuth.textContent = 'ورود / ثبت‌نام';
            drawerAuth.onclick = showLogin;
            return;
        }
        accountNameEl.textContent = me.name || me.email;
        drawerAuth.textContent = 'خروج از حساب';
        drawerAuth.onclick = async () => {
            await fetch('/auth/logout', { method: 'POST' });
            me = null;
            chatId = null;
            renderAccount();
            closeDrawer();
            showLogin();
            showToast('از حسابت خارج شدی.');
        };
    }
    accountBtn.addEventListener('click', () => {
        if (me) openDrawer();
        else showLogin();
    });

    /* ---------- drawer (left chat list) ---------- */
    function openDrawer() {
        drawer.hidden = false;
        drawerBackdrop.hidden = false;
        requestAnimationFrame(() => drawer.classList.add('open'));
        if (me) loadDrawerList();
        else renderDrawerGuest();
    }
    function closeDrawer() {
        drawer.classList.remove('open');
        drawerBackdrop.hidden = true;
        setTimeout(() => { drawer.hidden = true; }, 300);
    }
    menuBtn.addEventListener('click', openDrawer);
    drawerClose.addEventListener('click', closeDrawer);
    drawerBackdrop.addEventListener('click', closeDrawer);
    drawerNew.addEventListener('click', () => { closeDrawer(); resetView(); });

    function renderDrawerGuest() {
        drawerBody.innerHTML = '<div class="drawer-empty">برای دیدن تاریخچهٔ گفتگوهایت وارد حساب شو.<br>«سابقهٔ چت» فقط برای اعضا ذخیره می‌شود.</div>';
    }
    async function loadDrawerList() {
        const res = await fetch('/api/chats');
        const j = await res.json().catch(() => ({}));
        const chats = j.chats || [];
        if (!chats.length) {
            drawerBody.innerHTML = '<div class="drawer-empty">هنوز گفتگویی نداری.<br>اولین پیامت را بنویس تا گفتگوی جدید ساخته شود.</div>';
            return;
        }
        drawerBody.innerHTML = chats.map(c =>
            '<div class="drawer-item' + (c.id === chatId ? ' active' : '') + '" data-id="' + c.id + '" data-mode="' + c.mode + '">' +
            '<button type="button" class="d-open"><span class="d-mode ' + c.mode + '">' + (c.mode === 'learn' ? 'یادگیری' : 'چت') + '</span><span class="d-title">' + esc(c.title || 'گفتگو') + '</span></button>' +
            '<button type="button" class="d-del" aria-label="حذف گفتگو" title="حذف گفتگو"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg></button>' +
            '</div>'
        ).join('');
        drawerBody.querySelectorAll('.d-open').forEach(b => {
            b.addEventListener('click', () => {
                const item = b.closest('.drawer-item');
                loadChat(Number(item.dataset.id), item.dataset.mode);
            });
        });
        drawerBody.querySelectorAll('.d-del').forEach(b => {
            b.addEventListener('click', async () => {
                const item = b.closest('.drawer-item');
                const id = Number(item.dataset.id);
                await fetch('/api/chats/' + id, { method: 'DELETE' });
                if (id === chatId) { chatId = null; resetView(); }
                loadDrawerList();
                showToast('گفتگو حذف شد');
            });
        });
    }

    async function loadChat(id, chatMode) {
        const res = await fetch('/api/chats/' + id);
        const j = await res.json().catch(() => ({}));
        if (!j.chat) return showError('گفتگو پیدا نشد');
        setMode(chatMode === 'learn' ? 'learn' : 'general', false);
        chatId = id;
        bodyEl.innerHTML = '';
        j.chat.messages.forEach(m => addMessage(m.role, m.content));
        const t = j.chat.title || 'گفتگو';
        chatTitle = t;
        chatTitleEl.textContent = t;
        closeDrawer();
    }

    /* ---------- mode tabs ---------- */
    function setMode(m, reset = true) {
        mode = m;
        tabBtns.forEach(b => {
            const active = b.dataset.mode === m;
            b.classList.toggle('active', active);
            b.setAttribute('aria-selected', active);
        });
        chatSubtitleEl.textContent = m === 'learn' ? 'یادگیری کدنویسی' : 'چت عادی';
        if (reset) {
            chatId = null;
            chatTitle = 'گفتگوی جدید';
            chatTitleEl.textContent = chatTitle;
            bodyEl.innerHTML = '';
            hideError();
            greet();
        }
    }
    tabBtns.forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

    // new chat
    function resetView() {
        setMode(mode);
    }
    clearEl.addEventListener('click', resetView);

    /* ---------- burger (mobile nav) ---------- */
    burger.addEventListener('click', () => {
        const open = burger.getAttribute('aria-expanded') === 'true';
        burger.setAttribute('aria-expanded', String(!open));
        mobileMenu.classList.toggle('open', !open);
    });

    // nav dropdown (مسیرها)
    const navDrop = document.querySelector('.nav-drop');
    if (navDrop) {
        const dropBtn = navDrop.querySelector('.nav-drop-btn');
        const setDrop = (open) => {
            navDrop.classList.toggle('open', open);
            dropBtn.setAttribute('aria-expanded', String(open));
        };
        dropBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            setDrop(!navDrop.classList.contains('open'));
        });
        document.addEventListener('click', (e) => {
            if (navDrop.classList.contains('open') && !navDrop.contains(e.target)) setDrop(false);
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && navDrop.classList.contains('open')) setDrop(false);
        });
    }

    /* ---------- chat send (SSE stream) ---------- */
    async function send() {
        const text = inputEl.value.trim();
        if (!text || busy) return;
        hideError();
        setBusy(true);
        inputEl.value = '';
        autoGrow();

        const body = { mode, message: text, chatId, reasoningEffort: caps.supportsThinking ? thinkingSelect.value : null };

        const sug = bodyEl.querySelector('.chat-suggests');
        if (sug) sug.remove();
        addMessage('user', text);
        addTyping();

        let res;
        try {
            res = await fetch('/api/chat?stream=1', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });
        } catch (e) {
            removeTyping();
            showError('اتصال برقرار نشد؛ دوباره تلاش کن.', e.message);
            setBusy(false);
            return;
        }
        if (!res.ok) {
            const j = await res.json().catch(() => ({}));
            removeTyping();
            showError(j.error || 'خطا در ارسال', j.detail || '');
            setBusy(false);
            return;
        }

        removeTyping();
        const bubble = addMessage('assistant', '');
        const caret = document.createElement('span');
        caret.className = 'stream-caret';
        bubble.appendChild(caret);

        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '', full = '';
        try {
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
                    if (data === '[DONE]') break;
                    try {
                        const j = JSON.parse(data);
                        if (j.chatId) chatId = j.chatId;
                        if (j.error) { showError(j.error); break; }
                        if (j.delta) {
                            full += j.delta;
                            bubble.innerHTML = renderText(full);
                            bubble.appendChild(caret);
                            scrollDown();
                        }
                    } catch (e) { /* keep parsing */ }
                }
            }
        } catch (e) {
            showError('ارتباط در حین پاسخ قطع شد؛ دوباره تلاش کن.', e.message);
        }
        if (caret.parentNode) caret.remove();
        if (full) {
            bubble.innerHTML = renderText(full);
            scrollDown();
        }
        setBusy(false);
        inputEl.focus();
        if (chatId && chatTitle === 'گفتگوی جدید') {
            // refresh title from server after first reply (AI generates it)
            setTimeout(() => refreshTitle(), 1800);
        }
    }

    async function refreshTitle() {
        if (!me || !chatId) return;
        const res = await fetch('/api/chats');
        const j = await res.json().catch(() => ({}));
        const c = (j.chats || []).find(x => x.id === chatId);
        if (c && c.title) {
            chatTitle = c.title;
            chatTitleEl.textContent = c.title;
        }
    }

    formEl.addEventListener('submit', e => { e.preventDefault(); send(); });
    inputEl.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    inputEl.addEventListener('input', autoGrow);

    /* ---------- boot ---------- */
    async function refreshMe(goChat) {
        const res = await fetch('/api/me');
        const j = await res.json().catch(() => ({}));
        me = j.user || null;
        renderAccount();
        if (me) showChat();
        else showLogin();
    }

    async function loadCaps() {
        const res = await fetch('/api/config').catch(() => null);
        if (res) {
            const j = await res.json().catch(() => ({}));
            caps = j || caps;
        }
        thinkingWrap.hidden = !caps.supportsThinking;
    }

    // handle ?err= from google callback
    const errParam = new URLSearchParams(location.search).get('err');
    if (errParam) {
        const msgs = {
            'google-cancelled': 'ورود با گوگل لغو شد.',
            'google-token': 'ورود با گوگل ناموفق بود (توکن).',
            'google-info': 'ورود با گوگل ناموفق بود (اطلاعات حساب).',
            'google-no-email': 'حساب گوگل تو ایمیل ندارد.',
            'google-failed': 'ورود با گوگل ناموفق بود.'
        };
        setTimeout(() => showToast(msgs[errParam] || 'ورود با گوگل ناموفق بود.'), 800);
    }

    loadCaps();
    refreshMe(false);
})();
