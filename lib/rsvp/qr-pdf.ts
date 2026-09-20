import "server-only";

import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";

import { renderQrPng } from "./qr";

export type QrSheetEntry = {
  partyName: string;
  formattedCode: string;
  url: string;
};

/** US Letter in points, which is what both Canadian and US printers default to. */
const PAGE = { width: 612, height: 792 };
const MARGIN = 40;

const COLUMNS = 2;
const ROWS = 3;

const QR_SIZE = 150;
/** Rendered larger than it prints so the code stays crisp at 300dpi. */
const QR_PIXELS = 512;

const NAME_SIZE = 12;
const NAME_LEADING = 15;
const MAX_NAME_LINES = 3;
const CODE_SIZE = 13;

const INK = rgb(0.125, 0.192, 0.149); // --foreground
const MUTED = rgb(0.365, 0.447, 0.386); // --muted
const RULE = rgb(0.85, 0.89, 0.86);

/**
 * Greedy wrap by measured width, so long party names break sensibly instead of
 * running out of their cell. A single word wider than the cell is left to
 * overflow rather than being chopped mid-word.
 */
export function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  maxLines = MAX_NAME_LINES,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);

  if (words.length === 0) {
    return [];
  }

  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;

    if (current && font.widthOfTextAtSize(candidate, size) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }

  if (current) {
    lines.push(current);
  }

  if (lines.length <= maxLines) {
    return lines;
  }

  // Too many lines: keep the first few and mark the truncation.
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];

  while (
    last.length > 1 &&
    font.widthOfTextAtSize(`${last}…`, size) > maxWidth
  ) {
    last = last.slice(0, -1).trimEnd();
  }

  kept[maxLines - 1] = `${last}…`;

  return kept;
}

/**
 * A print-ready sheet of QR codes, one cell per party showing the party name
 * and its access code. Guest names are deliberately left off: the card only
 * needs to identify the invitation.
 */
export async function buildQrSheetPdf(
  entries: QrSheetEntry[],
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle("RSVP QR codes");
  pdf.setCreator("Wedding RSVP admin");

  const nameFont = await pdf.embedFont(StandardFonts.HelveticaBold);
  const codeFont = await pdf.embedFont(StandardFonts.Courier);
  const footerFont = await pdf.embedFont(StandardFonts.Helvetica);

  const cellWidth = (PAGE.width - MARGIN * 2) / COLUMNS;
  const cellHeight = (PAGE.height - MARGIN * 2) / ROWS;
  const perPage = COLUMNS * ROWS;
  const pageCount = Math.max(1, Math.ceil(entries.length / perPage));

  // Render every QR up front so the page loop stays synchronous.
  const images = await Promise.all(
    entries.map(async (entry) =>
      pdf.embedPng(new Uint8Array(await renderQrPng(entry.url, QR_PIXELS))),
    ),
  );

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const page = pdf.addPage([PAGE.width, PAGE.height]);
    const slice = entries.slice(
      pageIndex * perPage,
      pageIndex * perPage + perPage,
    );

    slice.forEach((entry, index) => {
      const column = index % COLUMNS;
      const row = Math.floor(index / COLUMNS);

      const cellLeft = MARGIN + column * cellWidth;
      const cellTop = PAGE.height - MARGIN - row * cellHeight;
      const centre = cellLeft + cellWidth / 2;

      // Cut guides, so a sheet can be trimmed into individual cards.
      page.drawRectangle({
        x: cellLeft + 6,
        y: cellTop - cellHeight + 6,
        width: cellWidth - 12,
        height: cellHeight - 12,
        borderColor: RULE,
        borderWidth: 0.5,
      });

      // Lay the text out from the bottom of the cell upwards, so a name that
      // wraps to three lines pushes the QR smaller rather than pushing the
      // code over the cut guide.
      const cellBottom = cellTop - cellHeight;
      const lines = wrapText(
        entry.partyName,
        nameFont,
        NAME_SIZE,
        cellWidth - 40,
      );

      const codeBaseline = cellBottom + 22;
      const lastNameBaseline = codeBaseline + 20;
      const firstNameBaseline =
        lastNameBaseline + Math.max(0, lines.length - 1) * NAME_LEADING;

      const qrFloor = firstNameBaseline + 14;
      const qrCeiling = cellTop - 20;
      const qrSize = Math.max(0, Math.min(QR_SIZE, qrCeiling - qrFloor));

      const image = images[pageIndex * perPage + index];
      page.drawImage(image, {
        x: centre - qrSize / 2,
        y: qrFloor + (qrCeiling - qrFloor - qrSize) / 2,
        width: qrSize,
        height: qrSize,
      });

      lines.forEach((line, lineIndex) => {
        const width = nameFont.widthOfTextAtSize(line, NAME_SIZE);
        page.drawText(line, {
          x: centre - width / 2,
          y: firstNameBaseline - lineIndex * NAME_LEADING,
          size: NAME_SIZE,
          font: nameFont,
          color: INK,
        });
      });

      const codeWidth = codeFont.widthOfTextAtSize(
        entry.formattedCode,
        CODE_SIZE,
      );
      page.drawText(entry.formattedCode, {
        x: centre - codeWidth / 2,
        y: codeBaseline,
        size: CODE_SIZE,
        font: codeFont,
        color: MUTED,
      });
    });

    const footer = `Page ${pageIndex + 1} of ${pageCount}`;
    const footerWidth = footerFont.widthOfTextAtSize(footer, 8);
    page.drawText(footer, {
      x: PAGE.width / 2 - footerWidth / 2,
      y: MARGIN / 2,
      size: 8,
      font: footerFont,
      color: MUTED,
    });
  }

  return pdf.save();
}
