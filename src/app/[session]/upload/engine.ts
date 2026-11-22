// Upload einer Datei direkt zu Google Drive, in Stücken und wiederaufnehmbar.
//  - Der Server startet die Upload-Session (/api/upload/start), der Browser schickt die Bytes.
//  - Nach jedem Abbruch (Funklöcher, Bildschirm aus, App gewechselt) fragt er Google, wie viel
//    schon angekommen ist (/api/upload/status), und macht dort weiter.
//  - Die Session-URL steht im localStorage: Wählt jemand dieselbe Datei nach einem Neuladen
//    nochmal aus, geht es an derselben Stelle weiter; fertige Dateien werden nicht doppelt geladen.

const CHUNK = 8 * 1024 * 1024; // Vielfaches von 256 KB (Vorgabe von Google)
const STALL_MS = 45_000; // so lange ohne Fortschritt gilt die Verbindung als tot
const MAX_FAILURES = 10; // danach pausiert die Datei und wartet auf "Nochmal" oder Netz
const SESSION_DAYS = 6; // Google hält eine Upload-Session eine Woche

export class FatalUpload extends Error {}
export class StuckUpload extends Error {}

type Saved = { url?: string; done?: boolean; at: number };
type State = { state: "partial"; offset: number } | { state: "done" } | { state: "gone" };

const keyOf = (session: string, f: File) => `kpo-upload:${session}:${f.name}:${f.size}:${f.lastModified}`;

function load(key: string): Saved | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as Saved) : null;
  } catch {
    return null;
  }
}

function save(key: string, v: Saved | null) {
  try {
    if (v) localStorage.setItem(key, JSON.stringify(v));
    else localStorage.removeItem(key);
  } catch {
    // privater Modus: dann eben ohne Merken
  }
}

export const fileKey = keyOf;
export const alreadyUploaded = (session: string, f: File) => load(keyOf(session, f))?.done === true;

async function post<T>(path: string, body: object): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  try {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    const json = (await res.json().catch(() => ({}))) as T & { error?: string };
    return res.ok ? { ok: true, data: json } : { ok: false, status: res.status, error: json.error ?? `error ${res.status}` };
  } catch {
    return { ok: false, status: 0, error: "no connection" };
  }
}

/** Ein Stück per PUT. `next` = erstes noch fehlendes Byte, falls Google es mitteilt. */
function putChunk(url: string, blob: Blob, start: number, total: number, onLoaded: (n: number) => void): Promise<{ status: number; next: number | null }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    let last = Date.now();
    const watchdog = setInterval(() => {
      if (Date.now() - last > STALL_MS) xhr.abort();
    }, 5000);
    const finish = (status: number, next: number | null) => {
      clearInterval(watchdog);
      resolve({ status, next });
    };
    xhr.upload.onprogress = (e) => {
      last = Date.now();
      onLoaded(e.loaded);
    };
    xhr.onload = () => {
      // getAllResponseHeaders enthält nur freigegebene Header und meckert nicht in der Konsole.
      const m = xhr.getAllResponseHeaders().match(/^range:\s*bytes=0-(\d+)/im);
      finish(xhr.status, m ? Number(m[1]) + 1 : null);
    };
    xhr.onerror = xhr.onabort = xhr.ontimeout = () => finish(0, null);
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Range", `bytes ${start}-${start + blob.size - 1}/${total}`);
    xhr.send(blob);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const backoff = (n: number) => [1, 2, 4, 8, 15][n - 1] * 1000 || 30_000;

function online(): Promise<void> {
  if (typeof navigator === "undefined" || navigator.onLine !== false) return Promise.resolve();
  return new Promise((r) => window.addEventListener("online", () => r(), { once: true }));
}

export async function uploadFile(o: {
  session: string;
  file: File;
  type: string;
  insta: string;
  onProgress: (sent: number) => void;
  onRetry: () => void;
}): Promise<"done" | "skipped"> {
  const { file } = o;
  const size = file.size;
  const key = keyOf(o.session, file);
  const saved = load(key);
  if (saved?.done) return "skipped";

  let url = saved?.url && Date.now() - saved.at < SESSION_DAYS * 86_400_000 ? saved.url : undefined;
  let check = !!url; // erst fragen, wie weit Google schon ist
  let offset = 0;
  let failures = 0;

  for (;;) {
    try {
      if (!url) {
        const r = await post<{ url: string }>("/api/upload/start", { session: o.session, name: file.name, size, type: o.type, insta: o.insta });
        if (!r.ok) {
          if ([400, 403, 404, 410, 413, 415].includes(r.status)) throw new FatalUpload(r.error);
          throw new Error(r.error);
        }
        url = r.data.url;
        offset = 0;
        check = false;
        save(key, { url, at: Date.now() });
      }

      if (check) {
        const r = await post<State>("/api/upload/status", { url, size });
        if (!r.ok) throw new Error(r.error);
        if (r.data.state === "done") break;
        if (r.data.state === "gone") {
          url = undefined;
          save(key, null);
          continue;
        }
        offset = r.data.offset;
        check = false;
        o.onProgress(offset);
      }

      const r = await putChunk(url, file.slice(offset, Math.min(offset + CHUNK, size)), offset, size, (n) => o.onProgress(offset + n));
      if (r.status === 200 || r.status === 201) break;
      if (r.status === 308) {
        failures = 0;
        if (r.next !== null) {
          offset = r.next;
          o.onProgress(offset);
        } else {
          check = true;
        }
        continue;
      }
      if (r.status === 404 || r.status === 410) {
        // Session abgelaufen: neu starten
        url = undefined;
        save(key, null);
      }
      throw new Error(r.status ? `error ${r.status}` : "connection lost");
    } catch (e) {
      if (e instanceof FatalUpload) throw e;
      failures += 1;
      if (failures > MAX_FAILURES) throw new StuckUpload("paused");
      o.onRetry();
      await sleep(backoff(failures));
      await online();
      check = !!url;
    }
  }

  save(key, { done: true, at: Date.now() });
  o.onProgress(size);
  return "done";
}
