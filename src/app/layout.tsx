import type { Metadata } from "next";
import { IBM_Plex_Sans_Arabic, Readex_Pro } from "next/font/google";
import "./globals.css";

// next/font downloads the fonts at build time and serves them from our own domain (no Google requests at runtime).
const readex = Readex_Pro({ subsets: ["arabic", "latin"], weight: ["500", "600"], variable: "--font-readex" });
const plex = IBM_Plex_Sans_Arabic({ subsets: ["arabic", "latin"], weight: ["400", "500", "600"], variable: "--font-plex" });

export const metadata: Metadata = {
  title: { default: "ZNU Technical Support", template: "%s — ZNU Technical Support" },
  description: "نظام الدعم الفني",
  robots: { index: false, follow: false },
};

// Theme is applied before paint from the cookie written on login/toggle (DESIGN.md §3).
const THEME_SCRIPT = `try{var m=document.cookie.match(/(?:^|; )znu-theme=(light|dark)/);if(m&&m[1]==='light')document.documentElement.classList.remove('dark')}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ar" dir="rtl" className={`dark ${readex.variable} ${plex.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased znu-ambient-bg">{children}</body>
    </html>
  );
}
