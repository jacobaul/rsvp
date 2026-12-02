import { PageHeading } from "@/app/admin/components/ui";
import { requireShowerAdmin } from "@/lib/auth/dal";
import {
  deadlineToDateInput,
  instantToDateTimeInput,
} from "@/lib/rsvp/time";
import { getShowerEvent } from "@/lib/shower/event";
import { mailFromAddress } from "@/lib/shower/mailer";

import { EventForm } from "./EventForm";

function timezoneList(current: string): string[] {
  const zones = Intl.supportedValuesOf("timeZone");

  return zones.includes(current) ? zones : [current, ...zones];
}

export default async function ShowerEventPage() {
  await requireShowerAdmin();

  const event = await getShowerEvent();

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeading title="Event" />

      <EventForm
        title={event.title}
        hostNames={event.hostNames}
        startsAt={instantToDateTimeInput(event.startsAt, event.timezone)}
        endsAt={instantToDateTimeInput(event.endsAt, event.timezone)}
        timezone={event.timezone}
        timezones={timezoneList(event.timezone)}
        venueName={event.venueName}
        address={event.address}
        mapUrl={event.mapUrl ?? ""}
        detailsNote={event.detailsNote ?? ""}
        rsvpOpen={event.rsvpOpen}
        rsvpDeadline={deadlineToDateInput(event.rsvpDeadline, event.timezone)}
        registryLinks={event.registryLinks}
        registryInEmail={event.registryInEmail}
        emailSubject={event.emailSubject}
        emailMessage={event.emailMessage}
        fromName={event.fromName}
        replyTo={event.replyTo ?? ""}
        notifyEmails={event.notifyEmails.join(", ")}
        accentColor={event.accentColor}
        status={event.status}
        mailFrom={mailFromAddress()}
      />
    </div>
  );
}
