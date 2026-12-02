import Link from "next/link";

import { PageHeading, secondaryButtonClass } from "@/app/admin/components/ui";
import { requireShowerAdmin } from "@/lib/auth/dal";

import { ImportWizard } from "./ImportWizard";

export default async function ShowerImportPage() {
  await requireShowerAdmin();

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeading
        title="Import guests"
        description="One row per invitee. Existing emails are skipped."
        actions={
          <Link href="/shower/admin/guests" className={secondaryButtonClass}>
            Cancel
          </Link>
        }
      />

      <ImportWizard />
    </div>
  );
}
