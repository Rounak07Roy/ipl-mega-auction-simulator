import type { Metadata } from "next";
import "./globals.css";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || "https://play11-auction.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "IPL Mega Auction Simulator — Free Multiplayer Cricket Auction Game",
    template: "%s | IPL Mega Auction Simulator",
  },
  description:
    "Play the free real-time multiplayer IPL Mega Auction Simulator online. Draft from 231 IPL 2027 stars across all 10 franchises with Smart AI Directors, RTM cards, Impact Players, 1v1 T20 matches, and full IPL tournament simulation.",
  keywords: [
    "IPL Mega Auction Simulator",
    "IPL Auction Game",
    "IPL 2027 Auction Simulator",
    "Online Multiplayer IPL Auction",
    "Free Cricket Auction Game",
    "IPL Auction with Friends",
    "Play 11 Auction",
    "IPL Tournament Simulator",
  ],
  authors: [{ name: "Rounak" }],
  creator: "Rounak",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: SITE_URL,
    siteName: "IPL Mega Auction Simulator",
    title: "IPL Mega Auction Simulator — Multiplayer War Room",
    description:
      "Draft from 231 real IPL stars with friends or Smart AI across all 10 franchises, play RTM showdowns, and simulate full IPL seasons.",
  },
  twitter: {
    card: "summary_large_image",
    title: "IPL Mega Auction Simulator — Free Multiplayer Game",
    description:
      "Real-time IPL Mega Auction with 10 franchises, RTM cards, War Room Chat, Impact Players & full T20 tournament simulator.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? {
        verification: {
          google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
        },
      }
    : {}),
};

const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "IPL Mega Auction Simulator",
  url: SITE_URL,
  applicationCategory: "GameApplication",
  genre: "Sports Strategy",
  operatingSystem: "Any (Web Browser)",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "INR",
  },
  author: {
    "@type": "Person",
    name: "Rounak",
  },
  description:
    "Free real-time multiplayer IPL Mega Auction Simulator featuring all 10 official IPL franchises, 231 IPL 2027 players, intelligent AI Directors, RTM cards, War Room Chat, 1v1 T20 match engine, and full IPL tournament simulator.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
        />
      </head>
      <body className="font-sans antialiased selection:bg-amber-400/30 selection:text-amber-100 flex flex-col min-h-screen">
        <div className="flex-1">{children}</div>
        <footer className="border-t border-white/10 bg-slate-950/75 backdrop-blur-md py-4 px-4 text-center text-xs text-slate-400">
          Developed with <span className="text-rose-500">❤️</span> by{" "}
          <span className="font-bold text-amber-300 tracking-wide">Rounak</span>
        </footer>
      </body>
    </html>
  );
}
