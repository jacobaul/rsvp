"use client";

import { useActionState, useState } from "react";

import {
  Card,
  buttonClass,
  dangerButtonClass,
  inputClass,
  labelClass,
  secondaryButtonClass,
} from "@/app/admin/components/ui";

import { sendTestMessage, startSend } from "../../actions/send";
import {
  initialSendFormState,
  type SendFormState,
} from "../../actions/send-state";
import {
  MessagePreview,
  type PreviewRecipient,
} from "../../components/MessagePreview";

const sectionHeading = "mb-4 text-sm uppercase tracking-[0.25em] text-muted";

export function SendComposer({
  kind,
  kindLabel,
  recipients,
  blockers,
  notices,
  includeDeclined,
  sendingInProgress,
}: {
  kind: "invite" | "reminder" | "update" | "cancellation";
  kindLabel: string;
  recipients: PreviewRecipient[];
  /** Everything except the note requirement, which is checked as it is typed. */
  blockers: string[];
  /** Shown above the send button. These do not stop a send. */
  notices: string[];
  includeDeclined: boolean;
  sendingInProgress: boolean;
}) {
  const [note, setNote] = useState("");
  const [confirmWord, setConfirmWord] = useState("");
  const [previewAs, setPreviewAs] = useState<number | null>(
    recipients[0]?.id ?? null,
  );

  const [testState, testAction, testing] = useActionState<SendFormState, FormData>(
    sendTestMessage,
    initialSendFormState,
  );
  const [sendState, sendAction, sending] = useActionState<SendFormState, FormData>(
    startSend,
    initialSendFormState,
  );

  const hasNote = kind === "update" || kind === "cancellation";
  const allBlockers = [...blockers];

  if (kind === "update" && !note.trim()) {
    allBlockers.push("What-changed note is required");
  }

  if (sendingInProgress) {
    allBlockers.push("A send is already in progress");
  }

  const needsWord = kind === "cancellation";
  const ready = allBlockers.length === 0 && (!needsWord || confirmWord === "CANCEL");
  const count = recipients.length;

  return (
    <div className="flex flex-col gap-6">
      {hasNote ? (
        <Card>
          <h2 className={sectionHeading}>
            {kind === "update" ? "What changed" : "Cancellation message"}
          </h2>
          <label htmlFor="note" className="sr-only">
            {kind === "update" ? "What changed" : "Cancellation message"}
          </label>
          <textarea
            id="note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={2000}
            rows={4}
            className={inputClass}
          />
          <p className="mt-1 text-xs text-muted">
            {kind === "update"
              ? "Required"
              : "Optional"}
          </p>
        </Card>
      ) : null}

      <Card>
        <h2 className={sectionHeading}>{`Preview: ${kindLabel}`}</h2>
        <MessagePreview
          kind={kind}
          note={note}
          recipients={recipients}
          previewAs={previewAs}
          onPreviewAsChange={setPreviewAs}
        />
      </Card>

      <Card>
        <h2 className={sectionHeading}>Test</h2>
        <form action={testAction} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="note" value={note} />
          <input type="hidden" name="inviteeId" value={previewAs ?? ""} />
          <div className="min-w-[16rem] flex-1">
            <label htmlFor="testTo" className={labelClass}>
              Send test to
            </label>
            <input
              id="testTo"
              name="to"
              type="email"
              required
              className={`${inputClass} mt-1`}
            />
          </div>
          <button type="submit" disabled={testing} className={secondaryButtonClass}>
            {testing ? "Sending…" : "Send test"}
          </button>
        </form>
        <p className="mt-2 text-xs text-muted">
          Subject prefixed with [Test]
        </p>
        {testState.message ? (
          <p
            role={testState.status === "error" ? "alert" : "status"}
            className={
              testState.status === "error"
                ? "mt-3 text-sm text-red-700"
                : "mt-3 border border-accent/40 bg-accent/10 px-4 py-3 text-sm text-accent-strong"
            }
          >
            {testState.message}
          </p>
        ) : null}
      </Card>

      <Card>
        <h2 className={sectionHeading}>Send</h2>

        {allBlockers.length > 0 ? (
          <div role="status" className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-semibold">Not ready to send</p>
            <ul className="mt-2 list-disc pl-5">
              {allBlockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          </div>
        ) : (
          <form action={sendAction} className="flex flex-col gap-4">
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="note" value={note} />
            <input
              type="hidden"
              name="includeDeclined"
              value={includeDeclined ? "1" : "0"}
            />

            {needsWord ? (
              <div className="max-w-xs">
                <label htmlFor="confirm" className={labelClass}>
                  Type CANCEL to confirm
                </label>
                <input
                  id="confirm"
                  name="confirm"
                  value={confirmWord}
                  onChange={(event) => setConfirmWord(event.target.value)}
                  autoComplete="off"
                  className={`${inputClass} mt-1`}
                />
              </div>
            ) : null}

            {notices.length > 0 ? (
              <ul className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {notices.map((notice) => (
                  <li key={notice}>{notice}</li>
                ))}
              </ul>
            ) : null}

            <p className="text-sm text-muted">
              {`Rate: 1 message per 5 s. Estimated time: ${
                count * 5 < 60 ? `${count * 5} s` : `${Math.ceil((count * 5) / 60)} min`
              }.`}
            </p>

            <div>
              <button
                type="submit"
                disabled={!ready || sending}
                className={needsWord ? dangerButtonClass : buttonClass}
              >
                {sending
                  ? "Queueing…"
                  : `Send to ${count} recipient${count === 1 ? "" : "s"}`}
              </button>
            </div>
          </form>
        )}

        {sendState.message ? (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {sendState.message}
          </p>
        ) : null}
      </Card>
    </div>
  );
}
