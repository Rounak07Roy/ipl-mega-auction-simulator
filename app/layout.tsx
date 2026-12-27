import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "IPL Mega Auction Simulator — Live Multiplayer War Room",
  description:
    "Real-time multiplayer IPL Mega Auction game with intelligent AI franchises, 200+ real IPL players, 1v1 T20 match engine, and full 10-team IPL tournament simulator.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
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
