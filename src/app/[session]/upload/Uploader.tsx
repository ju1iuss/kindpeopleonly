"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { KpoText } from "@/components/KpoText";
import { MAX_FILE_BYTES, cleanInsta, formatBytes, isVideo, mediaType } from "@/lib/uploads/media";
import { FatalUpload, alreadyUploaded, fileKey, uploadFile } from "./engine";

type Status = "queued" | "uploading" | "retrying" | "paused" | "done" | "skipped" | "failed";
type Item = { id: number; file: File; type: string; status: Status; sent: number; note?: string; thumb?: string };

const PARALLEL = 2;
const ACTIVE: Status[] = ["queued", "uploading", "retrying"];
let nextId = 1;

export function Uploader({ session }: { session: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [insta, setInsta] = useState("");
  const [showInsta, setShowInsta] = useState(false);
  // Aktueller Stand für die Upload-Callbacks (State selbst ist dort veraltet).
  const instaRef = useRef("");
  const latest = useRef<Item[]>([]);
  const running = useRef(new Set<number>());
  const thumbs = useRef<string[]>([]);

  function commit(next: Item[]) {
    latest.current = next;
    setItems(next);
  }

  function update(id: number, patch: Partial<Item>) {
    commit(latest.current.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  }

  function pump() {
    for (const item of latest.current) {
      if (running.current.size >= PARALLEL) return;
      if (item.status === "queued" && !running.current.has(item.id)) run(item);
    }
  }

  function run(item: Item) {
    running.current.add(item.id);
    update(item.id, { status: "uploading", note: undefined });
    let painted = 0;
    uploadFile({
      session,
      file: item.file,
      type: item.type,
      // Name zum Start der Datei: wer ihn nach der Auswahl einträgt, hat ihn noch an allen wartenden Dateien.
      insta: cleanInsta(instaRef.current),
      onProgress: (sent) => {
        const now = performance.now();
        if (now - painted < 150 && sent < item.file.size) return;
        painted = now;
        update(item.id, { sent, status: "uploading" });
      },
      onRetry: () => update(item.id, { status: "retrying" }),
    })
      .then((outcome) => update(item.id, { status: outcome, sent: item.file.size }))
      .catch((e: unknown) => update(item.id, e instanceof FatalUpload ? { status: "failed", note: e.message } : { status: "paused" }))
      .finally(() => {
        running.current.delete(item.id);
        pump();
      });
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const seen = new Set(latest.current.filter((i) => i.status !== "failed").map((i) => fileKey(session, i.file)));
    const added: Item[] = [];
    for (const file of Array.from(list)) {
      const key = fileKey(session, file);
      if (seen.has(key)) continue;
      seen.add(key);
      const type = mediaType(file.name, file.type);
      const base = { id: nextId++, file, type: type ?? "", sent: 0 };
      if (!type) added.push({ ...base, status: "failed", note: "not a photo or video" });
      else if (file.size === 0) added.push({ ...base, status: "failed", note: "empty file" });
      else if (file.size > MAX_FILE_BYTES) added.push({ ...base, status: "failed", note: "too large (max 10 GB)" });
      else if (alreadyUploaded(session, file)) added.push({ ...base, status: "skipped", sent: file.size });
      else {
        const thumb = type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
        if (thumb) thumbs.current.push(thumb);
        added.push({ ...base, status: "queued", thumb });
      }
    }
    commit([...latest.current, ...added]);
    pump();
  }

  function resume() {
    if (!latest.current.some((i) => i.status === "paused")) return;
    commit(latest.current.map((i) => (i.status === "paused" ? { ...i, status: "queued" } : i)));
    pump();
  }

  // Netz wieder da oder Seite wieder sichtbar: pausierte Dateien weiterladen.
  const onWake = useEffectEvent(() => resume());
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && onWake();
    window.addEventListener("online", onWake);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onWake);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    const list = thumbs.current;
    return () => list.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const busy = items.some((i) => ACTIVE.includes(i.status));
  const paused = items.some((i) => i.status === "paused");

  // Während des Uploads: Bildschirm anlassen und vor dem Schließen warnen.
  useEffect(() => {
    if (!busy) return;
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    const grab = async () => {
      try {
        const l = await navigator.wakeLock?.request("screen");
        if (alive) lock = l ?? null;
        else void l?.release();
      } catch {
        // nicht unterstützt oder abgelehnt
      }
    };
    void grab();
    const onVisible = () => document.visibilityState === "visible" && void grab();
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("beforeunload", warn);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("beforeunload", warn);
      void lock?.release().catch(() => {});
    };
  }, [busy]);

  const queue = items.filter((i) => i.status !== "failed");
  const doneCount = queue.filter((i) => i.status === "done" || i.status === "skipped").length;
  const total = queue.reduce((a, i) => a + i.file.size, 0);
  const sent = queue.reduce((a, i) => a + Math.min(i.sent, i.file.size), 0);
  const pct = total ? Math.floor((sent / total) * 100) : 0;
  const finished = doneCount > 0 && !busy && !paused;

  return (
    <section className="mt-6 flex flex-1 flex-col">
      {finished && (
        <div className="mb-8 text-center" role="status">
          <p className="text-[44px] leading-[0.9]">
            <KpoText text="Thank you" />
          </p>
          <p className="mt-3 font-light text-muted">
            {doneCount === 1 ? "your file arrived." : `all ${doneCount} files arrived.`}
          </p>
        </div>
      )}

      <input
        id="kpo-files"
        type="file"
        accept="image/*,video/*"
        multiple
        className="sr-only"
        onChange={(e) => {
          addFiles(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />
      <label
        htmlFor="kpo-files"
        className={
          finished
            ? "mt-4 flex h-14 cursor-pointer items-center justify-center rounded-full border border-[#757575] text-[14px] font-bold uppercase tracking-[0.02em] text-ink"
            : "btn-accent mt-4 flex h-14 cursor-pointer items-center justify-center rounded-full text-[14px] font-bold uppercase tracking-[0.02em]"
        }
      >
        {finished ? "Upload more" : items.length ? "Add more" : "Choose photos & videos"}
      </label>

      {showInsta ? (
        <label className="mt-3 flex h-11 items-center rounded-full bg-surface px-4 text-[15px] focus-within:ring-1 focus-within:ring-[#757575]">
          <span className="text-muted">@</span>
          <input
            value={insta}
            onChange={(e) => {
              setInsta(e.currentTarget.value);
              instaRef.current = e.currentTarget.value;
            }}
            aria-label="your instagram (optional)"
            placeholder="your instagram, so we can tag you"
            autoFocus
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            maxLength={31}
            style={{ outline: "none" }}
            className="ml-1 h-full min-w-0 flex-1 bg-transparent text-[16px] text-ink placeholder:text-[#757575]"
          />
        </label>
      ) : (
        <button type="button" onClick={() => setShowInsta(true)} className="mt-3 self-center text-[13px] font-light text-muted underline underline-offset-2">
          + add your instagram (optional)
        </button>
      )}

      <p className="mt-3 text-center text-[12px] font-light leading-[1.5] text-[#757575]">
        by uploading you allow us to share your photos and videos on our channels.{" "}
        <a href="/datenschutz" className="underline underline-offset-2">
          privacy
        </a>
      </p>

      {items.length > 0 && (
        <ul className="mt-6 border-t border-line">
          {items.map((i) => (
            <Row key={i.id} item={i} onRetry={resume} />
          ))}
        </ul>
      )}

      {(busy || paused) && (
        <div className="sticky bottom-0 -mx-4 mt-auto bg-gradient-to-t from-bg from-60% to-transparent px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-6" role="status" aria-live="polite">
          <div className="rounded-[20px] bg-surface p-4">
            <div className="flex items-baseline justify-between gap-3 text-[15px]">
              <span>{paused && !busy ? "connection lost" : `${doneCount} of ${queue.length} done`}</span>
              <span className="tabular-nums text-muted">{pct} %</span>
            </div>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-line">
              <span className="block h-full rounded-full bg-ink transition-[width] duration-300" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-[13px] font-light leading-[1.4] text-muted">
                {paused && !busy ? "check your internet, then tap retry. nothing is lost." : "keep this page open until everything is done."}
              </p>
              {paused && !busy && (
                <button type="button" onClick={resume} className="shrink-0 rounded-full border border-[#757575] px-4 py-2 text-[12px] font-bold uppercase">
                  Retry
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function Row({ item, onRetry }: { item: Item; onRetry: () => void }) {
  const pct = Math.floor((Math.min(item.sent, item.file.size) / item.file.size) * 100) || 0;
  const label: Record<Status, string> = {
    queued: "waiting",
    uploading: `${pct} %`,
    retrying: "reconnecting …",
    paused: "paused",
    done: "done",
    skipped: "already sent",
    failed: item.note ?? "failed",
  };
  const ok = item.status === "done" || item.status === "skipped";

  return (
    <li className="flex items-center gap-3 border-b border-line py-3">
      <span className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-surface text-muted">
        {isVideo(item.type) ? <VideoIcon /> : <PhotoIcon />}
        {item.thumb && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.thumb} alt="" className="absolute inset-0 h-full w-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3 text-[14px]">
          <span className="truncate">{item.file.name}</span>
          {item.status === "paused" ? (
            <button type="button" onClick={onRetry} className="shrink-0 text-[13px] font-semibold uppercase underline underline-offset-2">
              retry
            </button>
          ) : (
            <span className={`flex shrink-0 items-center gap-1 tabular-nums ${item.status === "failed" ? "text-ink" : "text-muted"}`}>
              {ok && <CheckIcon />}
              {label[item.status]}
            </span>
          )}
        </span>
        <span className="mt-2 flex items-center gap-3">
          <span className="h-[3px] flex-1 overflow-hidden rounded-full bg-line">
            <span
              className={`block h-full rounded-full transition-[width] duration-300 ${item.status === "failed" ? "bg-accent" : "bg-ink"}`}
              style={{ width: `${item.status === "failed" ? 100 : ok ? 100 : pct}%` }}
            />
          </span>
          <span className="shrink-0 text-[12px] tabular-nums text-[#757575]">{formatBytes(item.file.size)}</span>
        </span>
      </span>
    </li>
  );
}

const svg = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

function PhotoIcon() {
  return (
    <svg {...svg}>
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="m21 16-5-5-9 8.5" />
    </svg>
  );
}

function VideoIcon() {
  return (
    <svg {...svg}>
      <rect x="2.5" y="6" width="13.5" height="12" rx="2.5" />
      <path d="m16 10.5 5.5-3v9l-5.5-3" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg {...svg} width={14} height={14} strokeWidth={2.4}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}
