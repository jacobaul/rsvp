/**
 * Identifies an uploaded card by its bytes, never by the browser's claimed
 * type or the file name, and reads its pixel size from the header. No image
 * library is involved, which keeps native binaries out of the Alpine image.
 */

export type ImageInfo = {
  contentType: "image/png" | "image/jpeg";
  width: number;
  height: number;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function readPng(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length < 24) {
    return null;
  }

  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (bytes[index] !== PNG_SIGNATURE[index]) {
      return null;
    }
  }

  // The first chunk must be IHDR: 4 length bytes, "IHDR", then width, height.
  if (
    bytes[12] !== 0x49 ||
    bytes[13] !== 0x48 ||
    bytes[14] !== 0x44 ||
    bytes[15] !== 0x52
  ) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  return {
    contentType: "image/png",
    width: view.getUint32(16),
    height: view.getUint32(20),
  };
}

function readJpeg(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;

  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      return null;
    }

    const marker = bytes[offset + 1];

    // Padding between segments.
    if (marker === 0xff) {
      offset += 1;
      continue;
    }

    // Markers with no payload.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2;
      continue;
    }

    const length = view.getUint16(offset + 2);

    if (length < 2) {
      return null;
    }

    // SOF0 to SOF15 carry the frame size; C4, C8 and CC are other tables.
    const isFrame =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc;

    if (isFrame) {
      if (offset + 9 > bytes.length) {
        return null;
      }

      return {
        contentType: "image/jpeg",
        height: view.getUint16(offset + 5),
        width: view.getUint16(offset + 7),
      };
    }

    offset += 2 + length;
  }

  return null;
}

/** Null when the bytes are not a PNG or JPEG this app will store. */
export function readImageInfo(bytes: Uint8Array): ImageInfo | null {
  const info = readPng(bytes) ?? readJpeg(bytes);

  if (!info || info.width < 1 || info.height < 1) {
    return null;
  }

  return info;
}
