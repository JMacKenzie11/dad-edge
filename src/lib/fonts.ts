import localFont from "next/font/local";

/**
 * Fallback fonts, served from the repo. When Adobe Fonts (Trade Gothic Bold +
 * Proxima Nova) licensing is confirmed, replace these two loaders with the
 * Adobe Fonts <link> tag or localFont() calls; the CSS var names in
 * globals.css do not change, so components do not need to be touched.
 *
 * These were next/font/google loaders, which fetch from Google Fonts at
 * build time. On 2026-12-11 Google started serving some builds font URLs
 * without a file extension, which crashes Next's loader, and the production
 * build failed (docs/failure-modes.md FM-20). The files below are the same
 * latin variable fonts Google served (Inter v21, Archivo v25, SIL Open Font
 * License; the licence texts sit beside them in font-files/), so the site looks the same and the build no longer depends on
 * Google. Latin only, as before (`subsets: ["latin"]`).
 */
export const fontHeading = localFont({
  src: "./font-files/archivo-latin-var.woff2",
  weight: "700 900",
  variable: "--font-heading-loaded",
  display: "swap",
});

export const fontBody = localFont({
  src: "./font-files/inter-latin-var.woff2",
  weight: "400 700",
  variable: "--font-body-loaded",
  display: "swap",
});
