import { createTransport } from "nodemailer";
import type { WorkspaceRole } from "../auth-store";
import { isHostedMode } from "../deployment-mode";

type Email = { to: string; subject: string; text: string; html: string };

function required(key: string) {
  const value = process.env[key];
  if (!value) throw new Error(`Configure ${key} to send email.`);
  return value;
}

export async function sendEmail(email: Email) {
  const provider = process.env.EMAIL_PROVIDER;
  if (!provider && process.env.NODE_ENV === "production" && isHostedMode())
    throw new Error("Configure EMAIL_PROVIDER to send email in hosted mode.");
  switch (provider || "console") {
    case "console":
      console.info(
        `[email] To: ${email.to}\nSubject: ${email.subject}\n${email.text}`,
      );
      return;
    case "resend": {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${required("RESEND_API_KEY")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...email, from: required("EMAIL_FROM") }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Resend could not deliver email.");
      return;
    }
    case "smtp": {
      const host = required("SMTP_HOST");
      const from = required("EMAIL_FROM");
      const port = Number(process.env.SMTP_PORT || 587);
      if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw new Error("SMTP_PORT must be a valid port.");
      const user = process.env.SMTP_USER;
      const pass = process.env.SMTP_PASS;
      if (Boolean(user) !== Boolean(pass))
        throw new Error(
          "Set both SMTP_USER and SMTP_PASS for SMTP authentication.",
        );
      const transport = createTransport({
        host,
        port,
        secure: port === 465,
        requireTLS: port !== 465,
        auth: user && pass ? { user, pass } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 10_000,
      });
      await transport.sendMail({ ...email, from });
      return;
    }
    default:
      throw new Error("Unknown EMAIL_PROVIDER.");
  }
}

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

export async function sendWorkspaceInviteEmail({
  to,
  workspaceName,
  inviterName,
  role,
  inviteUrl,
}: {
  to: string;
  workspaceName: string;
  inviterName: string;
  role: WorkspaceRole;
  inviteUrl: string;
}) {
  const invitation = `${inviterName} invited you to join ${workspaceName} as ${role}.`;
  await sendEmail({
    to,
    subject: "You’ve been invited to a Rigour workspace",
    text: `${invitation}\n\nAccept your invitation:\n${inviteUrl}\n\nThis link expires in 7 days.`,
    html: `<p>${escapeHtml(invitation)}</p><p><a href="${escapeHtml(inviteUrl)}">Accept your invitation</a></p><p>This link expires in 7 days.</p>`,
  });
}

export async function sendVerificationEmail({
  to,
  name,
  verifyUrl,
}: {
  to: string;
  name: string;
  verifyUrl: string;
}) {
  await sendEmail({
    to,
    subject: "Verify your Rigour email address",
    text: `Hi ${name},\n\nVerify your email address to sign in to Rigour:\n${verifyUrl}\n\nThis link expires in 24 hours.`,
    html: `<p>Hi ${escapeHtml(name)},</p><p><a href="${escapeHtml(verifyUrl)}">Verify your email address</a> to sign in to Rigour.</p><p>This link expires in 24 hours.</p>`,
  });
}

export async function sendPasswordResetEmail({
  to,
  name,
  resetUrl,
}: {
  to: string;
  name: string;
  resetUrl: string;
}) {
  await sendEmail({
    to,
    subject: "Reset your Rigour password",
    text: `Hi ${name},\n\nReset your Rigour password:\n${resetUrl}\n\nThis link expires in 1 hour. If you didn’t request a reset, you can ignore this email.`,
    html: `<p>Hi ${escapeHtml(name)},</p><p><a href="${escapeHtml(resetUrl)}">Reset your Rigour password</a>.</p><p>This link expires in 1 hour. If you didn’t request a reset, you can ignore this email.</p>`,
  });
}
