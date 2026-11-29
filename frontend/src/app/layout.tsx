import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { ToastProvider } from "@/components/Toast";
import { SITE, SITE_URL } from "@/lib/site";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-sans-loaded",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});
const jetBrainsMono = JetBrains_Mono({
  variable: "--font-mono-loaded",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE.name,
  title: {
    default: `${SITE.name}: AI job search, tailored resumes and recruiter outreach`,
    template: `%s · ${SITE.name}`,
  },
  description: SITE.description,
  keywords: [...SITE.keywords],
  authors: [{ name: SITE.name, url: SITE_URL }],
  creator: SITE.name,
  publisher: SITE.name,
  formatDetection: { email: false, address: false, telephone: false },
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: SITE.name,
    title: `${SITE.name}: find jobs, tailor your resume, reach the recruiter`,
    description: SITE.description,
    url: SITE_URL,
    locale: "en_IN",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: `${SITE.name} job search` }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE.name}: AI job search`,
    description: SITE.description,
    images: ["/opengraph-image"],
  },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large" } },
  icons: { icon: "/icon.svg", apple: "/apple-icon.png" },
  manifest: "/manifest.webmanifest",
  category: "business",
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f6f4" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${plusJakarta.variable} ${jetBrainsMono.variable}`}>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var m=localStorage.getItem("color-scheme");if(m==="light"||m==="dark"){var e=document.querySelector('meta[name="color-scheme"]');if(e)e.content=m}}catch{}`,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "Organization",
                  "@id": `${SITE_URL}/#org`,
                  name: SITE.name,
                  url: SITE_URL,
                  logo: `${SITE_URL}/icon.svg`,
                  email: SITE.email,
                },
                {
                  "@type": "WebSite",
                  "@id": `${SITE_URL}/#website`,
                  url: SITE_URL,
                  name: SITE.name,
                  description: SITE.description,
                  inLanguage: "en-IN",
                  publisher: { "@id": `${SITE_URL}/#org` },
                },
                {
                  "@type": "SoftwareApplication",
                  name: SITE.name,
                  applicationCategory: "BusinessApplication",
                  operatingSystem: "Web, Chrome",
                  url: SITE_URL,
                  description: SITE.description,
                  // Keep in step with the default coin packs (backend agent/coins.py DEFAULT_PACKS).
                  offers: [
                    { "@type": "Offer", name: "Free (welcome coins)", price: "0", priceCurrency: "INR" },
                    { "@type": "Offer", name: "Starter: 450 coins", price: "99", priceCurrency: "INR" },
                    { "@type": "Offer", name: "Popular: 1,000 coins", price: "199", priceCurrency: "INR" },
                    { "@type": "Offer", name: "Pro: 2,700 coins", price: "499", priceCurrency: "INR" },
                  ],
                },
              ],
            }).replace(/</g, "\\u003c"),
          }}
        />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
