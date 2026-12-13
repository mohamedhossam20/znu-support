import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { serverEnv } from "@/lib/env";

let transporter: Transporter | null = null;

function getTransporter() {
  if (!transporter) {
    const smtp = serverEnv.smtp;
    transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined,
    });
  }
  return transporter;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

type Mail = { to: string; subject: string; heading: string; body: string; action: string; url: string; note: string };

function render({ heading, body, action, url, note }: Mail): string {
  return `<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#F6F7F5;font-family:Tahoma,Arial,sans-serif;color:#121513">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:16px;border:1px solid #DCE0DC" cellpadding="0" cellspacing="0">
<tr><td style="padding:24px 24px 0;font-size:13px;color:#2F7D32;font-weight:bold">ZNU Technical Support</td></tr>
<tr><td style="padding:12px 24px 0;font-size:20px;font-weight:bold">${escapeHtml(heading)}</td></tr>
<tr><td style="padding:12px 24px 0;font-size:15px;line-height:1.8">${escapeHtml(body)}</td></tr>
<tr><td style="padding:24px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#2F7D32;color:#fff;text-decoration:none;padding:12px 24px;border-radius:10px;font-weight:bold">${escapeHtml(action)}</a></td></tr>
<tr><td style="padding:0 24px 24px;font-size:13px;color:#4A524C;line-height:1.7">${escapeHtml(note)}</td></tr>
</table></td></tr></table></body></html>`;
}

async function send(mail: Mail) {
  await getTransporter().sendMail({
    from: serverEnv.smtp.from,
    to: mail.to,
    subject: mail.subject,
    html: render(mail),
    text: `${mail.heading}\n\n${mail.body}\n\n${mail.action}: ${mail.url}\n\n${mail.note}`,
  });
}

/** Accounts created by an Excel import (IMP-05): the link verifies the mailbox and sets a password. */
export function sendWelcomeEmail(to: string, url: string) {
  return send({
    to,
    url,
    subject: "حسابك في نظام الدعم الفني — ZNU Technical Support",
    heading: "تم إنشاء حسابك",
    body: "تم إنشاء حساب لك في نظام الدعم الفني بالجامعة. افتح الرابط لتأكيد بريدك الإلكتروني واختيار كلمة المرور الخاصة بك.",
    action: "تأكيد البريد واختيار كلمة المرور",
    note: "الرابط صالح لمدة 24 ساعة ويُستخدم مرة واحدة. بعد انتهائه استخدم «نسيت كلمة المرور» من صفحة الدخول.",
  });
}

export function sendVerificationEmail(to: string, url: string) {
  return send({
    to,
    url,
    subject: "تأكيد البريد الإلكتروني — ZNU Technical Support",
    heading: "تأكيد البريد الإلكتروني",
    body: "تم إنشاء حساب لك في نظام الدعم الفني. أكّد بريدك الإلكتروني لتتمكن من تسجيل الدخول.",
    action: "تأكيد البريد",
    note: "الرابط صالح لمدة 24 ساعة ويُستخدم مرة واحدة. لو لم تكن تتوقع هذه الرسالة تجاهلها.",
  });
}

export function sendResetEmail(to: string, url: string) {
  return send({
    to,
    url,
    subject: "استعادة كلمة المرور — ZNU Technical Support",
    heading: "استعادة كلمة المرور",
    body: "وصلنا طلب لتعيين كلمة مرور جديدة لحسابك.",
    action: "تعيين كلمة مرور جديدة",
    note: "الرابط صالح لمدة 15 دقيقة ويُستخدم مرة واحدة. لو لم تطلب ذلك تجاهل الرسالة، وكلمة مرورك الحالية لن تتغير.",
  });
}

export function sendEmailChangeEmail(to: string, url: string) {
  return send({
    to,
    url,
    subject: "تأكيد البريد الجديد — ZNU Technical Support",
    heading: "تأكيد البريد الإلكتروني الجديد",
    body: "طلبت تغيير بريد حسابك إلى هذا العنوان. بريدك القديم سيظل فعالًا حتى تؤكد.",
    action: "تأكيد البريد الجديد",
    note: "الرابط صالح لمدة 24 ساعة ويُستخدم مرة واحدة.",
  });
}
