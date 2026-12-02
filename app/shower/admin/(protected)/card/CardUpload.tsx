"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { buttonClass, inputClass, labelClass } from "@/app/admin/components/ui";

export function CardUpload() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  async function upload(form: HTMLFormElement) {
    const file = input.current?.files?.[0];

    if (!file) {
      setResult({ ok: false, message: "No file selected." });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setResult({ ok: false, message: "File exceeds 5 MB." });
      return;
    }

    setPending(true);
    setResult(null);

    try {
      const response = await fetch("/api/shower/admin/card", {
        method: "POST",
        body: new FormData(form),
      });

      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
      } | null;

      if (response.ok && body?.ok) {
        setResult({ ok: true, message: body.message ?? "Card updated." });
        form.reset();
        router.refresh();
      } else {
        setResult({
          ok: false,
          message:
            body?.message ??
            (response.status === 401 ? "Session expired. Sign in again." : "Upload failed."),
        });
      }
    } catch {
      setResult({ ok: false, message: "Upload failed." });
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void upload(event.currentTarget);
      }}
      className="flex flex-col gap-4"
    >
      <div>
        <label htmlFor="cardFile" className={labelClass}>
          Card image
        </label>
        <input
          ref={input}
          id="cardFile"
          name="file"
          type="file"
          accept="image/png,image/jpeg"
          className={`${inputClass} mt-1`}
        />
        <p className="mt-1 text-xs text-muted">
          PNG or JPEG. Recommended: 1200 px wide, 5:7 portrait, under 1 MB.
          Maximum 5 MB.
        </p>
      </div>

      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={
            result.ok
              ? "border border-accent/40 bg-accent/10 px-4 py-3 text-sm text-accent-strong"
              : "text-sm text-red-700"
          }
        >
          {result.message}
        </p>
      ) : null}

      <div>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Uploading…" : "Upload card"}
        </button>
      </div>
    </form>
  );
}
