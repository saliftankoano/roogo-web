import type { NextConfig } from "next";

// Sent with every response. The policy only covers what cannot break a page:
// who may frame us, <base>, and plugins. A script policy needs a trial in
// report-only mode first (Clerk, PostHog and Meta load their own scripts).
const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  /* config options here */
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "txbxvpyftgpebgnuazaf.supabase.co",
        port: "",
        pathname: "/storage/v1/object/public/**",
      },
      {
        protocol: "https",
        hostname: "txbxvpyftgpebgnuazaf.supabase.co",
        port: "",
        pathname: "/storage/v1/object/sign/**",
      },
      {
        protocol: "https",
        hostname: "img.clerk.com",
        port: "",
        pathname: "/**",
      },
    ],
  },
  // The ffmpeg binary is spawned at runtime (Studio video compression), so it
  // must not be bundled and must ship with the route that uses it.
  serverExternalPackages: ["ffmpeg-static"],
  outputFileTracingIncludes: {
    "/api/admin/studio/videos/[id]": ["./node_modules/ffmpeg-static/ffmpeg"],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "25mb", // Increase body size limit for image uploads
    },
    // Default is 10 MB; base64-encoded image JSON bodies can exceed that
    // on mobile photo batches. Raise to avoid silent truncation of the
    // request body (which surfaces as SyntaxError in req.json()).
    middlewareClientMaxBodySize: "25mb",
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  async redirects() {
    return [
      // French addresses (Salif, 2026-10-11). Old links, bookmarks and payments
      // already in progress keep working; query strings are carried over.
      { source: "/onboarding", destination: "/bienvenue", permanent: true },
      { source: "/admin/property-requests/:id/responses/:responseId/agreement", destination: "/admin/demandes-de-biens/:id/reponses/:responseId/accord", permanent: true },
      { source: "/admin/property-requests", destination: "/admin/demandes-de-biens", permanent: true },
      { source: "/admin/property-requests/:path+", destination: "/admin/demandes-de-biens/:path+", permanent: true },
      { source: "/admin/visit-requests", destination: "/admin/demandes-de-visite", permanent: true },
      { source: "/admin/visit-requests/:path+", destination: "/admin/demandes-de-visite/:path+", permanent: true },
      { source: "/admin/ownership-verifications", destination: "/admin/verifications-propriete", permanent: true },
      { source: "/admin/ownership-verifications/:path+", destination: "/admin/verifications-propriete/:path+", permanent: true },
      { source: "/admin/hotel-verifications", destination: "/admin/verifications-hotels", permanent: true },
      { source: "/admin/hotel-verifications/:path+", destination: "/admin/verifications-hotels/:path+", permanent: true },
      { source: "/admin/hotel-events", destination: "/admin/evenements-hotels", permanent: true },
      { source: "/admin/hotel-events/:path+", destination: "/admin/evenements-hotels/:path+", permanent: true },
      { source: "/admin/sale-chat", destination: "/admin/discussions-vente", permanent: true },
      { source: "/admin/sale-chat/:path+", destination: "/admin/discussions-vente/:path+", permanent: true },
      { source: "/admin/support", destination: "/admin/assistance", permanent: true },
      { source: "/admin/support/:path+", destination: "/admin/assistance/:path+", permanent: true },
      // Access levels moved to /admin/acces (Salif, 2026-10-17).
      { source: "/admin/equipe/niveaux", destination: "/admin/acces/niveaux", permanent: false },

      {
        source: "/tutoriels",
        destination: "/blog/tutoriels",
        permanent: true,
      },
      {
        source: "/tutoriels/:slug",
        destination: "/blog/:slug",
        permanent: true,
      },
      {
        source: "/louer/residentiel",
        destination: "/proprietes",
        permanent: true,
      },
      {
        source: "/louer/commercial",
        destination: "/proprietes?category=Business",
        permanent: true,
      },
      {
        source: "/publier-bien",
        destination: "/", // Or a dedicated page if it existed, for now back to home
        permanent: false,
      },
      // Short link said aloud on lives: /demande. Common variants land there too.
      { source: "/demandes", destination: "/demande", permanent: false },
      { source: "/je-cherche", destination: "/demande", permanent: false },
      // Old routes redirects for backwards compatibility
      {
        source: "/location",
        destination: "/proprietes",
        permanent: true,
      },
      {
        source: "/about",
        destination: "/a-propos",
        permanent: true,
      },
      {
        source: "/privacy",
        destination: "/confidentialite",
        permanent: true,
      },
      {
        source: "/terms",
        destination: "/conditions",
        permanent: true,
      },
      {
        source: "/deleteme",
        destination: "/supprimer-compte",
        permanent: true,
      },
      {
        source: "/sign-in",
        destination: "/connexion",
        permanent: true,
      },
      {
        source: "/sign-up",
        destination: "/inscription",
        permanent: true,
      },
      {
        source: "/staff/join",
        destination: "/personnel/rejoindre",
        permanent: true,
      },
      {
        source: "/listings/create",
        destination: "/annonces/creer",
        permanent: true,
      },
      {
        source: "/contact",
        destination: "/nous-contacter",
        permanent: true,
      },
      {
        source: "/conditions",
        destination: "/conditions-utilisation",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
