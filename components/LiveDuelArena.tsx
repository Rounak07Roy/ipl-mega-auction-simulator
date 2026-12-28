"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import confetti from "canvas-confetti";
import {
  CheckCircle2,
  Coins,
  EyeOff,
  Loader2,
  Lock,
  MessageSquare,
  Radio,
  RefreshCw,
  Swords,
  Trophy,
  Users,
  Zap,
} from "lucide-react";
import {
  PitchCondition,
  PlayingXIConfig,
  ReactionEvent,
  RoomState,
  TeamId,
} from "@/lib/types";
import { IPL_TEAMS, TEAM_IDS } from "@/lib/teams";
import { PITCH_CONDITIONS } from "@/lib/match-simulator";
import { selectOptimalPlayingXI } from "@/lib/ai-bidder";
import { TeamBadge } from "./TeamBadge";
import { MatchScorecardView } from "./MatchScorecardView";
import { WarRoomChat } from "./WarRoomChat";

interface LiveDuelArenaProps {
  room: RoomState;
  mySocketId: string;
  myTeamId: TeamId | null;
  reactions: ReactionEvent[];
  draftXI: PlayingXIConfig;
  editingTeamId: TeamId;
  onGoToXIEditor: (teamId: TeamId) => void;
  onDuelStart: (
    teamA: TeamId,
    teamB: TeamId,
    format: "single" | "bo3" | "bo5",
    pitchCondition: PitchCondition
  ) => void;
  onDuelLockXI: (config: PlayingXIConfig) => void;
  onDuelTossCall: (decision: "bat" | "bowl") => void;
  onDuelNextGame: (nextPitch?: PitchCondition) => void;
  onDuelRematch: (format?: "single" | "bo3" | "bo5", pitch?: PitchCondition) => void;
  onDuelReset: () => void;
  onSendChat: (text: string) => void;
  onSendReaction: (emoji: string) => void;
}

export function LiveDuelArena({
  room,
  mySocketId,
  myTeamId,
  reactions,
  draftXI,
  editingTeamId,
  onGoToXIEditor,
  onDuelStart,
  onDuelLockXI,
  onDuelTossCall,
  onDuelNextGame,
  onDuelRematch,
  onDuelReset,
  onSendChat,
  onSendReaction,
}: LiveDuelArenaProps) {
  const isHost = room.hostSocketId === mySocketId;
  const duel = room.liveDuel ?? null;

  // Eligible teams that actually drafted players (handles both full10 and duel2!)
  const eligibleTeamIds = useMemo(() => {
    const withSquad = TEAM_IDS.filter((id) => room.teams[id].squad.length > 0);
    return withSquad.length >= 2 ? withSquad : TEAM_IDS;
  }, [room.teams]);

  // Smart default opponent: pick another human friend in this room first!
  const defaultTeamA =
    myTeamId && eligibleTeamIds.includes(myTeamId)
      ? myTeamId
      : eligibleTeamIds[0];
  const defaultTeamB = useMemo(() => {
    const otherHuman = eligibleTeamIds.find(
      (id) => id !== defaultTeamA && room.teams[id].controllerType === "human"
    );
    if (otherHuman) return otherHuman;
    return eligibleTeamIds.find((id) => id !== defaultTeamA) || "MI";
  }, [eligibleTeamIds, defaultTeamA, room.teams]);

  const [teamA, setTeamA] = useState<TeamId>(defaultTeamA);
  const [teamB, setTeamB] = useState<TeamId>(defaultTeamB);
  const [seriesFormat, setSeriesFormat] = useState<"single" | "bo3" | "bo5">(
    room.settings.seriesFormat === "bo5"
      ? "bo5"
      : room.settings.seriesFormat === "bo3"
        ? "bo3"
        : "single"
  );
  const [pitchCondition, setPitchCondition] = useState<PitchCondition>("dew");
  const [nextGamePitch, setNextGamePitch] = useState<PitchCondition>("flat");
  const [suspenseMode, setSuspenseMode] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [showChat, setShowChat] = useState(true);

  const celebratedSeriesIdRef = useRef<string | null>(null);

  // Trigger champion confetti when a Best-of-3 / Best-of-5 series finishes!
  useEffect(() => {
    if (
      duel &&
      duel.stage === "series_complete" &&
      duel.format !== "single" &&
      celebratedSeriesIdRef.current !== `${duel.id}-${duel.matchHistory.length}`
    ) {
      celebratedSeriesIdRef.current = `${duel.id}-${duel.matchHistory.length}`;
      const champId = duel.winsA >= duel.winsB ? duel.teamA : duel.teamB;
      const champ = IPL_TEAMS[champId];
      confetti({
        particleCount: 100,
        spread: 80,
        origin: { y: 0.55 },
        colors: [champ.primaryColor, champ.accentColor, "#F5B942", "#FFFFFF"],
      });
    }
  }, [duel]);

  // Reset busy spinner whenever duel state updates from server
  useEffect(() => {
    setActionBusy(false);
  }, [duel?.stage, duel?.readyA, duel?.readyB, duel?.gameNumber, duel?.updatedAt]);

  const runWithBusy = (fn: () => void) => {
    setActionBusy(true);
    fn();
    setTimeout(() => setActionBusy(false), 1800);
  };

  // Resolve a team's best available Playing XI to lock
  const getTeamXIToLock = (tid: TeamId): PlayingXIConfig => {
    if (tid === editingTeamId && draftXI.playerIds.length > 0) {
      return draftXI;
    }
    return (
      room.playingXIs[tid] ||
      selectOptimalPlayingXI(tid, room.teams[tid].squad)
    );
  };

  // ================= SETUP SCREEN (No Active Live Duel) =================
  if (!duel) {
    return (
      <div className="space-y-6">
        <div className="glass-panel-gold rounded-2xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4 mb-5">
            <div>
              <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
                <Swords className="h-5 w-5 text-emerald-400" /> Live Online 1v1 Showdown
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                Secret Playing XI Lock-In → Live Interactive Toss → Synced 20-Over Broadcast with Trash-Talk Chat
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 px-3 py-1 text-[11px] font-bold text-emerald-200">
              <Radio className="h-3.5 w-3.5 text-emerald-400 animate-pulse" /> Synced for Both Players
            </span>
          </div>

          <div className="grid lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-3">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Home Franchise
              </label>
              <select
                value={teamA}
                onChange={(e) => setTeamA(e.target.value as TeamId)}
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-bold text-white"
              >
                {eligibleTeamIds.map((id) => (
                  <option key={id} value={id}>
                    {id} — {room.teams[id].managerName}
                    {room.teams[id].controllerType === "human" ? " (Human)" : " (AI)"}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Away Franchise
              </label>
              <select
                value={teamB}
                onChange={(e) => setTeamB(e.target.value as TeamId)}
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-bold text-white"
              >
                {eligibleTeamIds.map((id) => (
                  <option key={id} value={id}>
                    {id} — {room.teams[id].managerName}
                    {room.teams[id].controllerType === "human" ? " (Human)" : " (AI)"}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Pitch &amp; Conditions
              </label>
              <select
                value={pitchCondition}
                onChange={(e) => setPitchCondition(e.target.value as PitchCondition)}
                className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-bold text-white"
              >
                {(Object.keys(PITCH_CONDITIONS) as PitchCondition[]).map((k) => (
                  <option key={k} value={k}>
                    {PITCH_CONDITIONS[k].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Series Format
              </label>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ["single", "1G"],
                    ["bo3", "BO3"],
                    ["bo5", "BO5"],
                  ] as const
                ).map(([fmt, lbl]) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setSeriesFormat(fmt)}
                    className={`rounded-xl py-2.5 text-xs font-extrabold border transition cursor-pointer ${
                      seriesFormat === fmt
                        ? "bg-amber-400/25 border-amber-400 text-amber-200"
                        : "bg-slate-950 border-white/10 text-slate-400"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <TeamBadge teamId={teamA} size={42} />
              <div>
                <div className="text-sm font-extrabold text-white">{teamA}</div>
                <div className="text-[10px] text-slate-400">
                  {room.teams[teamA].managerName}
                </div>
              </div>
              <span className="rounded-full bg-amber-400/20 border border-amber-400/40 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-300">
                VS
              </span>
              <div className="text-right">
                <div className="text-sm font-extrabold text-white">{teamB}</div>
                <div className="text-[10px] text-slate-400">
                  {room.teams[teamB].managerName}
                </div>
              </div>
              <TeamBadge teamId={teamB} size={42} />
            </div>

            <button
              type="button"
              disabled={teamA === teamB || actionBusy}
              onClick={() =>
                runWithBusy(() =>
                  onDuelStart(teamA, teamB, seriesFormat, pitchCondition)
                )
              }
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 disabled:opacity-40 text-slate-950 font-extrabold py-3 px-6 text-sm shadow-lg shadow-emerald-500/25 transition cursor-pointer"
            >
              {actionBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Starting 1v1 Lobby...
                </>
              ) : (
                <>
                  <Swords className="h-4 w-4" /> Start Live 1v1{" "}
                  {seriesFormat === "bo3" ? "Series" : "Match"} →
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ================= ACTIVE LIVE 1v1 SHOWDOWN =================
  const tA = room.teams[duel.teamA];
  const tB = room.teams[duel.teamB];
  const iAmA = myTeamId === duel.teamA;
  const iAmB = myTeamId === duel.teamB;
  const canActForA = iAmA || (isHost && tA.controllerType !== "human");
  const canActForB = iAmB || (isHost && tB.controllerType !== "human");
  const condInfo = PITCH_CONDITIONS[duel.pitchCondition];

  const seriesWinner =
    duel.stage === "series_complete"
      ? duel.winsA >= duel.winsB
        ? duel.teamA
        : duel.teamB
      : null;

  return (
    <div className="space-y-5 relative">
      {/* Floating Live Emoji Reactions */}
      {reactions.length > 0 && (
        <div className="pointer-events-none fixed bottom-24 right-6 z-40 flex flex-col items-end gap-1.5">
          {reactions.slice(-5).map((rx) => (
            <div
              key={rx.id}
              className="inline-flex items-center gap-1.5 rounded-full bg-slate-950/90 border border-amber-400/40 px-3.5 py-1.5 text-xs shadow-2xl animate-float-up"
            >
              <span className="text-lg leading-none">{rx.emoji}</span>
              <span className="font-bold text-amber-200">{rx.senderName}</span>
            </div>
          ))}
        </div>
      )}

      {/* Top Series Scoreboard Bar */}
      <div className="glass-panel-gold rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-2">
            <TeamBadge teamId={duel.teamA} size={42} />
            <div>
              <div className="text-sm font-extrabold text-white">{duel.teamA}</div>
              <div className="text-[10px] text-slate-400">{tA.managerName}</div>
            </div>
          </div>

          <div className="rounded-xl bg-slate-950/80 border border-amber-400/35 px-4 py-1.5 text-center">
            <div className="text-[9px] font-extrabold uppercase tracking-widest text-amber-300">
              {duel.format === "bo5"
                ? `Best of 5 • Game ${duel.gameNumber}`
                : duel.format === "bo3"
                  ? `Best of 3 • Game ${duel.gameNumber}`
                  : "Live 1v1 Showdown"}
            </div>
            <div className="font-mono text-xl font-black text-white tabular-nums">
              {duel.winsA} <span className="text-slate-500">–</span> {duel.winsB}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="text-right">
              <div className="text-sm font-extrabold text-white">{duel.teamB}</div>
              <div className="text-[10px] text-slate-400">{tB.managerName}</div>
            </div>
            <TeamBadge teamId={duel.teamB} size={42} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-white/8 border border-white/15 px-3 py-1 text-[11px] font-semibold text-sky-200">
            {condInfo.label}
          </span>
          <button
            type="button"
            onClick={() => setShowChat((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold border transition cursor-pointer ${
              showChat
                ? "bg-amber-400/20 border-amber-400/50 text-amber-200"
                : "bg-white/8 border-white/15 text-slate-300"
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            {showChat ? "Hide Chat" : "Match Chat"}
          </button>
          <button
            type="button"
            onClick={onDuelReset}
            className="rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 px-3 py-1.5 text-xs font-bold text-slate-300 transition cursor-pointer"
          >
            New Matchup
          </button>
        </div>
      </div>

      {/* Main Content + Live Trash-Talk Chat Layout */}
      <div className={`grid gap-5 items-start ${showChat ? "lg:grid-cols-12" : ""}`}>
        <div className={showChat ? "lg:col-span-8 space-y-5" : "space-y-5"}>
          {/* ===== STAGE 1: SECRET PLAYING XI LOCK-IN ===== */}
          {duel.stage === "xi_lock" && (
            <div className="space-y-4">
              <div className="glass-panel rounded-2xl p-5 text-center border border-amber-400/30">
                <div className="inline-flex items-center gap-2 rounded-full bg-amber-400/15 border border-amber-400/40 px-3 py-1 text-[11px] font-extrabold uppercase tracking-widest text-amber-300 mb-2">
                  <Lock className="h-3.5 w-3.5" /> Secret Playing XI Lock-In
                </div>
                <h3 className="text-lg sm:text-xl font-extrabold text-white">
                  Lock Your Playing XI, Captain, WK &amp; Impact Subs
                </h3>
                <p className="text-xs text-slate-300 mt-1 max-w-xl mx-auto">
                  Your opponent&apos;s lineup stays <strong>completely hidden</strong> until both managers click Ready. Once both lock in, the <strong>Live Interactive Toss</strong> begins!
                </p>
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                {(
                  [
                    {
                      tid: duel.teamA,
                      team: tA,
                      ready: duel.readyA,
                      canControl: canActForA,
                    },
                    {
                      tid: duel.teamB,
                      team: tB,
                      ready: duel.readyB,
                      canControl: canActForB,
                    },
                  ] as const
                ).map((side) => {
                  const xi = getTeamXIToLock(side.tid);
                  const squadMap = new Map(side.team.squad.map((p) => [p.id, p]));
                  const players = xi.playerIds
                    .map((id) => squadMap.get(id))
                    .filter((p): p is NonNullable<typeof p> => Boolean(p));

                  return (
                    <div
                      key={side.tid}
                      className={`rounded-2xl p-5 border ${
                        side.ready
                          ? "bg-emerald-500/10 border-emerald-400/45"
                          : "glass-panel border-white/10"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3 mb-3">
                        <div className="flex items-center gap-2.5">
                          <TeamBadge teamId={side.tid} size={34} />
                          <div>
                            <div className="text-sm font-extrabold text-white">
                              {IPL_TEAMS[side.tid].name}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {side.team.managerName}
                            </div>
                          </div>
                        </div>
                        {side.ready ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400 px-2.5 py-1 text-[10px] font-extrabold text-slate-950">
                            <CheckCircle2 className="h-3 w-3" /> LOCKED
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/40 px-2.5 py-1 text-[10px] font-bold text-amber-200 animate-pulse">
                            Selecting...
                          </span>
                        )}
                      </div>

                      {side.canControl ? (
                        <>
                          <div className="space-y-1 max-h-60 overflow-y-auto pr-1 mb-4">
                            {players.map((p, i) => (
                              <div
                                key={p.id}
                                className="flex items-center justify-between rounded-lg bg-slate-950/65 px-2.5 py-1.5 text-xs"
                              >
                                <span className="text-white font-semibold truncate">
                                  <span className="text-slate-500 font-mono mr-1.5">
                                    {i + 1}.
                                  </span>
                                  {p.name}
                                  {xi.captainId === p.id && (
                                    <span className="ml-1 text-[10px] font-extrabold text-amber-300">
                                      (C)
                                    </span>
                                  )}
                                  {xi.wicketkeeperId === p.id && (
                                    <span className="ml-1 text-[10px] font-extrabold text-sky-300">
                                      (WK)
                                    </span>
                                  )}
                                </span>
                                <span className="text-[10px] text-slate-400 shrink-0">
                                  {p.role}
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {!side.ready && (
                              <button
                                type="button"
                                onClick={() => onGoToXIEditor(side.tid)}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 py-2.5 px-3 text-xs font-bold text-slate-200 cursor-pointer"
                              >
                                <Users className="h-3.5 w-3.5" /> Edit Lineup / C / WK
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={side.ready || actionBusy}
                              onClick={() => runWithBusy(() => onDuelLockXI(xi))}
                              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-4 text-xs font-extrabold transition cursor-pointer ${
                                side.ready
                                  ? "bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 cursor-default"
                                  : "bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 shadow-lg"
                              }`}
                            >
                              {actionBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : side.ready ? (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5" /> XI Locked &amp; Ready
                                </>
                              ) : (
                                <>
                                  <Lock className="h-3.5 w-3.5" /> Lock XI &amp; Ready
                                </>
                              )}
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="py-12 px-4 text-center rounded-xl bg-slate-950/70 border border-dashed border-white/15">
                          <EyeOff className="h-8 w-8 text-amber-400/70 mx-auto mb-2.5" />
                          <div className="text-sm font-extrabold text-white">
                            Secret Opponent Lineup
                          </div>
                          <p className="text-[11px] text-slate-400 mt-1">
                            {side.ready
                              ? `${side.team.managerName} has locked their Playing XI! Lock yours to flip the Toss.`
                              : `Waiting for ${side.team.managerName} to pick their XI, Captain, WK & Impact Subs...`}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===== STAGE 2: LIVE INTERACTIVE TOSS ===== */}
          {duel.stage === "toss_decision" && duel.tossWinner && (
            <div className="glass-panel-gold rounded-2xl p-6 sm:p-8 text-center space-y-5">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-400/20 border border-amber-400/60 text-amber-300 shadow-[0_0_30px_rgba(245,185,66,0.3)]">
                <Coins className="h-9 w-9" />
              </div>

              <div>
                <div className="text-xs font-extrabold uppercase tracking-widest text-amber-300">
                  Live Coin Toss Result
                </div>
                <h3 className="text-2xl sm:text-3xl font-black text-white mt-1 flex items-center justify-center gap-3">
                  <TeamBadge teamId={duel.tossWinner} size={38} />
                  <span>{IPL_TEAMS[duel.tossWinner].name} Won the Toss!</span>
                </h3>
                <p className="text-xs text-slate-300 mt-2 max-w-lg mx-auto">
                  <strong>Conditions ({condInfo.label}):</strong> {condInfo.description}
                </p>
              </div>

              {myTeamId === duel.tossWinner || isHost ? (
                <div className="grid sm:grid-cols-2 gap-3 max-w-md mx-auto pt-2">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => runWithBusy(() => onDuelTossCall("bat"))}
                    className="rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold py-4 px-5 text-sm shadow-lg transition cursor-pointer disabled:opacity-50"
                  >
                    {actionBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin mx-auto" />
                    ) : (
                      "🏏 Choose to BAT FIRST"
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => runWithBusy(() => onDuelTossCall("bowl"))}
                    className="rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 font-extrabold py-4 px-5 text-sm shadow-lg transition cursor-pointer disabled:opacity-50"
                  >
                    {actionBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin mx-auto" />
                    ) : (
                      "⚾ Choose to BOWL FIRST"
                    )}
                  </button>
                </div>
              ) : (
                <div className="inline-flex items-center gap-2 rounded-xl bg-slate-950/75 border border-white/15 px-5 py-3 text-xs font-bold text-amber-200">
                  <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                  Waiting for {room.teams[duel.tossWinner].managerName} ({duel.tossWinner}) to decide Bat or Bowl...
                </div>
              )}
            </div>
          )}

          {/* ===== STAGE 3 & 4: LIVE MATCH & SERIES COMPLETE ===== */}
          {(duel.stage === "live_match" || duel.stage === "series_complete") &&
            duel.currentMatch && (
              <div className="space-y-4">
                {/* Series Winner Banner */}
                {duel.stage === "series_complete" && seriesWinner && (
                  <div className="rounded-2xl bg-gradient-to-r from-amber-500/25 via-yellow-400/15 to-emerald-500/20 border border-amber-400/60 p-5 flex flex-wrap items-center justify-between gap-4 shadow-xl">
                    <div className="flex items-center gap-3.5">
                      <TeamBadge teamId={seriesWinner} size={52} />
                      <div>
                        <div className="text-[11px] font-extrabold uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
                          <Trophy className="h-4 w-4" />{" "}
                          {duel.format === "bo5"
                            ? "Best-of-5 Series Champions!"
                            : duel.format === "bo3"
                              ? "Best-of-3 Series Champions!"
                              : "1v1 Match Winner!"}
                        </div>
                        <div className="text-xl sm:text-2xl font-black text-white">
                          {IPL_TEAMS[seriesWinner].name} ({duel.winsA}–{duel.winsB})
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          runWithBusy(() =>
                            onDuelRematch(duel.format, duel.pitchCondition)
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold px-4 py-2.5 text-xs shadow-lg cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Play Rematch
                      </button>
                      {duel.format === "single" && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() =>
                            runWithBusy(() => onDuelRematch("bo3", duel.pitchCondition))
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold px-4 py-2.5 text-xs shadow-lg cursor-pointer"
                        >
                          <Zap className="h-3.5 w-3.5" /> Rematch as Best-of-3
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Next Game Bar (Mid Best-of-3 or Best-of-5 Series) */}
                {duel.stage === "live_match" && duel.format !== "single" && (
                  <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border border-sky-400/35">
                    <div className="text-xs text-slate-200">
                      <strong>Series Alive ({duel.winsA}–{duel.winsB})!</strong> Ready for{" "}
                      <span className="text-amber-300 font-bold">
                        Game {duel.gameNumber + 1} of {duel.format === "bo5" ? 5 : 3}
                      </span>
                      ? Pick the next pitch &amp; adjust your Playing XI:
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={nextGamePitch}
                        onChange={(e) =>
                          setNextGamePitch(e.target.value as PitchCondition)
                        }
                        className="rounded-lg bg-slate-950 border border-white/15 px-2.5 py-1.5 text-xs font-bold text-white"
                      >
                        {(Object.keys(PITCH_CONDITIONS) as PitchCondition[]).map(
                          (k) => (
                            <option key={k} value={k}>
                              {PITCH_CONDITIONS[k].label}
                            </option>
                          )
                        )}
                      </select>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          runWithBusy(() => onDuelNextGame(nextGamePitch))
                        }
                        className="rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 text-white font-extrabold px-4 py-2 text-xs shadow cursor-pointer"
                      >
                        Start Game {duel.gameNumber + 1} →
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between px-1">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                    <Radio className="h-3.5 w-3.5 animate-pulse" /> Synced Live for Both Managers
                  </span>
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={suspenseMode}
                      onChange={(e) => setSuspenseMode(e.target.checked)}
                      className="accent-amber-400"
                    />
                    5-Over Suspense Reveal
                  </label>
                </div>

                <MatchScorecardView
                  match={duel.currentMatch}
                  animateCheckpoints={suspenseMode}
                />
              </div>
            )}
        </div>

        {/* Right Column: Live In-Match Trash-Talk Chat & Reactions */}
        {showChat && (
          <aside className="lg:col-span-4 glass-panel rounded-2xl p-4 flex flex-col h-[480px] lg:sticky lg:top-24">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5 mb-3">
              <h3 className="text-xs font-extrabold uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
                <MessageSquare className="h-4 w-4" /> Live 1v1 Match Chat
              </h3>
              <span className="text-[10px] text-emerald-300 font-bold">
                Reactions &amp; Banter
              </span>
            </div>
            <div className="flex-1 min-h-0 flex flex-col">
              <WarRoomChat
                messages={room.chatMessages || []}
                onSendMessage={onSendChat}
                onSendReaction={onSendReaction}
              />
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
