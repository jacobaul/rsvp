import { PDFDocument, StandardFonts } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";

import { buildQrSheetPdf, wrapText } from "../qr-pdf";

describe("wrapText", () => {
  let font: Awaited<ReturnType<PDFDocument["embedFont"]>>;

  beforeAll(async () => {
    const pdf = await PDFDocument.create();
    font = await pdf.embedFont(StandardFonts.HelveticaBold);
  });

  it("keeps a short name on one line", () => {
    expect(wrapText("Zach Mayo", font, 12, 200)).toEqual(["Zach Mayo"]);
  });

  it("breaks a long party name on word boundaries", () => {
    const lines = wrapText(
      "Doug and Cheryl Drysdale, Robert Drysdale, and Amy Drysdale",
      font,
      12,
      220,
    );

    expect(lines.length).toBeGreaterThan(1);
    // No word is split in half.
    expect(lines.join(" ").replace(/…$/, "")).toContain("Drysdale");
    for (const line of lines) {
      expect(font.widthOfTextAtSize(line, 12)).toBeLessThanOrEqual(220);
    }
  });

  it("truncates with an ellipsis past the line limit", () => {
    const lines = wrapText("one two three four five six seven eight nine ten eleven twelve", font, 12, 60, 2);

    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith("…")).toBe(true);
  });

  it("returns nothing for an empty name", () => {
    expect(wrapText("", font, 12, 200)).toEqual([]);
    expect(wrapText("   ", font, 12, 200)).toEqual([]);
  });
});

describe("buildQrSheetPdf", () => {
  it("produces a valid PDF, a front and a back per six parties", async () => {
    const entries = Array.from({ length: 7 }, (_, index) => ({
      partyName: `Party ${index + 1}`,
      formattedCode: "ABCD-EFGH",
      url: "https://example.test/rsvp/ABCD-EFGH",
    }));

    const bytes = await buildQrSheetPdf(entries);

    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");

    const parsed = await PDFDocument.load(bytes);
    // Seven parties need two sheets, and each sheet is two pages.
    expect(parsed.getPageCount()).toBe(4);
    expect(parsed.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(parsed.getPage(1).getSize()).toEqual({ width: 612, height: 792 });
  });

  it("makes one sheet, two pages, for a single party", async () => {
    const bytes = await buildQrSheetPdf([
      {
        partyName: "Zach Mayo",
        formattedCode: "DBSL-AJL8",
        url: "https://example.test/rsvp/DBSL-AJL8",
      },
    ]);

    const parsed = await PDFDocument.load(bytes);
    expect(parsed.getPageCount()).toBe(2);
  });

  it("always emits an even page count so duplex printing stays aligned", async () => {
    for (const count of [1, 6, 7, 12, 13]) {
      const entries = Array.from({ length: count }, (_, index) => ({
        partyName: `Party ${index}`,
        formattedCode: "ABCD-EFGH",
        url: "https://example.test/rsvp/ABCD-EFGH",
      }));

      const parsed = await PDFDocument.load(await buildQrSheetPdf(entries));
      expect(parsed.getPageCount() % 2).toBe(0);
      expect(parsed.getPageCount()).toBe(Math.ceil(count / 6) * 2);
    }
  });

  it("handles an empty list without throwing", async () => {
    const parsed = await PDFDocument.load(await buildQrSheetPdf([]));
    expect(parsed.getPageCount()).toBe(2);
  });
});
