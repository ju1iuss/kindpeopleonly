// Gäste-Uploads nach dem Event: erlaubte Dateien und Grenzen.
// Wird von der Upload-Seite (Browser) und der API (Server) genutzt.

export const MAX_FILE_BYTES = 10 * 1024 ** 3; // 10 GB pro Datei

const BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  heic: "image/heic",
  heif: "image/heif",
  webp: "image/webp",
  gif: "image/gif",
  dng: "image/x-adobe-dng",
  mov: "video/quicktime",
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  hevc: "video/hevc",
  "3gp": "video/3gpp",
  webm: "video/webm",
  avi: "video/x-msvideo",
};

/** MIME-Typ für Fotos und Videos, sonst `null`. Manche Handys liefern keinen Typ, dann zählt die Endung. */
export function mediaType(name: string, type: string): string | null {
  if (/^(image|video)\/[\w.+-]+$/i.test(type)) return type.toLowerCase();
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return BY_EXTENSION[ext] ?? null;
}

export const isVideo = (type: string) => type.startsWith("video/");

export function cleanInsta(value: unknown): string {
  return String(value ?? "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9._]/g, "")
    .slice(0, 30);
}

export function formatBytes(n: number): string {
  if (n < 1024 ** 2) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
