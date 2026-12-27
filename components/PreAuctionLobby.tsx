"use client";

import React, { useState } from "react";
import {
  Bot,
  Check,
  Clock,
  Copy,
  Crown,
  Play,
  Share2,
  Shield,
  Users,
  Wallet,
} from "lucide-react";
import { RoomState, TeamId } from "@/lib/types";
import { IPL_TEAMS_LIST } from "@/lib/teams";
import { formatINR } from "@/lib/auction-utils";
import { TeamBadge } from "./TeamBadge";
import { WarRoomChat } from "./WarRoomChat";

interface PreAuctionLobbyProps {
  room: RoomState;
  mySocketId: string;
  myTeamId: TeamId | null;
  playerName: string;
  onClaimTeam: (teamId: TeamId) => void;
  onStartAuction: () => void;
  onSendChat: (text: string) => void;
  onSendReaction: (emoji: string) => void;
}

export function PreAuctionLobby({
  room,
  mySocketId,
  myTeamId,
  playerName,
  onClaimTeam,
  onStartAuction,
  onSendChat,
  onSendReaction,
}: PreAuctionLobbyProps) {
  const [copied, setCopied] = useState(false);
  const isHost = room.hostSocketId === mySocketId;

  const humanCount = Object.values(room.teams).filter(
    (t) => t.controllerType === "human"
  ).length;
  const aiAutoFillCount = 10 - humanCount;

  const handleCopyInvite = async () => {
    const url = `${window.location.origin}/room/${room.code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-6">
      {/* Invite & Room Header Banner */}
      <div className="glass-panel-gold rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 border border-amber-400/40 px-3 py-0.5 text-xs font-bold uppercase tracking-wider text-amber-300">
              Pre-Auction War Room Lobby
            </span>
            <span className="font-mono text-xs font-bold rounded-full bg-white/10 px-3 py-0.5 text-white">
              CODE: {room.code}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            {room.settings.roomName}
          </h1>
          <div className="mt-2.5 flex flex-wrap gap-3 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-amber-400" />
              Purse: <strong>{formatINR(room.settings.purseLakhs, true)}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-sky-400" />
              Timer: <strong>{room.settings.bidTimerSeconds}s</strong>
              {room.settings.snipeProtection ? " (Snipe Protected ≥4s)" : ""}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-emerald-400" />
              Squad: <strong>{room.settings.minSquadSize}–{room.settings.maxSquadSize}</strong> (Max{" "}
              {room.settings.maxOverseas} OS)
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <button
            onClick={handleCopyInvite}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/18 border border-white/20 px-4 py-3 text-sm font-bold text-white transition cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-300">Invite Link Copied!</span>
              </>
            ) : (
              <>
                <Share2 className="h-4 w-4 text-sky-400" />
                <span>Copy Group Invite Link</span>
                <Copy className="h-3.5 w-3.5 text-slate-400" />
              </>
            )}
          </button>

          {isHost ? (
            <button
              onClick={onStartAuction}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold px-6 py-3 text-sm shadow-lg shadow-amber-500/25 transition cursor-pointer"
            >
              <Play className="h-4 w-4 fill-slate-950" />
              Start Mega Auction
            </button>
          ) : (
            <div className="rounded-xl bg-slate-900/80 border border-white/10 px-4 py-3 text-xs text-slate-300 text-center">
              Waiting for host <strong className="text-amber-300">{room.hostName}</strong> to start...
            </div>
          )}
        </div>
      </div>

      {/* Auto-fill AI Notice + Lobby Readiness Bar */}
      <div className="rounded-xl bg-sky-500/10 border border-sky-400/25 p-4 space-y-2.5 text-xs sm:text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sky-200">
            <Bot className="h-5 w-5 text-sky-400 shrink-0" />
            <span>
              <strong>{humanCount}</strong> Human Franchise{humanCount === 1 ? "" : "s"} claimed •{" "}
              <strong>{aiAutoFillCount}</strong> unclaimed franchise{aiAutoFillCount === 1 ? "" : "s"} will
              automatically be piloted by <strong>Smart AI Directors</strong> on launch.
            </span>
          </div>
          <span className="text-xs text-slate-400">
            Signed in as <strong className="text-white">{playerName}</strong>
          </span>
        </div>
        <div className="h-2 w-full rounded-full bg-slate-900 overflow-hidden flex border border-white/10">
          <div
            className="h-full bg-gradient-to-r from-emerald-500 to-teal-300 transition-all duration-300"
            style={{ width: `${(humanCount / 10) * 100}%` }}
          />
          <div
            className="h-full bg-sky-500/40 transition-all duration-300"
            style={{ width: `${(aiAutoFillCount / 10) * 100}%` }}
          />
        </div>
      </div>

      {/* 10 Official Franchises Selection Grid */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {IPL_TEAMS_LIST.map((info) => {
          const teamState = room.teams[info.id];
          const isMine = myTeamId === info.id;
          const isClaimedByOther =
            teamState.controllerType === "human" && !isMine;
          const isHostTeam = teamState.socketId === room.hostSocketId;

          return (
            <div
              key={info.id}
              className={`relative rounded-2xl p-4 border transition flex flex-col justify-between ${
                isMine
                  ? "glass-panel-gold ring-2 ring-amber-400/60"
                  : isClaimedByOther
                    ? "glass-panel border-emerald-400/35"
                    : "glass-panel hover:border-sky-400/45"
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <TeamBadge teamId={info.id} size={52} />
                  {teamState.controllerType === "human" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                      {isHostTeam && <Crown className="h-3 w-3 text-amber-300" />}
                      Human
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 border border-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-400">
                      <Bot className="h-3 w-3 text-sky-400" /> AI Auto-Fill
                    </span>
                  )}
                </div>

                <h3 className="text-base font-extrabold text-white leading-tight">
                  {info.name}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">{info.tagline}</p>

                <div className="mt-3 pt-3 border-t border-white/10 text-xs flex items-center justify-between">
                  <span className="text-slate-400">Manager:</span>
                  <span
                    className={`font-semibold truncate max-w-[120px] ${
                      teamState.controllerType === "human"
                        ? "text-white"
                        : "text-slate-500 italic"
                    }`}
                  >
                    {teamState.controllerType === "human"
                      ? teamState.managerName
                      : "AI Ready"}
                  </span>
                </div>
              </div>

              <div className="mt-4">
                {isMine ? (
                  <div className="w-full rounded-xl bg-amber-400/20 border border-amber-400/50 py-2 text-center text-xs font-extrabold text-amber-200">
                    Your Franchise
                  </div>
                ) : isClaimedByOther ? (
                  <div className="w-full rounded-xl bg-white/5 border border-white/10 py-2 text-center text-xs font-semibold text-slate-400">
                    Claimed
                  </div>
                ) : (
                  <button
                    onClick={() => onClaimTeam(info.id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600/85 hover:bg-blue-500 text-white py-2 text-xs font-bold transition cursor-pointer"
                  >
                    <Shield className="h-3.5 w-3.5" />
                    Claim {info.shortName}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Lobby War Room Chat */}
      <div className="glass-panel rounded-2xl p-4">
        <h3 className="text-xs font-extrabold uppercase tracking-widest text-slate-300 mb-3">
          Pre-Auction War Room Chat
        </h3>
        <WarRoomChat
          messages={room.chatMessages || []}
          onSendMessage={onSendChat}
          onSendReaction={onSendReaction}
          compact
        />
      </div>
    </div>
  );
}
