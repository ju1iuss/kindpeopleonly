import { cookies } from "next/headers";
import { COOKIE, isValidToken } from "@/lib/admin/session";
import { thumbnail } from "@/lib/uploads/drive";

// Vorschaubild aus dem Drive für /admin/uploads. Nur mit Admin-Cookie.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isValidToken((await cookies()).get(COOKIE)?.value)) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  if (!/^[\w-]{10,100}$/.test(id)) return new Response("Bad request", { status: 400 });
  try {
    const res = await thumbnail(id);
    if (!res) return new Response(null, { status: 404 });
    return new Response(res.body, {
      headers: {
        "content-type": res.headers.get("content-type") ?? "image/jpeg",
        "cache-control": "private, max-age=86400",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
