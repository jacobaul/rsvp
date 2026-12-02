"use client";

import { dangerButtonClass } from "@/app/admin/components/ui";

import { deleteInviteeAction } from "../../../actions/guests";

export function DeleteInviteeButton({ id, name }: { id: number; name: string }) {
  return (
    <form
      action={deleteInviteeAction}
      onSubmit={(event) => {
        if (!window.confirm(`Delete ${name}? Response and history will be deleted.`)) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={dangerButtonClass}>
        Delete invitee
      </button>
    </form>
  );
}
