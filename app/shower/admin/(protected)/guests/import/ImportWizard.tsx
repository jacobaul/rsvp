"use client";

import Link from "next/link";
import { useActionState } from "react";

import {
  Card,
  buttonClass,
  inputClass,
  labelClass,
  secondaryButtonClass,
} from "@/app/admin/components/ui";

import { previewShowerImport, runShowerImport } from "../../../actions/guests";
import {
  initialShowerImportState,
  type ShowerImportState,
} from "../../../actions/guests-state";

function RowErrors({ state }: { state: ShowerImportState }) {
  if (!state.errors || state.errors.length === 0) {
    return null;
  }

  return (
    <div className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="font-semibold">
        {`${state.errors.length} row${state.errors.length === 1 ? "" : "s"} skipped`}
      </p>
      <ul className="mt-2 list-disc pl-5">
        {state.errors.map((error) => (
          <li key={`${error.line}-${error.message}`}>
            {`Line ${error.line}: ${error.message}`}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ImportWizard() {
  const [preview, previewAction, previewing] = useActionState<
    ShowerImportState,
    FormData
  >(previewShowerImport, initialShowerImportState);
  const [result, runAction, running] = useActionState<ShowerImportState, FormData>(
    runShowerImport,
    initialShowerImportState,
  );

  if (result.step === "done" && result.summary) {
    return (
      <Card>
        <p role="status" className="text-sm text-foreground">
          {`${result.summary.created} invitee${result.summary.created === 1 ? "" : "s"} added. ${result.summary.skipped} skipped as duplicates.`}
        </p>
        <div className="mt-4">
          <Link href="/shower/admin/guests" className={buttonClass}>
            View guests
          </Link>
        </div>
      </Card>
    );
  }

  if (preview.step === "preview") {
    const toCreate = preview.toCreate ?? [];
    const duplicates = preview.duplicates ?? [];

    return (
      <div className="flex flex-col gap-6">
        <RowErrors state={preview} />

        <Card>
          <h2 className="mb-3 text-sm uppercase tracking-[0.25em] text-muted">
            {`To add (${toCreate.length})`}
          </h2>
          {toCreate.length === 0 ? (
            <p className="text-sm text-muted">No new invitees.</p>
          ) : (
            <ul className="text-sm">
              {toCreate.map((row, index) => (
                <li
                  key={`${row.name}-${index}`}
                  className="flex flex-wrap justify-between gap-x-6 border-b border-accent/15 py-1.5 last:border-0"
                >
                  <span className="text-foreground">{row.name}</span>
                  <span className="text-muted">
                    {`${row.email || "Link only"} · headcount ${row.maxGuests}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {duplicates.length > 0 ? (
          <Card>
            <h2 className="mb-3 text-sm uppercase tracking-[0.25em] text-muted">
              {`Duplicate email, skipped (${duplicates.length})`}
            </h2>
            <ul className="text-sm">
              {duplicates.map((row, index) => (
                <li
                  key={`${row.email}-${index}`}
                  className="flex flex-wrap justify-between gap-x-6 border-b border-accent/15 py-1.5 last:border-0"
                >
                  <span className="text-foreground">{row.name}</span>
                  <span className="text-muted">
                    {`${row.email} · existing: ${row.existingName}`}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {result.message ? (
          <p role="alert" className="text-sm text-red-700">
            {result.message}
          </p>
        ) : null}

        <form action={runAction} className="flex flex-wrap gap-3">
          <input type="hidden" name="csv" value={preview.csv ?? ""} />
          <button
            type="submit"
            disabled={running || toCreate.length === 0}
            className={buttonClass}
          >
            {running
              ? "Importing…"
              : `Add ${toCreate.length} invitee${toCreate.length === 1 ? "" : "s"}`}
          </button>
          <Link href="/shower/admin/guests/import" className={secondaryButtonClass}>
            Start over
          </Link>
        </form>
      </div>
    );
  }

  return (
    <form action={previewAction} className="flex flex-col gap-6">
      <Card className="flex flex-col gap-4">
        <div>
          <label htmlFor="file" className={labelClass}>
            CSV file
          </label>
          <input
            id="file"
            name="file"
            type="file"
            accept=".csv,text/csv"
            className={`${inputClass} mt-1`}
          />
        </div>

        <div>
          <label htmlFor="csv" className={labelClass}>
            Or paste CSV
          </label>
          <textarea
            id="csv"
            name="csv"
            rows={8}
            defaultValue={preview.csv ?? ""}
            placeholder={"name,email,phone,max_guests\nAnn Smith,ann@example.com,,2"}
            className={`${inputClass} mt-1 font-mono`}
          />
          <p className="mt-1 text-xs text-muted">
            Columns: name (required), email, phone, max_guests (default 1)
          </p>
        </div>
      </Card>

      {preview.message ? (
        <p role="alert" className="text-sm text-red-700">
          {preview.message}
        </p>
      ) : null}

      <RowErrors state={preview} />

      <div>
        <button type="submit" disabled={previewing} className={buttonClass}>
          {previewing ? "Reading…" : "Preview import"}
        </button>
      </div>
    </form>
  );
}
