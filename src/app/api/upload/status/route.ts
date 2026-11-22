import { isUploadUrl, uploadStatus } from "@/lib/uploads/drive";

// Wie viel einer Datei ist schon bei Google? Der Browser fragt das nach einem
// Abbruch, damit er an der richtigen Stelle weitermacht statt von vorn.

export async function POST(req: Request) {
  let body: { url?: unknown; size?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const size = Number(body.size);
  if (!isUploadUrl(body.url) || !Number.isSafeInteger(size) || size <= 0) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  try {
    return Response.json(await uploadStatus(body.url, size));
  } catch (e) {
    console.error("upload status", e);
    return Response.json({ error: "storage not reachable" }, { status: 502 });
  }
}
