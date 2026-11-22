import { MAX_FILE_BYTES, cleanInsta, mediaType } from "@/lib/uploads/media";
import { findSession, isOpen } from "@/lib/uploads/sessions";
import { isDriveConfigured, startUpload } from "@/lib/uploads/drive";

// Startet einen Gäste-Upload: prüft Session, Typ und Größe und gibt die
// Google-Upload-URL zurück. Die Datei selbst geht vom Browser direkt zu Google.

const fail = (status: number, error: string) => Response.json({ error }, { status });

// Grobe Bremse gegen Spam, pro Server-Instanz.
const hits = new Map<string, { n: number; reset: number }>();
function limited(ip: string): boolean {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || h.reset < now) {
    hits.set(ip, { n: 1, reset: now + 60 * 60 * 1000 });
    if (hits.size > 5000) hits.clear();
    return false;
  }
  h.n += 1;
  return h.n > 500;
}

/** Nur von unserer eigenen Seite (gleicher Host). */
function sameOrigin(req: Request): string | null {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return null;
  try {
    return new URL(origin).host === host ? origin : null;
  } catch {
    return null;
  }
}

const stamp = () => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}.${p.minute}.${p.second}`;
};

export async function POST(req: Request) {
  const origin = sameOrigin(req);
  if (!origin) return fail(403, "forbidden");

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return fail(400, "bad request");
  }

  const session = findSession(String(body.session ?? ""));
  if (!session) return fail(404, "unknown night");
  if (!isOpen(session)) return fail(410, "uploads for this night are closed");

  const original = String(body.name ?? "file").replace(/[\u0000-\u001f/\\]/g, "").trim().slice(0, 120) || "file";
  const size = Number(body.size);
  if (!Number.isSafeInteger(size) || size <= 0) return fail(400, "empty file");
  if (size > MAX_FILE_BYTES) return fail(413, "too large (max 10 GB)");
  const type = mediaType(original, String(body.type ?? ""));
  if (!type) return fail(415, "only photos and videos");

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (limited(ip)) return fail(429, "too many uploads, try again later");
  if (!isDriveConfigured()) return fail(503, "uploads are not ready yet");

  const insta = cleanInsta(body.insta);
  try {
    const url = await startUpload({
      folderId: session.folderId,
      name: `${stamp()} ${insta ? `@${insta}` : "guest"} ${original}`,
      mimeType: type,
      size,
      origin,
      props: { kpo_session: session.slug, ...(insta ? { kpo_insta: insta } : {}) },
    });
    return Response.json({ url });
  } catch (e) {
    console.error("upload start", e);
    return fail(502, "storage not reachable, retrying");
  }
}
