"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Bot,
  Check,
  Copy,
  FastForward,
  Flame,
  Gavel,
  Globe2,
  Home,
  ListOrdered,
  MessageSquare,
  Pause,
  Play,
  Search,
  Shield,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Star,
  Trophy,
  User,
  UserX,
  Volume2,
  VolumeX,
  Wallet,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import { ReactionEvent, RoomState, TeamId } from "@/lib/types";
import { IPL_TEAMS, TEAM_IDS } from "@/lib/teams";
import {
  checkBidEligibility,
  formatINR,
  getBidIncrement,
  getCountryFlag,
} from "@/lib/auction-utils";
import {
  isSoundMuted,
  playBidSound,
  playCountdownTick,
  playGavelSold,
  playGavelUnsold,
  playTargetAlert,
  setSoundMuted,
} from "@/lib/sound";
import { hapticBid, hapticTap, hapticWin } from "@/lib/haptics";
import { TeamBadge } from "./TeamBadge";
import { PlayerAvatar } from "./PlayerAvatar";
import { GavelOverlay } from "./GavelOverlay";
import { RTMOverlay } from "./RTMOverlay";
import { SquadDrawer } from "./SquadDrawer";
import { WarRoomChat } from "./WarRoomChat";
import { PoolBrowserModal } from "./PoolBrowserModal";

interface AuctionWarRoomProps {
  room: RoomState;
  mySocketId: string;
  myTeamId: TeamId | null;
  reactions: ReactionEvent[];
  connectionStatus?: "local" | "synced" | "slow";
  latencyMs?: number;
  onBid: (teamId: TeamId) => void;
  onRespondRTM: (accept: boolean) => void;
  onSubmitRTMCounterRaise: (amountLakhs: number | null) => void;
  onSendChat: (text: string) => void;
  onSendReaction: (emoji: string) => void;
  onTogglePause: () => void;
  onSkipPlayer: () => void;
  onReplaceWithAI: (teamId: TeamId) => void;
  onFastFinish: () => void;
  onUnlockPostAuction: () => void;
  onClaimAITeam: (teamId: TeamId) => void;
}

export function AuctionWarRoom({
  room,
  mySocketId,
  myTeamId,
  reactions,
  connectionStatus = "synced",
  latencyMs = 0,
  onBid,
  onRespondRTM,
  onSubmitRTMCounterRaise,
  onSendChat,
  onSendReaction,
  onTogglePause,
  onSkipPlayer,
  onReplaceWithAI,
  onFastFinish,
  onUnlockPostAuction,
  onClaimAITeam,
}: AuctionWarRoomProps) {
  const [inspectTeamId, setInspectTeamId] = useState<TeamId | null>(null);
  const [showPoolModal, setShowPoolModal] = useState(false);
  const [muted, setMuted] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [rightTab, setRightTab] = useState<"feed" | "queue" | "chat">("feed");
  const [mobilePanel, setMobilePanel] = useState<"teams" | "feed" | "queue" | "chat">("teams");
  const [seenChatCount, setSeenChatCount] = useState(room.chatMessages?.length ?? 0);
  const [bidFlashKey, setBidFlashKey] = useState(0);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);

  const lastBidIdRef = useRef<string | null>(null);
  const lastGavelTsRef = useRef<number | null>(null);
  const lastSecRef = useRef<number | null>(null);
  const lastTargetAlertIdRef = useRef<string | null>(null);

  const isHost = room.hostSocketId === mySocketId;
  const myTeam = myTeamId ? room.teams[myTeamId] : null;
  const player = room.currentPlayer;

  // Load personal Target Wishlist from localStorage per room
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`ipl_wishlist_${room.code}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setWishlistIds(parsed);
      }
    } catch {}
  }, [room.code]);

  const toggleWishlist = (playerId: string) => {
    hapticTap();
    setWishlistIds((prev) => {
      const next = prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : [...prev, playerId];
      try {
        localStorage.setItem(`ipl_wishlist_${room.code}`, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const isCurrentTarget = Boolean(player && wishlistIds.includes(player.id));

  // Chime + haptic alert when a wishlisted target hits the block
  useEffect(() => {
    if (
      player &&
      wishlistIds.includes(player.id) &&
      lastTargetAlertIdRef.current !== player.id
    ) {
      lastTargetAlertIdRef.current = player.id;
      playTargetAlert();
      hapticTap();
    }
  }, [player, wishlistIds]);

  const eligibility = useMemo(() => {
    if (!myTeam || !player) return null;
    return checkBidEligibility(
      myTeam,
      player,
      room.currentBid,
      room.highestBidder,
      room.settings
    );
  }, [myTeam, player, room.currentBid, room.highestBidder, room.settings]);

  const unreadChatCount =
    rightTab === "chat" || mobilePanel === "chat"
      ? 0
      : Math.max(0, (room.chatMessages?.length ?? 0) - seenChatCount);

  useEffect(() => {
    if (rightTab === "chat" || mobilePanel === "chat") {
      setSeenChatCount(room.chatMessages?.length ?? 0);
    }
  }, [rightTab, mobilePanel, room.chatMessages?.length]);

  // Sound effects on live bids, gavel, and final 3s countdown
  useEffect(() => {
    setMuted(isSoundMuted());
  }, []);

  useEffect(() => {
    const latest = room.bidHistory[0];
    if (latest && latest.id !== lastBidIdRef.current) {
      lastBidIdRef.current = latest.id;
      if (latest.type === "bid") {
        playBidSound();
        setBidFlashKey((k) => k + 1);
      }
    }
  }, [room.bidHistory]);

  useEffect(() => {
    if (room.lastGavel && room.lastGavel.timestamp !== lastGavelTsRef.current) {
      lastGavelTsRef.current = room.lastGavel.timestamp;
      if (room.lastGavel.type === "SOLD") {
        playGavelSold(room.lastGavel.isMarquee);
        if (room.lastGavel.soldTo === myTeamId) {
          hapticWin();
        }
      } else {
        playGavelUnsold();
      }
    }
  }, [room.lastGavel, myTeamId]);

  const secsLeft = Math.ceil(room.timerRemainingMs / 1000);
  useEffect(() => {
    if (room.phase !== "live" || room.lastGavel) return;
    if (secsLeft !== lastSecRef.current) {
      lastSecRef.current = secsLeft;
      if (secsLeft >= 1 && secsLeft <= 3) {
        playCountdownTick(true);
      }
    }
  }, [secsLeft, room.phase, room.lastGavel]);

  // Spacebar shortcut to place bid cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === "Space" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName)
      ) {
        if (myTeamId && eligibility?.allowed && room.phase === "live" && !room.lastGavel) {
          e.preventDefault();
          onBid(myTeamId);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [myTeamId, eligibility, room.phase, room.lastGavel, onBid]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setSoundMuted(next);
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/room/${room.code}`);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {}
  };

  const timerPct =
    room.timerTotalMs > 0
      ? Math.max(0, Math.min(100, (room.timerRemainingMs / room.timerTotalMs) * 100))
      : 0;
  const isUrgent = room.phase === "live" && !room.lastGavel && secsLeft <= 3 && secsLeft > 0;
  const nextIncrement =
    room.highestBidder === null ? 0 : getBidIncrement(room.currentBid);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Broadcast War Room Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/85 backdrop-blur-xl">
        <div className="mx-auto max-w-[1600px] px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/8 hover:bg-white/15 border border-white/15 px-2 py-1 text-xs font-bold text-slate-200 transition"
              title="Back to Homepage"
            >
              <Home className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden xl:inline">Home</span>
            </Link>
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  room.phase === "paused"
                    ? "bg-amber-400"
                    : "bg-emerald-400 animate-pulse"
                }`}
              />
              <span className="text-xs font-extrabold uppercase tracking-widest text-amber-300">
                {room.phase === "paused" ? "PAUSED" : "LIVE AUCTION"}
              </span>
            </div>
            <span className="hidden sm:inline text-slate-600">|</span>
            <span className="font-bold text-sm text-white truncate max-w-[200px]">
              {room.settings.roomName}
            </span>
            <button
              onClick={handleCopyInvite}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/8 hover:bg-white/15 border border-white/15 px-2.5 py-1 text-xs font-mono font-bold text-sky-300 transition cursor-pointer"
              title="Copy shareable invite link"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied
                </>
              ) : (
                <>
                  {room.code} <Copy className="h-3 w-3 text-slate-400" />
                </>
              )}
            </button>
            {/* Live Connection / Local Mode Health Pill */}
            {connectionStatus === "local" ? (
              <span className="hidden md:inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-300">
                <Zap className="h-3 w-3" /> 0ms LOCAL
              </span>
            ) : connectionStatus === "slow" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/40 px-2.5 py-0.5 text-[10px] font-bold text-amber-200 animate-pulse">
                <Wifi className="h-3 w-3" /> Syncing...
              </span>
            ) : (
              <span className="hidden md:inline-flex items-center gap-1 rounded-full bg-white/5 border border-white/10 px-2.5 py-0.5 text-[10px] font-mono text-emerald-300">
                <Wifi className="h-3 w-3" /> {latencyMs > 0 ? `${latencyMs}ms` : "LIVE"}
              </span>
            )}
          </div>

          {/* Right Action Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                hapticTap();
                setShowPoolModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 px-2.5 py-1.5 text-xs font-bold text-sky-200 transition cursor-pointer"
              title="Browse & star targets from all 231 players in the auction pool"
            >
              <Search className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden sm:inline">Pool</span>
              {wishlistIds.length > 0 && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 px-1.5 py-0.2 text-[10px] font-extrabold text-amber-300">
                  ⭐{wishlistIds.length}
                </span>
              )}
            </button>
            {myTeam && (
              <button
                onClick={() => setInspectTeamId(myTeam.teamId)}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 px-3 py-1.5 text-xs font-bold text-amber-200 transition cursor-pointer"
              >
                <TeamBadge teamId={myTeam.teamId} size={20} />
                <span>
                  My Squad ({myTeam.squad.length}/{room.settings.maxSquadSize})
                </span>
                <span className="font-mono text-amber-300">
                  {formatINR(myTeam.purseRemaining, true)}
                </span>
              </button>
            )}

            {/* Host Controls */}
            {isHost && (
              <div className="flex items-center gap-1.5 rounded-xl bg-white/5 border border-white/10 p-1">
                <button
                  onClick={onTogglePause}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/8 hover:bg-white/15 px-2.5 py-1 text-xs font-semibold text-white transition cursor-pointer"
                  title="Pause / Resume Auction"
                >
                  {room.phase === "paused" ? (
                    <>
                      <Play className="h-3.5 w-3.5 text-emerald-400" /> Resume
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5 text-amber-400" /> Pause
                    </>
                  )}
                </button>
                <button
                  onClick={onSkipPlayer}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/8 hover:bg-white/15 px-2.5 py-1 text-xs font-semibold text-slate-200 transition cursor-pointer"
                  title="Fast-track current player (Sold to highest bidder or Unsold)"
                >
                  <SkipForward className="h-3.5 w-3.5 text-sky-400" />
                  <span className="hidden md:inline">Fast-Track</span>
                </button>
                {room.canUnlockPostAuction ? (
                  <button
                    onClick={onUnlockPostAuction}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-2.5 py-1 text-xs font-extrabold text-slate-950 transition cursor-pointer"
                  >
                    <Trophy className="h-3.5 w-3.5" /> Post-Auction Hub
                  </button>
                ) : (
                  <button
                    onClick={onFastFinish}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 px-2.5 py-1 text-xs font-bold text-amber-200 transition cursor-pointer"
                    title="Auto-complete remaining lots via AI valuation engine to jump into Post-Auction Simulators"
                  >
                    <FastForward className="h-3.5 w-3.5" />
                    <span className="hidden lg:inline">Auto-Finish &amp; Sim</span>
                  </button>
                )}
              </div>
            )}

            <button
              onClick={toggleMute}
              className="rounded-lg bg-white/8 hover:bg-white/15 border border-white/10 p-2 text-slate-300 transition cursor-pointer"
              title={muted ? "Unmute sound effects" : "Mute sound effects"}
            >
              {muted ? <VolumeX className="h-4 w-4 text-rose-400" /> : <Volume2 className="h-4 w-4 text-sky-400" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main 3-Column Broadcast Grid */}
      <div className="mx-auto w-full max-w-[1600px] flex-1 p-2.5 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-4 items-start">
        {/* LEFT SIDEBAR: All 10 Teams Live Tracker (Desktop always visible; Mobile shown via panel tab) */}
        <aside
          className={`lg:col-span-3 order-2 lg:order-1 glass-panel rounded-2xl p-3.5 flex-col max-h-[460px] lg:max-h-[calc(100vh-110px)] ${
            mobilePanel === "teams" ? "flex" : "hidden lg:flex"
          }`}
        >
          <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-white/10">
            <h2 className="text-xs font-extrabold uppercase tracking-widest text-slate-300 flex items-center gap-1.5">
              <Shield className="h-4 w-4 text-amber-400" /> All 10 Franchises
            </h2>
            <span className="text-[11px] text-slate-500">Click to inspect</span>
          </div>

          <div className="space-y-1.5 overflow-y-auto pr-1">
            {TEAM_IDS.map((id) => {
              const t = room.teams[id];
              const isLeading = room.highestBidder === id;
              const isMine = myTeamId === id;

              return (
                <div
                  key={id}
                  onClick={() => setInspectTeamId(id)}
                  className={`group rounded-xl p-2.5 border transition cursor-pointer ${
                    isLeading
                      ? "bg-emerald-500/18 border-emerald-400/70 shadow-[0_0_18px_rgba(16,185,129,0.22)]"
                      : isMine
                        ? "bg-amber-400/10 border-amber-400/45"
                        : "bg-slate-950/55 border-white/8 hover:bg-white/6"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <TeamBadge teamId={id} size={32} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-extrabold text-white">
                            {id}
                          </span>
                          {t.controllerType === "human" ? (
                            <span
                              className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.2 text-[9px] font-bold uppercase ${
                                t.connected
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-rose-500/20 text-rose-300"
                              }`}
                            >
                              {t.connected ? (
                                <User className="h-2.5 w-2.5" />
                              ) : (
                                <WifiOff className="h-2.5 w-2.5" />
                              )}
                              {isMine ? "YOU" : t.connected ? "HUMAN" : "OFFLINE"}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.2 text-[9px] font-bold uppercase text-sky-300">
                              <Bot className="h-2.5 w-2.5" /> AI
                            </span>
                          )}
                          {isLeading && (
                            <span className="rounded bg-emerald-400 px-1.5 py-0.2 text-[9px] font-extrabold text-slate-950">
                              LEADING
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {t.managerName}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-xs font-extrabold font-mono text-amber-300 tabular-nums">
                        {formatINR(t.purseRemaining, true)}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                        {t.squad.length}/{room.settings.maxSquadSize} • {t.overseasCount} OS
                        {room.settings.rtmCardsPerTeam > 0 && (
                          <span className="ml-1 text-amber-300 font-bold">
                            • RTM×{t.rtmCardsRemaining}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Host Kick/Replace Disconnected Human with AI OR Spectator Claim AI */}
                  {isHost && t.controllerType === "human" && t.socketId !== mySocketId && (
                    <div className="mt-2 pt-1.5 border-t border-white/8 flex justify-end">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onReplaceWithAI(id);
                        }}
                        className="inline-flex items-center gap-1 rounded bg-rose-500/15 hover:bg-rose-500/30 border border-rose-400/30 px-2 py-0.5 text-[10px] font-semibold text-rose-200 cursor-pointer"
                      >
                        <UserX className="h-3 w-3" /> Replace with AI
                      </button>
                    </div>
                  )}
                  {!myTeamId && t.controllerType === "ai" && (
                    <div className="mt-2 pt-1.5 border-t border-white/8 flex justify-end">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onClaimAITeam(id);
                        }}
                        className="inline-flex items-center gap-1 rounded bg-blue-500/20 hover:bg-blue-500/35 border border-blue-400/40 px-2 py-0.5 text-[10px] font-semibold text-blue-200 cursor-pointer"
                      >
                        Take Over {id}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* CENTER STAGE: Active Player Card + Countdown + Bid Controls */}
        <main className="lg:col-span-6 order-1 lg:order-2 space-y-3 sm:space-y-4">
          {/* Live Auction Set Stepper (Desktop only — saves above-the-fold space on mobile) */}
          <div className="hidden lg:flex glass-panel rounded-xl px-3 py-2 items-center gap-1.5 overflow-x-auto">
            {(
              [
                ["Marquee", "Marquee"],
                ["Batters", "Batters"],
                ["All-Rounders", "All-Rounders"],
                ["Wicketkeepers", "WK"],
                ["Fast Bowlers", "Fast"],
                ["Spinners", "Spin"],
                ["Uncapped Gems", "Uncapped"],
              ] as const
            ).map(([setKey, label]) => {
              const isActive = player?.auctionSet === setKey;
              return (
                <span
                  key={setKey}
                  className={`shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider transition ${
                    isActive
                      ? "bg-amber-400 text-slate-950 shadow-sm shadow-amber-400/40"
                      : "bg-white/5 text-slate-400"
                  }`}
                >
                  {label}
                </span>
              );
            })}
          </div>

          <div
            className={`relative rounded-2xl p-3.5 sm:p-6 overflow-hidden transition-all ${
              player?.auctionSet === "Marquee"
                ? "glass-panel-gold marquee-shimmer"
                : "glass-panel"
            }`}
          >
            {/* Gavel SOLD / UNSOLD Overlay & RTM Showdown Overlay */}
            <GavelOverlay event={room.lastGavel} />
            <RTMOverlay
              rtm={room.rtmState}
              myTeamId={myTeamId}
              teams={room.teams}
              settings={room.settings}
              onRespondRTM={onRespondRTM}
              onSubmitCounterRaise={onSubmitRTMCounterRaise}
            />

            {/* Floating Live Emoji Reactions */}
            {reactions.length > 0 && (
              <div className="pointer-events-none absolute bottom-24 right-4 z-20 flex flex-col items-end gap-1.5">
                {reactions.slice(-4).map((rx) => (
                  <div
                    key={rx.id}
                    className="inline-flex items-center gap-1.5 rounded-full bg-slate-950/90 border border-amber-400/35 px-3 py-1 text-xs shadow-xl animate-float-up"
                  >
                    <span className="text-base leading-none">{rx.emoji}</span>
                    <span className="font-bold text-amber-200">{rx.senderName}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Glowing Target Wishlist Alert Banner */}
            {isCurrentTarget && (
              <div className="mb-3.5 rounded-xl bg-gradient-to-r from-amber-500/25 via-yellow-400/20 to-amber-500/25 border border-amber-400/70 px-3.5 py-2 flex items-center justify-between gap-2 shadow-[0_0_24px_rgba(245,185,66,0.28)] animate-pulse">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider text-amber-200">
                  <Star className="h-4 w-4 fill-amber-300 text-amber-300 shrink-0" />
                  TARGET ON BLOCK! {player?.name} is on your wishlist
                </div>
                <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-950 shrink-0">
                  STARRED
                </span>
              </div>
            )}

            {/* Top Set & Progress Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 border border-amber-400/35 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-amber-300">
                  {player?.auctionSet === "Marquee" && <Sparkles className="h-3.5 w-3.5" />}
                  {player?.auctionSet || "Loading"} Set
                </span>
                <span className="text-xs text-slate-400 font-mono">
                  Lot #{room.currentPlayerIndex + 1} / {room.totalPlayersInPool}
                </span>
                {player && room.currentBid >= Math.max(600, player.basePrice * 2.5) && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 border border-rose-400/45 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-rose-300 animate-pulse">
                    <Flame className="h-3 w-3" /> Bidding War
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs font-mono text-slate-400">
                <span className="text-emerald-400 font-semibold">Sold: {room.soldCount}</span>
                <span>Unsold: {room.unsoldCount}</span>
              </div>
            </div>

            {player ? (
              <div key={player.id} className="animate-lot-enter">
                {/* Player Identity & Ratings — Compact on mobile so Bid Button fits above the fold */}
                <div className="flex items-start justify-between gap-3 pb-3.5 sm:pb-5 border-b border-white/10">
                  <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                    <div className="sm:hidden">
                      <PlayerAvatar player={player} size="md" />
                    </div>
                    <div className="hidden sm:block">
                      <PlayerAvatar player={player} size="lg" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 mb-1">
                        <span className="rounded-md bg-sky-500/20 border border-sky-400/35 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-sky-200">
                          {player.role}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-white/8 border border-white/10 px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold text-slate-200">
                          {getCountryFlag(player.nationality)} {player.nationality}
                        </span>
                        {player.isOverseas && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-violet-500/20 border border-violet-400/35 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">
                            <Globe2 className="h-2.5 w-2.5" /> OS
                          </span>
                        )}
                        {player.previousTeam && room.settings.rtmCardsPerTeam > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-500/15 border border-amber-400/35 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                            <ShieldAlert className="h-2.5 w-2.5" /> RTM:{player.previousTeam}
                          </span>
                        )}
                      </div>

                      <h2 className="text-xl sm:text-3xl font-extrabold text-white tracking-tight leading-tight truncate">
                        {player.name}
                      </h2>
                      <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 truncate">
                        {player.battingStyle}
                        {player.bowlingStyle !== "None" ? ` • ${player.bowlingStyle}` : ""}
                      </p>

                      {/* Mobile inline Form/Legacy pills */}
                      <div className="flex sm:hidden items-center gap-2 mt-1.5 text-[11px] font-mono font-bold">
                        <span className="rounded bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-emerald-300">
                          Form {player.recentFormRating}
                        </span>
                        <span className="rounded bg-amber-500/15 border border-amber-400/30 px-2 py-0.5 text-amber-300">
                          Legacy {player.iplLegacyRating}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Desktop Form & Legacy Rating Meters */}
                  <div className="hidden sm:flex flex-col gap-2 shrink-0">
                    <div className="rounded-xl bg-emerald-500/12 border border-emerald-400/30 px-3 py-2 min-w-[104px]">
                      <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-emerald-300 font-bold">
                        <span className="flex items-center gap-1">
                          <Flame className="h-3 w-3" /> Form
                        </span>
                        <span className="font-mono text-sm font-extrabold text-white tabular-nums">
                          {player.recentFormRating}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-300"
                          style={{ width: `${player.recentFormRating}%` }}
                        />
                      </div>
                    </div>
                    <div className="rounded-xl bg-amber-500/12 border border-amber-400/30 px-3 py-2 min-w-[104px]">
                      <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-amber-300 font-bold">
                        <span className="flex items-center gap-1">
                          <Trophy className="h-3 w-3" /> Legacy
                        </span>
                        <span className="font-mono text-sm font-extrabold text-white tabular-nums">
                          {player.iplLegacyRating}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber-500 to-yellow-300"
                          style={{ width: `${player.iplLegacyRating}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Bid Stage & Leading Franchise — Placed RIGHT below Player Name so visible without scrolling on mobile! */}
                <div
                  key={bidFlashKey}
                  className="mt-3.5 sm:mt-5 rounded-2xl bg-slate-950/80 border border-white/12 p-3.5 sm:p-5 animate-bid-flash"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[10px] sm:text-xs uppercase tracking-widest text-slate-400 font-semibold">
                        {room.highestBidder ? "Current Bid" : "Base Price"}
                      </div>
                      <div
                        className={`text-3xl sm:text-5xl font-extrabold font-mono tabular-nums tracking-tight mt-0.5 ${
                          room.highestBidder ? "text-emerald-400" : "text-amber-300"
                        }`}
                      >
                        {formatINR(
                          room.highestBidder ? room.currentBid : player.basePrice
                        )}
                      </div>
                      <div className="text-[10px] sm:text-xs text-slate-400 mt-0.5">
                        Base: <span className="font-mono text-slate-300">{formatINR(player.basePrice, true)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-end shrink-0">
                      {room.highestBidder ? (
                        <div className="flex items-center gap-2.5 rounded-xl bg-white/6 border border-emerald-400/35 px-3 py-2 sm:px-4 sm:py-3">
                          <TeamBadge teamId={room.highestBidder} size={38} />
                          <div>
                            <div className="text-[9px] sm:text-[10px] uppercase tracking-widest text-emerald-300 font-bold">
                              Leading
                            </div>
                            <div className="text-sm sm:text-base font-extrabold text-white leading-tight">
                              {IPL_TEAMS[room.highestBidder].shortName}
                            </div>
                            <div className="text-[10px] text-slate-400 max-w-[90px] sm:max-w-[140px] truncate">
                              {room.teams[room.highestBidder].managerName}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-xl bg-white/5 border border-dashed border-white/15 px-3 py-2 text-center">
                          <div className="text-[11px] font-semibold text-slate-300">
                            No Bids Yet
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Open @ {formatINR(player.basePrice, true)}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Animated Countdown Progress Bar */}
                  <div className="mt-3.5 sm:mt-5">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span
                        className={`font-bold uppercase tracking-wider text-[11px] ${
                          isUrgent ? "text-rose-400 animate-pulse" : "text-slate-400"
                        }`}
                      >
                        {room.phase === "paused"
                          ? "Clock Paused"
                          : isUrgent
                            ? "GOING ONCE... TWICE..."
                            : "Bid Clock"}
                      </span>
                      <span
                        className={`font-mono text-sm sm:text-base font-extrabold tabular-nums ${
                          isUrgent
                            ? "text-rose-400"
                            : secsLeft <= 5
                              ? "text-amber-300"
                              : "text-sky-300"
                        }`}
                      >
                        {(room.timerRemainingMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                    <div
                      className={`h-3 w-full overflow-hidden rounded-full bg-slate-800/90 border border-white/10 ${
                        isUrgent ? "animate-urgent border-rose-500/70" : ""
                      }`}
                    >
                      <div
                        className={`h-full rounded-full transition-[width] duration-200 ease-linear ${
                          isUrgent
                            ? "bg-gradient-to-r from-rose-600 to-red-400"
                            : secsLeft <= 5
                              ? "bg-gradient-to-r from-amber-500 to-yellow-300"
                              : "bg-gradient-to-r from-blue-600 via-sky-400 to-emerald-400"
                        }`}
                        style={{ width: `${timerPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Primary Bid Action Row — Directly above the fold on mobile! */}
                <div className="mt-3.5 sm:mt-5">
                  {myTeam && eligibility ? (
                    <div className="space-y-1.5">
                      <button
                        onClick={() => {
                          hapticBid();
                          onBid(myTeam.teamId);
                        }}
                        disabled={!eligibility.allowed || room.phase !== "live" || Boolean(room.lastGavel)}
                        className={`w-full rounded-2xl py-3.5 sm:py-4 px-4 sm:px-5 font-extrabold text-sm sm:text-lg transition flex items-center justify-center gap-2.5 ${
                          eligibility.allowed && room.phase === "live" && !room.lastGavel
                            ? "bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 shadow-[0_0_32px_rgba(16,185,129,0.35)] active:scale-[0.985] cursor-pointer"
                            : "bg-slate-800/80 border border-white/10 text-slate-400 cursor-not-allowed"
                        }`}
                      >
                        <Gavel className="h-5 w-5 shrink-0" />
                        {room.highestBidder === myTeam.teamId ? (
                          <span>LEADING ({formatINR(room.currentBid, true)})</span>
                        ) : (
                          <span>
                            BID {formatINR(eligibility.nextBid, true)}
                            {nextIncrement > 0 ? ` (+${formatINR(nextIncrement, true)})` : " (OPEN)"}
                          </span>
                        )}
                      </button>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-1">
                        {!eligibility.allowed && eligibility.reason ? (
                          <span className="text-amber-300 font-medium">
                            {eligibility.reason}
                          </span>
                        ) : (
                          <span className="hidden sm:inline text-slate-400">
                            Press <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white">Space</kbd> to bid
                          </span>
                        )}
                        <span className="text-slate-400 font-mono flex items-center gap-1">
                          <Wallet className="h-3 w-3 text-amber-400" />
                          Safe Max: <strong className="text-white">{formatINR(eligibility.maxAffordable, true)}</strong>
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-white/5 border border-white/10 p-3 text-center text-xs text-slate-300">
                      Spectator Mode — tap <strong>&ldquo;Take Over&rdquo;</strong> on any AI franchise to bid!
                    </div>
                  )}
                </div>

                {/* Career IPL Stats Strip (Below Bid Button for clean mobile above-the-fold) */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 sm:gap-2 pt-3.5 mt-3.5 border-t border-white/10">
                  {[
                    { label: "Matches", val: player.stats.matches },
                    { label: "Runs", val: player.stats.runs.toLocaleString() },
                    { label: "Avg", val: player.stats.average || "—" },
                    { label: "SR", val: player.stats.strikeRate || "—" },
                    { label: "Wkts", val: player.stats.wickets },
                    { label: "Econ", val: player.stats.economy || "—" },
                  ].map((s) => (
                    <div
                      key={s.label}
                      className="rounded-xl bg-slate-950/65 border border-white/8 p-2 text-center"
                    >
                      <div className="text-[9px] sm:text-[10px] uppercase tracking-wider text-slate-400">
                        {s.label}
                      </div>
                      <div className="text-xs sm:text-sm font-extrabold font-mono text-white tabular-nums mt-0.5">
                        {s.val}
                      </div>
                    </div>
                  ))}
                </div>

                {/* On-Deck Next Player Preview */}
                {room.upcomingQueue[0] && (
                  <div className="mt-4 pt-3 border-t border-white/8 flex items-center justify-between gap-3 text-xs">
                    <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
                      On Deck Next:
                    </span>
                    <div className="flex items-center gap-2 min-w-0">
                      {wishlistIds.includes(room.upcomingQueue[0].id) && (
                        <Star className="h-3.5 w-3.5 fill-amber-300 text-amber-300 shrink-0" />
                      )}
                      <span className="font-bold text-slate-200 truncate">
                        {room.upcomingQueue[0].name}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        ({room.upcomingQueue[0].role})
                      </span>
                      <span className="font-mono text-amber-300 font-bold shrink-0">
                        {formatINR(room.upcomingQueue[0].basePrice, true)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-16 text-center text-slate-400">
                Preparing next auction lot...
              </div>
            )}
          </div>
          {/* Mobile Panel Switcher (Teams / Feed / Queue / Chat) */}
          <div className="lg:hidden grid grid-cols-4 gap-1 rounded-xl glass-panel p-1">
            {(
              [
                ["teams", "Teams"],
                ["feed", "Feed"],
                ["queue", "Queue"],
                ["chat", "Chat"],
              ] as const
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                onClick={() => {
                  setMobilePanel(tabKey);
                  if (tabKey !== "teams") setRightTab(tabKey);
                }}
                className={`rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
                  mobilePanel === tabKey
                    ? "bg-blue-600 text-white shadow"
                    : "text-slate-400"
                }`}
              >
                {label}
                {tabKey === "chat" && unreadChatCount > 0 && (
                  <span className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] text-white">
                    {unreadChatCount}
                  </span>
                )}
              </button>
            ))}
          </div>
        </main>

        {/* RIGHT SIDEBAR: Live Bid History + Upcoming Queue + War Room Chat */}
        <aside
          className={`lg:col-span-3 order-3 glass-panel rounded-2xl p-3.5 flex-col h-[460px] lg:h-[calc(100vh-110px)] ${
            mobilePanel !== "teams" ? "flex" : "hidden lg:flex"
          }`}
        >
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-950/70 p-1 mb-3 border border-white/8">
            <button
              onClick={() => setRightTab("feed")}
              className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
                rightTab === "feed"
                  ? "bg-blue-600 text-white shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Activity className="h-3.5 w-3.5" /> Feed
            </button>
            <button
              onClick={() => setRightTab("queue")}
              className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
                rightTab === "queue"
                  ? "bg-blue-600 text-white shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <ListOrdered className="h-3.5 w-3.5" /> Queue
            </button>
            <button
              onClick={() => {
                setRightTab("chat");
                setSeenChatCount(room.chatMessages?.length ?? 0);
              }}
              className={`relative flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
                rightTab === "chat"
                  ? "bg-amber-500 text-slate-950 shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" /> Chat
              {unreadChatCount > 0 && (
                <span className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-extrabold text-white">
                  {unreadChatCount}
                </span>
              )}
            </button>
          </div>

          {rightTab === "chat" ? (
            <WarRoomChat
              messages={room.chatMessages || []}
              onSendMessage={onSendChat}
              onSendReaction={onSendReaction}
            />
          ) : rightTab === "feed" ? (
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {room.bidHistory.map((log) => (
                <div
                  key={log.id}
                  className={`rounded-xl px-3 py-2 text-xs border ${
                    log.type === "sold"
                      ? "bg-amber-500/15 border-amber-400/40 text-amber-100"
                      : log.type === "unsold"
                        ? "bg-slate-800/70 border-slate-600/40 text-slate-300"
                        : log.type === "bid"
                          ? "bg-emerald-500/10 border-emerald-400/25 text-slate-100"
                          : "bg-white/5 border-white/10 text-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold">
                      {log.teamId && <TeamBadge teamId={log.teamId} size={18} />}
                      <span>{log.message}</span>
                    </div>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                    <span>
                      {log.type === "bid"
                        ? log.isAI
                          ? "AI Director"
                          : log.managerName
                        : log.type.toUpperCase()}
                    </span>
                    <span className="font-mono">
                      {new Date(log.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {room.upcomingQueue.map((up, i) => {
                const isTarget = wishlistIds.includes(up.id);
                return (
                  <div
                    key={up.id}
                    className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 ${
                      isTarget
                        ? "bg-amber-400/12 border-amber-400/45"
                        : "bg-slate-950/60 border-white/8"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] text-slate-500">
                          #{room.currentPlayerIndex + 2 + i}
                        </span>
                        {isTarget && (
                          <Star className="h-3 w-3 fill-amber-300 text-amber-300 shrink-0" />
                        )}
                        <span className="text-xs font-bold text-white truncate">
                          {up.name}
                        </span>
                        <span className="text-xs">{getCountryFlag(up.nationality)}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {up.role} • {up.auctionSet} • Form {up.recentFormRating}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono text-xs font-bold text-amber-300">
                      {formatINR(up.basePrice, true)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {/* Inspect Any Team / My Squad Drawer */}
      <SquadDrawer
        team={inspectTeamId ? room.teams[inspectTeamId] : null}
        settings={room.settings}
        onClose={() => setInspectTeamId(null)}
      />

      {/* Live Remaining Pool Browser Modal */}
      <PoolBrowserModal
        open={showPoolModal}
        room={room}
        wishlistIds={wishlistIds}
        onToggleWishlist={toggleWishlist}
        onClose={() => setShowPoolModal(false)}
      />
    </div>
  );
}
