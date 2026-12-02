/** Kept out of the `"use server"` file, which may only export async functions. */
export type ShowerRsvpState = {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Record<string, string>;
};

export const initialShowerRsvpState: ShowerRsvpState = { status: "idle" };
