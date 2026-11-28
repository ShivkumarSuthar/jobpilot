import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ToastProvider } from "@/components/Toast";
import { SITE, SITE_URL } from "@/lib/site";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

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
  themeColor: "#0a0a0a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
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
                  offers: [
                    { "@type": "Offer", name: "Free", price: "0", priceCurrency: "INR" },
                    { "@type": "Offer", name: "Base", price: "199", priceCurrency: "INR" },
                    { "@type": "Offer", name: "Max", price: "349", priceCurrency: "INR" },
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
