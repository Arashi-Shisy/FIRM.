// The gzip payload is base64, so its string length is its byte count.
// Allow one megabit/s plus a fixed request/serialization margin; bound waits.
// Preserve the existing short request limits for metadata and tombstones.
export const cloudTransferMaxMs = 180_000;
export function cloudUploadTimeout(gzipBytes: number) {
  return Math.min(
    cloudTransferMaxMs,
    15_000 + Math.ceil(Math.max(0, gzipBytes) / 125),
  );
}
