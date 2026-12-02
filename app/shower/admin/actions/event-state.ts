/** Kept out of the `"use server"` file, which may only export async functions. */
export type EventFormState = {
  status: "idle" | "saved" | "error";
  message?: string;
  fieldErrors?: Record<string, string>;
  /** Set when a saved change is one guests should be told about. */
  prompt?: "update" | "cancellation";
};

export const initialEventFormState: EventFormState = { status: "idle" };
