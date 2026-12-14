"use client";

import Script from "next/script";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { CONSENT_EVENT, getStoredConsent, sendAiTouch, sendFirstTouch, trackAiReferralOnce, trackFirstTouchOnce, type ConsentStatus } from "@/lib/analytics";

interface AnalyticsScriptsProps {
  ga4Id?: string | null;
  gtmId?: string | null;
  clarityId?: string | null;
  consentRequired?: boolean;
  ga4RespectConsent?: boolean;
}

export function AnalyticsScripts({
  ga4Id,
  gtmId,
  clarityId,
  consentRequired = false,
  ga4RespectConsent = true,
}: AnalyticsScriptsProps) {
  const [consent, setConsent] = useState<ConsentStatus>(null);

  useEffect(() => {
    setConsent(getStoredConsent());

    const onConsentChange = (e: Event) => {
      const custom = e as CustomEvent<{ consent: ConsentStatus }>;
      if (custom.detail?.consent) {
        setConsent(custom.detail.consent);
      }
    };

    window.addEventListener(CONSENT_EVENT, onConsentChange);
    return () => window.removeEventListener(CONSENT_EVENT, onConsentChange);
  }, []);

  useEffect(() => {
    if (!consentRequired || consent === "granted") {
      trackAiReferralOnce();
      trackFirstTouchOnce();
      void sendAiTouch(api.aiTouch);  // after a sign-up on a public page (tools, OAuth return)
      void sendFirstTouch(api.firstTouch);
    }
  }, [consentRequired, consent]);

  const cleanGa4 = ga4Id && /^G-[A-Z0-9]{4,20}$/i.test(ga4Id) ? ga4Id : null;
  const cleanGtm = gtmId && /^GTM-[A-Z0-9]{4,15}$/i.test(gtmId) ? gtmId : null;
  const cleanClarity = clarityId && /^[a-z0-9]{6,20}$/i.test(clarityId) ? clarityId : null;

  const isConsentApproved = !consentRequired || consent === "granted";

  return (
    <>
      {/* 1. Google Tag Manager Container Script */}
      {cleanGtm && (
        <Script id="gtm-init" strategy="afterInteractive">
          {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${cleanGtm}');`}
        </Script>
      )}

      {/* 2. Google Analytics 4 Script & Consent Mode Config */}
      {cleanGa4 && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${cleanGa4}`}
            strategy="afterInteractive"
          />
          <Script id="ga4-init" strategy="afterInteractive">
            {`
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());

${
  ga4RespectConsent && consentRequired
    ? `gtag('consent', 'default', {
  'analytics_storage': '${consent === "granted" ? "granted" : "denied"}',
  'ad_storage': '${consent === "granted" ? "granted" : "denied"}',
  'wait_for_update': 500
});`
    : ""
}

gtag('config', '${cleanGa4}', {
  page_path: window.location.pathname,
  send_page_view: true,
  anonymize_ip: true
});
`}
          </Script>
        </>
      )}

      {/* 3. Microsoft Clarity */}
      {cleanClarity && isConsentApproved && (
        <Script id="clarity-init" strategy="afterInteractive">
          {`(function(c,l,a,r,i,t,y){
c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
})(window, document, "clarity", "script", "${cleanClarity}");`}
        </Script>
      )}

      {/* GTM Noscript iframe fallback */}
      {cleanGtm && (
        <noscript>
          <iframe
            src={`https://www.googletagmanager.com/ns.html?id=${cleanGtm}`}
            height="0"
            width="0"
            style={{ display: "none", visibility: "hidden" }}
            title="Google Tag Manager"
          />
        </noscript>
      )}
    </>
  );
}
