"use client";

import React, { useEffect } from "react";
import confetti from "canvas-confetti";
import { Gavel, Sparkles, XCircle } from "lucide-react";
import { GavelEvent } from "@/lib/types";
import { IPL_TEAMS } from "@/lib/teams";
import { formatINR } from "@/lib/auction-utils";
import { TeamBadge } from "./TeamBadge";

interface GavelOverlayProps {
  event: GavelEvent | null;
}

export function GavelOverlay({ event }: GavelOverlayProps) {
  useEffect(() => {
    if (!event) return;
    if (event.type === "SOLD" && event.isMarquee) {
      const team = event.soldTo ? IPL_TEAMS[event.soldTo] : null;
      const colors = team
        ? [team.primaryColor, team.accentColor, "#F5B942", "#FFFFFF"]
        : ["#F5B942", "#38BDF8", "#10B981"];

      confetti({
        particleCount: 95,
        spread: 78,
        origin: { y: 0.58 },
        colors,
      });
      setTimeout(() => {
        confetti({
          particleCount: 55,
          angle: 60,
          spread: 55,
          origin: { x: 0.15, y: 0.65 },
          colors,
        });
        confetti({
          particleCount: 55,
          angle: 120,
          spread: 55,
          origin: { x: 0.85, y: 0.65 },
          colors,
        });
      }, 220);
    }
  }, [event]);

  if (!event) return null;

  const isSold = event.type === "SOLD" && event.soldTo;
  const winningTeam = event.soldTo ? IPL_TEAMS[event.soldTo] : null;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center rounded-2xl bg-slate-950/82 backdrop-blur-md p-6">
      <div
        className={`relative w-full max-w-md rounded-2xl p-6 text-center border-2 ${
          isSold
            ? "bg-gradient-to-b from-amber-500/20 via-slate-900/95 to-slate-950 border-amber-400/70 shadow-[0_0_60px_rgba(245,185,66,0.32)]"
            : "bg-gradient-to-b from-slate-700/25 via-slate-900/95 to-slate-950 border-slate-500/50"
        }`}
      >
        {/* Animated Hammer Icon */}
        <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-slate-900/90 border border-white/15 animate-gavel">
          {isSold ? (
            <Gavel className="h-9 w-9 text-amber-400" />
          ) : (
            <XCircle className="h-9 w-9 text-slate-400" />
          )}
        </div>

        {/* Stamp */}
        <div className="animate-stamp inline-block mb-3">
          {isSold ? (
            <span className="inline-flex items-center gap-2 rounded-lg border-2 border-amber-400 bg-amber-500/20 px-5 py-1 text-3xl font-extrabold tracking-widest text-amber-300 uppercase shadow-lg">
              {event.isMarquee && <Sparkles className="h-5 w-5 text-amber-300" />}
              {event.viaRTM ? "RTM SOLD!" : "SOLD!"}
              {event.isMarquee && <Sparkles className="h-5 w-5 text-amber-300" />}
            </span>
          ) : (
            <span className="inline-block rounded-lg border-2 border-slate-400/70 bg-slate-800/80 px-5 py-1 text-3xl font-extrabold tracking-widest text-slate-300 uppercase">
              UNSOLD
            </span>
          )}
        </div>

        <h3 className="text-2xl font-bold text-white tracking-tight">
          {event.player.name}
        </h3>
        <p className="text-xs uppercase tracking-widest text-slate-400 mt-0.5">
          {event.player.role} • {event.player.auctionSet}
        </p>

        {isSold && winningTeam && event.soldPrice ? (
          <div className="mt-5 flex items-center justify-center gap-4 rounded-xl bg-white/5 border border-white/10 p-4">
            <TeamBadge teamId={winningTeam.id} size={52} />
            <div className="text-left">
              <div className="text-xs uppercase tracking-wider text-slate-400">
                Acquired By
              </div>
              <div className="text-lg font-bold text-white leading-tight">
                {winningTeam.name}
              </div>
              <div className="text-2xl font-extrabold font-mono text-amber-300 tabular-nums mt-0.5">
                {formatINR(event.soldPrice)}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 text-sm text-slate-400">
            No franchise matched the {formatINR(event.player.basePrice)} base price.
            <br />
            Moves to the accelerated unsold pool.
          </div>
        )}
      </div>
    </div>
  );
}
