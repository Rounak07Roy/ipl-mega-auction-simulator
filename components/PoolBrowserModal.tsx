"use client";

import React, { useMemo, useState } from "react";
import { Search, Star, X } from "lucide-react";
import playersData from "@/data/players.json";
import { AuctionSet, Player, PlayerRole, RoomState } from "@/lib/types";
import { formatINR, getCountryFlag } from "@/lib/auction-utils";
import { getPlayerNameSuggestions } from "@/lib/player-autocomplete";
import { TeamBadge } from "./TeamBadge";

interface PoolBrowserModalProps {
  open: boolean;
  room: RoomState;
  wishlistIds: string[];
  onToggleWishlist: (playerId: string) => void;
  onClose: () => void;
}

const ALL_PLAYERS = playersData as Player[];

export function PoolBrowserModal({
  open,
  room,
  wishlistIds,
  onToggleWishlist,
  onClose,
}: PoolBrowserModalProps) {
  const [query, setQuery] = useState("");
  const [queryFocused, setQueryFocused] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [roleFilter, setRoleFilter] = useState<PlayerRole | "ALL">("ALL");
  const [setFilter, setSetFilter] = useState<AuctionSet | "ALL">("ALL");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "UPCOMING" | "TARGETS" | "SOLD" | "UNSOLD"
  >("UPCOMING");

  const wishlistSet = useMemo(() => new Set(wishlistIds), [wishlistIds]);

  const querySuggestions = useMemo(
    () => getPlayerNameSuggestions(query, ALL_PLAYERS, false, 6),
    [query]
  );

  const soldMap = useMemo(() => {
    const m = new Map<string, { teamId: keyof RoomState["teams"]; price: number }>();
    for (const t of Object.values(room.teams)) {
      for (const p of t.squad) {
        m.set(p.id, { teamId: t.teamId, price: p.soldPrice });
      }
    }
    return m;
  }, [room.teams]);

  const unsoldSet = useMemo(
    () => new Set(room.unsoldPlayers.map((p) => p.id)),
    [room.unsoldPlayers]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_PLAYERS.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q) && !p.nationality.toLowerCase().includes(q)) {
        return false;
      }
      if (roleFilter !== "ALL" && p.role !== roleFilter) return false;
      if (setFilter !== "ALL" && p.auctionSet !== setFilter) return false;

      const isSold = soldMap.has(p.id);
      const isUnsold = unsoldSet.has(p.id);
      const isCurrent = room.currentPlayer?.id === p.id;
      const isUpcoming = !isSold && !isUnsold && !isCurrent;

      if (statusFilter === "UPCOMING" && !isUpcoming && !isCurrent) return false;
      if (statusFilter === "TARGETS" && !wishlistSet.has(p.id)) return false;
      if (statusFilter === "SOLD" && !isSold) return false;
      if (statusFilter === "UNSOLD" && !isUnsold) return false;
      return true;
    });
  }, [
    query,
    roleFilter,
    setFilter,
    statusFilter,
    soldMap,
    unsoldSet,
    wishlistSet,
    room.currentPlayer?.id,
  ]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6">
      <div className="glass-panel w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl overflow-hidden border border-white/15">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-slate-950/70">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-white">
              Live Auction Pool Browser ({filtered.length} shown)
            </h3>
            <p className="text-[11px] text-slate-400">
              Check remaining Marquee stars, WKs, Pacers &amp; Spinners before bidding big
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Filters */}
        <div className="p-3.5 border-b border-white/10 bg-slate-950/50 grid sm:grid-cols-4 gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onFocus={() => setQueryFocused(true)}
              onBlur={() => setTimeout(() => setQueryFocused(false), 160)}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightIdx(0);
                setQueryFocused(true);
              }}
              onKeyDown={(e) => {
                if (!queryFocused || querySuggestions.length === 0) return;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHighlightIdx((i) => (i + 1) % querySuggestions.length);
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlightIdx(
                    (i) => (i - 1 + querySuggestions.length) % querySuggestions.length
                  );
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  const chosen =
                    querySuggestions[highlightIdx] || querySuggestions[0];
                  if (chosen && chosen.kind === "pool") {
                    setQuery(chosen.player.name);
                    setQueryFocused(false);
                  }
                } else if (e.key === "Escape") {
                  setQueryFocused(false);
                }
              }}
              autoComplete="off"
              placeholder="Type player letters to auto-complete..."
              className="w-full rounded-xl bg-slate-900 border border-white/15 pl-8 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
            {queryFocused && querySuggestions.length > 0 && (
              <div className="absolute left-0 right-0 sm:w-72 top-full mt-1 z-50 rounded-xl bg-slate-950 border border-sky-400/45 shadow-2xl overflow-hidden max-h-56 overflow-y-auto">
                {querySuggestions.map((sug, idx) => {
                  if (sug.kind !== "pool") return null;
                  const active = idx === highlightIdx;
                  return (
                    <button
                      key={sug.player.id}
                      type="button"
                      onMouseDown={(ev) => {
                        ev.preventDefault();
                        setQuery(sug.player.name);
                        setQueryFocused(false);
                      }}
                      className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                        active
                          ? "bg-sky-500/20 text-white"
                          : "hover:bg-white/8 text-slate-200"
                      }`}
                    >
                      <span className="font-bold truncate">
                        {sug.player.name} {getCountryFlag(sug.player.nationality)}
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {sug.player.role}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs font-bold text-white"
          >
            <option value="UPCOMING">Remaining / Upcoming</option>
            <option value="TARGETS">⭐ My Targets ({wishlistIds.length})</option>
            <option value="ALL">All 231 Players</option>
            <option value="SOLD">Sold ({room.soldCount})</option>
            <option value="UNSOLD">Unsold ({room.unsoldCount})</option>
          </select>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as PlayerRole | "ALL")}
            className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs font-bold text-white"
          >
            <option value="ALL">All Roles</option>
            <option value="Batter">Batters</option>
            <option value="Wicketkeeper">Wicketkeepers</option>
            <option value="All-Rounder">All-Rounders</option>
            <option value="Fast Bowler">Fast Bowlers</option>
            <option value="Spinner">Spinners</option>
          </select>

          <select
            value={setFilter}
            onChange={(e) => setSetFilter(e.target.value as AuctionSet | "ALL")}
            className="rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-xs font-bold text-white"
          >
            <option value="ALL">All Pots</option>
            <option value="Marquee">Marquee</option>
            <option value="Batters">Batters Pot</option>
            <option value="All-Rounders">All-Rounders Pot</option>
            <option value="Wicketkeepers">Wicketkeepers Pot</option>
            <option value="Fast Bowlers">Fast Bowlers Pot</option>
            <option value="Spinners">Spinners Pot</option>
            <option value="Uncapped Gems">Uncapped Gems</option>
          </select>
        </div>

        {/* Player List */}
        <div className="flex-1 overflow-y-auto p-3.5 grid sm:grid-cols-2 gap-2">
          {filtered.slice(0, 120).map((p) => {
            const sold = soldMap.get(p.id);
            const isUnsold = unsoldSet.has(p.id);
            const isCurrent = room.currentPlayer?.id === p.id;
            const isStarred = wishlistSet.has(p.id);

            return (
              <div
                key={p.id}
                className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                  isCurrent
                    ? "bg-amber-500/15 border-amber-400/50"
                    : isStarred && !sold
                      ? "bg-amber-400/10 border-amber-400/40"
                      : sold
                        ? "bg-emerald-500/8 border-emerald-400/20"
                        : "bg-slate-950/65 border-white/8"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    onClick={() => onToggleWishlist(p.id)}
                    className={`shrink-0 rounded-lg p-1.5 border transition cursor-pointer ${
                      isStarred
                        ? "bg-amber-400/20 border-amber-400/60 text-amber-300"
                        : "bg-white/5 border-white/10 text-slate-500 hover:text-amber-300 hover:border-amber-400/35"
                    }`}
                    title={
                      isStarred
                        ? "Remove from Target Wishlist"
                        : "Star as Target (alerts when on the block)"
                    }
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${isStarred ? "fill-amber-300" : ""}`}
                    />
                  </button>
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
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {p.role} • {p.auctionSet} • Form {p.recentFormRating} / Leg {p.iplLegacyRating}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  {sold ? (
                    <div className="flex items-center gap-1.5">
                      <TeamBadge teamId={sold.teamId} size={20} />
                      <span className="font-mono text-xs font-bold text-emerald-300">
                        {formatINR(sold.price, true)}
                      </span>
                    </div>
                  ) : isCurrent ? (
                    <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-950">
                      ON BLOCK
                    </span>
                  ) : isUnsold ? (
                    <span className="text-[10px] font-bold text-slate-500">UNSOLD</span>
                  ) : (
                    <span className="font-mono text-xs font-bold text-amber-300">
                      {formatINR(p.basePrice, true)}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
