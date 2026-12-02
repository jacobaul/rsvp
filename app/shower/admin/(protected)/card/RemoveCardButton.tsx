"use client";

import { dangerButtonClass } from "@/app/admin/components/ui";

import { removeCardAction } from "../../actions/card";

export function RemoveCardButton() {
  return (
    <form
      action={removeCardAction}
      onSubmit={(event) => {
        if (!window.confirm("Remove card?")) {
          event.preventDefault();
        }
      }}
    >
      <button type="submit" className={dangerButtonClass}>
        Remove card
      </button>
    </form>
  );
}
