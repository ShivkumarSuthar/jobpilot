import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { SITE_TAG } from "@/lib/siteFetch";

/* POST /site-refresh: the backend calls this after an admin saved something the public pages show
   (backend/agent/site_refresh.py), so they can be kept for a day and still be up to date at once.
   Nothing is built here: each page is built again on its next visit. */

const digest = (s: string) => createHash("sha256").update(s).digest();

export async function POST(req: Request) {
  const secret = process.env.SITE_REFRESH_SECRET ?? "";
  if (!secret) return Response.json({ detail: "SITE_REFRESH_SECRET is not set" }, { status: 503 });
  if (!timingSafeEqual(digest(req.headers.get("x-refresh-secret") ?? ""), digest(secret)))
    return Response.json({ detail: "Wrong secret" }, { status: 403 });
  revalidateTag(SITE_TAG);
  return Response.json({ ok: true });
}
