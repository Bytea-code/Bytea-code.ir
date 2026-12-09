/* ============================================================
   mail.mjs — email sending via Brevo SMTP (verify/reset codes)
   MAIL_MODE=log  -> dev: print the code to the server console
   MAIL_MODE=smtp -> production: send via Brevo SMTP
   ============================================================ */
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';

dotenv.config();

const MODE = process.env.MAIL_MODE || 'smtp';

const transporter = MODE === 'smtp'
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST || 'smtp-relay.brevo.com',
        port: Number(process.env.SMTP_PORT || 587),
        secure: false,
        auth: {
            user: process.env.SMTP_USER || '',
            pass: process.env.SMTP_PASS || ''
        }
    })
    : null;

const FROM = process.env.SMTP_FROM || 'bytea-chat <' + (process.env.SMTP_USER || '') + '>';

export async function sendCode(email, code, purpose) {
    const subject = purpose === 'verify'
        ? 'کد تأیید ایمیل — بایتی‌چت'
        : 'کد بازیابی رمز — بایتی‌چت';
    const body = purpose === 'verify'
        ? `سلام!\n\nکد تأیید ایمیل تو در بایتی‌چت:\n\n${code}\n\nاین کد تا ۱۰ دقیقه معتبر است. اگر تو درخواست ندادی، این ایمیل را نادیده بگیر.\n\n— بایتی`
        : `سلام!\n\nکد بازیابی رمز تو در بایتی‌چت:\n\n${code}\n\nاین کد تا ۱۰ دقیقه معتبر است. اگر تو درخواست ندادی، این ایمیل را نادیده بگیر.\n\n— بایتی`;

    if (MODE === 'log') {
        console.log(`[mail:log] to=${email} purpose=${purpose} code=${code}`);
        return;
    }
    await transporter.sendMail({
        from: FROM,
        to: email,
        subject,
        text: body
    });
}
