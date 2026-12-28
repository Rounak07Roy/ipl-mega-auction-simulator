"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Clock,
  Gavel,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  Zap,
  ArrowRight,
  CheckCircle2,
  Sliders,
  Trash2,
  X,
} from "lucide-react";
import { IPL_TEAMS_LIST } from "@/lib/teams";
import {
  FriendChallenge,
  FriendSummary,
  RoomSettings,
  RoomState,
  TeamId,
} from "@/lib/types";
import { formatINR } from "@/lib/auction-utils";
import { getClientId } from "@/lib/client-id";
import {
  createLocalCustomSeriesRoom,
  createLocalSoloRoom,
  deleteLocalSoloRoom,
  listLocalSoloRooms,
} from "@/lib/solo-local-engine";
import { TeamBadge } from "./TeamBadge";
import { FriendsPanel } from "./FriendsPanel";

export function HomeLobby() {
  const router = useRouter();

  const [playerName, setPlayerName] = useState("Captain");
  const [roomName, setRoomName] = useState("IPL Mega Auction 2026");
  const [selectedTeam, setSelectedTeam] = useState<TeamId>("RCB");
  const [bidTimerSeconds, setBidTimerSeconds] = useState(10);
  const [snipeProtection, setSnipeProtection] = useState(false);
  const [purseLakhs, setPurseLakhs] = useState(12000);
  const [rtmCardsPerTeam, setRtmCardsPerTeam] = useState(2);
  const [maxOverseas, setMaxOverseas] = useState(8);
  const [auctionMode, setAuctionMode] = useState<"full10" | "duel2" | "custom_series">("full10");
  const [myFriendCode, setMyFriendCode] = useState<string>("");
  const [savedRooms, setSavedRooms] = useState<
    {
      code: string;
      name: string;
      phase: string;
      humans: number;
      soldCount: number;
      updatedAt: number;
      isLocalSolo?: boolean;
    }[]
  >([]);

  const [joinCode, setJoinCode] = useState("");
  const [loadingAction, setLoadingAction] = useState<
    "create" | "solo" | "join" | "challenge" | null
  >(null);
  const [loadingText, setLoadingText] = useState<string>("Preparing War Room...");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showSoloModal, setShowSoloModal] = useState(false);
  const [soloTimer, setSoloTimer] = useState(8);

  // Player Pool & Web Sync Admin state
  const [poolCount, setPoolCount] = useState<number>(200);
  const [poolSource, setPoolSource] = useState<string>("local-seed");
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  useEffect(() => {
    const savedName = localStorage.getItem("ipl_manager_name");
    if (savedName) setPlayerName(savedName);

    fetch("/api/players")
      .then((r) => r.json())
      .then((d) => {
        if (d.totalCount) setPoolCount(d.totalCount);
        if (d.source) setPoolSource(d.source);
      })
      .catch(() => {});

    const localSolo = listLocalSoloRooms();
    if (localSolo.length > 0) setSavedRooms(localSolo);

    fetch("/api/rooms")
      .then((r) => r.json())
      .then((d) => {
        const remote = Array.isArray(d.rooms) ? d.rooms : [];
        const merged = [...localSolo, ...remote].sort(
          (a, b) => b.updatedAt - a.updatedAt
        );
        const seen = new Set<string>();
        const unique = merged.filter((x) => {
          if (seen.has(x.code)) return false;
          seen.add(x.code);
          return true;
        });
        setSavedRooms(unique.slice(0, 5));
      })
      .catch(() => {});
  }, []);

  const handleDeleteSavedRoom = async (
    e: React.MouseEvent,
    sr: { code: string; isLocalSolo?: boolean }
  ) => {
    e.stopPropagation();
    setSavedRooms((prev) => prev.filter((x) => x.code !== sr.code));
    if (sr.isLocalSolo) {
      deleteLocalSoloRoom(sr.code);
    } else {
      try {
        await fetch(`/api/rooms/${sr.code}`, { method: "DELETE" });
      } catch {}
    }
  };

  const handleClearAllSavedRooms = async () => {
    const toDelete = [...savedRooms];
    setSavedRooms([]);
    for (const sr of toDelete) {
      if (sr.isLocalSolo) {
        deleteLocalSoloRoom(sr.code);
      } else {
        fetch(`/api/rooms/${sr.code}`, { method: "DELETE" }).catch(() => {});
      }
    }
  };

  const persistName = (name: string) => {
    const clean = name.trim() || "Manager";
    localStorage.setItem("ipl_manager_name", clean);
    return clean;
  };

  const handleCreateRoom = async () => {
    setErrorMsg(null);
    setLoadingAction("create");
    setLoadingText(
      auctionMode === "custom_series"
        ? "Opening Custom XI & Retentions Series Room..."
        : auctionMode === "duel2"
          ? "Creating 2-Team Elite 1v1 Duel Room..."
          : "Creating 10-Team Mega Auction Room..."
    );
    const cleanName = persistName(playerName);
    const hostClientId = getClientId();

    const settings: Partial<RoomSettings> = {
      roomName,
      bidTimerSeconds,
      snipeProtection,
      purseLakhs: auctionMode === "duel2" ? Math.min(purseLakhs, 10000) : purseLakhs,
      rtmCardsPerTeam:
        auctionMode === "duel2" || auctionMode === "custom_series"
          ? 0
          : rtmCardsPerTeam,
      squadMode: "standard",
      auctionMode,
      seriesFormat: auctionMode === "custom_series" ? "bo3" : "single",
      maxOverseas,
    };

    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hostClientId,
          hostName: cleanName,
          hostTeamId: selectedTeam,
          hostFriendCode: myFriendCode || undefined,
          settings,
          soloMode: false,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        state?: RoomState;
        error?: string;
      };
      if (!data.ok || !data.state) {
        setErrorMsg(data.error || "Could not create room.");
        setLoadingAction(null);
        return;
      }
      try {
        sessionStorage.setItem(
          `ipl_room_prefetch_${data.state.code}`,
          JSON.stringify(data.state)
        );
      } catch {}
      router.push(`/room/${data.state.code}`);
    } catch {
      setErrorMsg("Network error while creating room. Please try again.");
      setLoadingAction(null);
    }
  };

  const handleFriendChallenge = async (params: {
    friend: FriendSummary;
    auctionMode: "full10" | "duel2" | "custom_series";
    seriesFormat: "single" | "bo3" | "bo5";
    hostTeamId: TeamId;
    myFriendCode: string;
  }) => {
    setErrorMsg(null);
    setLoadingAction("challenge");
    setLoadingText(`Setting up 1v1 Challenge vs ${params.friend.name}...`);
    const cleanName = persistName(playerName);
    const hostClientId = getClientId();

    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hostClientId,
          hostName: cleanName,
          hostTeamId: params.hostTeamId,
          hostFriendCode: params.myFriendCode,
          settings: {
            roomName:
              params.auctionMode === "custom_series"
                ? `${cleanName} vs ${params.friend.name} Custom XI`
                : `${cleanName} vs ${params.friend.name} 1v1`,
            bidTimerSeconds: 10,
            snipeProtection: false,
            purseLakhs: params.auctionMode === "duel2" ? 10000 : 12000,
            rtmCardsPerTeam: params.auctionMode === "full10" ? 2 : 0,
            squadMode: "standard",
            auctionMode: params.auctionMode,
            seriesFormat: params.seriesFormat,
            maxOverseas: 8,
          },
          soloMode: false,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        state?: RoomState;
        error?: string;
      };
      if (!data.ok || !data.state) {
        setErrorMsg(data.error || "Could not create 1v1 challenge room.");
        setLoadingAction(null);
        return;
      }

      // Send real-time challenge notification to friend's Friends Panel
      await fetch("/api/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "challenge",
          clientId: hostClientId,
          name: cleanName,
          targetCode: params.friend.friendCode,
          roomCode: data.state.code,
          auctionMode: params.auctionMode,
          seriesFormat: params.seriesFormat,
        }),
      }).catch(() => {});

      try {
        sessionStorage.setItem(
          `ipl_room_prefetch_${data.state.code}`,
          JSON.stringify(data.state)
        );
      } catch {}
      router.push(`/room/${data.state.code}`);
    } catch {
      setErrorMsg("Network error while sending 1v1 challenge.");
      setLoadingAction(null);
    }
  };

  const handleAcceptFriendChallenge = (ch: FriendChallenge) => {
    setLoadingAction("join");
    setLoadingText(`Joining ${ch.fromName}'s 1v1 Room (${ch.roomCode})...`);
    persistName(playerName);
    router.push(`/room/${ch.roomCode}`);
  };

  const handleSoloCustomSeries = () => {
    setErrorMsg(null);
    setLoadingAction("solo");
    setLoadingText(`Opening ${selectedTeam} Custom XI & Retentions Builder...`);
    const cleanName = persistName(playerName || "Captain");
    const hostClientId = getClientId();
    const rec = createLocalCustomSeriesRoom({
      hostClientId,
      hostName: cleanName,
      hostTeamId: selectedTeam,
      seriesFormat: "bo3",
    });
    router.push(`/room/${rec.state.code}`);
  };

  const handleSoloDemo = () => {
    setErrorMsg(null);
    setLoadingAction("solo");
    setLoadingText(`Launching ${selectedTeam} Solo Arena...`);
    const cleanName = persistName(playerName || "Solo Manager");
    const hostClientId = getClientId();

    // Instant 0ms Local Solo Engine (zero server round-trips!)
    const rec = createLocalSoloRoom({
      hostClientId,
      hostName: cleanName,
      hostTeamId: selectedTeam,
      settings: {
        roomName: `${selectedTeam} Solo Mega Auction`,
        bidTimerSeconds: soloTimer,
        snipeProtection,
        purseLakhs,
        rtmCardsPerTeam,
        squadMode: "standard",
        maxOverseas,
      },
    });
    setShowSoloModal(false);
    router.push(`/room/${rec.state.code}`);
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length < 4) {
      setErrorMsg("Enter a valid 6-character room code.");
      return;
    }
    setErrorMsg(null);
    setLoadingAction("join");
    setLoadingText(`Entering Room ${cleaned}...`);
    persistName(playerName);
    router.push(`/room/${cleaned}`);
  };

  const handleSyncPlayers = async () => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const res = await fetch("/api/players/sync", { method: "POST" });
      const data = await res.json();
      if (data.totalCount) setPoolCount(data.totalCount);
      if (data.source) setPoolSource(data.source);
      setSyncNotice(data.message || "Player pool synchronized.");
    } catch {
      setSyncNotice("Sync failed — continuing safely with local 200-player dataset.");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Broadcast Top Ticker Strip */}
      <div className="bg-gradient-to-r from-amber-500/15 via-blue-600/15 to-emerald-500/15 border-b border-white/10 py-1.5 px-4 text-center text-[11px] font-bold tracking-wider text-slate-200">
        <span className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <span className="text-amber-300">● TATA IPL 2027 POOL ({poolCount} VERIFIED STARS)</span>
          <span className="text-slate-600">•</span>
          <span>OFFICIAL RTM CARDS</span>
          <span className="text-slate-600">•</span>
          <span>IMPACT PLAYER ENGINE</span>
          <span className="text-slate-600">•</span>
          <span className="text-emerald-300">MIN 18 / MAX 25 SQUADS</span>
        </span>
      </div>

      {/* Top Broadcast Bar */}
      <header className="border-b border-white/10 bg-slate-950/70 backdrop-blur-xl sticky top-0 z-30">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 shadow-lg shadow-amber-500/20">
              <Gavel className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white leading-none">
                IPL MEGA AUCTION <span className="text-amber-400">SIMULATOR</span>
              </h1>
              <p className="text-[11px] uppercase tracking-widest text-slate-400 mt-0.5">
                Broadcast Multiplayer War Room • 10 Official Franchises
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-white/5 border border-white/10 px-3 py-1 text-xs text-slate-300">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              {poolCount} Verified IPL Players ({poolSource === "web-synced" ? "Web Synced" : "Local Seed"})
            </span>
            <button
              onClick={handleSyncPlayers}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/8 hover:bg-white/14 border border-white/15 px-3 py-1.5 text-xs font-semibold text-slate-200 transition disabled:opacity-50"
              title="Fetch latest IPL squad data from web with automatic local fallback"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-sky-400 ${syncing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Sync Latest Players from Web</span>
              <span className="sm:hidden">Sync</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-8">
        {syncNotice && (
          <div className="mb-6 flex items-center justify-between rounded-xl bg-sky-500/12 border border-sky-400/30 px-4 py-3 text-xs sm:text-sm text-sky-200">
            <span>{syncNotice}</span>
            <button
              onClick={() => setSyncNotice(null)}
              className="ml-4 text-sky-300 hover:text-white font-semibold"
            >
              Dismiss
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="mb-6 rounded-xl bg-rose-500/15 border border-rose-500/40 px-4 py-3 text-sm text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Hero Banner + Solo Quick Launch */}
        <section className="glass-panel-gold marquee-shimmer rounded-2xl p-6 sm:p-8 mb-8 relative overflow-hidden">
          <div className="absolute -right-24 -top-24 h-64 w-64 rounded-full bg-amber-500/15 blur-3xl pointer-events-none" />
          <div className="grid lg:grid-cols-12 gap-6 items-center relative">
            <div className="lg:col-span-8">
              <div className="inline-flex items-center gap-2 rounded-full bg-amber-400/15 border border-amber-400/30 px-3 py-1 text-xs font-bold uppercase tracking-widest text-amber-300 mb-3">
                <Sparkles className="h-3.5 w-3.5" /> Real-Time Multiplayer + Smart AI Auto-Fill
              </div>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight leading-[1.08]">
                Step Into the Mega Auction Room.{" "}
                <span className="bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-500 bg-clip-text text-transparent">
                  Build Your Dynasty.
                </span>
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
                Draft from {poolCount} real IPL superstars alongside friends via instant invite links.
                Every unclaimed franchise is seamlessly piloted by our squad-aware AI Director.
                Then simulate head-to-head 20-over T20 showdowns or an entire 10-team IPL season with Playoffs.
              </p>

              <div className="mt-5 flex flex-wrap gap-3 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 border border-white/10 px-3 py-1.5">
                  <Users className="h-3.5 w-3.5 text-sky-400" /> 1–10 Human Players + AI Fill
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 border border-white/10 px-3 py-1.5">
                  <Clock className="h-3.5 w-3.5 text-amber-400" /> 5s–15s Configurable Bid Clock
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 border border-white/10 px-3 py-1.5">
                  <Trophy className="h-3.5 w-3.5 text-emerald-400" /> 1v1 &amp; Full IPL Tournament Engine
                </span>
              </div>
            </div>

            <div className="lg:col-span-4 flex flex-col gap-3 rounded-2xl bg-slate-950/70 border border-amber-400/25 p-5">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
                <Zap className="h-4 w-4" /> Instant Test Drive
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Jump straight into a live auction room right now as{" "}
                <strong className="text-white">{selectedTeam}</strong> against 9 intelligent AI franchises (Min 18 / Max 25 Squad).
              </p>
              <button
                onClick={() => setShowSoloModal(true)}
                disabled={loadingAction !== null}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold py-3.5 px-5 text-sm shadow-lg shadow-amber-500/25 transition active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                <Zap className="h-4 w-4 fill-slate-950" />
                Solo / Demo Mode (1 Human + 9 AI)
              </button>
              <button
                onClick={handleSoloCustomSeries}
                disabled={loadingAction !== null}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500/18 hover:bg-sky-500/28 border border-sky-400/45 text-sky-100 font-extrabold py-2.5 px-4 text-xs transition cursor-pointer disabled:opacity-60"
              >
                <Sparkles className="h-3.5 w-3.5 text-sky-300" />
                Custom XI &amp; Retentions Series (No Auction)
              </button>
            </div>
          </div>
        </section>

        {/* Main Grid: Create Room (Left 8 cols) & Join Room (Right 4 cols) */}
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Create Room Form */}
          <section className="lg:col-span-8 glass-panel rounded-2xl p-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-5">
              <div className="flex items-center gap-2.5">
                <Sliders className="h-5 w-5 text-sky-400" />
                <h3 className="text-lg font-bold text-white">Create Multiplayer Auction Room</h3>
              </div>
              <span className="text-xs text-slate-400">Host Controls Included</span>
            </div>

            {/* Auction / Series Format Toggle */}
            <div className="mb-5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Game Mode
              </label>
              <div className="grid sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => setAuctionMode("full10")}
                  className={`rounded-xl p-3 text-left border transition cursor-pointer ${
                    auctionMode === "full10"
                      ? "bg-amber-400/15 border-amber-400 text-white"
                      : "bg-slate-950/60 border-white/10 text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <div className="text-xs font-extrabold">
                    Full 10-Team Auction
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    231 IPL stars • Min 18/Max 25 • Smart AI fills open teams
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setAuctionMode("duel2")}
                  className={`rounded-xl p-3 text-left border transition cursor-pointer ${
                    auctionMode === "duel2"
                      ? "bg-emerald-500/18 border-emerald-400 text-white"
                      : "bg-slate-950/60 border-white/10 text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <div className="text-xs font-extrabold">
                    2-Team Elite Auction
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Top 55 stars • Pure 1v1 draft (0 AI) → Live 1v1 Series
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setAuctionMode("custom_series")}
                  className={`rounded-xl p-3 text-left border transition cursor-pointer ${
                    auctionMode === "custom_series"
                      ? "bg-sky-500/20 border-sky-400 text-white"
                      : "bg-slate-950/60 border-white/10 text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <div className="text-xs font-extrabold">
                    ✨ Custom XI &amp; Retentions
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Pick custom 11 + retentions (1st locked wins dupes) → Series!
                  </div>
                </button>
              </div>
            </div>

            {/* Identity Row */}
            <div className="grid sm:grid-cols-2 gap-4 mb-5">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                  Your Manager Name
                </label>
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  maxLength={24}
                  placeholder="Enter your name"
                  className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                  Auction Room Name
                </label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  maxLength={48}
                  placeholder="IPL Mega Auction 2026"
                  className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>

            {/* Select Franchise Grid */}
            <div className="mb-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Choose Your IPL Franchise
                </label>
                {(() => {
                  const sel = IPL_TEAMS_LIST.find((t) => t.id === selectedTeam);
                  if (!sel) return null;
                  return (
                    <span className="inline-flex items-center gap-2 text-xs text-amber-300 font-semibold">
                      <span>{sel.name}</span>
                      <span className="text-slate-500">•</span>
                      <span className="text-slate-300 italic">&ldquo;{sel.tagline}&rdquo;</span>
                      {sel.titles > 0 && (
                        <span className="rounded-full bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-extrabold text-amber-200">
                          🏆 {sel.titles}×
                        </span>
                      )}
                    </span>
                  );
                })()}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {IPL_TEAMS_LIST.map((team) => {
                  const active = selectedTeam === team.id;
                  return (
                    <button
                      key={team.id}
                      type="button"
                      onClick={() => setSelectedTeam(team.id)}
                      style={
                        active
                          ? {
                              background: `radial-gradient(circle at 50% 25%, ${team.primaryColor}38, rgba(15,23,42,0.92) 78%)`,
                              borderColor: team.accentColor,
                            }
                          : undefined
                      }
                      className={`group flex flex-col items-center gap-1.5 rounded-xl p-3 border transition-all duration-200 hover:-translate-y-0.5 text-center cursor-pointer ${
                        active
                          ? "shadow-[0_0_24px_rgba(245,185,66,0.28)] scale-[1.02]"
                          : "bg-slate-950/55 border-white/10 hover:bg-white/8 hover:border-white/25"
                      }`}
                    >
                      <TeamBadge teamId={team.id} size={44} className="transition-transform group-hover:scale-105" />
                      <span className="text-xs font-extrabold text-white tracking-wide">
                        {team.shortName}
                      </span>
                      <span className="text-[10px] text-slate-400 leading-tight line-clamp-1">
                        {team.city}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Rules & Timer Configuration */}
            <div className="grid sm:grid-cols-2 gap-5 mb-6 rounded-xl bg-slate-950/55 border border-white/8 p-4">
              {/* Bid Timer Slider */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Bid Timer Duration
                  </label>
                  <span className="font-mono text-sm font-bold text-sky-300 tabular-nums">
                    {bidTimerSeconds}s
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={15}
                  step={1}
                  value={bidTimerSeconds}
                  onChange={(e) => setBidTimerSeconds(Number(e.target.value))}
                  className="w-full accent-sky-500 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
                  <span>5s (Blitz)</span>
                  <span>10s (Default)</span>
                  <span>15s (Relaxed)</span>
                </div>

                {/* Snipe Protection Toggle */}
                <label className="mt-3.5 flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={snipeProtection}
                    onChange={(e) => setSnipeProtection(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-amber-400"
                  />
                  <span className="text-xs text-slate-300 leading-snug">
                    <strong className="text-white">Snipe Protection Mode:</strong> Follow-up bids
                    reset clock to at least 4s instead of full {bidTimerSeconds}s reset.
                  </span>
                </label>
              </div>

              {/* Purse & Squad Mode */}
              <div className="space-y-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Purse per Franchise
                    </label>
                    <span className="font-mono text-sm font-bold text-amber-300 tabular-nums">
                      {formatINR(purseLakhs, true)}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[9000, 10000, 12000, 15000].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setPurseLakhs(val)}
                        className={`rounded-lg py-1.5 text-xs font-bold font-mono border transition cursor-pointer ${
                          purseLakhs === val
                            ? "bg-amber-400/20 border-amber-400 text-amber-200"
                            : "bg-slate-900/80 border-white/10 text-slate-400 hover:text-white"
                        }`}
                      >
                        ₹{val / 100}Cr
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                    Official Squad Rules
                  </label>
                  <div className="rounded-lg p-2.5 bg-sky-500/12 border border-sky-400/35 text-white">
                    <div className="text-xs font-bold">
                      {auctionMode === "custom_series"
                        ? "Custom 11 + up to 4 Impact Subs (No Auction — Direct Series)"
                        : auctionMode === "duel2"
                          ? "Min 15 / Max 18 Players (2-Team Elite 55 Pool)"
                          : "Min 18 / Max 25 Players per Team"}
                    </div>
                    <div className="text-[10px] text-slate-300 mt-0.5">
                      Budget reserve automatically protects ₹30L per remaining required slot.
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>Max Overseas per Squad:</span>
                    <div className="flex gap-1.5">
                      {[4, 6, 8].map((os) => (
                        <button
                          key={os}
                          type="button"
                          onClick={() => setMaxOverseas(os)}
                          className={`rounded px-2 py-0.5 font-mono font-bold border cursor-pointer ${
                            maxOverseas === os
                              ? "bg-white/15 border-white/40 text-white"
                              : "bg-transparent border-white/10 text-slate-400"
                          }`}
                        >
                          {os} OS
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>RTM Cards per Franchise:</span>
                    <div className="flex gap-1.5">
                      {[0, 1, 2, 3].map((rtm) => (
                        <button
                          key={rtm}
                          type="button"
                          onClick={() => setRtmCardsPerTeam(rtm)}
                          className={`rounded px-2 py-0.5 font-mono font-bold border cursor-pointer ${
                            rtmCardsPerTeam === rtm
                              ? "bg-amber-400/20 border-amber-400 text-amber-200"
                              : "bg-transparent border-white/10 text-slate-400"
                          }`}
                        >
                          {rtm}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <button
              onClick={handleCreateRoom}
              disabled={loadingAction !== null}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 text-white font-extrabold py-3.5 px-6 text-sm shadow-lg shadow-blue-600/25 transition active:scale-[0.99] disabled:opacity-60 cursor-pointer"
            >
              <Gavel className="h-4 w-4" />
              {loadingAction === "create"
                ? "Creating Auction Room..."
                : "Create Room & Generate Invite Link"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </section>

          {/* Right Column: Friends Online 1v1 + Join Room + Saved Games */}
          <div className="lg:col-span-4 space-y-6">
            <FriendsPanel
              playerName={playerName}
              selectedTeam={selectedTeam}
              onChallengeCreated={handleFriendChallenge}
              onAcceptChallenge={(ch) => handleAcceptFriendChallenge(ch)}
              onProfileLoaded={(fc) => setMyFriendCode(fc)}
            />

            <section className="glass-panel rounded-2xl p-6">
              <div className="flex items-center gap-2.5 border-b border-white/10 pb-4 mb-5">
                <Users className="h-5 w-5 text-emerald-400" />
                <h3 className="text-lg font-bold text-white">Join a Friend&apos;s Room</h3>
              </div>

              <form onSubmit={handleJoinRoom} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    6-Character Room Code
                  </label>
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    maxLength={6}
                    placeholder="e.g. X7K9P2"
                    className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-4 py-3 text-center font-mono text-xl font-extrabold tracking-[0.3em] text-amber-300 placeholder-slate-600 focus:border-emerald-400 focus:outline-none uppercase"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loadingAction !== null}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 px-4 text-sm shadow-lg shadow-emerald-600/20 transition cursor-pointer disabled:opacity-60"
                >
                  {loadingAction === "join" ? "Entering Room..." : "Join Auction Room"}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            </section>

            {/* Auto-Saved / Resumable Rooms (Max 5) */}
            {savedRooms.length > 0 && (
              <section className="glass-panel rounded-2xl p-5">
                <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-3">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Clock className="h-4 w-4 text-amber-400" /> Saved Games ({savedRooms.length}/5)
                  </h3>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-emerald-400 font-semibold">Auto-Saved</span>
                    {savedRooms.length >= 2 && (
                      <button
                        type="button"
                        onClick={handleClearAllSavedRooms}
                        className="rounded-md bg-rose-500/15 hover:bg-rose-500/30 border border-rose-400/30 px-2 py-0.5 text-[10px] font-bold text-rose-200 transition cursor-pointer"
                        title="Delete all saved games to free storage space"
                      >
                        Clear All
                      </button>
                    )}
                  </div>
                </div>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {savedRooms.map((sr) => (
                    <div
                      key={sr.code}
                      onClick={() => {
                        persistName(playerName);
                        router.push(`/room/${sr.code}`);
                      }}
                      className="w-full text-left rounded-xl bg-slate-950/65 hover:bg-white/8 border border-white/10 px-3 py-2.5 flex items-center justify-between gap-2 transition cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{sr.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          {sr.code} • {sr.soldCount} sold •{" "}
                          <span className="uppercase text-sky-300">{sr.phase}</span>
                          {sr.isLocalSolo && (
                            <span className="ml-1.5 rounded bg-emerald-500/20 px-1 text-[9px] font-bold text-emerald-300">
                              0ms SOLO
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="rounded-lg bg-amber-400/15 border border-amber-400/35 px-2.5 py-1 text-[10px] font-bold text-amber-200">
                          Resume →
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleDeleteSavedRoom(e, sr)}
                          className="rounded-lg bg-rose-500/15 hover:bg-rose-500/35 border border-rose-400/30 p-1.5 text-rose-300 hover:text-rose-100 transition cursor-pointer"
                          title={`Delete saved room ${sr.code}`}
                          aria-label={`Delete saved room ${sr.code}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* How It Works Card */}
            <section className="glass-panel rounded-2xl p-6 space-y-3.5">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-300">
                <ShieldCheck className="h-4 w-4" /> Intelligent Auction Rules
              </div>
              <ul className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
                <li className="flex gap-2">
                  <span className="text-amber-400 font-bold">01.</span>
                  <span>
                    <strong className="text-white">Realistic Bid Increments:</strong> +₹20L under ₹1 Cr,
                    +₹25L between ₹1–₹5 Cr, and +₹50L above ₹5 Cr.
                  </span>
                </li>
                <li className="flex gap-2">
                  <span className="text-amber-400 font-bold">02.</span>
                  <span>
                    <strong className="text-white">Smart AI Directors:</strong> Unclaimed teams value
                    form, IPL legacy, Indian core scarcity, role needs, and purse discipline.
                  </span>
                </li>
                <li className="flex gap-2">
                  <span className="text-amber-400 font-bold">03.</span>
                  <span>
                    <strong className="text-white">Post-Auction Play:</strong> Select your Playing XI,
                    Captain &amp; WK, run 1v1 T20 matches or a complete 10-team IPL Tournament!
                  </span>
                </li>
              </ul>
            </section>
          </div>
        </div>
      </main>

      {/* Full-Screen Broadcast Starting / Transition Loader Overlay */}
      {loadingAction !== null && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4">
          <div className="glass-panel-gold rounded-2xl px-8 py-7 text-center max-w-sm w-full shadow-2xl">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-400/20 border border-amber-400/50 text-amber-300">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
            <h3 className="text-lg font-extrabold text-white">{loadingText}</h3>
            <p className="text-xs text-slate-400 mt-1.5">
              Syncing live auction room &amp; squads — hang tight!
            </p>
          </div>
        </div>
      )}

      {/* Solo / Demo Mode Confirm Name & Franchise Modal */}
      {showSoloModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="glass-panel-gold w-full max-w-lg rounded-2xl p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Zap className="h-5 w-5 text-amber-400" />
                <h3 className="text-lg font-extrabold text-white">
                  Confirm Your Franchise &amp; Name
                </h3>
              </div>
              <button
                onClick={() => setShowSoloModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Your Manager Name
                </label>
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  maxLength={24}
                  autoFocus
                  placeholder="Enter your name"
                  className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Pick Your IPL Franchise
                  </label>
                  <span className="text-xs font-bold text-amber-300">
                    {IPL_TEAMS_LIST.find((t) => t.id === selectedTeam)?.name}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {IPL_TEAMS_LIST.map((team) => {
                    const active = selectedTeam === team.id;
                    return (
                      <button
                        key={team.id}
                        type="button"
                        onClick={() => setSelectedTeam(team.id)}
                        className={`flex flex-col items-center gap-1 rounded-xl p-2 border transition cursor-pointer ${
                          active
                            ? "bg-amber-400/20 border-amber-400 shadow-[0_0_16px_rgba(245,185,66,0.3)]"
                            : "bg-slate-950/65 border-white/10 hover:bg-white/10"
                        }`}
                      >
                        <TeamBadge teamId={team.id} size={36} />
                        <span className="text-[11px] font-extrabold text-white">
                          {team.shortName}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl bg-slate-950/70 border border-white/10 px-3.5 py-2.5">
                <span className="text-xs font-semibold text-slate-300">Bid Timer:</span>
                <div className="flex gap-1.5">
                  {[6, 8, 10, 12].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setSoloTimer(sec)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-mono font-bold border cursor-pointer ${
                        soloTimer === sec
                          ? "bg-sky-500/25 border-sky-400 text-sky-200"
                          : "bg-white/5 border-white/10 text-slate-400"
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={handleSoloDemo}
                disabled={loadingAction === "solo" || !playerName.trim()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold py-3.5 px-5 text-sm shadow-lg shadow-amber-500/25 transition disabled:opacity-50 cursor-pointer"
              >
                <Zap className="h-4 w-4 fill-slate-950" />
                {loadingAction === "solo"
                  ? "Launching Arena..."
                  : `Launch as ${selectedTeam} (${playerName.trim() || "Manager"})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
