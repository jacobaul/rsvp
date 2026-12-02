import Link from "next/link";

import {
  Badge,
  EmptyState,
  PageHeading,
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@/app/admin/components/ui";
import { requireShowerAdmin } from "@/lib/auth/dal";
import {
  FUNNEL_TONES,
  responseLabel,
  responseTone,
  shareMessage,
} from "@/lib/shower/display";
import { getShowerBaseUrl, getShowerEvent } from "@/lib/shower/event";
import { listInviteeRows, type InviteeRow } from "@/lib/shower/invitees";
import { guestPageUrl } from "@/lib/shower/links";
import { FUNNEL_LABELS, hasNoActivity } from "@/lib/shower/recipients";

import { CopyButton } from "../../components/CopyButton";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "not_sent", label: "Not sent" },
  { value: "pending", label: "Pending" },
  { value: "attending", label: "Attending" },
  { value: "declined", label: "Not attending" },
  { value: "attention", label: "Action required" },
] as const;

type Filter = (typeof FILTERS)[number]["value"];

function matches(row: InviteeRow, filter: Filter, now: Date): boolean {
  switch (filter) {
    case "not_sent":
      return row.stage === "not_sent";
    case "pending":
      return row.status === "pending";
    case "attending":
      return row.status === "attending";
    case "declined":
      return row.status === "declined";
    case "attention":
      return Boolean(row.bouncedAt) || hasNoActivity(row, now);
    default:
      return true;
  }
}

const smallButton =
  "border border-accent/40 px-2 py-1 text-xs font-semibold uppercase tracking-[0.1em] text-foreground transition hover:border-accent";

export default async function ShowerGuestsPage({
  searchParams,
}: PageProps<"/shower/admin/guests">) {
  await requireShowerAdmin();

  const params = await searchParams;
  const filter: Filter =
    FILTERS.find((entry) => entry.value === params.filter)?.value ?? "all";
  const query = typeof params.q === "string" ? params.q.trim() : "";

  const [event, baseUrl, all] = await Promise.all([
    getShowerEvent(),
    getShowerBaseUrl(),
    listInviteeRows(),
  ]);

  const now = new Date();
  const needle = query.toLowerCase();
  const rows = all.filter(
    (row) =>
      matches(row, filter, now) &&
      (needle === "" ||
        row.name.toLowerCase().includes(needle) ||
        (row.email ?? "").toLowerCase().includes(needle)),
  );

  const hrefFor = (value: Filter) => {
    const search = new URLSearchParams();

    if (value !== "all") {
      search.set("filter", value);
    }

    if (query) {
      search.set("q", query);
    }

    const suffix = search.toString();

    return suffix ? `/shower/admin/guests?${suffix}` : "/shower/admin/guests";
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeading
        title="Guests"
        description={`${all.length} invitee${all.length === 1 ? "" : "s"}.`}
        actions={
          <>
            <Link href="/shower/admin/guests/import" className={secondaryButtonClass}>
              Import CSV
            </Link>
            <Link href="/shower/admin/guests/new" className={buttonClass}>
              Add invitee
            </Link>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((entry) => (
            <Link
              key={entry.value}
              href={hrefFor(entry.value)}
              className={
                filter === entry.value
                  ? "border border-accent bg-accent px-3 py-1 text-xs uppercase tracking-[0.15em] text-white"
                  : "border border-accent/30 px-3 py-1 text-xs uppercase tracking-[0.15em] text-muted transition hover:border-accent hover:text-foreground"
              }
            >
              {entry.label}
            </Link>
          ))}
        </div>

        <form className="flex gap-2" action="/shower/admin/guests">
          {filter !== "all" ? (
            <input type="hidden" name="filter" value={filter} />
          ) : null}
          <input
            name="q"
            defaultValue={query}
            aria-label="Search name or email"
            placeholder="Search name or email"
            className={`${inputClass} w-56`}
          />
          <button type="submit" className={secondaryButtonClass}>
            Search
          </button>
        </form>
      </div>

      {all.length === 0 ? (
        <EmptyState>
          <p>No invitees.</p>
          <p className="mt-4">
            <Link href="/shower/admin/guests/new" className={buttonClass}>
              Add invitee
            </Link>
          </p>
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState>No invitees match.</EmptyState>
      ) : (
        <div className="overflow-x-auto border border-accent/25">
          <table className="w-full min-w-[60rem] border-collapse bg-card text-sm">
            <thead>
              <tr className="border-b border-accent/25 text-left">
                {["Name", "Email", "Headcount", "Status", "Response", "Link"].map(
                  (label) => (
                    <th
                      key={label}
                      scope="col"
                      className="px-3 py-3 text-xs uppercase tracking-[0.15em] text-muted"
                    >
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const link = guestPageUrl(baseUrl, row.token);

                return (
                  <tr
                    key={row.id}
                    className="border-b border-accent/15 align-top last:border-0"
                  >
                    <td className="px-3 py-3">
                      <Link
                        href={`/shower/admin/guests/${row.id}`}
                        className="font-medium text-accent-strong underline underline-offset-4"
                      >
                        {row.name}
                      </Link>
                    </td>
                    <td className="px-3 py-3 text-muted">
                      {row.email ?? <Badge>Link only</Badge>}
                    </td>
                    <td className="px-3 py-3 text-muted">{row.maxGuests}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={FUNNEL_TONES[row.stage]}>
                          <span
                            title={
                              row.stage === "opened"
                                ? "Approximate. Based on image loading"
                                : undefined
                            }
                          >
                            {FUNNEL_LABELS[row.stage]}
                          </span>
                        </Badge>
                        {row.bouncedAt ? <Badge tone="declined">Bounced</Badge> : null}
                        {row.emailOptOut ? <Badge tone="viewed">Opted out</Badge> : null}
                        {row.sharedManuallyAt ? <Badge>Sent manually</Badge> : null}
                        {hasNoActivity(row, now) ? (
                          <Badge tone="viewed">No activity</Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={responseTone(row.status)}>
                        {responseLabel(row)}
                      </Badge>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-2">
                        <CopyButton
                          value={link}
                          label="Copy link"
                          className={smallButton}
                        />
                        <CopyButton
                          value={shareMessage(event, link)}
                          label="Copy message"
                          className={smallButton}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
