"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import confetti from "canvas-confetti";
import {
  ArrowDown,
  ArrowUp,
  Award,
  Check,
  ClipboardCheck,
  Copy,
  Crown,
  Download,
  Flame,
  Globe2,
  Play,
  Radio,
  RefreshCw,
  Shield,
  Sparkles,
  Swords,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  MatchResult,
  PitchCondition,
  PlayingXIConfig,
  RoomState,
  TeamId,
  TournamentResult,
} from "@/lib/types";
import { IPL_TEAMS, TEAM_IDS } from "@/lib/teams";
import { selectOptimalPlayingXI } from "@/lib/ai-bidder";
import { PITCH_CONDITIONS, simulateT20Match } from "@/lib/match-simulator";
import { simulateFullTournament } from "@/lib/tournament-engine";
import { generateAuctionReportCard } from "@/lib/auction-grades";
import { formatINR, getCountryFlag } from "@/lib/auction-utils";
import {
  buildSquadShareText,
  buildTournamentShareText,
  downloadSquadCardPNG,
  downloadTournamentCardPNG,
} from "@/lib/export-card";
import { TeamBadge } from "./TeamBadge";
import { MatchScorecardView } from "./MatchScorecardView";

interface PostAuctionHubProps {
  room: RoomState;
  mySocketId: string;
  myTeamId: TeamId | null;
  onSaveXI: (config: PlayingXIConfig) => void;
  onSaveMatchResult: (match: MatchResult) => void;
}

export function PostAuctionHub({
  room,
  mySocketId,
  myTeamId,
  onSaveXI,
  onSaveMatchResult,
}: PostAuctionHubProps) {
  const isHost = room.hostSocketId === mySocketId;
  const [activeTab, setActiveTab] = useState<"xi" | "1v1" | "tournament" | "grades">("xi");
  const reportCard = useMemo(() => generateAuctionReportCard(room), [room]);

  // --- Playing XI Editor State ---
  const [editingTeamId, setEditingTeamId] = useState<TeamId>(myTeamId || "CSK");
  const editingTeam = room.teams[editingTeamId];

  const initialXI = useMemo(() => {
    return (
      room.playingXIs[editingTeamId] ||
      selectOptimalPlayingXI(editingTeamId, editingTeam.squad)
    );
  }, [room.playingXIs, editingTeamId, editingTeam.squad]);

  const [draftXI, setDraftXI] = useState<PlayingXIConfig>(initialXI);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState<string | null>(null);

  const handleSelectEditTeam = (teamId: TeamId) => {
    setEditingTeamId(teamId);
    const next =
      room.playingXIs[teamId] ||
      selectOptimalPlayingXI(teamId, room.teams[teamId].squad);
    setDraftXI(next);
    setSavedNotice(false);
  };

  const canEditCurrentTeam =
    isHost || (editingTeam.socketId === mySocketId && editingTeam.controllerType === "human");

  const squadMap = useMemo(
    () => new Map(editingTeam.squad.map((p) => [p.id, p])),
    [editingTeam.squad]
  );

  const xiPlayers = draftXI.playerIds
    .map((id) => squadMap.get(id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const benchPlayers = editingTeam.squad.filter(
    (p) => !draftXI.playerIds.includes(p.id)
  );

  const xiOverseasCount = xiPlayers.filter((p) => p.isOverseas).length;

  const togglePlayerInXI = (playerId: string) => {
    if (!canEditCurrentTeam) return;
    setSavedNotice(false);
    if (draftXI.playerIds.includes(playerId)) {
      setDraftXI((prev) => ({
        ...prev,
        playerIds: prev.playerIds.filter((id) => id !== playerId),
      }));
    } else if (draftXI.playerIds.length < 11) {
      setDraftXI((prev) => ({
        ...prev,
        playerIds: [...prev.playerIds, playerId],
        impactSubIds: (prev.impactSubIds || []).filter((id) => id !== playerId),
      }));
    }
  };

  const toggleImpactSub = (playerId: string) => {
    if (!canEditCurrentTeam) return;
    setSavedNotice(false);
    setDraftXI((prev) => {
      const current = prev.impactSubIds || [];
      if (current.includes(playerId)) {
        return { ...prev, impactSubIds: current.filter((id) => id !== playerId) };
      }
      if (current.length >= 4) return prev;
      return { ...prev, impactSubIds: [...current, playerId] };
    });
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(key);
      setTimeout(() => setCopiedSummary(null), 2200);
    } catch {}
  };

  const moveOrder = (idx: number, dir: -1 | 1) => {
    if (!canEditCurrentTeam) return;
    const target = idx + dir;
    if (target < 0 || target >= draftXI.playerIds.length) return;
    setSavedNotice(false);
    const copy = [...draftXI.playerIds];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    setDraftXI((prev) => ({ ...prev, playerIds: copy }));
  };

  const handleAutoPickXI = () => {
    if (!canEditCurrentTeam) return;
    const auto = selectOptimalPlayingXI(editingTeamId, editingTeam.squad);
    setDraftXI(auto);
    setSavedNotice(false);
  };

  const requiredXISize = Math.min(11, editingTeam.squad.length);

  const handleConfirmSaveXI = () => {
    if (draftXI.playerIds.length !== requiredXISize) return;
    onSaveXI(draftXI);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2400);
  };

  // --- 1v1 Match Simulator State (Synced across all humans in the room!) ---
  const [matchTeamA, setMatchTeamA] = useState<TeamId>(myTeamId || "CSK");
  const [matchTeamB, setMatchTeamB] = useState<TeamId>(
    myTeamId === "MI" ? "CSK" : "MI"
  );
  const [pitchCondition, setPitchCondition] = useState<PitchCondition>("dew");
  const [suspenseMode, setSuspenseMode] = useState(true);
  const [localMatchResult, setLocalMatchResult] = useState<MatchResult | null>(
    room.latestMatch ?? null
  );
  const [hasUnseenSyncedMatch, setHasUnseenSyncedMatch] = useState(false);
  const lastSeenMatchIdRef = useRef<string | null>(room.latestMatch?.id ?? null);

  // Sync incoming 1v1 match simulated by any other human in the room!
  useEffect(() => {
    const synced = room.latestMatch;
    if (!synced) return;
    if (synced.id !== lastSeenMatchIdRef.current) {
      lastSeenMatchIdRef.current = synced.id;
      setLocalMatchResult(synced);
      setMatchTeamA(synced.teamA);
      setMatchTeamB(synced.teamB);
      setPitchCondition(synced.condition);
      // If this match involves my franchise, jump straight to 1v1 view so both humans watch together!
      if (myTeamId && (synced.teamA === myTeamId || synced.teamB === myTeamId)) {
        setActiveTab("1v1");
        setHasUnseenSyncedMatch(false);
      } else if (activeTab !== "1v1") {
        setHasUnseenSyncedMatch(true);
      }
    }
  }, [room.latestMatch, myTeamId, activeTab]);

  const displayedMatch = localMatchResult ?? room.latestMatch ?? null;

  const handleRun1v1 = () => {
    if (matchTeamA === matchTeamB) return;
    const xiA =
      matchTeamA === editingTeamId && draftXI.playerIds.length === 11
        ? draftXI
        : room.playingXIs[matchTeamA];
    const xiB =
      matchTeamB === editingTeamId && draftXI.playerIds.length === 11
        ? draftXI
        : room.playingXIs[matchTeamB];

    const res = simulateT20Match({
      teamA: matchTeamA,
      teamB: matchTeamB,
      squadA: room.teams[matchTeamA].squad,
      squadB: room.teams[matchTeamB].squad,
      xiA,
      xiB,
      condition: pitchCondition,
      label: "1v1 Exhibition Showdown",
      stage: "exhibition",
    });
    lastSeenMatchIdRef.current = res.id;
    setLocalMatchResult(res);
    onSaveMatchResult(res);
  };

  // --- Full 10-Team IPL Tournament State ---
  const [tournamentFormat, setTournamentFormat] = useState<"single" | "double">("single");
  const [tournament, setTournament] = useState<TournamentResult | null>(null);
  const [inspectMatch, setInspectMatch] = useState<MatchResult | null>(null);
  const [fixtureFilterTeam, setFixtureFilterTeam] = useState<TeamId | "ALL">("ALL");

  const handleRunTournament = () => {
    const mergedXIs: Partial<Record<TeamId, PlayingXIConfig>> = {
      ...room.playingXIs,
    };
    if (draftXI.playerIds.length === 11) {
      mergedXIs[editingTeamId] = draftXI;
    }

    const result = simulateFullTournament(room.teams, mergedXIs, tournamentFormat);
    setTournament(result);

    // Champion confetti celebration!
    const champ = IPL_TEAMS[result.champion];
    confetti({
      particleCount: 110,
      spread: 85,
      origin: { y: 0.55 },
      colors: [champ.primaryColor, champ.accentColor, "#F5B942", "#FFFFFF"],
    });
  };

  const filteredFixtures = useMemo(() => {
    if (!tournament) return [];
    if (fixtureFilterTeam === "ALL") return tournament.leagueMatches;
    return tournament.leagueMatches.filter(
      (m) => m.teamA === fixtureFilterTeam || m.teamB === fixtureFilterTeam
    );
  }, [tournament, fixtureFilterTeam]);

  return (
    <div className="min-h-screen pb-16">
      {/* Top Broadcast Hub Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/85 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 shadow-lg">
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-white tracking-tight leading-none">
                POST-AUCTION <span className="text-amber-400">SIMULATION HUB</span>
              </h1>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {room.settings.roomName} • Room {room.code} • All 10 Franchises Drafted
              </p>
            </div>
          </div>

          {/* 4 Main Navigation Tabs */}
          <div className="flex flex-wrap rounded-xl bg-slate-900/90 border border-white/10 p-1 gap-1">
            <button
              onClick={() => setActiveTab("xi")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition cursor-pointer ${
                activeTab === "xi"
                  ? "bg-blue-600 text-white shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Users className="h-3.5 w-3.5" /> 1. Playing XI
            </button>
            <button
              onClick={() => {
                setActiveTab("1v1");
                setHasUnseenSyncedMatch(false);
              }}
              className={`relative inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition cursor-pointer ${
                activeTab === "1v1"
                  ? "bg-emerald-600 text-white shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Swords className="h-3.5 w-3.5" /> 2. 1v1 Match
              {hasUnseenSyncedMatch && (
                <span className="ml-0.5 inline-flex h-2 w-2 rounded-full bg-amber-400 animate-ping" />
              )}
            </button>
            <button
              onClick={() => setActiveTab("tournament")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition cursor-pointer ${
                activeTab === "tournament"
                  ? "bg-amber-500 text-slate-950 shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Trophy className="h-3.5 w-3.5" /> 3. IPL Tournament
            </button>
            <button
              onClick={() => setActiveTab("grades")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition cursor-pointer ${
                activeTab === "grades"
                  ? "bg-violet-600 text-white shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" /> 4. Report Card
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 sm:px-6 py-6">
        {/* ================= TAB 1: PLAYING XI & CAPTAIN/WK ================= */}
        {activeTab === "xi" && (
          <div className="space-y-6">
            {/* Team Selector Ribbon */}
            <div className="flex items-center gap-2 overflow-x-auto pb-2">
              {TEAM_IDS.map((id) => {
                const active = editingTeamId === id;
                const isMine = myTeamId === id;
                return (
                  <button
                    key={id}
                    onClick={() => handleSelectEditTeam(id)}
                    className={`flex items-center gap-2 rounded-xl px-3.5 py-2 border shrink-0 transition cursor-pointer ${
                      active
                        ? "bg-amber-400/18 border-amber-400 text-white"
                        : "bg-slate-900/70 border-white/10 text-slate-300 hover:bg-white/8"
                    }`}
                  >
                    <TeamBadge teamId={id} size={26} />
                    <div className="text-left">
                      <div className="text-xs font-extrabold leading-none">
                        {id} {isMine ? "(YOU)" : ""}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {room.teams[id].squad.length} players
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid lg:grid-cols-12 gap-6 items-start">
              {/* Left 7 Cols: Ordered Playing XI (1-11) */}
              <div className="lg:col-span-7 glass-panel rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4 mb-4">
                  <div className="flex items-center gap-3">
                    <TeamBadge teamId={editingTeamId} size={44} />
                    <div>
                      <h2 className="text-lg font-extrabold text-white">
                        {IPL_TEAMS[editingTeamId].name} — Playing XI
                      </h2>
                      <p className="text-xs text-slate-400">
                        Batting order 1–11 •{" "}
                        <span
                          className={
                            xiOverseasCount > 4
                              ? "text-rose-400 font-bold"
                              : "text-emerald-400 font-semibold"
                          }
                        >
                          {xiOverseasCount}/4 Overseas in XI
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() =>
                        downloadSquadCardPNG(editingTeam, draftXI, room.settings.roomName)
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 px-3 py-2 text-xs font-bold text-amber-200 transition cursor-pointer"
                      title="Download shareable PNG graphic of this Playing XI"
                    >
                      <Download className="h-3.5 w-3.5" /> Export PNG
                    </button>
                    <button
                      onClick={() =>
                        handleCopyText("xi", buildSquadShareText(editingTeam, draftXI))
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 px-3 py-2 text-xs font-bold text-slate-200 transition cursor-pointer"
                    >
                      {copiedSummary === "xi" ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied!
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Copy Text
                        </>
                      )}
                    </button>
                    {canEditCurrentTeam && (
                      <>
                        <button
                          onClick={handleAutoPickXI}
                          className="rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 px-3 py-2 text-xs font-bold text-slate-200 transition cursor-pointer"
                        >
                          Auto-Pick Best XI
                        </button>
                        <button
                          onClick={handleConfirmSaveXI}
                          disabled={draftXI.playerIds.length !== requiredXISize}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-extrabold px-4 py-2 text-xs transition cursor-pointer"
                        >
                          {savedNotice ? (
                            <>
                              <Check className="h-3.5 w-3.5" /> Saved!
                            </>
                          ) : (
                            <>Save XI ({draftXI.playerIds.length}/{requiredXISize})</>
                          )}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Live XI Balance Telemetry Strip */}
                {(() => {
                  const wkCnt = xiPlayers.filter((p) => p.role === "Wicketkeeper").length;
                  const batCnt = xiPlayers.filter((p) => p.role === "Batter").length;
                  const arCnt = xiPlayers.filter((p) => p.role === "All-Rounder").length;
                  const paceCnt = xiPlayers.filter((p) => p.role === "Fast Bowler").length;
                  const spinCnt = xiPlayers.filter((p) => p.role === "Spinner").length;
                  const bowlOpts = paceCnt + spinCnt + xiPlayers.filter((p) => p.role === "All-Rounder" && p.bowlingStyle !== "None").length;

                  return (
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 mb-4">
                      {[
                        { label: "WK", val: wkCnt, ok: wkCnt >= 1 },
                        { label: "Batters", val: batCnt, ok: batCnt >= 3 },
                        { label: "All-Rnd", val: arCnt, ok: arCnt >= 1 },
                        { label: "Pace", val: paceCnt, ok: paceCnt >= 2 },
                        { label: "Spin", val: spinCnt, ok: spinCnt >= 1 },
                        { label: "Bowl Opts", val: bowlOpts, ok: bowlOpts >= 5 },
                      ].map((m) => (
                        <div
                          key={m.label}
                          className={`rounded-xl px-2.5 py-1.5 text-center border ${
                            m.ok
                              ? "bg-emerald-500/10 border-emerald-400/30"
                              : "bg-amber-500/10 border-amber-400/35"
                          }`}
                        >
                          <div className="text-[10px] uppercase tracking-wider text-slate-400">
                            {m.label}
                          </div>
                          <div
                            className={`font-mono text-sm font-extrabold ${
                              m.ok ? "text-emerald-300" : "text-amber-300"
                            }`}
                          >
                            {m.val}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}

                <div className="space-y-1.5">
                  {xiPlayers.map((p, idx) => {
                    const isCap = draftXI.captainId === p.id;
                    const isWK = draftXI.wicketkeeperId === p.id;

                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/65 border border-white/10 px-3 py-2.5"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/10 font-mono text-xs font-extrabold text-amber-300">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-bold text-white truncate">
                                {p.name}
                              </span>
                              <span className="text-xs">{getCountryFlag(p.nationality)}</span>
                              {p.isOverseas && (
                                <span className="rounded bg-violet-500/20 px-1 py-0.2 text-[9px] font-bold text-violet-200">
                                  OS
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {p.role} • Form {p.recentFormRating} • Legacy {p.iplLegacyRating}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            disabled={!canEditCurrentTeam}
                            onClick={() =>
                              setDraftXI((prev) => ({ ...prev, captainId: p.id }))
                            }
                            className={`rounded-lg px-2 py-1 text-[10px] font-extrabold border transition cursor-pointer ${
                              isCap
                                ? "bg-amber-400 text-slate-950 border-amber-300"
                                : "bg-white/5 text-slate-400 border-white/10 hover:text-white"
                            }`}
                            title="Assign Captain"
                          >
                            C
                          </button>
                          <button
                            disabled={!canEditCurrentTeam}
                            onClick={() =>
                              setDraftXI((prev) => ({ ...prev, wicketkeeperId: p.id }))
                            }
                            className={`rounded-lg px-2 py-1 text-[10px] font-extrabold border transition cursor-pointer ${
                              isWK
                                ? "bg-sky-400 text-slate-950 border-sky-300"
                                : "bg-white/5 text-slate-400 border-white/10 hover:text-white"
                            }`}
                            title="Assign Wicketkeeper"
                          >
                            WK
                          </button>

                          {canEditCurrentTeam && (
                            <>
                              <button
                                onClick={() => moveOrder(idx, -1)}
                                disabled={idx === 0}
                                className="rounded p-1 bg-white/5 hover:bg-white/15 text-slate-300 disabled:opacity-30 cursor-pointer"
                                title="Move up batting order"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => moveOrder(idx, 1)}
                                disabled={idx === xiPlayers.length - 1}
                                className="rounded p-1 bg-white/5 hover:bg-white/15 text-slate-300 disabled:opacity-30 cursor-pointer"
                                title="Move down batting order"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => togglePlayerInXI(p.id)}
                                className="rounded p-1 bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 cursor-pointer"
                                title="Move to bench"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right 5 Cols: Squad Bench & Impact Player Substitutes */}
              <div className="lg:col-span-5 glass-panel rounded-2xl p-5">
                <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-3">
                  <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                    <Shield className="h-4 w-4 text-sky-400" /> Bench &amp; Impact Subs ({benchPlayers.length})
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                    <Zap className="h-3 w-3" /> {(draftXI.impactSubIds || []).length}/4 IMP
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mb-3">
                  Nominate up to <strong>4 Impact Player Subs</strong>. In matches, the best batting or bowling sub deploys automatically in the 2nd innings (respecting the max-4 overseas rule).
                </p>

                {benchPlayers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    All drafted squad players are currently in the Playing XI.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                    {benchPlayers.map((p) => {
                      const isImpact = (draftXI.impactSubIds || []).includes(p.id);
                      return (
                        <div
                          key={p.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
                            isImpact
                              ? "bg-emerald-500/12 border-emerald-400/40"
                              : "bg-slate-950/55 border-white/8"
                          }`}
                        >
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold text-white">
                                {p.name}
                              </span>
                              <span className="text-xs">{getCountryFlag(p.nationality)}</span>
                              {p.isOverseas && (
                                <span className="rounded bg-violet-500/20 px-1 py-0.2 text-[9px] font-bold text-violet-200">
                                  OS
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {p.role} • Form {p.recentFormRating} • Legacy {p.iplLegacyRating}
                            </div>
                          </div>

                          {canEditCurrentTeam && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                onClick={() => toggleImpactSub(p.id)}
                                disabled={!isImpact && (draftXI.impactSubIds || []).length >= 4}
                                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold border transition cursor-pointer ${
                                  isImpact
                                    ? "bg-emerald-400 text-slate-950 border-emerald-300"
                                    : "bg-white/5 hover:bg-white/12 text-slate-300 border-white/15 disabled:opacity-35"
                                }`}
                                title="Nominate as Impact Player Substitute"
                              >
                                ⚡ IMP
                              </button>
                              <button
                                onClick={() => togglePlayerInXI(p.id)}
                                disabled={draftXI.playerIds.length >= 11}
                                className="rounded-lg bg-blue-600/80 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 px-3 py-1.5 text-xs font-bold text-white transition cursor-pointer"
                              >
                                + XI
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 2: 1v1 MATCH SIMULATOR ================= */}
        {activeTab === "1v1" && (
          <div className="space-y-6">
            <div className="glass-panel rounded-2xl p-6">
              <div className="grid lg:grid-cols-12 gap-5 items-end">
                {/* Team A */}
                <div className="lg:col-span-3">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Home Franchise
                  </label>
                  <select
                    value={matchTeamA}
                    onChange={(e) => setMatchTeamA(e.target.value as TeamId)}
                    className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-bold text-white focus:border-sky-400 focus:outline-none"
                  >
                    {TEAM_IDS.map((id) => (
                      <option key={id} value={id}>
                        {id} — {IPL_TEAMS[id].name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Team B */}
                <div className="lg:col-span-3">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Away Franchise
                  </label>
                  <select
                    value={matchTeamB}
                    onChange={(e) => setMatchTeamB(e.target.value as TeamId)}
                    className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-bold text-white focus:border-amber-400 focus:outline-none"
                  >
                    {TEAM_IDS.map((id) => (
                      <option key={id} value={id}>
                        {id} — {IPL_TEAMS[id].name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Venue / Pitch Condition */}
                <div className="lg:col-span-3">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Pitch &amp; Conditions
                  </label>
                  <select
                    value={pitchCondition}
                    onChange={(e) => setPitchCondition(e.target.value as PitchCondition)}
                    className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-bold text-white focus:border-emerald-400 focus:outline-none"
                  >
                    {(Object.keys(PITCH_CONDITIONS) as PitchCondition[]).map((k) => (
                      <option key={k} value={k}>
                        {PITCH_CONDITIONS[k].label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Simulate Button */}
                <div className="lg:col-span-3 space-y-2">
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={suspenseMode}
                      onChange={(e) => setSuspenseMode(e.target.checked)}
                      className="accent-amber-400"
                    />
                    Suspenseful 5-Over Checkpoint Reveal
                  </label>
                  <button
                    onClick={handleRun1v1}
                    disabled={matchTeamA === matchTeamB}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 disabled:opacity-40 text-slate-950 font-extrabold py-3 px-5 text-sm shadow-lg shadow-emerald-500/20 transition cursor-pointer"
                  >
                    <Swords className="h-4 w-4" />
                    Simulate 20-Over T20 Match
                  </button>
                </div>
              </div>
              {matchTeamA === matchTeamB && (
                <p className="mt-2 text-xs text-rose-400">
                  Select two different franchises to simulate a match.
                </p>
              )}

              {/* Broadcast Face-Off Preview Strip */}
              {matchTeamA !== matchTeamB && (
                <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <TeamBadge teamId={matchTeamA} size={40} />
                    <span className="text-sm font-extrabold text-white">
                      {IPL_TEAMS[matchTeamA].shortName}
                    </span>
                    <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-300">
                      VS
                    </span>
                    <span className="text-sm font-extrabold text-white">
                      {IPL_TEAMS[matchTeamB].shortName}
                    </span>
                    <TeamBadge teamId={matchTeamB} size={40} />
                  </div>
                  <div className="text-xs text-slate-400">
                    <strong className="text-sky-300">{IPL_TEAMS[matchTeamA].homeVenue}</strong> •{" "}
                    {PITCH_CONDITIONS[pitchCondition].description}
                  </div>
                </div>
              )}
            </div>

            {displayedMatch ? (
              <div className="space-y-3">
                {room.latestMatch && room.latestMatch.id === displayedMatch.id && (
                  <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 border border-emerald-400/35 px-3.5 py-1 text-[11px] font-bold text-emerald-200">
                    <Radio className="h-3.5 w-3.5 text-emerald-400 animate-pulse" />
                    Synced Live Across Room — Both managers see this exact 1v1 match!
                  </div>
                )}
                <MatchScorecardView
                  match={displayedMatch}
                  animateCheckpoints={suspenseMode}
                />
              </div>
            ) : (
              <div className="glass-panel rounded-2xl p-12 text-center">
                <Swords className="h-12 w-12 text-emerald-400/70 mx-auto mb-3" />
                <h3 className="text-lg font-bold text-white">
                  Head-to-Head T20 Broadcast Simulator
                </h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto mt-1.5">
                  Choose any two drafted franchises and pitch conditions above to watch a full
                  20-over match unfold with toss analysis, 5-over checkpoints, full scorecards, and
                  tactical breakdowns.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 3: FULL 10-TEAM IPL TOURNAMENT ================= */}
        {activeTab === "tournament" && (
          <div className="space-y-6">
            {/* Control Strip */}
            <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
                  <Trophy className="h-5 w-5 text-amber-400" /> Full 10-Team IPL Season Simulator
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  League Stage + Live NRR Points Table + Qualifier 1, Eliminator, Qualifier 2 &amp; Grand Final
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex rounded-xl bg-slate-950 border border-white/10 p-1">
                  <button
                    onClick={() => setTournamentFormat("single")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                      tournamentFormat === "single"
                        ? "bg-blue-600 text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    Single Round-Robin (45)
                  </button>
                  <button
                    onClick={() => setTournamentFormat("double")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                      tournamentFormat === "double"
                        ? "bg-blue-600 text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    Double Round-Robin (90)
                  </button>
                </div>

                <button
                  onClick={handleRunTournament}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold px-5 py-2.5 text-sm shadow-lg shadow-amber-500/25 transition cursor-pointer"
                >
                  {tournament ? (
                    <>
                      <RefreshCw className="h-4 w-4" /> Re-Simulate Season
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-slate-950" /> Simulate Full IPL Season
                    </>
                  )}
                </button>
              </div>
            </div>

            {tournament ? (
              <>
                {/* CHAMPION TROPHY SCREEN */}
                <div className="glass-panel-gold rounded-2xl p-6 sm:p-8 text-center relative overflow-hidden">
                  <div className="inline-flex items-center gap-2 rounded-full bg-amber-400/20 border border-amber-400/50 px-4 py-1 text-xs font-extrabold uppercase tracking-widest text-amber-300 mb-4">
                    <Crown className="h-4 w-4" /> IPL Season Champions
                  </div>
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-5">
                    <TeamBadge teamId={tournament.champion} size={86} />
                    <div className="sm:text-left">
                      <h3 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
                        {IPL_TEAMS[tournament.champion].name}
                      </h3>
                      <p className="text-sm text-amber-200 font-semibold mt-1">
                        {tournament.playoffs.final.marginText} vs{" "}
                        {IPL_TEAMS[tournament.runnerUp].name}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                        <button
                          onClick={() => setInspectMatch(tournament.playoffs.final)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white/12 hover:bg-white/20 border border-white/20 px-3.5 py-1.5 text-xs font-bold text-white transition cursor-pointer"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-amber-300" /> Inspect IPL Final Scorecard
                        </button>
                        <button
                          onClick={() =>
                            downloadTournamentCardPNG(tournament, room.settings.roomName)
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 transition cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" /> Export Champion PNG
                        </button>
                        <button
                          onClick={() =>
                            handleCopyText("champ", buildTournamentShareText(tournament))
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/18 border border-white/15 px-3 py-1.5 text-xs font-bold text-slate-200 transition cursor-pointer"
                        >
                          {copiedSummary === "champ" ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied!
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" /> Copy Summary
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* SEASON AWARDS: ORANGE CAP, PURPLE CAP, MVP */}
                <div className="grid md:grid-cols-3 gap-4">
                  {/* Orange Cap */}
                  <div className="glass-panel rounded-2xl p-5 border-t-2 border-t-orange-500">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="text-xs font-extrabold uppercase tracking-widest text-orange-400 flex items-center gap-1.5">
                        <Flame className="h-4 w-4" /> Orange Cap (Runs)
                      </h4>
                    </div>
                    <div className="space-y-2">
                      {tournament.orangeCap.slice(0, 5).map((e, i) => (
                        <div
                          key={e.playerId}
                          className={`flex items-center justify-between rounded-xl px-3 py-2 ${
                            i === 0
                              ? "bg-orange-500/15 border border-orange-400/40"
                              : "bg-slate-950/55 border border-white/8"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-xs font-bold text-slate-400">
                              #{i + 1}
                            </span>
                            <TeamBadge teamId={e.teamId} size={22} />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">
                                {e.name}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {e.secondaryStat}
                              </div>
                            </div>
                          </div>
                          <span className="font-mono text-sm font-extrabold text-orange-300 tabular-nums">
                            {e.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Purple Cap */}
                  <div className="glass-panel rounded-2xl p-5 border-t-2 border-t-purple-500">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="text-xs font-extrabold uppercase tracking-widest text-purple-400 flex items-center gap-1.5">
                        <Award className="h-4 w-4" /> Purple Cap (Wickets)
                      </h4>
                    </div>
                    <div className="space-y-2">
                      {tournament.purpleCap.slice(0, 5).map((e, i) => (
                        <div
                          key={e.playerId}
                          className={`flex items-center justify-between rounded-xl px-3 py-2 ${
                            i === 0
                              ? "bg-purple-500/15 border border-purple-400/40"
                              : "bg-slate-950/55 border border-white/8"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-xs font-bold text-slate-400">
                              #{i + 1}
                            </span>
                            <TeamBadge teamId={e.teamId} size={22} />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">
                                {e.name}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {e.secondaryStat}
                              </div>
                            </div>
                          </div>
                          <span className="font-mono text-sm font-extrabold text-purple-300 tabular-nums">
                            {e.value}W
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* MVP */}
                  <div className="glass-panel rounded-2xl p-5 border-t-2 border-t-amber-400">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="text-xs font-extrabold uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
                        <Sparkles className="h-4 w-4" /> Most Valuable Player
                      </h4>
                    </div>
                    <div className="space-y-2">
                      {tournament.mvpLeaderboard.slice(0, 5).map((e, i) => (
                        <div
                          key={e.playerId}
                          className={`flex items-center justify-between rounded-xl px-3 py-2 ${
                            i === 0
                              ? "bg-amber-500/15 border border-amber-400/40"
                              : "bg-slate-950/55 border border-white/8"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-xs font-bold text-slate-400">
                              #{i + 1}
                            </span>
                            <TeamBadge teamId={e.teamId} size={22} />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">
                                {e.name}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {e.secondaryStat}
                              </div>
                            </div>
                          </div>
                          <span className="font-mono text-sm font-extrabold text-amber-300 tabular-nums">
                            {e.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* PLAYOFF BRACKET VIEW */}
                <div className="glass-panel rounded-2xl p-5">
                  <h4 className="text-sm font-extrabold uppercase tracking-wider text-white mb-4 flex items-center gap-2">
                    <Trophy className="h-4 w-4 text-amber-400" /> IPL Playoffs Bracket{" "}
                    <span className="text-[11px] font-normal text-slate-400">
                      (Click any playoff match for full scorecard)
                    </span>
                  </h4>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {[
                      tournament.playoffs.qualifier1,
                      tournament.playoffs.eliminator,
                      tournament.playoffs.qualifier2,
                      tournament.playoffs.final,
                    ].map((pm) => (
                      <button
                        key={pm.id}
                        onClick={() => setInspectMatch(pm)}
                        className={`text-left rounded-xl p-4 border transition hover:scale-[1.01] cursor-pointer ${
                          pm.stage === "final"
                            ? "bg-amber-500/15 border-amber-400/50"
                            : "bg-slate-950/70 border-white/12 hover:border-sky-400/50"
                        }`}
                      >
                        <div className="text-[10px] font-extrabold uppercase tracking-widest text-amber-300 mb-2">
                          {pm.label}
                        </div>
                        <div className="space-y-1.5">
                          {[pm.firstInnings, pm.secondInnings].map((inn) => {
                            const isWin = pm.winner === inn.battingTeam;
                            return (
                              <div
                                key={inn.battingTeam}
                                className="flex items-center justify-between text-xs"
                              >
                                <span
                                  className={`flex items-center gap-1.5 font-bold ${
                                    isWin ? "text-white" : "text-slate-400"
                                  }`}
                                >
                                  <TeamBadge teamId={inn.battingTeam} size={20} />
                                  {inn.battingTeam}
                                </span>
                                <span
                                  className={`font-mono font-bold tabular-nums ${
                                    isWin ? "text-emerald-400" : "text-slate-400"
                                  }`}
                                >
                                  {inn.totalRuns}/{inn.wickets} ({inn.oversDisplay})
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        <div className="mt-2.5 pt-2 border-t border-white/10 text-[11px] text-sky-300 font-medium">
                          {pm.marginText}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* POINTS TABLE */}
                <div className="glass-panel rounded-2xl p-5">
                  <h4 className="text-sm font-extrabold uppercase tracking-wider text-white mb-4">
                    League Points Table (Top 4 Qualify)
                  </h4>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400">
                          <th className="py-2 pr-2">#</th>
                          <th className="py-2 pr-3">Franchise</th>
                          <th className="py-2 px-2 text-center">P</th>
                          <th className="py-2 px-2 text-center">W</th>
                          <th className="py-2 px-2 text-center">L</th>
                          <th className="py-2 px-2 text-center">Pts</th>
                          <th className="py-2 px-2 text-right">NRR</th>
                          <th className="py-2 pl-3 text-right">Form</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {tournament.pointsTable.map((row, idx) => {
                          const qualified = idx < 4;
                          return (
                            <tr
                              key={row.teamId}
                              className={`hover:bg-white/[0.04] ${
                                qualified ? "bg-emerald-500/[0.05]" : ""
                              }`}
                            >
                              <td className="py-2.5 pr-2 font-mono font-bold">
                                <span
                                  className={`inline-flex h-5 w-5 items-center justify-center rounded text-[11px] ${
                                    qualified
                                      ? "bg-emerald-500/25 text-emerald-300"
                                      : "text-slate-500"
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                              </td>
                              <td className="py-2.5 pr-3">
                                <div className="flex items-center gap-2.5">
                                  <TeamBadge teamId={row.teamId} size={26} />
                                  <div>
                                    <span className="font-bold text-white">
                                      {IPL_TEAMS[row.teamId].name}
                                    </span>
                                    {qualified && (
                                      <span className="ml-2 rounded bg-emerald-500/20 px-1.5 py-0.2 text-[9px] font-extrabold text-emerald-300">
                                        Q
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-slate-300">
                                {row.played}
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono font-bold text-emerald-400">
                                {row.won}
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-rose-400">
                                {row.lost}
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-sm font-extrabold text-amber-300">
                                {row.points}
                              </td>
                              <td
                                className={`py-2.5 px-2 text-right font-mono font-bold tabular-nums ${
                                  row.nrr >= 0 ? "text-emerald-300" : "text-rose-300"
                                }`}
                              >
                                {row.nrr >= 0 ? `+${row.nrr.toFixed(3)}` : row.nrr.toFixed(3)}
                              </td>
                              <td className="py-2.5 pl-3 text-right">
                                <div className="inline-flex gap-1">
                                  {row.recentForm.map((res, rIdx) => (
                                    <span
                                      key={rIdx}
                                      className={`inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-extrabold ${
                                        res === "W"
                                          ? "bg-emerald-500/25 text-emerald-300"
                                          : "bg-rose-500/25 text-rose-300"
                                      }`}
                                    >
                                      {res}
                                    </span>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* CLICKABLE LEAGUE MATCH LIST */}
                <div className="glass-panel rounded-2xl p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <h4 className="text-sm font-extrabold uppercase tracking-wider text-white">
                      League Fixtures &amp; Scorecards ({filteredFixtures.length})
                    </h4>
                    <select
                      value={fixtureFilterTeam}
                      onChange={(e) =>
                        setFixtureFilterTeam(e.target.value as TeamId | "ALL")
                      }
                      className="rounded-lg bg-slate-950 border border-white/15 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <option value="ALL">All 10 Franchises</option>
                      {TEAM_IDS.map((id) => (
                        <option key={id} value={id}>
                          {id} Matches Only
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
                    {filteredFixtures.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => setInspectMatch(m)}
                        className="text-left rounded-xl bg-slate-950/65 hover:bg-white/8 border border-white/10 p-3 transition cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1.5">
                          <span className="font-bold text-sky-300">{m.label}</span>
                          <span>{PITCH_CONDITIONS[m.condition].shortLabel}</span>
                        </div>
                        <div className="flex items-center justify-between text-xs font-bold text-white">
                          <span className="flex items-center gap-1.5">
                            <TeamBadge teamId={m.firstInnings.battingTeam} size={18} />
                            {m.firstInnings.battingTeam}
                          </span>
                          <span className="font-mono">
                            {m.firstInnings.totalRuns}/{m.firstInnings.wickets}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs font-bold text-white mt-1">
                          <span className="flex items-center gap-1.5">
                            <TeamBadge teamId={m.secondInnings.battingTeam} size={18} />
                            {m.secondInnings.battingTeam}
                          </span>
                          <span className="font-mono">
                            {m.secondInnings.totalRuns}/{m.secondInnings.wickets}
                          </span>
                        </div>
                        <div className="mt-2 pt-1.5 border-t border-white/8 text-[11px] text-emerald-300 truncate">
                          {m.marginText}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="glass-panel rounded-2xl p-12 text-center">
                <Globe2 className="h-12 w-12 text-amber-400/75 mx-auto mb-3" />
                <h3 className="text-lg font-bold text-white">
                  Ready to Crown the IPL Mega Auction Champion
                </h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto mt-1.5">
                  Simulate all {tournamentFormat === "single" ? "45" : "90"} league games plus
                  Qualifier 1, Eliminator, Qualifier 2, and the IPL Final using the exact drafted
                  squads and Playing XIs!
                </p>
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 4: POST-AUCTION REPORT CARD & FRANCHISE GRADES ================= */}
        {activeTab === "grades" && (
          <div className="space-y-6">
            {/* League Highlights Banner */}
            <div className="grid md:grid-cols-3 gap-4">
              {reportCard.mostExpensiveOverall && (
                <div className="glass-panel-gold rounded-2xl p-4">
                  <div className="text-[10px] font-extrabold uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
                    <Crown className="h-3.5 w-3.5" /> Most Expensive Buy
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-base font-extrabold text-white truncate">
                        {reportCard.mostExpensiveOverall.name}
                      </div>
                      <div className="text-xs text-slate-400">
                        {reportCard.mostExpensiveOverall.role} •{" "}
                        {IPL_TEAMS[reportCard.mostExpensiveOverall.boughtBy].shortName}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <TeamBadge teamId={reportCard.mostExpensiveOverall.boughtBy} size={28} />
                      <span className="font-mono text-base font-extrabold text-amber-300">
                        {formatINR(reportCard.mostExpensiveOverall.soldPrice, true)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {reportCard.biggestStealOverall && (
                <div className="glass-panel rounded-2xl p-4 border border-emerald-400/30">
                  <div className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-300 flex items-center gap-1.5">
                    <TrendingUp className="h-3.5 w-3.5" /> Biggest Steal of the Auction
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-base font-extrabold text-white truncate">
                        {reportCard.biggestStealOverall.player.name}
                      </div>
                      <div className="text-xs text-slate-400">
                        Paid {formatINR(reportCard.biggestStealOverall.player.soldPrice, true)} vs
                        Fair {formatINR(reportCard.biggestStealOverall.fairValueLakhs, true)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <TeamBadge teamId={reportCard.biggestStealOverall.player.boughtBy} size={28} />
                      <span className="font-mono text-sm font-extrabold text-emerald-400">
                        +{formatINR(Math.max(0, reportCard.biggestStealOverall.surplusLakhs), true)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {reportCard.biggestOverpayOverall && (
                <div className="glass-panel rounded-2xl p-4 border border-rose-400/30">
                  <div className="text-[10px] font-extrabold uppercase tracking-widest text-rose-300 flex items-center gap-1.5">
                    <TrendingDown className="h-3.5 w-3.5" /> Biggest Bidding-War Overpay
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-base font-extrabold text-white truncate">
                        {reportCard.biggestOverpayOverall.player.name}
                      </div>
                      <div className="text-xs text-slate-400">
                        Paid {formatINR(reportCard.biggestOverpayOverall.player.soldPrice, true)} vs
                        Fair {formatINR(reportCard.biggestOverpayOverall.fairValueLakhs, true)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <TeamBadge teamId={reportCard.biggestOverpayOverall.player.boughtBy} size={28} />
                      <span className="font-mono text-sm font-extrabold text-rose-400">
                        +{formatINR(Math.max(0, reportCard.biggestOverpayOverall.overpayLakhs), true)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* All 10 Franchises Ranked Report Cards */}
            <div className="grid md:grid-cols-2 gap-4">
              {reportCard.franchises.map((rep, idx) => {
                const team = room.teams[rep.teamId];
                const isMine = myTeamId === rep.teamId;
                const gradeBadgeColor =
                  rep.grade.startsWith("A")
                    ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-300"
                    : rep.grade.startsWith("B")
                      ? "bg-sky-500/20 border-sky-400/60 text-sky-300"
                      : "bg-amber-500/20 border-amber-400/60 text-amber-300";

                return (
                  <div
                    key={rep.teamId}
                    className={`rounded-2xl p-5 border ${
                      isMine
                        ? "glass-panel-gold border-amber-400/50"
                        : "glass-panel border-white/10"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 mb-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-xs font-extrabold text-slate-500">
                          #{idx + 1}
                        </span>
                        <TeamBadge teamId={rep.teamId} size={42} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-extrabold text-white truncate">
                              {IPL_TEAMS[rep.teamId].name}
                            </h3>
                            {isMine && (
                              <span className="rounded bg-amber-400 px-1.5 py-0.2 text-[9px] font-extrabold text-slate-950">
                                YOU
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400">
                            {team.managerName} • {team.squad.length} players • Purse left{" "}
                            <span className="font-mono text-amber-300">
                              {formatINR(team.purseRemaining, true)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div
                        className={`rounded-xl border px-3.5 py-1.5 text-center shrink-0 ${gradeBadgeColor}`}
                      >
                        <div className="text-2xl font-black leading-none">{rep.grade}</div>
                        <div className="text-[10px] font-mono opacity-80 mt-0.5">
                          {rep.overallScore}/100
                        </div>
                      </div>
                    </div>

                    {/* 3 Sub-Score Bars */}
                    <div className="grid grid-cols-3 gap-2.5 mb-3.5">
                      {[
                        { label: "Balance", val: rep.balanceScore, color: "from-emerald-500 to-teal-300" },
                        { label: "Star Power", val: rep.starPowerScore, color: "from-amber-500 to-yellow-300" },
                        { label: "Value", val: rep.valueScore, color: "from-blue-500 to-sky-300" },
                      ].map((bar) => (
                        <div
                          key={bar.label}
                          className="rounded-xl bg-slate-950/65 border border-white/8 p-2"
                        >
                          <div className="flex items-center justify-between text-[10px] mb-1">
                            <span className="text-slate-400 uppercase font-bold">
                              {bar.label}
                            </span>
                            <span className="font-mono font-bold text-white">{bar.val}</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full bg-gradient-to-r ${bar.color}`}
                              style={{ width: `${bar.val}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Top Buy & Best Steal */}
                    <div className="grid sm:grid-cols-2 gap-2 text-[11px] mb-3">
                      <div className="rounded-lg bg-white/5 px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-400">Top Buy:</span>
                        <span className="font-bold text-white truncate">
                          {rep.mostExpensive
                            ? `${rep.mostExpensive.name} (${formatINR(rep.mostExpensive.soldPrice, true)})`
                            : "—"}
                        </span>
                      </div>
                      <div className="rounded-lg bg-white/5 px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-400">Best Steal:</span>
                        <span className="font-bold text-emerald-300 truncate">
                          {rep.bestSteal
                            ? `${rep.bestSteal.player.name} (${formatINR(rep.bestSteal.player.soldPrice, true)})`
                            : "—"}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-slate-300 italic">&ldquo;{rep.verdict}&rdquo;</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Modal to inspect any Tournament match scorecard */}
      {inspectMatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6">
          <div className="relative w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl bg-[#070c1c] border border-white/15 p-4 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-4">
              <span className="text-xs font-extrabold uppercase tracking-widest text-amber-300">
                Match Center — {inspectMatch.label}
              </span>
              <button
                onClick={() => setInspectMatch(null)}
                className="rounded-lg bg-white/10 hover:bg-white/20 p-1.5 text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <MatchScorecardView match={inspectMatch} animateCheckpoints={false} />
          </div>
        </div>
      )}
    </div>
  );
}
