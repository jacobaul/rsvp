"use client";

import { useActionState, useState } from "react";

import { submitShowerRsvp } from "./actions";
import { initialShowerRsvpState, type ShowerRsvpState } from "./form-state";

export type ShowerRsvpFormProps = {
  token: string;
  maxGuests: number;
  status: "pending" | "attending" | "declined";
  attendingCount: number | null;
  guestNames: string;
  noteToHost: string;
  buttonTextColor: string;
  /** The host's preview: shown, never submittable. */
  disabled?: boolean;
};

const fieldClass =
  "w-full border border-accent/30 bg-card px-3 py-2 text-base text-foreground focus:border-accent focus:outline-none disabled:opacity-60";

const labelClass = "block text-xs uppercase tracking-[0.2em] text-muted";

export function ShowerRsvpForm(props: ShowerRsvpFormProps) {
  const [state, action, pending] = useActionState<ShowerRsvpState, FormData>(
    submitShowerRsvp,
    initialShowerRsvpState,
  );

  const [attending, setAttending] = useState<"yes" | "no" | "">(
    props.status === "attending" ? "yes" : props.status === "declined" ? "no" : "",
  );
  const [count, setCount] = useState(props.attendingCount ?? 1);

  const hasResponded = props.status !== "pending";
  const showCount = attending === "yes" && props.maxGuests > 1;
  const showNames = showCount && count > 1;

  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="token" value={props.token} />

      <fieldset disabled={props.disabled} className="flex flex-col gap-6">
        <div>
          <span className={labelClass} id="attending-label">
            Attending
          </span>
          <div
            role="radiogroup"
            aria-labelledby="attending-label"
            className="mt-2 flex gap-3"
          >
            {(
              [
                { value: "yes", label: "Yes" },
                { value: "no", label: "No" },
              ] as const
            ).map((choice) => (
              <label
                key={choice.value}
                className={`flex flex-1 cursor-pointer items-center justify-center gap-2 border px-4 py-3 text-base transition ${
                  attending === choice.value
                    ? "border-accent bg-accent/10 font-semibold text-foreground"
                    : "border-accent/30 text-foreground hover:border-accent"
                }`}
              >
                <input
                  type="radio"
                  name="attending"
                  value={choice.value}
                  checked={attending === choice.value}
                  onChange={() => setAttending(choice.value)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                {choice.label}
              </label>
            ))}
          </div>
        </div>

        {showCount ? (
          <div className="max-w-xs">
            <label htmlFor="attendingCount" className={labelClass}>
              Number attending
            </label>
            <select
              id="attendingCount"
              name="attendingCount"
              value={count}
              onChange={(event) => setCount(Number(event.target.value))}
              className={`${fieldClass} mt-2`}
            >
              {Array.from({ length: props.maxGuests }, (_, index) => index + 1).map(
                (value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ),
              )}
            </select>
            <p className="mt-1 text-xs text-muted">
              Maximum {props.maxGuests}, including invitee
            </p>
          </div>
        ) : null}

        {showNames ? (
          <div>
            <label htmlFor="guestNames" className={labelClass}>
              Additional guest names
            </label>
            <input
              id="guestNames"
              name="guestNames"
              defaultValue={props.guestNames}
              maxLength={300}
              className={`${fieldClass} mt-2`}
            />
            <p className="mt-1 text-xs text-muted">Optional</p>
          </div>
        ) : null}

        <div>
          <label htmlFor="noteToHost" className={labelClass}>
            Note to host
          </label>
          <textarea
            id="noteToHost"
            name="noteToHost"
            defaultValue={props.noteToHost}
            maxLength={500}
            rows={3}
            className={`${fieldClass} mt-2`}
          />
          <p className="mt-1 text-xs text-muted">Optional</p>
          {state.fieldErrors?.noteToHost ? (
            <p role="alert" className="mt-1 text-sm text-red-700">
              {state.fieldErrors.noteToHost}
            </p>
          ) : null}
        </div>
      </fieldset>

      {state.message ? (
        <p
          role={state.status === "error" ? "alert" : "status"}
          className={
            state.status === "error"
              ? "text-sm text-red-700"
              : "border border-accent/40 bg-accent/10 px-4 py-3 text-sm text-foreground"
          }
        >
          {state.message}
        </p>
      ) : null}

      <div>
        <button
          type="submit"
          disabled={pending || props.disabled || attending === ""}
          style={{ color: props.buttonTextColor }}
          className="w-full border border-accent bg-accent px-6 py-3 text-sm font-semibold uppercase tracking-[0.25em] transition hover:opacity-90 disabled:opacity-50 sm:w-auto"
        >
          {pending
            ? "Saving…"
            : hasResponded
              ? "Update response"
              : "Submit response"}
        </button>
        {props.disabled ? (
          <p className="mt-2 text-xs text-muted">Preview</p>
        ) : null}
      </div>
    </form>
  );
}
