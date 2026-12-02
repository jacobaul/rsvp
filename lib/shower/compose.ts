import type {
  ShowerBlastKind,
  ShowerEvent,
  ShowerInviteeStatus,
} from "@/lib/db/schema";

import {
  renderShowerEmail,
  type RenderedEmail,
  type TemplateCard,
} from "./email-template";
import type { OutgoingMail } from "./mailer";

/**
 * Builds one complete message: body, subject and headers. The preview, test
 * sends and the queue worker all come through here.
 */

export type ComposeContext = {
  event: ShowerEvent;
  card: TemplateCard | null;
  baseUrl: string;
  /** The sending mailbox, when SMTP is configured. */
  fromAddress: string | null;
};

export type ComposeTarget = {
  name: string;
  token: string;
  status: ShowerInviteeStatus;
};

export function replyToList(event: Pick<ShowerEvent, "replyTo">): string[] {
  return (event.replyTo ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function fromLine(
  event: Pick<ShowerEvent, "fromName">,
  fromAddress: string | null,
): string {
  const address = fromAddress ?? "(SMTP is not configured)";
  const name = event.fromName.trim();

  return name ? `${name} <${address}>` : address;
}

export type ComposedMessage = {
  rendered: RenderedEmail;
  from: string;
  replyTo: string[];
  mail: OutgoingMail;
};

export function composeMessage(
  context: ComposeContext,
  input: {
    kind: ShowerBlastKind;
    invitee: ComposeTarget;
    to: string;
    note: string | null;
    openToken: string | null;
    test?: boolean;
  },
): ComposedMessage {
  const rendered = renderShowerEmail({
    kind: input.kind,
    event: context.event,
    invitee: input.invitee,
    baseUrl: context.baseUrl,
    card: context.card,
    note: input.note,
    openToken: input.openToken,
    test: input.test,
  });

  const replyTo = replyToList(context.event);
  return {
    rendered,
    from: fromLine(context.event, context.fromAddress),
    replyTo,
    mail: {
      to: input.to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      fromName: context.event.fromName.trim() || undefined,
      replyTo,
    },
  };
}
