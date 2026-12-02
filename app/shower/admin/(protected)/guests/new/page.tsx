import Link from "next/link";

import { PageHeading, secondaryButtonClass } from "@/app/admin/components/ui";
import { requireShowerAdmin } from "@/lib/auth/dal";
import { SHOWER_MAX_GUESTS } from "@/lib/db/schema";

import { InviteeForm } from "../InviteeForm";

export default async function NewInviteePage() {
  await requireShowerAdmin();

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeading
        title="Add invitee"
        actions={
          <Link href="/shower/admin/guests" className={secondaryButtonClass}>
            Cancel
          </Link>
        }
      />

      <InviteeForm
        values={{ name: "", email: "", phone: "", maxGuests: 1, adminNotes: "" }}
        maxAllowed={SHOWER_MAX_GUESTS}
      />
    </div>
  );
}
