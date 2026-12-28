"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Home,
  Loader2,
  Lock,
  Plus,
  Search,
  Share2,
  Shield,
  Sparkles,
  Swords,
  Unlock,
  UserPlus,
  X,
  Zap,
} from "lucide-react";
import playersData from "@/data/players.json";
import {
  PitchCondition,
  Player,
  PlayerRole,
  RoomState,
  TeamId,
} from "@/lib/types";
import { IPL_TEAMS, IPL_TEAMS_LIST, TEAM_IDS } from "@/lib/teams";
import { PITCH_CONDITIONS } from "@/lib/match-simulator";
import { getCountryFlag } from "@/lib/auction-utils";
import {
  getPlayerNameSuggestions,
  LegendPreset,
  PlayerSuggestion,
} from "@/lib/player-autocomplete";
import { TeamBadge } from "./TeamBadge";
import { WarRoomChat } from "./WarRoomChat";

const SEED_PLAYERS = playersData as Player[];

interface CustomSeriesBuilderProps {
  room: RoomState;
  mySocketId: string;
  myTeamId: TeamId | null;
  onClaimTeam: (teamId: TeamId) => void;
  onAddCustomPlayer: (player: Player) => void;
  onLockSquad: (params: {
    teamId: TeamId;
    squadPlayerIds: string[];
    xiPlayerIds: string[];
    captainId: string;
    wicketkeeperId: string;
    impactSubIds: string[];
    seriesFormat: "single" | "bo3" | "bo5";
    pitchCondition: PitchCondition;
  }) => void;
  onUnlockSquad: (teamId: TeamId) => void;
  onFillAIRival: (rivalTeamId: TeamId) => void;
  onSendChat: (text: string) => void;
  onSendReaction: (emoji: string) => void;
}

export function CustomSeriesBuilder({
  room,
  mySocketId,
  myTeamId,
  onClaimTeam,
  onAddCustomPlayer,
  onLockSquad,
  onUnlockSquad,
  onFillAIRival,
  onSendChat,
  onSendReaction,
}: CustomSeriesBuilderProps) {
  const isHost = room.hostSocketId === mySocketId;
  const builder = room.customBuilder;

  const [seriesFormat, setSeriesFormat] = useState<"single" | "bo3" | "bo5">(
    builder?.seriesFormat || room.settings.seriesFormat || "bo3"
  );
  const [pitchCondition, setPitchCondition] = useState<PitchCondition>(
    builder?.pitchCondition || "dew"
  );
  const [copiedLink, setCopiedLink] = useState(false);

  // Selected squad state (ordered: first 11 = Playing XI, slots 12-15 = Impact Subs)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [captainId, setCaptainId] = useState<string>("");
  const [wkId, setWkId] = useState<string>("");
  const [warningToast, setWarningToast] = useState<string | null>(null);
  const [busyLock, setBusyLock] = useState(false);

  // Search & Filters + Live Autocomplete
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchHighlightIdx, setSearchHighlightIdx] = useState(0);
  const [roleFilter, setRoleFilter] = useState<PlayerRole | "ALL">("ALL");
  const [onlyMyRetentions, setOnlyMyRetentions] = useState(false);
  const [hideLocked, setHideLocked] = useState(false);

  // Custom Player Creator Modal/Drawer + Verified Autocomplete
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [cpName, setCpName] = useState("");
  const [cpFocused, setCpFocused] = useState(false);
  const [cpHighlightIdx, setCpHighlightIdx] = useState(0);
  const [cpRole, setCpRole] = useState<PlayerRole>("Batter");
  const [cpOrder, setCpOrder] = useState<Player["battingOrderHint"]>("top");
  const [cpOverseas, setCpOverseas] = useState(false);
  const [cpForm, setCpForm] = useState(88);
  const [cpLegacy, setCpLegacy] = useState(86);
  const [cpVerifiedLegend, setCpVerifiedLegend] = useState<LegendPreset | null>(null);

  // AI Rival picker for solo/instant testing
  const defaultRival: TeamId =
    TEAM_IDS.find((id) => id !== myTeamId && room.teams[id].controllerType === "unclaimed") ||
    (myTeamId === "MI" ? "CSK" : "MI");
  const [aiRivalTeam, setAiRivalTeam] = useState<TeamId>(defaultRival);

  const showWarn = (msg: string) => {
    setWarningToast(msg);
    setTimeout(() => setWarningToast(null), 4200);
  };

  const allPlayers = useMemo(() => {
    const customs = builder?.customPlayers || [];
    return [...customs, ...SEED_PLAYERS];
  }, [builder?.customPlayers]);

  const playerMap = useMemo(
    () => new Map(allPlayers.map((p) => [p.id, p])),
    [allPlayers]
  );

  const lockedByOthers = useMemo(() => {
    const map = new Map<
      string,
      { teamId: TeamId; managerName: string; playerName: string }
    >();
    for (const [pid, lock] of Object.entries(builder?.lockedPlayersById || {})) {
      if (lock.teamId !== myTeamId) {
        map.set(pid, lock);
      }
    }
    return map;
  }, [builder?.lockedPlayersById, myTeamId]);

  const isMyTeamLocked = Boolean(myTeamId && builder?.lockedTeams?.[myTeamId]);
  const lockedOrder = builder?.lockedOrder || [];

  // Duplicate conflict detector against opponent who locked first!
  const duplicateConflicts = useMemo(() => {
    return selectedIds
      .map((id) => lockedByOthers.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [selectedIds, lockedByOthers]);

  const selectedPlayers = useMemo(
    () =>
      selectedIds
        .map((id) => playerMap.get(id))
        .filter((p): p is Player => Boolean(p)),
    [selectedIds, playerMap]
  );

  const startingXI = selectedPlayers.slice(0, 11);
  const impactSubs = selectedPlayers.slice(11, 15);
  const xiOverseasCount = startingXI.filter((p) => p.isOverseas).length;

  const filteredPool = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPlayers.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q) && !p.nationality.toLowerCase().includes(q)) {
        return false;
      }
      if (roleFilter !== "ALL" && p.role !== roleFilter) return false;
      if (onlyMyRetentions && myTeamId && p.previousTeam !== myTeamId) return false;
      if (hideLocked && lockedByOthers.has(p.id)) return false;
      return true;
    });
  }, [allPlayers, search, roleFilter, onlyMyRetentions, myTeamId, hideLocked, lockedByOthers]);

  // Live ranked suggestions as the user types letters (prevents misspellings & false names)
  const searchSuggestions = useMemo(
    () => getPlayerNameSuggestions(search, allPlayers, true, 7),
    [search, allPlayers]
  );

  const customNameSuggestions = useMemo(
    () => getPlayerNameSuggestions(cpName, allPlayers, true, 7),
    [cpName, allPlayers]
  );

  const buildPlayerFromLegend = (leg: LegendPreset): Player => ({
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: leg.name,
    role: leg.role,
    nationality: leg.nationality,
    isOverseas: leg.isOverseas,
    basePrice: 200,
    auctionSet: "Marquee",
    recentFormRating: leg.recentFormRating,
    iplLegacyRating: leg.iplLegacyRating,
    battingStyle: "Right-hand bat",
    bowlingStyle:
      leg.role === "Fast Bowler"
        ? "Right-arm fast"
        : leg.role === "Spinner"
          ? "Right-arm legbreak"
          : leg.role === "All-Rounder"
            ? "Right-arm medium"
            : "None",
    battingOrderHint: leg.battingOrderHint,
    previousTeam: myTeamId || undefined,
    stats: {
      matches: 110,
      runs: leg.role === "Fast Bowler" || leg.role === "Spinner" ? 210 : 3400,
      strikeRate: leg.role === "Fast Bowler" || leg.role === "Spinner" ? 115 : 146,
      average: leg.role === "Fast Bowler" || leg.role === "Spinner" ? 15 : 37,
      wickets:
        leg.role === "Fast Bowler" || leg.role === "Spinner"
          ? 135
          : leg.role === "All-Rounder"
            ? 82
            : 0,
      economy:
        leg.role === "Fast Bowler" || leg.role === "Spinner"
          ? 7.35
          : leg.role === "All-Rounder"
            ? 8.1
            : 0,
    },
  });

  const handlePickSearchSuggestion = (sug: PlayerSuggestion) => {
    if (sug.kind === "pool") {
      toggleSelectPlayer(sug.player);
      setSearch("");
      setSearchFocused(false);
    } else {
      const created = buildPlayerFromLegend(sug.legend);
      onAddCustomPlayer(created);
      setSearch(sug.legend.name);
      setSearchFocused(false);
      showWarn(
        `✨ Added IPL Legend "${sug.legend.name}" to the pool — click them to add to your XI!`
      );
    }
  };

  const handlePickCustomSuggestion = (sug: PlayerSuggestion) => {
    if (sug.kind === "pool") {
      // Already exists in verified IPL pool -> add directly instead of creating a duplicate!
      toggleSelectPlayer(sug.player);
      setCpName("");
      setCpFocused(false);
      setShowCustomForm(false);
      return;
    }
    const leg = sug.legend;
    setCpName(leg.name);
    setCpRole(leg.role);
    setCpOrder(leg.battingOrderHint);
    setCpOverseas(leg.isOverseas);
    setCpForm(leg.recentFormRating);
    setCpLegacy(leg.iplLegacyRating);
    setCpVerifiedLegend(leg);
    setCpFocused(false);
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/room/${room.code}`);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {}
  };

  const toggleSelectPlayer = (p: Player) => {
    if (isMyTeamLocked) return;
    const conflict = lockedByOthers.get(p.id);
    if (conflict) {
      showWarn(
        `⚠️ ${p.name} was already locked first by ${conflict.teamId} (${conflict.managerName})! First-locked squad keeps this player.`
      );
      return;
    }

    if (selectedIds.includes(p.id)) {
      const next = selectedIds.filter((id) => id !== p.id);
      setSelectedIds(next);
      if (captainId === p.id) setCaptainId(next[0] || "");
      if (wkId === p.id) setWkId("");
      return;
    }

    if (selectedIds.length >= 15) {
      showWarn("Squad limit reached (11 Playing XI + 4 Impact Subs = 15 max).");
      return;
    }

    const next = [...selectedIds, p.id];
    setSelectedIds(next);
    if (!captainId) setCaptainId(p.id);
    if (!wkId && p.role === "Wicketkeeper") setWkId(p.id);
  };

  const handleLoadRealRetentions = () => {
    if (!myTeamId || isMyTeamLocked) return;
    const retained = SEED_PLAYERS.filter((p) => p.previousTeam === myTeamId).sort(
      (a, b) =>
        b.recentFormRating * 0.6 +
        b.iplLegacyRating * 0.4 -
        (a.recentFormRating * 0.6 + a.iplLegacyRating * 0.4)
    );

    const skipped: string[] = [];
    const picked: string[] = [];
    for (const p of retained) {
      if (picked.length >= 15) break;
      if (lockedByOthers.has(p.id)) {
        skipped.push(p.name);
        continue;
      }
      picked.push(p.id);
    }

    setSelectedIds(picked);
    const firstWk = retained.find(
      (p) => picked.slice(0, 11).includes(p.id) && p.role === "Wicketkeeper"
    );
    setCaptainId(picked[0] || "");
    setWkId(firstWk?.id || picked[0] || "");

    if (skipped.length > 0) {
      showWarn(
        `Loaded ${picked.length} ${myTeamId} retentions. Skipped ${skipped.join(", ")} (already locked first by opponent!).`
      );
    } else if (picked.length > 0) {
      showWarn(
        `⭐ Loaded ${picked.length} official ${myTeamId} retained players! Add/swap any stars you want.`
      );
    }
  };

  const handleRemoveConflicts = () => {
    const clean = selectedIds.filter((id) => !lockedByOthers.has(id));
    setSelectedIds(clean);
    if (captainId && lockedByOthers.has(captainId)) setCaptainId(clean[0] || "");
    if (wkId && lockedByOthers.has(wkId)) setWkId(clean[0] || "");
  };

  const movePlayer = (idx: number, dir: -1 | 1) => {
    if (isMyTeamLocked) return;
    const target = idx + dir;
    if (target < 0 || target >= selectedIds.length) return;
    const copy = [...selectedIds];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    setSelectedIds(copy);
  };

  const handleCreateCustomPlayer = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = cpName.trim();
    if (!clean) return;

    // Prevent false/misspelled duplicates of existing verified IPL pool players
    const poolMatches = getPlayerNameSuggestions(clean, allPlayers, false, 1);
    const exactOrClosePool = poolMatches[0];
    if (exactOrClosePool && exactOrClosePool.kind === "pool" && exactOrClosePool.score >= 520) {
      showWarn(
        `⚠️ "${exactOrClosePool.player.name}" is already in the verified IPL pool! Pick them from the suggestion dropdown to avoid duplicates or spelling errors.`
      );
      setCpFocused(true);
      return;
    }

    const newPlayer: Player = cpVerifiedLegend && cpVerifiedLegend.name.toLowerCase() === clean.toLowerCase()
      ? buildPlayerFromLegend(cpVerifiedLegend)
      : {
          id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: clean,
          role: cpRole,
          nationality: cpOverseas ? "Overseas" : "India",
          isOverseas: cpOverseas,
          basePrice: 200,
          auctionSet: "Marquee",
          recentFormRating: cpForm,
          iplLegacyRating: cpLegacy,
          battingStyle: "Right-hand bat",
          bowlingStyle:
            cpRole === "Fast Bowler"
              ? "Right-arm fast"
              : cpRole === "Spinner"
                ? "Right-arm legbreak"
                : cpRole === "All-Rounder"
                  ? "Right-arm medium"
                  : "None",
          battingOrderHint: cpOrder,
          previousTeam: myTeamId || undefined,
          stats: {
            matches: 60,
            runs: cpRole === "Fast Bowler" || cpRole === "Spinner" ? 180 : 1850,
            strikeRate: cpRole === "Fast Bowler" || cpRole === "Spinner" ? 112 : 144,
            average: cpRole === "Fast Bowler" || cpRole === "Spinner" ? 14 : 34,
            wickets: cpRole === "Fast Bowler" || cpRole === "Spinner" ? 78 : cpRole === "All-Rounder" ? 45 : 0,
            economy: cpRole === "Fast Bowler" || cpRole === "Spinner" ? 7.6 : cpRole === "All-Rounder" ? 8.2 : 0,
          },
        };
    onAddCustomPlayer(newPlayer);
    setCpName("");
    setCpVerifiedLegend(null);
    setShowCustomForm(false);
    showWarn(`✨ Added "${newPlayer.name}" to the room pool — click them to add to your XI!`);
  };

  const handleConfirmLock = () => {
    if (!myTeamId) return;
    if (duplicateConflicts.length > 0) {
      showWarn(
        `⚠️ Remove duplicate player(s) locked first by opponent: ${duplicateConflicts
          .map((d) => `${d.playerName} (${d.teamId})`)
          .join(", ")}`
      );
      return;
    }
    if (selectedIds.length < 11) {
      showWarn(`Pick at least 11 players first (${selectedIds.length}/11 selected).`);
      return;
    }
    setBusyLock(true);
    const xiIds = selectedIds.slice(0, 11);
    const subIds = selectedIds.slice(11, 15);
    const effCap = xiIds.includes(captainId) ? captainId : xiIds[0];
    const effWk = xiIds.includes(wkId)
      ? wkId
      : startingXI.find((p) => p.role === "Wicketkeeper")?.id || xiIds[0];

    onLockSquad({
      teamId: myTeamId,
      squadPlayerIds: selectedIds,
      xiPlayerIds: xiIds,
      captainId: effCap,
      wicketkeeperId: effWk,
      impactSubIds: subIds,
      seriesFormat,
      pitchCondition,
    });
    setTimeout(() => setBusyLock(false), 1800);
  };

  return (
    <div className="min-h-screen pb-16">
      {/* Sticky Top Broadcast Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/90 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="group flex items-center gap-2.5 rounded-xl pr-2 py-1 hover:bg-white/6 transition"
              title="Back to Homepage"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950 shadow-lg">
                <Swords className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-base sm:text-lg font-extrabold text-white tracking-tight leading-none flex items-center gap-1.5">
                  <span>
                    CUSTOM XI &amp; <span className="text-amber-400">RETENTIONS SERIES</span>
                  </span>
                  <Home className="h-3.5 w-3.5 text-slate-400 group-hover:text-amber-300" />
                </h1>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {room.settings.roomName} • Room{" "}
                  <span className="font-mono font-bold text-sky-300">{room.code}</span> • First-Locked Wins Duplicates
                </p>
              </div>
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Series Length Pills */}
            <div className="flex rounded-xl bg-slate-900 border border-white/10 p-0.5">
              {(
                [
                  ["single", "1 Match"],
                  ["bo3", "Best of 3"],
                  ["bo5", "Best of 5"],
                ] as const
              ).map(([fmt, lbl]) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setSeriesFormat(fmt)}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold transition cursor-pointer ${
                    seriesFormat === fmt
                      ? "bg-amber-400 text-slate-950"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <select
              value={pitchCondition}
              onChange={(e) => setPitchCondition(e.target.value as PitchCondition)}
              className="rounded-xl bg-slate-900 border border-white/15 px-2.5 py-1.5 text-xs font-bold text-white"
            >
              {(Object.keys(PITCH_CONDITIONS) as PitchCondition[]).map((k) => (
                <option key={k} value={k}>
                  {PITCH_CONDITIONS[k].label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleCopyInvite}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600/85 hover:bg-blue-500 px-3 py-1.5 text-xs font-bold text-white transition cursor-pointer"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-300" /> Copied Link
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5" /> Invite Friend
                  <Copy className="h-3 w-3 opacity-80" />
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 sm:px-6 py-6 space-y-5">
        {warningToast && (
          <div className="rounded-xl bg-amber-500/18 border border-amber-400/55 px-4 py-3 text-xs sm:text-sm font-bold text-amber-100 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-300 shrink-0" />
              {warningToast}
            </span>
            <button
              onClick={() => setWarningToast(null)}
              className="text-amber-200 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Lock Order & Live Rival Status Strip */}
        <div className="glass-panel-gold rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
              Lock Status ({lockedOrder.length}/2 Ready):
            </span>
            {Object.values(room.teams)
              .filter((t) => t.controllerType !== "unclaimed")
              .map((t) => {
                const locked = Boolean(builder?.lockedTeams?.[t.teamId]);
                const lockPos = lockedOrder.indexOf(t.teamId);
                return (
                  <div
                    key={t.teamId}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs ${
                      locked
                        ? "bg-emerald-500/15 border-emerald-400/50 text-emerald-200"
                        : "bg-slate-950/70 border-white/15 text-slate-300"
                    }`}
                  >
                    <TeamBadge teamId={t.teamId} size={22} />
                    <span className="font-bold text-white">{t.teamId}</span>
                    <span className="text-[11px] text-slate-400">({t.managerName})</span>
                    {locked ? (
                      <span className="rounded-full bg-emerald-400 px-2 py-0.2 text-[10px] font-extrabold text-slate-950">
                        🔒 Locked #{lockPos + 1}
                      </span>
                    ) : (
                      <span className="text-[10px] text-amber-300 animate-pulse font-bold">
                        Building XI...
                      </span>
                    )}
                  </div>
                );
              })}
          </div>

          <div className="text-[11px] text-slate-300">
            <strong>Rule:</strong> If both managers want the same star, whoever clicks{" "}
            <strong className="text-amber-300">Lock Squad First</strong> keeps them!
          </div>
        </div>

        {/* Friend Franchise Claim Bar (if user hasn't claimed a franchise yet) */}
        {!myTeamId && (
          <div className="glass-panel rounded-2xl p-5 border border-sky-400/40">
            <h2 className="text-base font-extrabold text-white mb-1">
              Pick Your IPL Franchise to Build Your Custom XI
            </h2>
            <p className="text-xs text-slate-400 mb-4">
              Choose any open franchise below, load its retained players or draft your own Custom 11, then lock in for the series!
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {IPL_TEAMS_LIST.map((team) => {
                const taken = room.teams[team.id].controllerType === "human";
                return (
                  <button
                    key={team.id}
                    type="button"
                    disabled={taken}
                    onClick={() => onClaimTeam(team.id)}
                    className={`flex flex-col items-center gap-1.5 rounded-xl p-3 border transition ${
                      taken
                        ? "bg-slate-900/50 border-white/5 opacity-45 cursor-not-allowed"
                        : "bg-slate-950/70 border-white/15 hover:border-amber-400 hover:bg-amber-400/10 cursor-pointer"
                    }`}
                  >
                    <TeamBadge teamId={team.id} size={38} />
                    <span className="text-xs font-extrabold text-white">{team.shortName}</span>
                    <span className="text-[10px] text-slate-400">
                      {taken ? room.teams[team.id].managerName : "Claim"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Main 2-Column Builder Grid */}
        {myTeamId && (
          <div className="grid lg:grid-cols-12 gap-5 items-start">
            {/* LEFT 7 COLS: Searchable 231-Player Pool + Retentions + Custom Player Creator */}
            <section className="lg:col-span-7 glass-panel rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5">
                <div>
                  <h2 className="text-base font-extrabold text-white">
                    Player Pool &amp; Retentions ({filteredPool.length})
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Click players to add to your Custom Squad (11 Starting XI + up to 4 Impact Subs)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isMyTeamLocked}
                    onClick={handleLoadRealRetentions}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/50 px-3 py-1.5 text-xs font-extrabold text-amber-200 transition cursor-pointer disabled:opacity-40"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Load {myTeamId} Retentions
                  </button>
                  <button
                    type="button"
                    disabled={isMyTeamLocked}
                    onClick={() => setShowCustomForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 px-3 py-1.5 text-xs font-extrabold text-sky-200 transition cursor-pointer disabled:opacity-40"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> + Custom Player
                  </button>
                </div>
              </div>

              {/* Inline Create Custom Player Form */}
              {showCustomForm && (
                <form
                  onSubmit={handleCreateCustomPlayer}
                  className="rounded-xl bg-slate-950/85 border border-sky-400/40 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-sky-300">
                      Create Custom Player (Add Legends, Yourself, or Friends!)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCustomForm(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-2.5">
                    <div className="relative">
                      <input
                        type="text"
                        value={cpName}
                        onFocus={() => setCpFocused(true)}
                        onBlur={() => setTimeout(() => setCpFocused(false), 180)}
                        onChange={(e) => {
                          setCpName(e.target.value);
                          setCpVerifiedLegend(null);
                          setCpHighlightIdx(0);
                          setCpFocused(true);
                        }}
                        onKeyDown={(e) => {
                          if (!cpFocused || customNameSuggestions.length === 0) return;
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setCpHighlightIdx((i) => (i + 1) % customNameSuggestions.length);
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setCpHighlightIdx(
                              (i) =>
                                (i - 1 + customNameSuggestions.length) %
                                customNameSuggestions.length
                            );
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            handlePickCustomSuggestion(
                              customNameSuggestions[cpHighlightIdx] ||
                                customNameSuggestions[0]
                            );
                          } else if (e.key === "Escape") {
                            setCpFocused(false);
                          }
                        }}
                        maxLength={32}
                        required
                        autoComplete="off"
                        placeholder="Type name (auto-suggests verified players)..."
                        className="w-full rounded-lg bg-slate-900 border border-white/15 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                      />

                      {/* Live Verified Autocomplete Dropdown (prevents typos & false names) */}
                      {cpFocused && customNameSuggestions.length > 0 && (
                        <div className="absolute left-0 right-0 sm:w-80 top-full mt-1 z-40 rounded-xl bg-slate-950 border border-sky-400/45 shadow-2xl overflow-hidden max-h-60 overflow-y-auto">
                          <div className="px-3 py-1.5 bg-slate-900/90 border-b border-white/10 text-[10px] font-bold uppercase tracking-wider text-sky-300">
                            Verified Name Suggestions (↑↓ + Enter)
                          </div>
                          {customNameSuggestions.map((sug, idx) => {
                            const active = idx === cpHighlightIdx;
                            const isPool = sug.kind === "pool";
                            const name = isPool ? sug.player.name : sug.legend.name;
                            const role = isPool ? sug.player.role : sug.legend.role;
                            const nat = isPool ? sug.player.nationality : sug.legend.nationality;
                            const oppLock = isPool ? lockedByOthers.get(sug.player.id) : null;

                            return (
                              <button
                                key={`${sug.kind}-${name}`}
                                type="button"
                                onMouseDown={(ev) => {
                                  ev.preventDefault();
                                  handlePickCustomSuggestion(sug);
                                }}
                                className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                                  active ? "bg-sky-500/20 text-white" : "hover:bg-white/8 text-slate-200"
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="font-bold truncate flex items-center gap-1.5">
                                    <span>{name}</span>
                                    <span>{getCountryFlag(nat)}</span>
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {role} •{" "}
                                    {isPool
                                      ? "In Active IPL Pool (Click to Add to XI)"
                                      : "IPL Legend Preset (Auto-fills Stats)"}
                                  </div>
                                </div>
                                {oppLock ? (
                                  <span className="rounded-full bg-rose-500/25 border border-rose-400/50 px-2 py-0.5 text-[9px] font-extrabold text-rose-200 shrink-0">
                                    🔒 {oppLock.teamId}
                                  </span>
                                ) : isPool ? (
                                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-300 shrink-0">
                                    IN POOL
                                  </span>
                                ) : (
                                  <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-300 shrink-0">
                                    LEGEND
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <select
                      value={cpRole}
                      onChange={(e) => setCpRole(e.target.value as PlayerRole)}
                      className="rounded-lg bg-slate-900 border border-white/15 px-3 py-2 text-xs font-bold text-white"
                    >
                      <option value="Batter">Batter</option>
                      <option value="Wicketkeeper">Wicketkeeper</option>
                      <option value="All-Rounder">All-Rounder</option>
                      <option value="Fast Bowler">Fast Bowler</option>
                      <option value="Spinner">Spinner</option>
                    </select>
                    <select
                      value={cpOrder}
                      onChange={(e) =>
                        setCpOrder(e.target.value as Player["battingOrderHint"])
                      }
                      className="rounded-lg bg-slate-900 border border-white/15 px-3 py-2 text-xs font-bold text-white"
                    >
                      <option value="opener">Opener</option>
                      <option value="top">Top Order</option>
                      <option value="middle">Middle Order</option>
                      <option value="finisher">Finisher</option>
                      <option value="tail">Lower Order</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cpOverseas}
                        onChange={(e) => setCpOverseas(e.target.checked)}
                        className="accent-violet-400"
                      />
                      Overseas Player
                    </label>
                    <div className="flex items-center gap-3">
                      <span className="text-slate-400">
                        Form <strong className="text-emerald-300 font-mono">{cpForm}</strong>
                      </span>
                      <input
                        type="range"
                        min={65}
                        max={99}
                        value={cpForm}
                        onChange={(e) => setCpForm(Number(e.target.value))}
                        className="w-20 accent-emerald-400"
                      />
                      <span className="text-slate-400">
                        Legacy <strong className="text-amber-300 font-mono">{cpLegacy}</strong>
                      </span>
                      <input
                        type="range"
                        min={65}
                        max={99}
                        value={cpLegacy}
                        onChange={(e) => setCpLegacy(Number(e.target.value))}
                        className="w-20 accent-amber-400"
                      />
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold px-3.5 py-1.5 text-xs cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add to Pool
                    </button>
                  </div>
                </form>
              )}

              {/* Filters Row with Live Player Name Autocomplete */}
              <div className="grid sm:grid-cols-12 gap-2">
                <div className="sm:col-span-5 relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setSearchHighlightIdx(0);
                      setSearchFocused(true);
                    }}
                    onKeyDown={(e) => {
                      if (!searchFocused || searchSuggestions.length === 0) return;
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setSearchHighlightIdx((i) => (i + 1) % searchSuggestions.length);
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setSearchHighlightIdx(
                          (i) =>
                            (i - 1 + searchSuggestions.length) %
                            searchSuggestions.length
                        );
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        handlePickSearchSuggestion(
                          searchSuggestions[searchHighlightIdx] || searchSuggestions[0]
                        );
                      } else if (e.key === "Escape") {
                        setSearchFocused(false);
                      }
                    }}
                    autoComplete="off"
                    placeholder="Type player letters (e.g. Vir, Bum, AB)..."
                    className="w-full rounded-xl bg-slate-950 border border-white/15 pl-8 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />

                  {/* Instant Autocomplete Suggestions Dropdown */}
                  {searchFocused && searchSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 sm:w-80 top-full mt-1 z-40 rounded-xl bg-slate-950 border border-amber-400/45 shadow-2xl overflow-hidden max-h-64 overflow-y-auto">
                      <div className="px-3 py-1.5 bg-slate-900/90 border-b border-white/10 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                        Quick-Complete Player Suggestions (↑↓ + Enter)
                      </div>
                      {searchSuggestions.map((sug, idx) => {
                        const active = idx === searchHighlightIdx;
                        const isPool = sug.kind === "pool";
                        const name = isPool ? sug.player.name : sug.legend.name;
                        const role = isPool ? sug.player.role : sug.legend.role;
                        const nat = isPool ? sug.player.nationality : sug.legend.nationality;
                        const oppLock = isPool ? lockedByOthers.get(sug.player.id) : null;
                        const picked = isPool && selectedIds.includes(sug.player.id);

                        return (
                          <button
                            key={`${sug.kind}-${name}`}
                            type="button"
                            onMouseDown={(ev) => {
                              ev.preventDefault();
                              handlePickSearchSuggestion(sug);
                            }}
                            className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                              active ? "bg-amber-400/18 text-white" : "hover:bg-white/8 text-slate-200"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-bold truncate flex items-center gap-1.5">
                                <span>{name}</span>
                                <span>{getCountryFlag(nat)}</span>
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {role} •{" "}
                                {isPool
                                  ? `Form ${sug.player.recentFormRating} / Leg ${sug.player.iplLegacyRating}`
                                  : `IPL Legend • Form ${sug.legend.recentFormRating}`}
                              </div>
                            </div>
                            {oppLock ? (
                              <span className="rounded-full bg-rose-500/25 border border-rose-400/50 px-2 py-0.5 text-[9px] font-extrabold text-rose-200 shrink-0">
                                🔒 {oppLock.teamId}
                              </span>
                            ) : picked ? (
                              <span className="rounded-full bg-emerald-400 px-2 py-0.5 text-[9px] font-extrabold text-slate-950 shrink-0">
                                IN XI
                              </span>
                            ) : isPool ? (
                              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300 shrink-0">
                                + Add
                              </span>
                            ) : (
                              <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-300 shrink-0">
                                + Legend
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as PlayerRole | "ALL")}
                  className="sm:col-span-3 rounded-xl bg-slate-950 border border-white/15 px-2.5 py-2 text-xs font-bold text-white"
                >
                  <option value="ALL">All Roles</option>
                  <option value="Batter">Batters</option>
                  <option value="Wicketkeeper">Wicketkeepers</option>
                  <option value="All-Rounder">All-Rounders</option>
                  <option value="Fast Bowler">Fast Bowlers</option>
                  <option value="Spinner">Spinners</option>
                </select>
                <button
                  type="button"
                  onClick={() => setOnlyMyRetentions((v) => !v)}
                  className={`sm:col-span-2 rounded-xl border px-2 py-2 text-[11px] font-bold transition cursor-pointer ${
                    onlyMyRetentions
                      ? "bg-amber-400/20 border-amber-400 text-amber-200"
                      : "bg-slate-950 border-white/15 text-slate-400"
                  }`}
                >
                  {myTeamId} Only
                </button>
                <button
                  type="button"
                  onClick={() => setHideLocked((v) => !v)}
                  className={`sm:col-span-2 rounded-xl border px-2 py-2 text-[11px] font-bold transition cursor-pointer ${
                    hideLocked
                      ? "bg-emerald-500/20 border-emerald-400 text-emerald-200"
                      : "bg-slate-950 border-white/15 text-slate-400"
                  }`}
                >
                  Available
                </button>
              </div>

              {/* Player Cards List */}
              <div className="grid sm:grid-cols-2 gap-2 max-h-[540px] overflow-y-auto pr-1">
                {filteredPool.slice(0, 120).map((p) => {
                  const isPicked = selectedIds.includes(p.id);
                  const oppLock = lockedByOthers.get(p.id);
                  const isMyRetention = p.previousTeam === myTeamId;

                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleSelectPlayer(p)}
                      className={`text-left rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 transition ${
                        oppLock
                          ? "bg-rose-500/10 border-rose-400/35 opacity-75 cursor-not-allowed"
                          : isPicked
                            ? "bg-emerald-500/18 border-emerald-400/60 cursor-pointer"
                            : "bg-slate-950/65 border-white/8 hover:bg-white/8 cursor-pointer"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-white truncate">
                            {p.name}
                          </span>
                          <span className="text-xs">{getCountryFlag(p.nationality)}</span>
                          {p.isOverseas && (
                            <span className="rounded bg-violet-500/20 px-1 text-[9px] font-bold text-violet-200">
                              OS
                            </span>
                          )}
                          {isMyRetention && (
                            <span className="rounded bg-amber-400/20 px-1 text-[9px] font-extrabold text-amber-300">
                              RET
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {p.role} • Form {p.recentFormRating} / Leg {p.iplLegacyRating}
                        </div>
                      </div>

                      <div className="shrink-0">
                        {oppLock ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/25 border border-rose-400/50 px-2 py-0.5 text-[9px] font-extrabold text-rose-200">
                            <Lock className="h-2.5 w-2.5" /> {oppLock.teamId}
                          </span>
                        ) : isPicked ? (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-950">
                            <Check className="h-3 w-3" /> In XI
                          </span>
                        ) : (
                          <span className="rounded-lg bg-white/8 px-2 py-1 text-[10px] font-bold text-slate-300">
                            + Add
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* RIGHT 5 COLS: Your Custom XI (1-11) + Impact Subs (12-15) + Lock Controls */}
            <section className="lg:col-span-5 space-y-4">
              <div className="glass-panel-gold rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2.5">
                    <TeamBadge teamId={myTeamId} size={38} />
                    <div>
                      <h3 className="text-base font-extrabold text-white">
                        {IPL_TEAMS[myTeamId].shortName} Custom Squad ({selectedIds.length}/15)
                      </h3>
                      <p className="text-[11px] text-slate-300">
                        1–11 Starting XI •{" "}
                        <span
                          className={
                            xiOverseasCount > 4
                              ? "text-rose-400 font-bold"
                              : "text-emerald-300 font-semibold"
                          }
                        >
                          {xiOverseasCount}/4 OS in XI
                        </span>{" "}
                        • {impactSubs.length}/4 Impact Subs
                      </p>
                    </div>
                  </div>
                  {isMyTeamLocked && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400 px-2.5 py-1 text-[10px] font-extrabold text-slate-950">
                      <CheckCircle2 className="h-3 w-3" /> LOCKED
                    </span>
                  )}
                </div>

                {/* Live Duplicate Conflict Alert (if opponent locked first!) */}
                {duplicateConflicts.length > 0 && (
                  <div className="rounded-xl bg-rose-500/18 border border-rose-400/60 p-3.5 space-y-2">
                    <div className="flex items-start gap-2 text-xs font-bold text-rose-200">
                      <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                      <span>
                        Duplicate Warning! Already locked first by opponent:{" "}
                        <strong>
                          {duplicateConflicts
                            .map((d) => `${d.playerName} (${d.teamId})`)
                            .join(", ")}
                        </strong>
                        . First-locked squad keeps them.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRemoveConflicts}
                      className="rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-extrabold px-3 py-1.5 text-[11px] cursor-pointer"
                    >
                      Remove {duplicateConflicts.length} Conflicting Player
                      {duplicateConflicts.length > 1 ? "s" : ""}
                    </button>
                  </div>
                )}

                {/* Ordered Starting XI (1-11) & Impact Subs (12-15) */}
                {selectedPlayers.length === 0 ? (
                  <div className="rounded-xl bg-slate-950/60 border border-dashed border-white/15 py-10 px-4 text-center text-xs text-slate-400">
                    Click <strong>&ldquo;Load {myTeamId} Retentions&rdquo;</strong> above or pick 11–15 players from the pool on the left to build your Custom XI!
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
                    {selectedPlayers.map((p, idx) => {
                      const isImpactSlot = idx >= 11;
                      const isCap = captainId === p.id;
                      const isWK = wkId === p.id;
                      const isConflict = lockedByOthers.has(p.id);

                      return (
                        <div
                          key={p.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 ${
                            isConflict
                              ? "bg-rose-500/15 border-rose-400/60"
                              : isImpactSlot
                                ? "bg-emerald-500/10 border-emerald-400/35"
                                : "bg-slate-950/70 border-white/10"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-extrabold ${
                                isImpactSlot
                                  ? "bg-emerald-500/25 text-emerald-300"
                                  : "bg-white/10 text-amber-300"
                              }`}
                            >
                              {isImpactSlot ? "⚡" : idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate flex items-center gap-1">
                                <span>{p.name}</span>
                                {isConflict && (
                                  <span className="text-[9px] text-rose-300 font-extrabold">
                                    (TAKEN)
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {isImpactSlot ? "Impact Sub • " : ""}
                                {p.role}
                                {p.isOverseas ? " • OS" : ""}
                              </div>
                            </div>
                          </div>

                          {!isMyTeamLocked && (
                            <div className="flex items-center gap-1 shrink-0">
                              {!isImpactSlot && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setCaptainId(p.id)}
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold border cursor-pointer ${
                                      isCap
                                        ? "bg-amber-400 text-slate-950 border-amber-300"
                                        : "bg-white/5 text-slate-400 border-white/10"
                                    }`}
                                    title="Captain"
                                  >
                                    C
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setWkId(p.id)}
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold border cursor-pointer ${
                                      isWK
                                        ? "bg-sky-400 text-slate-950 border-sky-300"
                                        : "bg-white/5 text-slate-400 border-white/10"
                                    }`}
                                    title="Wicketkeeper"
                                  >
                                    WK
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => movePlayer(idx, -1)}
                                disabled={idx === 0}
                                className="rounded p-1 bg-white/5 hover:bg-white/15 text-slate-300 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => movePlayer(idx, 1)}
                                disabled={idx === selectedPlayers.length - 1}
                                className="rounded p-1 bg-white/5 hover:bg-white/15 text-slate-300 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleSelectPlayer(p)}
                                className="rounded p-1 bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Lock / Unlock Action Button */}
                {!isMyTeamLocked ? (
                  <button
                    type="button"
                    disabled={
                      selectedIds.length < 11 ||
                      duplicateConflicts.length > 0 ||
                      busyLock
                    }
                    onClick={handleConfirmLock}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 disabled:opacity-40 text-slate-950 font-extrabold py-3.5 px-5 text-sm shadow-lg transition cursor-pointer"
                  >
                    {busyLock ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" /> Locking Squad...
                      </>
                    ) : (
                      <>
                        <Lock className="h-4 w-4" /> Lock Custom XI ({selectedIds.length}/15) &amp; Ready
                      </>
                    )}
                  </button>
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-3 text-center text-xs text-emerald-200 font-semibold">
                      ✅ Your Custom Squad is LOCKED! Waiting for opponent to lock their XI to begin the Live Toss...
                    </div>
                    <button
                      type="button"
                      onClick={() => onUnlockSquad(myTeamId)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 py-2 text-xs font-bold text-slate-200 cursor-pointer"
                    >
                      <Unlock className="h-3.5 w-3.5" /> Unlock &amp; Edit Squad
                    </button>

                    {/* Host Quick Option: Launch vs AI Rival immediately (great for Solo testing!) */}
                    {isHost && lockedOrder.length === 1 && (
                      <div className="pt-3 border-t border-white/10 space-y-2">
                        <div className="text-[11px] text-slate-300 flex items-center gap-1.5 font-semibold">
                          <Bot className="h-3.5 w-3.5 text-sky-400" /> No friend joining? Play Series vs Smart AI Rival:
                        </div>
                        <div className="flex gap-2">
                          <select
                            value={aiRivalTeam}
                            onChange={(e) => setAiRivalTeam(e.target.value as TeamId)}
                            className="flex-1 rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-xs font-bold text-white"
                          >
                            {TEAM_IDS.filter((id) => id !== myTeamId).map((id) => (
                              <option key={id} value={id}>
                                {id} — {IPL_TEAMS[id].name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => onFillAIRival(aiRivalTeam)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold px-4 py-2 text-xs cursor-pointer"
                          >
                            <Zap className="h-3.5 w-3.5" /> Start vs AI
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Pre-Series War Room Chat */}
              <div className="glass-panel rounded-2xl p-4">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-300 mb-2.5">
                  <Shield className="h-3.5 w-3.5 text-amber-400" /> Pre-Series Chat
                </div>
                <WarRoomChat
                  messages={room.chatMessages || []}
                  onSendMessage={onSendChat}
                  onSendReaction={onSendReaction}
                  compact
                />
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
