"use client";

import { useState } from "react";

import {
  MessagePreview,
  type PreviewRecipient,
} from "../../components/MessagePreview";

export function InvitationPreview({
  recipients,
}: {
  recipients: PreviewRecipient[];
}) {
  const [previewAs, setPreviewAs] = useState<number | null>(
    recipients[0]?.id ?? null,
  );

  return (
    <MessagePreview
      kind="invite"
      note=""
      recipients={recipients}
      previewAs={previewAs}
      onPreviewAsChange={setPreviewAs}
    />
  );
}
