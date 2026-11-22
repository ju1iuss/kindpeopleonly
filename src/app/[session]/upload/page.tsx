import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KpoText } from "@/components/KpoText";
import { UPLOAD_SESSIONS, findSession, isOpen, sessionLabel } from "@/lib/uploads/sessions";
import { Uploader } from "./Uploader";

// Gäste laden nach dem Event ihre Fotos und Videos hoch (Link in der Insta-Story).
// Kein Login. Die Dateien landen im Drive (GÄSTE-UPLOADS), sehen kann sie nur das Team.

export const revalidate = 3600;
export const dynamicParams = false;

type Props = { params: Promise<{ session: string }> };

export function generateStaticParams() {
  return UPLOAD_SESSIONS.map((s) => ({ session: s.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = findSession((await params).session);
  if (!s) return {};
  const title = `Upload · ${sessionLabel(s.slug)}`;
  return {
    title,
    description: `Send us your best photos and videos from ${s.title}.`,
    robots: { index: false, follow: false },
    alternates: { canonical: `/${s.slug}/upload` },
    openGraph: { title, description: `Send us your best photos and videos from ${s.title}.` },
  };
}

export default async function UploadPage({ params }: Props) {
  const s = findSession((await params).session);
  if (!s) notFound();
  const [, m, d] = s.date.split("-");

  return (
    <main lang="en" className="mx-auto flex min-h-[100dvh] w-full max-w-[480px] flex-col px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(32px,env(safe-area-inset-top))]">
      <header className="flex flex-col items-center text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/logo.png" alt="kindpeopleonly" style={{ width: 112, height: "auto" }} />
        <h1 className="mt-8 text-[56px] leading-[0.9]">
          <KpoText text={sessionLabel(s.slug)} />
        </h1>
        <p className="mt-3 bg-accent px-2 py-1 text-[12px] font-semibold uppercase leading-none tracking-[0.08em] text-accent-ink">
          {`${d}.${m}. · ${s.place}`}
        </p>
        <p className="mt-6 max-w-[34ch] text-[16px] font-light leading-[1.5] text-muted">
          {isOpen(s)
            ? `send us your best photos and videos from ${s.title.toLowerCase()}. only our team sees them. the best ones end up in our story.`
            : `uploads for ${s.title.toLowerCase()} are closed. thanks for being there.`}
        </p>
        {isOpen(s) && (
          <p className="mt-4 max-w-[30ch] text-balance text-[16px] font-semibold leading-[1.4] text-ink">
            the best video wins 2 guest list tickets for our next night.
          </p>
        )}
      </header>

      {isOpen(s) && (
        <>
          <Uploader session={s.slug} />
          <footer className="mt-12 text-center text-[12px] font-light leading-[1.5] text-[#757575]">
            by uploading you allow us to share your photos and videos on our channels.{" "}
            <a href="/datenschutz" className="whitespace-nowrap text-muted" style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>
              privacy terms
            </a>
          </footer>
        </>
      )}
    </main>
  );
}
