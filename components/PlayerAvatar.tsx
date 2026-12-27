"use client";

import React from "react";
import { Crown, Flame, Shield, Sparkles, Target, Zap } from "lucide-react";
import { Player } from "@/lib/types";

interface PlayerAvatarProps {
  player: Player;
  size?: "md" | "lg";
}

const ROLE_STYLES: Record<
  Player["role"],
  { ring: string; bg: string; text: string; icon: React.ReactNode }
> = {
  Batter: {
    ring: "from-sky-400 via-blue-500 to-cyan-300",
    bg: "from-sky-950 via-slate-900 to-slate-950",
    text: "text-sky-200",
    icon: <Flame className="h-3.5 w-3.5 text-sky-300" />,
  },
  Wicketkeeper: {
    ring: "from-amber-400 via-yellow-500 to-orange-400",
    bg: "from-amber-950 via-slate-900 to-slate-950",
    text: "text-amber-200",
    icon: <Shield className="h-3.5 w-3.5 text-amber-300" />,
  },
  "All-Rounder": {
    ring: "from-emerald-400 via-teal-500 to-green-300",
    bg: "from-emerald-950 via-slate-900 to-slate-950",
    text: "text-emerald-200",
    icon: <Zap className="h-3.5 w-3.5 text-emerald-300" />,
  },
  "Fast Bowler": {
    ring: "from-rose-500 via-red-500 to-orange-400",
    bg: "from-rose-950 via-slate-900 to-slate-950",
    text: "text-rose-200",
    icon: <Target className="h-3.5 w-3.5 text-rose-300" />,
  },
  Spinner: {
    ring: "from-violet-400 via-purple-500 to-fuchsia-400",
    bg: "from-violet-950 via-slate-900 to-slate-950",
    text: "text-violet-200",
    icon: <Sparkles className="h-3.5 w-3.5 text-violet-300" />,
  },
};

export function PlayerAvatar({ player, size = "lg" }: PlayerAvatarProps) {
  const isMarquee = player.auctionSet === "Marquee";
  const style = ROLE_STYLES[player.role];
  const parts = player.name.trim().split(/\s+/);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : player.name.slice(0, 2).toUpperCase();

  const dims = size === "lg" ? "h-20 w-20 text-2xl" : "h-12 w-12 text-base";

  return (
    <div className="relative shrink-0">
      {/* Gradient Halo Ring */}
      <div
        className={`rounded-2xl p-[2.5px] bg-gradient-to-br ${
          isMarquee ? "from-amber-300 via-yellow-500 to-amber-600 shadow-[0_0_26px_rgba(245,185,66,0.4)]" : style.ring
        }`}
      >
        <div
          className={`${dims} rounded-[14px] bg-gradient-to-b ${style.bg} flex flex-col items-center justify-center relative overflow-hidden`}
        >
          {/* Subtle Jersey Chevron */}
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-white/[0.04] border-t border-white/10" />
          <span
            className={`font-extrabold tracking-tight leading-none relative z-10 ${
              isMarquee ? "text-amber-200" : style.text
            }`}
          >
            {initials}
          </span>
          <div className="mt-1 relative z-10">{style.icon}</div>
        </div>
      </div>

      {/* Marquee Crown Badge */}
      {isMarquee && (
        <div
          className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 shadow-md border border-slate-950"
          title="Marquee Set Icon"
        >
          <Crown className="h-3.5 w-3.5 fill-slate-950" />
        </div>
      )}
    </div>
  );
}
