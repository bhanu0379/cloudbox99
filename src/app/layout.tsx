import type { Metadata } from "next";
import Script from "next/script";
import { Inter, Space_Grotesk, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  display: "swap",
});

import { CookieConsent } from "@/components/CookieConsent";
import { OfferPopup } from "@/components/OfferPopup";

export const metadata: Metadata = {
  title: "Cloudbox99 — Enterprise Cloud Infrastructure, Simplified",
  description:
    "VPS hosting, dedicated servers, cloud storage, backup & disaster recovery, and 24/7 service, scalable cloud infrastructure with a 7-day free trial.",
  metadataBase: new URL("https://www.cloudbox99.com"),
  openGraph: {
    title: "Cloudbox99 — Enterprise Cloud Infrastructure, Simplified",
    description:
      "VPS hosting, dedicated servers, cloud storage, backup & SOC services. 24/7 support. 7-day free trial.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable} h-full antialiased dark`}
    >
      <head>
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=G-3KTM60ZP46"
          strategy="afterInteractive"
        />
        <Script id="google-analytics" strategy="afterInteractive" dangerouslySetInnerHTML={{
          __html: `
            window.dataLayer = window.dataLayer || [];
            function gtag(){window.dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-3KTM60ZP46');
          `
        }} />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground selection:bg-accent-violet">
        {children}
        <CookieConsent />
        <OfferPopup />
        <Script
          id="linkedin-insight"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              _linkedin_partner_id = "10143948";
              window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];
              window._linkedin_data_partner_ids.push(_linkedin_partner_id);
              (function(l) {
                if (!l){window.lintrk = function(a,b){window.lintrk.q.push([a,b])};
                window.lintrk.q=[]}
                var s = document.getElementsByTagName("script")[0];
                var b = document.createElement("script");
                b.type = "text/javascript";b.async = true;
                b.src = "https://snap.licdn.com/li.lms-analytics/insight.min.js";
                s.parentNode.insertBefore(b, s);
              })(window.lintrk);
            `,
          }}
        />
        <noscript>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            height="1"
            width="1"
            style={{ display: "none" }}
            alt=""
            src="https://px.ads.linkedin.com/collect/?pid=10143948&fmt=gif"
          />
        </noscript>
      </body>
    </html>
  );
}
