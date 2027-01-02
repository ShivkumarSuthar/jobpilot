import type { Metadata, Viewport } from "next";
import { Cal_Sans, Golos_Text } from "next/font/google";
import localFont from "next/font/local";
import { AnalyticsScripts } from "@/components/AnalyticsScripts";
import { Suspense } from "react";
import { CookieConsent } from "@/components/CookieConsent";
import { MotionObserver } from "@/components/MotionObserver";
import { NavProgress } from "@/components/NavProgress";
import { ThemeSync } from "@/components/ThemeSync";
import { GlobalErrorCatcher } from "@/components/GlobalErrorCatcher";
import { ReferralCapture } from "@/components/ReferralCapture";
import { ToastProvider } from "@/components/Toast";
import { fetchPublicBootstrap, serializeJsonLd } from "@/lib/seo";
import { SITE, SITE_URL } from "@/lib/site";
import "./globals.css";
import { P, resolvePalette } from "@/lib/palette";

// Body text: Golos Text. Headings: Cal Sans (one weight only). Both are self-hosted by next/font at build time.
const golos = Golos_Text({
  subsets: ["latin", "latin-ext"],
  variable: "--font-sans-loaded",
  display: "swap",
  fallback: ["ui-sans-serif", "system-ui", "-apple-system", "sans-serif"],
});

const calSans = Cal_Sans({
  weight: "400",
  subsets: ["latin", "latin-ext"],
  variable: "--font-display-loaded",
  display: "swap",
  fallback: ["ui-sans-serif", "system-ui", "-apple-system", "sans-serif"],
});

const jetBrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  variable: "--font-mono-loaded",
  weight: "100 800",
  style: "normal",
  display: "swap",
  fallback: ["ui-monospace", "monospace"],
});

export async function generateMetadata(): Promise<Metadata> {
  const boot = await fetchPublicBootstrap();
  const g = boot?.global;
  const brand = g?.brand_name || SITE.name;
  const base = g?.resolved_base_url || SITE_URL;
  const title = g?.default_title || `AI-Powered Job Assistant for India | ${brand}`;
  const description = g?.default_description || SITE.description;
  const ogImg = g?.default_og_image || "/opengraph-image";
  const ogAlt = g?.default_og_image_alt || `${brand} job search`;
  const verification: Metadata["verification"] = {
    other: {
      ...(g?.bing_verification ? { "msvalidate.01": g.bing_verification } : {}),
      "facebook-domain-verification": "l0j0rhq3p0wej0o26071yaaajzfy6r",
    },
  };
  if (g?.google_verification) verification.google = g.google_verification;

  return {
    metadataBase: new URL(base),
    applicationName: brand,
    title: {
      default: title,
      template: `%s · ${brand}`,
    },
    description,
    keywords: [...SITE.keywords],
    authors: [{ name: brand, url: base }],
    creator: brand,
    publisher: brand,
    formatDetection: { email: false, address: false, telephone: false },
    alternates: { canonical: "/" },
    openGraph: {
      type: "website",
      siteName: brand,
      title,
      description,
      url: base,
      locale: g?.default_language?.replace("-", "_") || "en_IN",
      images: [{ url: ogImg, width: 1200, height: 630, alt: ogAlt }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImg],
    },
    robots: {
      index: g ? g.default_index : true,
      follow: g ? g.default_follow : true,
      googleBot: {
        index: g ? g.default_index : true,
        follow: g ? g.default_follow : true,
        "max-image-preview": "large",
      },
    },
    ...(Object.keys(verification).length > 0 ? { verification } : {}),
    icons: {
      icon: [
        { url: "/icon.svg?v=8", type: "image/svg+xml" },
        { url: "/icon-96.png", sizes: "96x96", type: "image/png" },
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      ],
      apple: [{ url: "/apple-icon?v=5", sizes: "180x180", type: "image/png" }],
    },
    manifest: "/manifest.webmanifest",
    category: "business",
  };
}

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: P.bg },
    { media: "(prefers-color-scheme: dark)", color: P.darkBg },
  ],
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const boot = await fetchPublicBootstrap();
  const g = boot?.global;
  const base = g?.resolved_base_url || SITE_URL;
  const brand = g?.brand_name || SITE.name;
  const orgGraph = g?.organization_graph ?? [
    {
      "@type": "Organization",
      "@id": `${base}/#org`,
      name: brand,
      url: base,
      logo: `${base}/icon-512.png`,
    },
    {
      "@type": "WebSite",
      "@id": `${base}/#website`,
      url: base,
      name: brand,
      description: SITE.description,
      inLanguage: "en-IN",
      publisher: { "@id": `${base}/#org` },
    },
  ];

  return (
    <html
      // data-theme is set by the script below before React hydrates
      suppressHydrationWarning
      data-palette={resolvePalette(g?.brand_palette)}
      lang={g?.default_language?.split("-")[0] || "en"}
      className={`${golos.variable} ${calSans.variable} ${jetBrainsMono.variable}`}
    >
      <body className="riso">
        <a
          href="#main-content"
          className="visually-hidden focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-[12px] focus:bg-[var(--deep)] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
        >
          Skip to main content
        </a>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var m=localStorage.getItem("color-scheme");if(m==="light"||m==="dark")document.documentElement.dataset.theme=m}catch{}`,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd({
              "@context": "https://schema.org",
              "@graph": orgGraph,
            }),
          }}
        />
        <ThemeSync />
        <GlobalErrorCatcher />
        <ReferralCapture />
        <AnalyticsScripts
          ga4Id={g?.ga4_measurement_id}
          gtmId={g?.gtm_container_id}
          clarityId={g?.clarity_project_id}
          consentRequired={g?.cookie_consent_required}
          ga4RespectConsent={g?.ga4_respect_consent}
        />
        <Suspense fallback={null}>
          <MotionObserver />
          <NavProgress />
        </Suspense>
        <ToastProvider>{children}</ToastProvider>
        <CookieConsent required={g?.cookie_consent_required} />
      </body>
    </html>
  );
}
