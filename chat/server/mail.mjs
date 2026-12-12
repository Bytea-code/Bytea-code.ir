
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';

dotenv.config();

const MODE = process.env.MAIL_MODE || 'smtp';

const transporter = MODE === 'smtp'
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: Number(process.env.SMTP_PORT || 587) === 465,
        auth: {
            user: process.env.SMTP_USER || '',
            pass: process.env.SMTP_PASS || ''
        }
    })
    : null;

const FROM =
    process.env.SMTP_FROM ||
    `Bytea <${process.env.SMTP_USER || ''}>`;

export async function sendCode(email, code, purpose) {

    const isVerify = purpose === 'verify';

    const subject = isVerify
        ? 'کد تأیید ایمیل — بایتی‌چت'
        : 'کد بازیابی رمز عبور — بایتی‌چت';

    const title = isVerify
        ? 'تأیید ایمیل در بایتی‌چت'
        : 'بازیابی رمز عبور';

    const description = isVerify
        ? 'برای تأیید آدرس ایمیل و فعال‌سازی حساب کاربری‌ات در بایتی‌چت، از کد زیر استفاده کن:'
        : 'برای بازیابی رمز عبور حساب کاربری‌ات در بایتی‌چت، کد زیر را وارد کن:';

    const purposeLabel = isVerify
        ? 'کد تأیید ایمیل'
        : 'کد بازیابی رمز';

    const body = isVerify
        ? `سلام!\n\nبرای تأیید ایمیل خود در بایتی‌چت، کد زیر را وارد کنید:\n\n${code}\n\nاین کد تا ۱۰ دقیقه معتبر است. اگر خودت درخواست نداده‌ای، این ایمیل را نادیده بگیر.\n\n— بایتی`
        : `سلام!\n\nبرای بازیابی رمز عبور حساب خود در بایتی‌چت، کد زیر را وارد کنید:\n\n${code}\n\nاین کد تا ۱۰ دقیقه معتبر است. اگر خودت درخواست نداده‌ای، این ایمیل را نادیده بگیر.\n\n— بایتی`;

    const html = `
<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
@import url('https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;700&family=JetBrains+Mono:wght@700&display=swap');
</style>
</head>

<body style="margin:0;padding:0;background-color:#F6EFE4;">

<div dir="rtl" lang="fa" style="margin:0;padding:0;background-color:#F6EFE4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F6EFE4;">
<tr>
<td align="center" style="padding:32px 16px;">

<table role="presentation" width="480" cellpadding="0" cellspacing="0" border="0"
style="width:480px;max-width:100%;background-color:#FBF7F0;border:1px solid #E3D9C9;border-radius:14px;">

<!-- برند -->
<tr>
<td align="center" style="padding:28px 32px 8px;">
<span dir="ltr" style="font-family:'Vazirmatn',sans-serif;font-size:26px;font-weight:bold;color:#181310;letter-spacing:1px;">
bytea
</span>
<br>
<span style="font-family:'Vazirmatn',sans-serif;font-size:11px;color:#7B6F63;">
انجمن کدنویسی
</span>
</td>
</tr>

<!-- عنوان -->
<tr>
<td align="center" style="padding:16px 32px 0;">
<h1 style="margin:0;font-family:'Vazirmatn',sans-serif;font-size:19px;font-weight:bold;color:#181310;">
${title}
</h1>
</td>
</tr>

<!-- متن -->
<tr>
<td style="padding:14px 36px 0;">
<p style="margin:0;font-family:'Vazirmatn',sans-serif;font-size:14px;line-height:1.9;color:#3D342C;">
سلام؛
<br>
${description}
</p>
</td>
</tr>

<!-- کد -->
<tr>
<td align="center" style="padding:22px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"
style="background-color:#F4E7D2;border:1px solid #E0CBA8;border-radius:10px;">
<tr>
<td align="center" style="padding:10px 28px 4px;">
<span style="font-family:'Vazirmatn',sans-serif;font-size:11px;color:#8E581D;">
${purposeLabel} — ۶ رقمی
</span>
</td>
</tr>
<tr>
<td align="center" style="padding:2px 28px 14px;">
<span dir="ltr" style="font-family:'JetBrains Mono','Courier New',monospace;font-size:32px;font-weight:bold;letter-spacing:8px;color:#C87B2C;">
${code}
</span>
</td>
</tr>
</table>
</td>
</tr>

<!-- راهنما -->
<tr>
<td style="padding:0 36px;">
<p style="margin:0;font-family:'Vazirmatn',sans-serif;font-size:12px;line-height:1.9;color:#7B6F63;">
این کد تا ۱۰ دقیقه معتبر است و فقط یک‌بار استفاده می‌شود.
اگر خودت درخواست نداده‌ای، این ایمیل را نادیده بگیر.
</p>
</td>
</tr>

<!-- فوتر -->
<tr>
<td style="padding:24px 32px 26px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td style="border-top:1px solid #E3D9C9;padding-top:16px;" align="center">
<span style="font-family:'Vazirmatn',sans-serif;font-size:11px;color:#7B6F63;">
با هم می‌نویسیم، ریفکتور می‌کنیم و یاد می‌گیریم.
<br>
<span dir="ltr" style="color:#5C7A4A;">refactor the feature</span>
</span>
</td>
</tr>
</table>
</td>
</tr>

</table>
</td>
</tr>
</table>
</div>
</body>
</html>`;

    if (MODE === 'log') {
        console.log(`[mail:log] to=${email} purpose=${purpose} code=${code}`);
        return;
    }

    await transporter.sendMail({
        from: FROM,
        to: email,
        subject,
        text: body,
        html
    });
}
