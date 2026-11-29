import localFont from "next/font/local";

// Urbanist is the Roogo typeface (mobile app and design canvas). Loaded only
// for the briefing and team pages so the rest of the admin keeps its font.
// Shipped with the app (latin subset, variable weight) since 2026-11-29:
// next/font/google failed the production build when Google served the file
// under a new « /l/font?kit=…&skey=… » address.
export const urbanist = localFont({
  src: "../../../app/fonts/urbanist-latin.woff2",
  weight: "100 900",
  display: "swap",
});
