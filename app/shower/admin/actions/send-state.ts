/** Kept out of the `"use server"` file, which may only export async functions. */
export type SendFormState = {
  status: "idle" | "success" | "error";
  message?: string;
};

export const initialSendFormState: SendFormState = { status: "idle" };

export type PreviewResult =
  | {
      ok: true;
      subject: string;
      preheader: string;
      from: string;
      replyTo: string;
      html: string;
      text: string;
      sizeBytes: number;
    }
  | { ok: false; message: string };
