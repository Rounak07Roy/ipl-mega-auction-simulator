"use client";

import React, { useEffect, useState } from "react";
import { ShieldAlert, Sparkles, TrendingUp, XCircle, CheckCircle2 } from "lucide-react";
import { RoomSettings, RoomTeamState, RTMState, TeamId } from "@/lib/types";
import { IPL_TEAMS } from "@/lib/teams";
import { formatINR, getMaxAffordableBid } from "@/lib/auction-utils";
import { TeamBadge } from "./TeamBadge";

interface RTMOverlayProps {
  rtm: RTMState | null;
  myTeamId: TeamId | null;
  teams: Record<TeamId, RoomTeamState>;
  settings: RoomSettings;
  onRespondRTM: (accept: boolean) => void;
  onSubmitCounterRaise: (amountLakhs: number | null) => void;
}

export function RTMOverlay({
  rtm,
  myTeamId,
  teams,
  settings,
  onRespondRTM,
  onSubmitCounterRaise,
}: RTMOverlayProps) {
  const [raiseLakhs, setRaiseLakhs] = useState<number>(0);

  useEffect(() => {
    if (!rtm) return;
    setRaiseLakhs(rtm.originalBidLakhs + 50);
  }, [rtm?.player.id, rtm?.stage, rtm?.originalBidLakhs]);

  if (!rtm) return null;

  const rtmTeam = teams[rtm.rtmTeamId];
  const winTeam = teams[rtm.winningTeamId];
  const maxWinAff = getMaxAffordableBid(winTeam, settings);
  const minRaise = rtm.originalBidLakhs + 25;

  const isMyRTMDecision =
    myTeamId === rtm.rtmTeamId &&
    (rtm.stage === "awaiting_rtm_decision" || rtm.stage === "awaiting_rtm_final");

  const isMyCounterRaise =
    myTeamId === rtm.winningTeamId && rtm.stage === "awaiting_counter_raise";

  const pct =
    rtm.timerTotalMs > 0
      ? Math.max(0, Math.min(100, (rtm.timerRemainingMs / rtm.timerTotalMs) * 100))
      : 0;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center rounded-2xl bg-slate-950/90 backdrop-blur-md p-4 sm:p-6">
      <div className="w-full max-w-lg rounded-2xl border-2 border-amber-400/75 bg-gradient-to-b from-amber-500/18 via-slate-900/95 to-slate-950 p-5 sm:p-6 shadow-[0_0_60px_rgba(245,185,66,0.28)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 border border-amber-400/50 px-3 py-1 text-xs font-extrabold uppercase tracking-widest text-amber-300">
            <ShieldAlert className="h-3.5 w-3.5" /> Right to Match (RTM) Showdown
          </span>
          <span className="font-mono text-sm font-extrabold text-amber-300 tabular-nums">
            {(rtm.timerRemainingMs / 1000).toFixed(1)}s
          </span>
        </div>

        {/* Timer Bar */}
        <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden mb-4">
          <div
            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-all duration-200"
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Player + Current Price */}
        <div className="text-center mb-4">
          <h3 className="text-2xl font-extrabold text-white">{rtm.player.name}</h3>
          <p className="text-xs text-slate-400">
            {rtm.player.role} • Previous Franchise:{" "}
            <strong className="text-amber-300">{IPL_TEAMS[rtm.rtmTeamId].name}</strong>
          </p>
          <div className="mt-2 inline-flex items-center gap-2 rounded-xl bg-slate-950/80 border border-white/15 px-4 py-1.5">
            <span className="text-xs uppercase text-slate-400">
              {rtm.counterRaised ? "Final Raised Bid:" : "Winning Bid:"}
            </span>
            <span className="font-mono text-xl font-extrabold text-emerald-400 tabular-nums">
              {formatINR(rtm.currentPriceLakhs)}
            </span>
          </div>
        </div>

        {/* Face-Off Strip */}
        <div className="grid grid-cols-2 gap-3 mb-5">
          <div
            className={`rounded-xl p-3 border text-center ${
              rtm.stage === "awaiting_counter_raise"
                ? "bg-sky-500/18 border-sky-400"
                : "bg-white/5 border-white/10"
            }`}
          >
            <div className="flex justify-center mb-1.5">
              <TeamBadge teamId={rtm.winningTeamId} size={38} />
            </div>
            <div className="text-xs font-extrabold text-white">
              {rtm.winningTeamId} (Highest Bidder)
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              {winTeam.managerName}
            </div>
          </div>

          <div
            className={`rounded-xl p-3 border text-center ${
              rtm.stage !== "awaiting_counter_raise"
                ? "bg-amber-500/18 border-amber-400"
                : "bg-white/5 border-white/10"
            }`}
          >
            <div className="flex justify-center mb-1.5">
              <TeamBadge teamId={rtm.rtmTeamId} size={38} />
            </div>
            <div className="text-xs font-extrabold text-amber-200">
              {rtm.rtmTeamId} (RTM ×{rtmTeam.rtmCardsRemaining})
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              {rtmTeam.managerName}
            </div>
          </div>
        </div>

        {/* Interactive Controls */}
        {isMyRTMDecision ? (
          <div className="space-y-2.5">
            <p className="text-xs text-center text-amber-200 font-semibold">
              {rtm.stage === "awaiting_rtm_decision"
                ? `Play an RTM card to match ${formatINR(rtm.currentPriceLakhs)}? (${rtm.winningTeamId} will get 1 final raise chance.)`
                : `${rtm.winningTeamId} raised the price to ${formatINR(rtm.currentPriceLakhs)}! Match to claim ${rtm.player.name} (uses 1 RTM card) or walk away?`}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => onRespondRTM(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold py-3 px-4 text-xs sm:text-sm cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                {rtm.stage === "awaiting_rtm_decision"
                  ? "Play RTM Card"
                  : `Match ${formatINR(rtm.currentPriceLakhs, true)}`}
              </button>
              <button
                onClick={() => onRespondRTM(false)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/18 border border-white/15 text-slate-200 font-bold py-3 px-4 text-xs sm:text-sm cursor-pointer"
              >
                <XCircle className="h-4 w-4" />
                {rtm.stage === "awaiting_rtm_decision" ? "Decline" : "Walk Away"}
              </button>
            </div>
          </div>
        ) : isMyCounterRaise ? (
          <div className="space-y-3">
            <p className="text-xs text-center text-sky-200 font-semibold">
              {rtm.rtmTeamId} played their RTM card! Submit ONE final counter-raise (or hold at{" "}
              {formatINR(rtm.originalBidLakhs)}):
            </p>
            <div className="rounded-xl bg-slate-950/80 border border-white/12 p-3">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-slate-400">Your Final Counter-Offer:</span>
                <span className="font-mono text-base font-extrabold text-sky-300 tabular-nums">
                  {formatINR(Math.min(maxWinAff, Math.max(minRaise, raiseLakhs)))}
                </span>
              </div>
              <input
                type="range"
                min={minRaise}
                max={Math.max(minRaise, Math.min(maxWinAff, rtm.originalBidLakhs + 600))}
                step={25}
                value={Math.min(maxWinAff, Math.max(minRaise, raiseLakhs))}
                onChange={(e) => setRaiseLakhs(Number(e.target.value))}
                className="w-full accent-sky-400 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-0.5 font-mono">
                <span>Min {formatINR(minRaise, true)}</span>
                <span>Max Safe {formatINR(maxWinAff, true)}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() =>
                  onSubmitCounterRaise(Math.min(maxWinAff, Math.max(minRaise, raiseLakhs)))
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold py-3 px-4 text-xs sm:text-sm cursor-pointer"
              >
                <TrendingUp className="h-4 w-4" />
                Submit Final Raise
              </button>
              <button
                onClick={() => onSubmitCounterRaise(null)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/18 border border-white/15 text-slate-200 font-bold py-3 px-4 text-xs sm:text-sm cursor-pointer"
              >
                No Raise (Let RTM Win)
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-xl bg-white/5 border border-white/10 p-3.5 text-center text-xs text-slate-300 flex items-center justify-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-400 animate-pulse" />
            {rtm.stage === "awaiting_rtm_decision" && (
              <span>
                Waiting for <strong>{rtm.rtmTeamId}</strong> to decide whether to play RTM...
              </span>
            )}
            {rtm.stage === "awaiting_counter_raise" && (
              <span>
                <strong>{rtm.rtmTeamId}</strong> played RTM! Waiting for{" "}
                <strong>{rtm.winningTeamId}</strong>&apos;s final counter-raise...
              </span>
            )}
            {rtm.stage === "awaiting_rtm_final" && (
              <span>
                Waiting for <strong>{rtm.rtmTeamId}</strong> to match{" "}
                <strong>{formatINR(rtm.currentPriceLakhs)}</strong> or walk away...
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
