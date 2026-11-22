// Upload-Seiten nach dem Event: www.kindpeopleonly.com/<slug>/upload
// Neue Session: im Drive-Ordner der Session (Forever Content Hub/2026/sessionXXX)
// einen Unterordner "GÄSTE-UPLOADS" anlegen und hier mit seiner ID eintragen.
// Nur der Server kennt die Ordner-IDs; die Gäste sehen keine Dateien.

export type UploadSession = {
  slug: string;
  title: string;
  place: string;
  /** Event-Tag */
  date: string;
  /** Letzter Tag, an dem Gäste hochladen können (Berlin) */
  closes: string;
  /** Ordner GÄSTE-UPLOADS im Drive */
  folderId: string;
};

/** Geteilte Ablage "Forever Content Hub" */
export const DRIVE_ID = "0AL1vbriIzdT1Uk9PVA";

export const UPLOAD_SESSIONS: UploadSession[] = [
  {
    slug: "session012",
    title: "2026 Closing",
    place: "DOM",
    date: "2026-11-21",
    closes: "2026-12-21",
    folderId: "1JHll4cS8E7fnhpVzTg0D8ZMXV_hE6hqQ",
  },
];

export const findSession = (slug: string) => UPLOAD_SESSIONS.find((s) => s.slug === slug);

const berlinDay = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export const isOpen = (s: UploadSession) => berlinDay() <= s.closes;

/** "session012" -> "Session 012" */
export const sessionLabel = (slug: string) => slug.replace(/^session/i, "Session ");

export const driveFolderUrl = (id: string) => `https://drive.google.com/drive/folders/${id}`;
