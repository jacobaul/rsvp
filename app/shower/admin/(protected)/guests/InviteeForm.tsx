"use client";

import { startTransition, useActionState } from "react";

import {
  Card,
  buttonClass,
  inputClass,
  labelClass,
} from "@/app/admin/components/ui";

import {
  createInviteeAction,
  updateInviteeAction,
} from "../../actions/guests";
import {
  initialInviteeFormState,
  type InviteeFormState,
} from "../../actions/guests-state";

export type InviteeFormValues = {
  id?: number;
  name: string;
  email: string;
  phone: string;
  maxGuests: number;
  adminNotes: string;
};

export function InviteeForm({
  values,
  maxAllowed,
}: {
  values: InviteeFormValues;
  maxAllowed: number;
}) {
  const editing = values.id !== undefined;
  const [state, action, pending] = useActionState<InviteeFormState, FormData>(
    editing ? updateInviteeAction : createInviteeAction,
    initialInviteeFormState,
  );
  const errors = state.fieldErrors ?? {};

  return (
    <form
      // Dispatched by hand so a validation error does not reset the fields.
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);

        startTransition(() => action(formData));
      }}
    >
      <Card className="flex flex-col gap-4">
        {editing ? <input type="hidden" name="id" value={values.id} /> : null}

        <div>
          <label htmlFor="name" className={labelClass}>
            Name
          </label>
          <input
            id="name"
            name="name"
            defaultValue={values.name}
            maxLength={160}
            required
            className={`${inputClass} mt-1`}
          />
          {errors.name ? (
            <p role="alert" className="mt-1 text-sm text-red-700">
              {errors.name}
            </p>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="email" className={labelClass}>
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              defaultValue={values.email}
              maxLength={200}
              className={`${inputClass} mt-1`}
            />
            <p className="mt-1 text-xs text-muted">
              Optional. Blank: link only
            </p>
            {errors.email ? (
              <p role="alert" className="mt-1 text-sm text-red-700">
                {errors.email}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="phone" className={labelClass}>
              Phone
            </label>
            <input
              id="phone"
              name="phone"
              defaultValue={values.phone}
              maxLength={40}
              className={`${inputClass} mt-1`}
            />
            <p className="mt-1 text-xs text-muted">
              Optional
            </p>
          </div>
        </div>

        <div className="max-w-[12rem]">
          <label htmlFor="maxGuests" className={labelClass}>
            Headcount allowed
          </label>
          <input
            id="maxGuests"
            name="maxGuests"
            type="number"
            min={1}
            max={maxAllowed}
            defaultValue={values.maxGuests}
            className={`${inputClass} mt-1`}
          />
          <p className="mt-1 text-xs text-muted">Including invitee</p>
          {errors.maxGuests ? (
            <p role="alert" className="mt-1 text-sm text-red-700">
              {errors.maxGuests}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor="adminNotes" className={labelClass}>
            Host notes
          </label>
          <textarea
            id="adminNotes"
            name="adminNotes"
            defaultValue={values.adminNotes}
            maxLength={2000}
            rows={3}
            className={`${inputClass} mt-1`}
          />
          <p className="mt-1 text-xs text-muted">Not visible to guest</p>
        </div>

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
            {pending ? "Saving…" : editing ? "Save invitee" : "Add invitee"}
          </button>
        </div>
      </Card>
    </form>
  );
}
