import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/auth";
import { ago, int } from "@/lib/admin/data";
import { Card, Empty, Icon, Notice, PageHead, Stat } from "@/components/admin/ui";
import { formatBytes, isVideo } from "@/lib/uploads/media";
import { UPLOAD_SESSIONS, driveFolderUrl, isOpen, sessionLabel } from "@/lib/uploads/sessions";
import { isDriveConfigured, listFolder, type DriveFile } from "@/lib/uploads/drive";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = { title: "Gäste-Uploads" };

const duration = (ms?: string) => {
  if (!ms) return null;
  const s = Math.round(Number(ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export default async function UploadsPage() {
  await requireAdmin();
  const head = <PageHead title="Gäste-Uploads" sub="Fotos und Videos, die Gäste nach dem Event hochladen. Sie landen im Drive unter sessionXXX/GÄSTE-UPLOADS." />;

  if (!isDriveConfigured()) {
    return (
      <>
        {head}
        <Notice title="Google Drive ist noch nicht verbunden">
          In Vercel fehlt <code>GOOGLE_SERVICE_ACCOUNT</code>. Bis dahin kann niemand hochladen.
        </Notice>
      </>
    );
  }

  const sessions = await Promise.all(
    [...UPLOAD_SESSIONS].reverse().map(async (s) => {
      try {
        return { s, files: await listFolder(s.folderId), error: null };
      } catch (e) {
        return { s, files: [] as DriveFile[], error: e instanceof Error ? e.message : String(e) };
      }
    }),
  );

  return (
    <>
      {head}
      {sessions.map(({ s, files, error }) => {
        const videos = files.filter((f) => isVideo(f.mimeType));
        const bytes = files.reduce((a, f) => a + Number(f.size ?? 0), 0);
        const people = new Set(files.map((f) => f.appProperties?.kpo_insta).filter(Boolean));
        const link = `${siteConfig.url}/${s.slug}/upload`;
        return (
          <section key={s.slug} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="grid kpis">
              <Stat label={`${sessionLabel(s.slug)} · ${s.title}`} value={int(files.length)} sub={files[0] ? `zuletzt ${ago(files[0].createdTime)}` : "noch nichts"} />
              <Stat label="Videos" value={int(videos.length)} sub={`${int(files.length - videos.length)} Fotos`} />
              <Stat label="Größe" value={formatBytes(bytes)} sub={`${int(people.size)} mit Insta-Name`} />
            </div>

            <Card
              title="Dateien"
              sub={isOpen(s) ? `Upload offen bis ${s.closes.split("-").reverse().join(".")}` : "Upload geschlossen"}
              action={
                <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                  <a className="up-link" href={link} target="_blank" rel="noreferrer">
                    <Icon name="external" /> {link.replace(/^https:\/\/(www\.)?/, "")}
                  </a>
                  <a className="up-link" href={driveFolderUrl(s.folderId)} target="_blank" rel="noreferrer">
                    <Icon name="external" /> Im Drive öffnen
                  </a>
                </div>
              }
            >
              {error ? (
                <Notice title="Drive nicht erreichbar">{error}</Notice>
              ) : files.length ? (
                <div className="up-grid">
                  {files.map((f) => {
                    const video = isVideo(f.mimeType);
                    const insta = f.appProperties?.kpo_insta;
                    return (
                      <a key={f.id} className="up-tile" href={f.webViewLink ?? driveFolderUrl(s.folderId)} target="_blank" rel="noreferrer" title={f.name}>
                        <Icon name={video ? "video" : "photo"} />
                        {f.hasThumbnail && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={`/admin/uploads/thumb/${f.id}`} alt="" loading="lazy" decoding="async" />
                        )}
                        {video && <span className="up-badge">{duration(f.videoMediaMetadata?.durationMillis) ?? "Video"}</span>}
                        <span className="up-meta">
                          <b>{insta ? `@${insta}` : "Gast"}</b>
                          <span>
                            {ago(f.createdTime)} · {formatBytes(Number(f.size ?? 0))}
                          </span>
                        </span>
                      </a>
                    );
                  })}
                </div>
              ) : (
                <Empty title="Noch keine Uploads">
                  Link für die Story: <code>{link.replace(/^https:\/\//, "")}</code>
                </Empty>
              )}
            </Card>
          </section>
        );
      })}
    </>
  );
}
