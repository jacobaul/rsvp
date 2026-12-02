import { parse } from "csv-parse/sync";

import {
  SHOWER_IMPORT_COLUMNS,
  showerImportRowSchema,
} from "@/lib/validation/shower";

export type ShowerRowError = { line: number; message: string };

export type ParsedInvitee = {
  line: number;
  name: string;
  email: string;
  phone: string;
  maxGuests: number;
};

export type ShowerParseResult = {
  invitees: ParsedInvitee[];
  errors: ShowerRowError[];
  rowCount: number;
};

/**
 * One row per invitee: name, email, phone, max_guests. Only `name` is
 * required. A second row with an email already seen in the file is reported
 * and dropped, never merged.
 */
export function parseShowerCsv(input: string): ShowerParseResult {
  const errors: ShowerRowError[] = [];
  let records: Record<string, string>[];

  try {
    records = parse(input, {
      columns: (header: string[]) =>
        header.map((name) => name.trim().toLowerCase().replace(/\s+/g, "_")),
      skip_empty_lines: true,
      trim: true,
      bom: true,
      relax_column_count: true,
    });
  } catch (error) {
    return {
      invitees: [],
      errors: [
        {
          line: 1,
          message:
            error instanceof Error ? error.message : "The CSV could not be read.",
        },
      ],
      rowCount: 0,
    };
  }

  if (records.length > 0 && !("name" in records[0])) {
    return {
      invitees: [],
      errors: [
        {
          line: 1,
          message: `Missing the "name" column. Columns: ${SHOWER_IMPORT_COLUMNS.join(", ")}.`,
        },
      ],
      rowCount: records.length,
    };
  }

  const invitees: ParsedInvitee[] = [];
  const seenEmails = new Map<string, number>();

  records.forEach((record, index) => {
    // Line 1 is the header.
    const line = index + 2;
    const parsed = showerImportRowSchema.safeParse({
      name: record.name ?? "",
      email: record.email ?? "",
      phone: record.phone ?? "",
      max_guests: record.max_guests ?? "",
    });

    if (!parsed.success) {
      errors.push({
        line,
        message: parsed.error.issues.map((issue) => issue.message).join("; "),
      });
      return;
    }

    const email = parsed.data.email;

    if (email) {
      const key = email.toLowerCase();
      const firstLine = seenEmails.get(key);

      if (firstLine) {
        errors.push({
          line,
          message: `Duplicate email ${email}, first seen on line ${firstLine}.`,
        });
        return;
      }

      seenEmails.set(key, line);
    }

    invitees.push({
      line,
      name: parsed.data.name,
      email,
      phone: parsed.data.phone,
      maxGuests: parsed.data.max_guests,
    });
  });

  return { invitees, errors, rowCount: records.length };
}
