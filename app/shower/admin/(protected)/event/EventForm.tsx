"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";

import {
  Card,
  buttonClass,
  inputClass,
  labelClass,
} from "@/app/admin/components/ui";

import { saveShowerEvent } from "../../actions/event";
import {
  initialEventFormState,
  type EventFormState,
} from "../../actions/event-state";

export type EventFormProps = {
  title: string;
  hostNames: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  timezones: string[];
  venueName: string;
  address: string;
  mapUrl: string;
  detailsNote: string;
  rsvpOpen: boolean;
  rsvpDeadline: string;
  registryLinks: { label: string; url: string }[];
  registryInEmail: boolean;
  emailSubject: string;
  emailMessage: string;
  fromName: string;
  replyTo: string;
  notifyEmails: string;
  accentColor: string;
  status: "active" | "cancelled";
  /** The sending mailbox, or null when SMTP is not configured. */
  mailFrom: string | null;
};

const REGISTRY_ROWS = 5;

const sectionHeading = "mb-4 text-sm uppercase tracking-[0.25em] text-muted";
const helpClass = "mt-1 text-xs text-muted";

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }

  return (
    <p role="alert" className="mt-1 text-sm text-red-700">
      {message}
    </p>
  );
}

export function EventForm(props: EventFormProps) {
  const [state, action, pending] = useActionState<EventFormState, FormData>(
    saveShowerEvent,
    initialEventFormState,
  );
  const [accent, setAccent] = useState(props.accentColor);
  const errors = state.fieldErrors ?? {};

  const registryRows = Array.from(
    { length: REGISTRY_ROWS },
    (_, index) => props.registryLinks[index] ?? { label: "", url: "" },
  );

  return (
    <form
      // Dispatched by hand, not through the `action` prop: React resets a form
      // after its action runs, which would discard every edit on an error.
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);

        startTransition(() => action(formData));
      }}
      className="flex flex-col gap-6"
    >
      <Card>
        <h2 className={sectionHeading}>Event</h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="title" className={labelClass}>
              Title
            </label>
            <input
              id="title"
              name="title"
              defaultValue={props.title}
              maxLength={160}
              className={`${inputClass} mt-1`}
            />
            <FieldError message={errors.title} />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="hostNames" className={labelClass}>
              Hosted by
            </label>
            <input
              id="hostNames"
              name="hostNames"
              defaultValue={props.hostNames}
              maxLength={200}
              className={`${inputClass} mt-1`}
            />
          </div>

          <div>
            <label htmlFor="startsAt" className={labelClass}>
              Start
            </label>
            <input
              id="startsAt"
              name="startsAt"
              type="datetime-local"
              defaultValue={props.startsAt}
              className={`${inputClass} mt-1`}
            />
            <FieldError message={errors.startsAt} />
          </div>

          <div>
            <label htmlFor="endsAt" className={labelClass}>
              End
            </label>
            <input
              id="endsAt"
              name="endsAt"
              type="datetime-local"
              defaultValue={props.endsAt}
              className={`${inputClass} mt-1`}
            />
            <p className={helpClass}>
              Optional. Default duration: 3 hours
            </p>
            <FieldError message={errors.endsAt} />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="timezone" className={labelClass}>
              Timezone
            </label>
            <select
              id="timezone"
              name="timezone"
              defaultValue={props.timezone}
              className={`${inputClass} mt-1`}
            >
              {props.timezones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
            <p className={helpClass}>
              Applies to start, end and RSVP deadline
            </p>
            <FieldError message={errors.timezone} />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="venueName" className={labelClass}>
              Venue
            </label>
            <input
              id="venueName"
              name="venueName"
              defaultValue={props.venueName}
              maxLength={160}
              className={`${inputClass} mt-1`}
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="address" className={labelClass}>
              Address
            </label>
            <textarea
              id="address"
              name="address"
              defaultValue={props.address}
              maxLength={500}
              rows={3}
              className={`${inputClass} mt-1`}
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="mapUrl" className={labelClass}>
              Map link
            </label>
            <input
              id="mapUrl"
              name="mapUrl"
              type="url"
              defaultValue={props.mapUrl}
              placeholder="https://"
              className={`${inputClass} mt-1`}
            />
            <p className={helpClass}>
              Optional. Default: map search for the address
            </p>
            <FieldError message={errors.mapUrl} />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="detailsNote" className={labelClass}>
              Details note
            </label>
            <textarea
              id="detailsNote"
              name="detailsNote"
              defaultValue={props.detailsNote}
              maxLength={2000}
              rows={3}
              className={`${inputClass} mt-1`}
            />
            <p className={helpClass}>
              Optional
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <h2 className={sectionHeading}>RSVP</h2>

        <label className="flex cursor-pointer items-center gap-3 text-sm text-foreground">
          <input
            type="checkbox"
            name="rsvpOpen"
            defaultChecked={props.rsvpOpen}
            className="h-4 w-4 accent-[var(--accent)]"
          />
          RSVP open
        </label>

        <div className="mt-5 max-w-xs">
          <label htmlFor="rsvpDeadline" className={labelClass}>
            RSVP deadline
          </label>
          <input
            id="rsvpDeadline"
            name="rsvpDeadline"
            type="date"
            defaultValue={props.rsvpDeadline}
            className={`${inputClass} mt-1`}
          />
          <p className={helpClass}>
            Optional. Last day for guest responses
          </p>
          <FieldError message={errors.rsvpDeadline} />
        </div>
      </Card>

      <Card>
        <h2 className={sectionHeading}>Registry</h2>

        <div className="flex flex-col gap-3">
          {registryRows.map((link, index) => (
            <div key={index} className="grid gap-3 sm:grid-cols-[1fr_2fr]">
              <input
                name="registryLabel"
                aria-label={`Registry ${index + 1} label`}
                defaultValue={link.label}
                maxLength={60}
                placeholder="Label"
                className={inputClass}
              />
              <input
                name="registryUrl"
                aria-label={`Registry ${index + 1} link`}
                type="url"
                defaultValue={link.url}
                placeholder="https://"
                className={inputClass}
              />
            </div>
          ))}
        </div>
        <FieldError message={errors.registryLinks} />

        <label className="mt-4 flex cursor-pointer items-center gap-3 text-sm text-foreground">
          <input
            type="checkbox"
            name="registryInEmail"
            defaultChecked={props.registryInEmail}
            className="h-4 w-4 accent-[var(--accent)]"
          />
          Include registry links in emails
        </label>
      </Card>

      <Card>
        <h2 className={sectionHeading}>Email</h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="emailSubject" className={labelClass}>
              Subject
            </label>
            <input
              id="emailSubject"
              name="emailSubject"
              defaultValue={props.emailSubject}
              maxLength={200}
              className={`${inputClass} mt-1`}
            />
            <p className={helpClass}>Required to send</p>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="emailMessage" className={labelClass}>
              Message
            </label>
            <textarea
              id="emailMessage"
              name="emailMessage"
              defaultValue={props.emailMessage}
              maxLength={4000}
              rows={5}
              className={`${inputClass} mt-1`}
            />
            <p className={helpClass}>
              Optional
            </p>
          </div>

          <div>
            <label htmlFor="fromName" className={labelClass}>
              From name
            </label>
            <input
              id="fromName"
              name="fromName"
              defaultValue={props.fromName}
              maxLength={100}
              className={`${inputClass} mt-1`}
            />
            <p className={helpClass}>
              {props.mailFrom
                ? `Sender: ${props.mailFrom}`
                : "SMTP not configured"}
            </p>
          </div>

          <div>
            <label htmlFor="replyTo" className={labelClass}>
              Reply-to address
            </label>
            <input
              id="replyTo"
              name="replyTo"
              defaultValue={props.replyTo}
              maxLength={600}
              className={`${inputClass} mt-1`}
            />
            <p className={helpClass}>
              {`Comma-separated. Default: ${props.mailFrom ?? "sending mailbox"}`}
            </p>
            <FieldError message={errors.replyTo} />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="notifyEmails" className={labelClass}>
              RSVP notification addresses
            </label>
            <input
              id="notifyEmails"
              name="notifyEmails"
              defaultValue={props.notifyEmails}
              maxLength={600}
              className={`${inputClass} mt-1`}
            />
            <p className={helpClass}>Optional. Comma-separated</p>
            <FieldError message={errors.notifyEmails} />
          </div>

          <div>
            <label htmlFor="accentColor" className={labelClass}>
              Accent colour
            </label>
            <div className="mt-1 flex items-center gap-3">
              <input
                type="color"
                aria-label="Accent colour picker"
                value={/^#[0-9a-fA-F]{6}$/.test(accent) ? accent : "#3f4a44"}
                onChange={(event) => setAccent(event.target.value)}
                className="h-9 w-12 cursor-pointer border border-accent/30 bg-background p-0.5"
              />
              <input
                id="accentColor"
                name="accentColor"
                value={accent}
                onChange={(event) => setAccent(event.target.value)}
                maxLength={7}
                className={`${inputClass} font-mono`}
              />
            </div>
            <p className={helpClass}>Buttons and links</p>
            <FieldError message={errors.accentColor} />
          </div>
        </div>
      </Card>

      <Card>
        <h2 className={sectionHeading}>Status</h2>

        <div className="max-w-xs">
          <label htmlFor="status" className={labelClass}>
            Event status
          </label>
          <select
            id="status"
            name="status"
            defaultValue={props.status}
            className={`${inputClass} mt-1`}
          >
            <option value="active">Active</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <p className={helpClass}>Cancelled: RSVP closed, no email sent</p>
        </div>
      </Card>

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

      {state.prompt ? (
        <div className="border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {state.prompt === "cancellation"
            ? "Guests not notified of cancellation."
            : "Schedule changed. Guests not notified."}{" "}
          <Link
            href={`/shower/admin/send?kind=${state.prompt}`}
            className="font-semibold underline underline-offset-4"
          >
            {state.prompt === "cancellation"
              ? "Send cancellation"
              : "Send details changed"}
          </Link>
        </div>
      ) : null}

      <div>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Saving…" : "Save event"}
        </button>
      </div>
    </form>
  );
}
