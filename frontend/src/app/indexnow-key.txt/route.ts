import { fetchPublicBootstrap } from "@/lib/seo";

export const revalidate = 86400;

export async function GET() {
  const boot = await fetchPublicBootstrap();
  const key = (boot?.global.indexnow_key || "").trim();
  if (!key) {
    return new Response("IndexNow key not configured", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(key, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
