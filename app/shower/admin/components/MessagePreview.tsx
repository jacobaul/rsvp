"use client";

import { useEffect, useRef, useState } from "react";

import { inputClass, labelClass } from "@/app/admin/components/ui";

import { previewMessage } from "../actions/send";
import type { PreviewResult } from "../actions/send-state";

export type PreviewRecipient = { id: number; name: string; email: string };

type Loaded = Extract<PreviewResult, { ok: true }>;

const toggleClass = (active: boolean) =>
  active
    ? "border border-accent bg-accent px-3 py-1 text-xs uppercase tracking-[0.15em] text-white"
    : "border border-accent/30 px-3 py-1 text-xs uppercase tracking-[0.15em] text-muted transition hover:border-accent hover:text-foreground";

/**
 * Shows the message for one kind, rendered on the server by the same code the
 * send uses. The body sits in a sandboxed frame so nothing in it can run
 * script or touch the admin page.
 */
export function MessagePreview({
  kind,
  note,
  recipients,
  previewAs,
  onPreviewAsChange,
}: {
  kind: string;
  note: string;
  recipients: PreviewRecipient[];
  previewAs: number | null;
  onPreviewAsChange: (id: number | null) => void;
}) {
  const [width, setWidth] = useState<"desktop" | "mobile">("desktop");
  const [format, setFormat] = useState<"html" | "text">("html");
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  useEffect(() => {
    const request = ++latest.current;

    // Typing in the note field re-renders the preview after a short pause.
    const timer = setTimeout(() => {
      setLoading(true);

      previewMessage({ kind, inviteeId: previewAs, note })
        .then((result) => {
          if (request !== latest.current) {
            return;
          }

          if (result.ok) {
            setData(result);
            setError(null);
          } else {
            setError(result.message);
          }
        })
        .catch(() => {
          if (request === latest.current) {
            setError("Preview could not be loaded.");
          }
        })
        .finally(() => {
          if (request === latest.current) {
            setLoading(false);
          }
        });
    }, 300);

    return () => clearTimeout(timer);
  }, [kind, note, previewAs]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="min-w-[14rem] flex-1">
          <label htmlFor="previewAs" className={labelClass}>
            Preview as
          </label>
          <select
            id="previewAs"
            value={previewAs ?? ""}
            onChange={(event) =>
              onPreviewAsChange(
                event.target.value === "" ? null : Number(event.target.value),
              )
            }
            disabled={recipients.length === 0}
            className={`${inputClass} mt-1`}
          >
            {recipients.length === 0 ? (
              <option value="">No recipients (placeholder guest)</option>
            ) : null}
            {recipients.map((recipient) => (
              <option key={recipient.id} value={recipient.id}>
                {recipient.name}
                {recipient.email ? ` (${recipient.email})` : ""}
              </option>
            ))}
          </select>
        </div>

        <div className="flex gap-2" role="group" aria-label="Preview width">
          <button
            type="button"
            className={toggleClass(width === "desktop")}
            aria-pressed={width === "desktop"}
            onClick={() => setWidth("desktop")}
          >
            Desktop
          </button>
          <button
            type="button"
            className={toggleClass(width === "mobile")}
            aria-pressed={width === "mobile"}
            onClick={() => setWidth("mobile")}
          >
            Mobile
          </button>
        </div>

        <div className="flex gap-2" role="group" aria-label="Preview format">
          <button
            type="button"
            className={toggleClass(format === "html")}
            aria-pressed={format === "html"}
            onClick={() => setFormat("html")}
          >
            HTML
          </button>
          <button
            type="button"
            className={toggleClass(format === "text")}
            aria-pressed={format === "text"}
            onClick={() => setFormat("text")}
          >
            Plain text
          </button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}

      {data ? (
        <>
          <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-1 border border-accent/25 bg-background px-4 py-3 text-sm">
            <dt className="text-xs uppercase tracking-[0.15em] text-muted">From</dt>
            <dd className="break-words text-foreground">{data.from}</dd>
            <dt className="text-xs uppercase tracking-[0.15em] text-muted">
              Reply-to
            </dt>
            <dd className="break-words text-foreground">
              {data.replyTo || "Sending mailbox"}
            </dd>
            <dt className="text-xs uppercase tracking-[0.15em] text-muted">
              Subject
            </dt>
            <dd className="break-words font-semibold text-foreground">
              {data.subject || "—"}
            </dd>
            <dt className="text-xs uppercase tracking-[0.15em] text-muted">
              Preheader
            </dt>
            <dd className="break-words text-muted">{data.preheader || "—"}</dd>
          </dl>

          <div
            className={`border border-accent/25 bg-[#f4f2ee] transition-opacity ${
              loading ? "opacity-60" : ""
            }`}
          >
            {format === "html" ? (
              <iframe
                title="Message preview"
                // No allow-scripts and no allow-same-origin: the frame can
                // neither run code nor read anything from this page.
                sandbox="allow-popups allow-popups-to-escape-sandbox"
                srcDoc={data.html}
                className="mx-auto block h-[720px] bg-[#f4f2ee]"
                style={{
                  width: width === "desktop" ? "100%" : "375px",
                  maxWidth: "100%",
                  border: 0,
                }}
              />
            ) : (
              <pre
                className="mx-auto max-h-[720px] overflow-auto whitespace-pre-wrap break-words bg-white px-5 py-5 font-mono text-sm leading-6 text-[#262626]"
                style={{ width: width === "desktop" ? "100%" : "375px", maxWidth: "100%" }}
              >
                {data.text}
              </pre>
            )}
          </div>

          <p className="text-xs text-muted">
            {`HTML size ${(data.sizeBytes / 1024).toFixed(1)} KB. Tracking pixel omitted`}
          </p>
        </>
      ) : !error ? (
        <p className="text-sm text-muted">Loading preview…</p>
      ) : null}
    </div>
  );
}
