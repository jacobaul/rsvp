import { Card, EmptyState, PageHeading } from "@/app/admin/components/ui";
import { requireShowerAdmin } from "@/lib/auth/dal";
import { CARD_WARNING_BYTES } from "@/lib/shower/assets";
import { getCardMeta, getShowerEvent } from "@/lib/shower/event";
import { listInviteeRows } from "@/lib/shower/invitees";
import { cardImageUrl } from "@/lib/shower/links";

import { InvitationPreview } from "./CardPreviews";
import { CardUpload } from "./CardUpload";
import { RemoveCardButton } from "./RemoveCardButton";

const sectionHeading = "mb-4 text-sm uppercase tracking-[0.25em] text-muted";

export default async function ShowerCardPage() {
  await requireShowerAdmin();

  const event = await getShowerEvent();
  const [card, invitees] = await Promise.all([
    getCardMeta(event),
    listInviteeRows(),
  ]);

  const recipients = invitees.map((invitee) => ({
    id: invitee.id,
    name: invitee.name,
    email: invitee.email ?? "",
  }));
  const firstToken = invitees[0]?.token ?? null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeading title="Card" />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <Card>
          <h2 className={sectionHeading}>Current card</h2>

          {card ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- served from the database */}
              <img
                src={cardImageUrl("", card.sha256)}
                width={card.width}
                height={card.height}
                alt="Current card"
                className="block h-auto w-full border border-accent/25"
              />
              <p className="mt-3 text-xs text-muted">
                {`${card.width} × ${card.height} px, ${(card.byteSize / 1024).toFixed(0)} KB, ${
                  card.contentType === "image/png" ? "PNG" : "JPEG"
                }`}
              </p>
              {card.byteSize > CARD_WARNING_BYTES ? (
                <p className="mt-2 border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  File exceeds 1 MB (recommended maximum)
                </p>
              ) : null}
              <div className="mt-4">
                <RemoveCardButton />
              </div>
            </>
          ) : (
            <EmptyState>No card uploaded.</EmptyState>
          )}

          <div className="mt-6 border-t border-accent/20 pt-6">
            <CardUpload />
          </div>
        </Card>

        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <h2 className={sectionHeading}>Email preview</h2>
            <InvitationPreview recipients={recipients} />
          </Card>

          <Card>
            <h2 className={sectionHeading}>Guest page preview</h2>
            {firstToken ? (
              <>
                <iframe
                  title="Guest page preview"
                  src={`/shower/${firstToken}?preview=1`}
                  className="block h-[720px] w-full border border-accent/25 bg-white"
                />
                <p className="mt-2 text-xs text-muted">
                  {`Preview as ${invitees[0].name}`}
                </p>
              </>
            ) : (
              <EmptyState>No invitees.</EmptyState>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
