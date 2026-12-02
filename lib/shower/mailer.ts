import "server-only";

import { createTransport } from "nodemailer";

/**
 * SMTP transport for the shower. Credentials are read from the environment on
 * the server only and are never logged or returned to a client.
 */

export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string | null;
  pass: string | null;
  from: string;
};

export function getSmtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim();
  const from = process.env.SHOWER_MAIL_FROM?.trim();

  if (!host || !from) {
    return null;
  }

  const port = Number(process.env.SMTP_PORT ?? 465) || 465;
  const secureEnv = process.env.SMTP_SECURE?.trim().toLowerCase();

  return {
    host,
    port,
    // 465 is implicit TLS; anything else upgrades with STARTTLS when offered.
    secure: secureEnv ? secureEnv === "true" : port === 465,
    user: process.env.SMTP_USER?.trim() || null,
    pass: process.env.SMTP_PASS || null,
    from,
  };
}

export function smtpConfigured(): boolean {
  return getSmtpConfig() !== null;
}

/**
 * A configuration problem worth showing before anything is sent, or null.
 * MXroute and most providers refuse to relay for a session that has not
 * logged in.
 */
export function smtpConfigWarning(): string | null {
  const config = getSmtpConfig();

  if (!config) {
    return "SMTP not configured. Sending disabled. Required: SMTP_HOST, SHOWER_MAIL_FROM";
  }

  if (!config.user || !config.pass) {
    return `SMTP login incomplete. Missing: ${[
      config.user ? null : "SMTP_USER",
      config.pass ? null : "SMTP_PASS",
    ]
      .filter(Boolean)
      .join(", ")}`;
  }

  return null;
}

/** The sending mailbox, or null when SMTP is not configured. */
export function mailFromAddress(): string | null {
  return getSmtpConfig()?.from ?? null;
}

export type OutgoingMail = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  fromName?: string;
  replyTo?: string[];
  headers?: Record<string, string>;
};

export type MailResult = {
  messageId: string | null;
  response: string | null;
};

export class MailError extends Error {
  /** The server refused this recipient outright: treat the address as bad. */
  readonly recipientRejected: boolean;

  constructor(message: string, recipientRejected: boolean) {
    super(message);
    this.name = "MailError";
    this.recipientRejected = recipientRejected;
  }
}

export type MailSender = (mail: OutgoingMail) => Promise<MailResult>;

type SmtpFailure = {
  message?: string;
  code?: string;
  command?: string;
  responseCode?: number;
  response?: string;
};

/**
 * Server-wide refusals that arrive at the RCPT stage: the server is rejecting
 * this sender or session, not this address. Treating these as a bad address
 * would flag every guest as bounced over one misconfiguration.
 */
const NOT_ABOUT_THE_ADDRESS =
  /relay|authenticat|auth required|not permitted|access denied|not allowed|policy|blocked|blacklist|spam|rate limit|too many|quota|\b5\.7\.\d+\b|\b5\.[23]\.\d+\b/i;

const NEEDS_LOGIN = /relay|authenticat|auth required/i;

export function toMailError(
  error: unknown,
  options: { hasCredentials?: boolean } = {},
): MailError {
  const failure = (error ?? {}) as SmtpFailure;
  const permanent =
    typeof failure.responseCode === "number" &&
    failure.responseCode >= 500 &&
    failure.responseCode < 600;
  const aboutRecipient =
    failure.command === "RCPT TO" || failure.code === "EENVELOPE";
  let message =
    failure.response?.trim() ||
    failure.message?.trim() ||
    "Mail server error";

  const serverWide = NOT_ABOUT_THE_ADDRESS.test(message);

  // The usual cause of a relay refusal is a session that never logged in.
  if (NEEDS_LOGIN.test(message) && options.hasCredentials === false) {
    message = `${message}. SMTP_USER and SMTP_PASS are not both set.`;
  }

  return new MailError(
    message.slice(0, 500),
    permanent && aboutRecipient && !serverWide,
  );
}

let cached: { key: string; transport: ReturnType<typeof createTransport> } | null =
  null;

function transportFor(config: SmtpConfig) {
  const key = `${config.host}:${config.port}:${config.secure}:${config.user}`;

  if (!cached || cached.key !== key) {
    cached = {
      key,
      transport: createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        auth:
          config.user && config.pass
            ? { user: config.user, pass: config.pass }
            : undefined,
        // Never send a password over a connection that did not upgrade to TLS.
        requireTLS: Boolean(config.user && config.pass) && !config.secure,
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
      }),
    };
  }

  return cached.transport;
}

export const sendMail: MailSender = async (mail) => {
  const config = getSmtpConfig();

  if (!config) {
    throw new MailError("SMTP is not configured.", false);
  }

  try {
    const info = await transportFor(config).sendMail({
      from: mail.fromName
        ? { name: mail.fromName, address: config.from }
        : config.from,
      to: mail.to,
      replyTo: mail.replyTo && mail.replyTo.length > 0 ? mail.replyTo : undefined,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: mail.headers,
    });

    return {
      messageId: info.messageId ?? null,
      response: info.response ?? null,
    };
  } catch (error) {
    throw toMailError(error, {
      hasCredentials: Boolean(config.user && config.pass),
    });
  }
};
