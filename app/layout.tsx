import type { Metadata } from "next";
import { headers } from "next/headers";
import Script from "next/script";
import localFont from "next/font/local";
import { ClerkProvider } from "@clerk/nextjs";
import { frFR } from "@clerk/localizations";
import "./globals.css";
import { NavHandler } from "../components/NavHandler";
import JsonLd from "../components/JsonLd";
import { getSiteIdentitySchema } from "../lib/schemas";
import { TrustpilotScript } from "../components/TrustpilotScript";
import { AcquisitionSourceGate } from "@/components/onboarding/AcquisitionSourceGate";
import { ProfileNameGate } from "@/components/onboarding/ProfileNameGate";
import {
  ROOGO_MEBO_HOST,
  ROOGO_PRIMARY_HOST,
  ROOGO_PRIMARY_ORIGIN,
  getForwardedRequestHost,
  isMeboHost,
  isProductionMeboHost,
} from "@/lib/site-context";
import { AppMotionProvider } from "@/components/motion/AppMotionProvider";

const metaPixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;
const googleAnalyticsId = "G-3N95N2MY2F";

// Fonts ship with the app (app/fonts, latin subset, variable weight) since
// 2026-11-29: next/font/google failed the production build when Google
// served the files under a new « /l/font?kit=…&skey=… » address.
const geistSans = localFont({
  src: "./fonts/geist-latin.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "swap",
});

const geistMono = localFont({
  src: "./fonts/geist-mono-latin.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Roogo | Immobilier au Burkina Faso",
    template: "%s | Roogo",
  },
  description:
    "La référence de la location immobilière au Burkina Faso. Trouvez votre appartement, maison ou local commercial à Ouagadougou.",
  metadataBase: new URL("https://www.roogobf.com"),
  keywords: [
    "immobilier burkina faso",
    "location appartement ouagadougou",
    "louer maison burkina",
    "roogo",
  ],
  authors: [{ name: "Roogo Team" }],
  creator: "Roogo",
  publisher: "Roogo",
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  openGraph: {
    type: "website",
    locale: "fr_BF",
    url: "https://www.roogobf.com",
    siteName: "Roogo",
    title: "Roogo | Immobilier au Burkina Faso",
    description:
      "La référence de la location immobilière au Burkina Faso. Trouvez votre appartement, maison ou local commercial à Ouagadougou.",
    images: [
      {
        url: "/og-image.jpg",
        width: 1200,
        height: 630,
        alt: "Roogo Immobilier",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Roogo | Immobilier au Burkina Faso",
    description: "La référence de la location immobilière au Burkina Faso.",
    images: ["/og-image.jpg"],
  },
  icons: {
    icon: "/logo.png?v=2",
    shortcut: "/logo.png?v=2",
    apple: "/logo.png?v=2",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const requestHeaders = await headers();
  const requestHost = getForwardedRequestHost(requestHeaders);
  const isMeboSurface = isMeboHost(requestHost);
  const enableGoogleAnalytics =
    requestHost === ROOGO_PRIMARY_HOST || requestHost === "roogobf.com";
  const clerkSatelliteProps = isProductionMeboHost(requestHost)
    ? {
        isSatellite: true as const,
        domain: ROOGO_MEBO_HOST,
        signInUrl: `${ROOGO_PRIMARY_ORIGIN}/connexion`,
        signUpUrl: `${ROOGO_PRIMARY_ORIGIN}/inscription`,
      }
    : {};

  return (
    <ClerkProvider localization={frFR} {...clerkSatelliteProps}>
      <html lang="fr">
        <head>
          {enableGoogleAnalytics && (
            <>
              <Script
                src={`https://www.googletagmanager.com/gtag/js?id=${googleAnalyticsId}`}
                strategy="afterInteractive"
              />
              <Script id="google-analytics" strategy="afterInteractive">
                {`
                  window.dataLayer = window.dataLayer || [];
                  function gtag(){dataLayer.push(arguments);}
                  gtag('js', new Date());
                  gtag('config', '${googleAnalyticsId}');
                `}
              </Script>
            </>
          )}
        </head>
        <body
          className={`${geistSans.variable} ${geistMono.variable} antialiased`}
        >
          <TrustpilotScript />
          {metaPixelId && (
            <>
              <Script
                id="meta-pixel"
                strategy="afterInteractive"
                dangerouslySetInnerHTML={{
                  __html: `
                !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
                fbq('init','${metaPixelId}');
                fbq('track','PageView');
              `,
                }}
              />
              <noscript>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`https://www.facebook.com/tr?id=${metaPixelId}&ev=PageView&noscript=1`}
                  alt=""
                  width={1}
                  height={1}
                  style={{ display: "none" }}
                />
              </noscript>
            </>
          )}
          {!isMeboSurface && <JsonLd schema={getSiteIdentitySchema()} />}
          <NavHandler site={isMeboSurface ? "mebo" : "immobilier"} />
          {!isMeboSurface && <AcquisitionSourceGate />}
          {!isMeboSurface && <ProfileNameGate />}
          <AppMotionProvider>{children}</AppMotionProvider>
        </body>
      </html>
    </ClerkProvider>
  );
}
