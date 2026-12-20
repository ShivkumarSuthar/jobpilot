import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";
import { BRAND } from "@/lib/palette";
import { EXTENSION_ONLY } from "@/lib/siteMode";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE.name,
    short_name: SITE.name,
    description: SITE.description,
    start_url: EXTENSION_ONLY ? "/" : "/dashboard",
    display: "standalone",
    background_color: BRAND.white,
    theme_color: BRAND.ink,
    icons: [
      { src: "/icon.svg?v=8", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
