import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  sendEmail,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "./index";

const { createTransport, sendMail } = vi.hoisted(() => {
  const sendMail = vi.fn();
  return { sendMail, createTransport: vi.fn(() => ({ sendMail })) };
});
vi.mock("nodemailer", () => ({ createTransport }));

const email = {
  to: "test@example.com",
  subject: "Example",
  text: "Plain",
  html: "<p>Plain</p>",
};
const from = "rigour@example.com";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("EMAIL_PROVIDER", "");
  vi.stubEnv("EMAIL_FROM", from);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("transactional email", () => {
  it("sends a reset link with an hour expiry and escapes it in HTML", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    vi.stubEnv("SMTP_HOST", "smtp.example.com");
    const resetUrl =
      "https://rigour.example/reset-password?token=example&source=email";
    await sendPasswordResetEmail({ to: email.to, name: "<Alex>", resetUrl });
    expect(sendMail).toHaveBeenCalledExactlyOnceWith({
      to: email.to,
      from,
      subject: "Reset your Rigour password",
      text: expect.stringContaining(resetUrl),
      html: expect.stringContaining(`${resetUrl.replace("&", "&amp;")}`),
    });
    const [message] = sendMail.mock.calls[0];
    expect(message.html).toContain("&lt;Alex&gt;");
    expect(message.text).toContain("expires in 1 hour");
    expect(message.html).toContain("expires in 1 hour");
  });

  it("prints verification links to the console by default", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const verifyUrl = "https://rigour.example/verify-email?token=example";
    await sendVerificationEmail({ to: email.to, name: "Test", verifyUrl });
    expect(log).toHaveBeenCalledWith(expect.stringContaining(verifyUrl));
    expect(log).toHaveBeenCalledWith(expect.stringContaining(email.to));
  });

  it("posts both message formats to Resend and rejects provider failures", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 200 }))
      .mockResolvedValueOnce(new Response("", { status: 429 }));
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "test-resend-key");
    await sendEmail(email);
    expect(fetch).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        headers: {
          Authorization: "Bearer test-resend-key",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...email, from }),
      }),
    );
    await expect(sendEmail(email)).rejects.toThrow(
      "Resend could not deliver email.",
    );
  });

  it("requires an explicit provider in hosted production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RIGOUR_DEPLOYMENT_MODE", "hosted");
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    await expect(sendEmail(email)).rejects.toThrow("Configure EMAIL_PROVIDER");
    expect(log).not.toHaveBeenCalled();
    vi.stubEnv("EMAIL_PROVIDER", "console");
    await sendEmail(email);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("escapes user-provided content in verification HTML", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response());
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "test-resend-key");
    await sendVerificationEmail({
      to: email.to,
      name: "<Alex>",
      verifyUrl: "https://example.test/?a=1&b=2",
    });
    const payload = JSON.parse(fetch.mock.calls[0][1].body);
    expect(payload.html).toContain("&lt;Alex&gt;");
    expect(payload.html).toContain("?a=1&amp;b=2");
    expect(payload.text).toContain("<Alex>");
  });

  it("uses authenticated SMTP and rejects an invalid port", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    vi.stubEnv("SMTP_HOST", "smtp.example.com");
    vi.stubEnv("SMTP_PORT", "465");
    vi.stubEnv("SMTP_USER", "test-user");
    vi.stubEnv("SMTP_PASS", "test-pass");
    await sendEmail(email);
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.example.com",
        port: 465,
        secure: true,
        auth: { user: "test-user", pass: "test-pass" },
      }),
    );
    expect(sendMail).toHaveBeenCalledExactlyOnceWith({ ...email, from });
    vi.stubEnv("SMTP_PORT", "bad");
    await expect(sendEmail(email)).rejects.toThrow(
      "SMTP_PORT must be a valid port.",
    );
  });

  it("requires STARTTLS on non-implicit TLS SMTP even without authentication", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "smtp");
    vi.stubEnv("SMTP_HOST", "smtp.example.com");
    vi.stubEnv("SMTP_PORT", "587");
    vi.stubEnv("SMTP_USER", "");
    vi.stubEnv("SMTP_PASS", "");
    await sendEmail(email);
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        port: 587,
        secure: false,
        requireTLS: true,
        auth: undefined,
      }),
    );
  });

  it("rejects missing provider configuration and unknown providers", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "");
    await expect(sendEmail(email)).rejects.toThrow("Configure RESEND_API_KEY");
    vi.stubEnv("EMAIL_PROVIDER", "unknown");
    await expect(sendEmail(email)).rejects.toThrow("Unknown EMAIL_PROVIDER.");
  });
});
