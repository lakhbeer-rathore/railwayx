const { randomUUID } = require("node:crypto");
const os = require("node:os");
const path = require("node:path");
const { mkdir, writeFile } = require("node:fs/promises");
const { logger, safeErrorCode } = require("../observability/logger");

let transport;
let testSender;
const mode = process.env.MAIL_TRANSPORT || "smtp";

function buildTransport() {
  const nodemailer = require("nodemailer");
  if (mode === "local" && process.env.NODE_ENV !== "production") {
    return nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" });
  }
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, MAIL_FROM_NAME } = process.env;
  const port = Number(SMTP_PORT || 587);
  const secure = SMTP_SECURE == null ? port === 465 : SMTP_SECURE === "true";
  if (mode !== "smtp" || !SMTP_HOST || !MAIL_FROM || !Number.isInteger(port) || port < 1 || port > 65535 ||
      (SMTP_SECURE != null && !["true", "false"].includes(SMTP_SECURE)) || Boolean(SMTP_USER) !== Boolean(SMTP_PASS)) {
    throw Object.assign(new Error("Mail transport is not configured"), { code: "MAIL_NOT_CONFIGURED" });
  }
  return nodemailer.createTransport({
    host: SMTP_HOST, port, secure, requireTLS: !secure,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    dnsTimeout: 5000, connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
    disableFileAccess: true, disableUrlAccess: true,
  }, { from: { address: MAIL_FROM, name: MAIL_FROM_NAME || "RailwayX" } });
}

async function sendMail(message) {
  if (testSender) return testSender(message);
  const mail = transport ??= buildTransport();
  if (mode !== "local") return mail.sendMail(message);
  const mailbox = process.env.MAIL_LOCAL_DIRECTORY || path.join(os.tmpdir(), "railwayx-local-mail");
  await mkdir(mailbox, { recursive: true, mode: 0o700 });
  const envelope = await mail.sendMail({ from: "RailwayX <demo@example.invalid>", ...message });
  await writeFile(path.join(mailbox, randomUUID() + ".eml"), envelope.message, { flag: "wx", mode: 0o600 });
}

async function notify(message) {
  try {
    await sendMail(message);
  } catch (error) {
    logger.warn({ event: "mail.delivery_failed", causeCode: safeErrorCode(error) }, "Mail delivery failed");
  }
}

function setTestSender(sender) {
  if (process.env.NODE_ENV !== "test") throw new Error("Mock mail is available in tests only");
  testSender = sender;
}

module.exports = { sendMail, notify, setTestSender };
