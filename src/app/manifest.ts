import type { MetadataRoute } from "next";

/**
 * Web App Manifest: what an installed copy of the app is (name, icons,
 * window). iOS also reads the appleWebApp block in src/app/layout.tsx and
 * /apple-icon.png (src/app/apple-icon.png).
 *
 * `id` never changes. Earlier versions shipped without one, so browsers
 * used start_url ("/today") as the app's identity; pinning id to that same
 * value keeps every existing home-screen install the same app. A new id
 * would make installed copies a different app. start_url may change freely.
 *
 * Black background_color + theme_color match the app's dark chrome, so the
 * window an installed app opens doesn't flash white before the first page
 * paints.
 *
 * Relative URLs resolve against the manifest's own address, so an app
 * installed from a preview or a second domain opens that domain.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/today",
    name: "Dad Edge OS",
    short_name: "Dad Edge",
    description:
      "Daily check-ins, day-anchored missions, community leaderboards.",
    start_url: "/today",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#000000",
    theme_color: "#000000",
    icons: [
      { src: "/icons/app-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/app-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Logo inside the central 80%, so Android can crop it to a circle or
      // squircle without cutting the mark.
      { src: "/icons/app-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
