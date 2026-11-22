import { createSign } from "node:crypto";
import { DRIVE_ID } from "@/lib/uploads/sessions";

// Google Drive über ein Dienstkonto (nur Server). Das Dienstkonto ist Mitglied
// der geteilten Ablage "Forever Content Hub". Schlüssel in Vercel als
//   GOOGLE_SERVICE_ACCOUNT = Inhalt der JSON-Schlüsseldatei (roh oder base64)
//
// Ablauf beim Hochladen: Der Server startet pro Datei eine "resumable" Upload-Session
// bei Google und gibt nur deren URL an den Browser. Der Browser schickt die Datei in
// Stücken direkt zu Google (nicht über Vercel) und kann nach einem Abbruch weitermachen.

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/drive";
const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";

type Key = { client_email: string; private_key: string };

function readKey(): Key | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  try {
    const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const k = JSON.parse(json) as Partial<Key>;
    if (!k.client_email || !k.private_key) return null;
    return { client_email: k.client_email, private_key: k.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

export const isDriveConfigured = () => readKey() !== null;
export const serviceAccountEmail = () => readKey()?.client_email ?? null;

let cached: { token: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const key = readKey();
  if (!key) throw new Error("GOOGLE_SERVICE_ACCOUNT fehlt");
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iss: key.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key, "base64url");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Google-Anmeldung ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: json.access_token, until: Date.now() + json.expires_in * 1000 };
  return json.access_token;
}

/** Startet eine Upload-Session. `origin` muss die Seite sein, von der der Browser hochlädt (CORS). */
export async function startUpload(o: {
  folderId: string;
  name: string;
  mimeType: string;
  size: number;
  origin: string;
  props: Record<string, string>;
}): Promise<string> {
  const token = await accessToken();
  const res = await fetch(`${UPLOAD}?uploadType=resumable&supportsAllDrives=true&fields=id`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json; charset=UTF-8",
      "x-upload-content-type": o.mimeType,
      "x-upload-content-length": String(o.size),
      origin: o.origin,
    },
    body: JSON.stringify({ name: o.name, parents: [o.folderId], mimeType: o.mimeType, appProperties: o.props }),
    cache: "no-store",
  });
  const location = res.headers.get("location");
  if (!res.ok || !location) throw new Error(`Drive-Upload-Start ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return location;
}

/** Nur echte Drive-Upload-URLs (kein beliebiger Server). */
export function isUploadUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2000) return false;
  try {
    const u = new URL(value);
    return u.origin === "https://www.googleapis.com" && u.pathname === "/upload/drive/v3/files" && u.searchParams.has("upload_id");
  } catch {
    return false;
  }
}

export type UploadState = { state: "partial"; offset: number } | { state: "done" } | { state: "gone" };

/** Fragt Google, wie viele Bytes einer Session schon angekommen sind. */
export async function uploadStatus(url: string, size: number): Promise<UploadState> {
  const res = await fetch(url, {
    method: "PUT",
    headers: { authorization: `Bearer ${await accessToken()}`, "content-range": `bytes */${size}` },
    body: "",
    redirect: "manual",
    cache: "no-store",
  });
  if (res.status === 200 || res.status === 201) return { state: "done" };
  if (res.status === 308) {
    const m = res.headers.get("range")?.match(/bytes=0-(\d+)/);
    return { state: "partial", offset: m ? Number(m[1]) + 1 : 0 };
  }
  if (res.status === 404 || res.status === 410) return { state: "gone" };
  throw new Error(`Drive-Status ${res.status}`);
}

export type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime: string;
  webViewLink?: string;
  hasThumbnail?: boolean;
  appProperties?: Record<string, string>;
  videoMediaMetadata?: { durationMillis?: string };
};

export async function listFolder(folderId: string): Promise<DriveFile[]> {
  const token = await accessToken();
  const files: DriveFile[] = [];
  let pageToken: string | undefined;
  do {
    const q = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`,
      corpora: "drive",
      driveId: DRIVE_ID,
      includeItemsFromAllDrives: "true",
      supportsAllDrives: "true",
      pageSize: "1000",
      orderBy: "createdTime desc",
      fields: "nextPageToken,files(id,name,mimeType,size,createdTime,webViewLink,hasThumbnail,appProperties,videoMediaMetadata(durationMillis))",
    });
    if (pageToken) q.set("pageToken", pageToken);
    const res = await fetch(`${API}?${q}`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
    if (!res.ok) throw new Error(`Drive-Liste ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = (await res.json()) as { files: DriveFile[]; nextPageToken?: string };
    files.push(...json.files);
    pageToken = json.nextPageToken;
  } while (pageToken && files.length < 5000);
  return files;
}

/** Vorschaubild einer Datei (für /admin), oder `null`, wenn Drive noch keins hat. */
export async function thumbnail(fileId: string, size = 480): Promise<Response | null> {
  const token = await accessToken();
  const meta = await fetch(`${API}/${encodeURIComponent(fileId)}?fields=thumbnailLink&supportsAllDrives=true`, {
    headers: { authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!meta.ok) return null;
  const link = ((await meta.json()) as { thumbnailLink?: string }).thumbnailLink;
  if (!link) return null;
  const res = await fetch(link.replace(/=s\d+$/, `=s${size}`), { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  return res.ok ? res : null;
}
