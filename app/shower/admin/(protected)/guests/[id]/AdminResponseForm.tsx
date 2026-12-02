"use client";

import { startTransition, useActionState, useState } from "react";

import { buttonClass, inputClass, labelClass } from "@/app/admin/components/ui";

import { saveAdminResponseAction } from "../../../actions/guests";
import {
  initialInviteeFormState,
  type InviteeFormState,
} from "../../../actions/guests-state";

export function AdminResponseForm(props: {
  id: number;
  maxGuests: number;
  status: "pending" | "attending" | "declined";
  attendingCount: number | null;
  guestNames: string;
  noteToHost: string;
}) {
  const [state, action, pending] = useActionState<InviteeFormState, FormData>(
    saveAdminResponseAction,
    initialInviteeFormState,
  );
  const [attending, setAttending] = useState(
    props.status === "attending" ? "yes" : props.status === "declined" ? "no" : "pending",
  );
  const [count, setCount] = useState(props.attendingCount ?? 1);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);

        startTransition(() => action(formData));
      }}
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="id" value={props.id} />

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="attending" className={labelClass}>
            Attending
          </label>
          <select
            id="attending"
            name="attending"
            value={attending}
            onChange={(event) => setAttending(event.target.value)}
            className={`${inputClass} mt-1`}
          >
            <option value="pending">Pending</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </div>

        {attending === "yes" && props.maxGuests > 1 ? (
          <div>
            <label htmlFor="attendingCount" className={labelClass}>
              Number attending
            </label>
            <select
              id="attendingCount"
              name="attendingCount"
              value={count}
              onChange={(event) => setCount(Number(event.target.value))}
              className={`${inputClass} mt-1`}
            >
              {Array.from({ length: props.maxGuests }, (_, index) => index + 1).map(
                (value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ),
              )}
            </select>
          </div>
        ) : null}
      </div>

      {attending === "yes" && props.maxGuests > 1 && count > 1 ? (
        <div>
          <label htmlFor="guestNames" className={labelClass}>
            Additional guest names
          </label>
          <input
            id="guestNames"
            name="guestNames"
            defaultValue={props.guestNames}
            maxLength={300}
            className={`${inputClass} mt-1`}
          />
        </div>
      ) : null}

      {attending !== "pending" ? (
        <div>
          <label htmlFor="noteToHost" className={labelClass}>
            Note to host
          </label>
          <textarea
            id="noteToHost"
            name="noteToHost"
            defaultValue={props.noteToHost}
            maxLength={500}
            rows={2}
            className={`${inputClass} mt-1`}
          />
        </div>
      ) : null}

      {state.message ? (
        <p
          role={state.status === "error" ? "alert" : "status"}
          className={
            state.status === "error"
              ? "text-sm text-red-700"
              : "border border-accent/40 bg-accent/10 px-4 py-3 text-sm text-accent-strong"
          }
        >
          {state.message}
        </p>
      ) : null}

      <div>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Saving…" : "Save response"}
        </button>
      </div>
    </form>
  );
}
