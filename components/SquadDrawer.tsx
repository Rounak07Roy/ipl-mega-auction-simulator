"use client";

import React from "react";
import { Globe2, Shield, X, Users, Wallet } from "lucide-react";
import { PlayerRole, RoomSettings, RoomTeamState } from "@/lib/types";
import { IPL_TEAMS } from "@/lib/teams";
import { formatINR, getCountryFlag } from "@/lib/auction-utils";
import { TeamBadge } from "./TeamBadge";

interface SquadDrawerProps {
  team: RoomTeamState | null;
  settings: RoomSettings;
  onClose: () => void;
}

const ROLE_ORDER: PlayerRole[] = [
  "Wicketkeeper",
  "Batter",
  "All-Rounder",
  "Fast Bowler",
  "Spinner",
];

const ROLE_COLORS: Record<PlayerRole, string> = {
  Wicketkeeper: "text-amber-300 bg-amber-500/15 border-amber-400/30",
  Batter: "text-sky-300 bg-sky-500/15 border-sky-400/30",
  "All-Rounder": "text-emerald-300 bg-emerald-500/15 border-emerald-400/30",
  "Fast Bowler": "text-rose-300 bg-rose-500/15 border-rose-400/30",
  Spinner: "text-violet-300 bg-violet-500/15 border-violet-400/30",
};

export function SquadDrawer({ team, settings, onClose }: SquadDrawerProps) {
  if (!team) return null;

  const info = IPL_TEAMS[team.teamId];
  const spent = team.initialPurse - team.purseRemaining;

  const roleCounts = ROLE_ORDER.reduce(
    (acc, role) => {
      acc[role] = team.squad.filter((p) => p.role === role);
      return acc;
    },
    {} as Record<PlayerRole, typeof team.squad>
  );

  // Quick squad needs guidance
  const needs: string[] = [];
  if (roleCounts.Wicketkeeper.length === 0) needs.push("Need Wicketkeeper");
  if (roleCounts.Batter.length < 3) needs.push("Need Specialist Batters");
  if (roleCounts["All-Rounder"].length < 2) needs.push("Need All-Rounders");
  if (roleCounts["Fast Bowler"].length < 3) needs.push("Need Pace Bowlers");
  if (roleCounts.Spinner.length < 1) needs.push("Need Frontline Spinner");

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm">
      <div className="relative flex h-full w-full max-w-lg flex-col bg-[#080d1e] border-l border-white/15 shadow-2xl">
        {/* Header */}
        <div
          className="flex items-center justify-between p-5 border-b border-white/10"
          style={{
            background: `linear-gradient(135deg, ${info.primaryColor}30 0%, rgba(8,13,30,0.95) 70%)`,
          }}
        >
          <div className="flex items-center gap-3.5">
            <TeamBadge teamId={team.teamId} size={48} />
            <div>
              <h2 className="text-xl font-extrabold text-white tracking-tight">
                {info.name}
              </h2>
              <p className="text-xs text-slate-300 flex items-center gap-2 mt-0.5">
                <span className="inline-flex items-center gap-1 rounded bg-white/10 px-2 py-0.5 font-medium">
                  {team.controllerType === "human" ? "Human" : "AI Manager"}: {team.managerName}
                </span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white transition"
            aria-label="Close squad drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-3 gap-2.5 p-4 border-b border-white/10 bg-slate-950/60">
          <div className="rounded-xl bg-white/5 border border-white/10 p-3">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-400">
              <Wallet className="h-3.5 w-3.5 text-amber-400" /> Purse Left
            </div>
            <div className="text-lg font-extrabold font-mono text-amber-300 tabular-nums mt-0.5">
              {formatINR(team.purseRemaining, true)}
            </div>
            <div className="text-[10px] text-slate-500">
              Spent {formatINR(spent, true)}
            </div>
          </div>

          <div className="rounded-xl bg-white/5 border border-white/10 p-3">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-400">
              <Users className="h-3.5 w-3.5 text-sky-400" /> Squad Size
            </div>
            <div className="text-lg font-extrabold font-mono text-white tabular-nums mt-0.5">
              {team.squad.length}
              <span className="text-xs font-normal text-slate-400">
                /{settings.maxSquadSize}
              </span>
            </div>
            <div className="text-[10px] text-slate-500">
              Min {settings.minSquadSize} required
            </div>
          </div>

          <div className="rounded-xl bg-white/5 border border-white/10 p-3">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-400">
              <Globe2 className="h-3.5 w-3.5 text-emerald-400" /> Overseas
            </div>
            <div className="text-lg font-extrabold font-mono text-emerald-300 tabular-nums mt-0.5">
              {team.overseasCount}
              <span className="text-xs font-normal text-slate-400">
                /{settings.maxOverseas}
              </span>
            </div>
            <div className="text-[10px] text-slate-500">
              {settings.maxOverseas - team.overseasCount} slots left
            </div>
          </div>
        </div>

        {/* Squad Needs */}
        {needs.length > 0 && (
          <div className="px-4 py-2.5 bg-amber-500/8 border-b border-amber-400/15 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-300 mr-1">
              Priority Needs:
            </span>
            {needs.map((n) => (
              <span
                key={n}
                className="rounded-full bg-amber-500/15 border border-amber-400/30 px-2.5 py-0.5 text-[11px] text-amber-200"
              >
                {n}
              </span>
            ))}
          </div>
        )}

        {/* Roster by Role */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {team.squad.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-slate-400">
              <Shield className="h-12 w-12 text-slate-600 mb-3" />
              <p className="text-sm font-medium text-slate-300">No players drafted yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Win bids in the live auction to build your championship squad.
              </p>
            </div>
          ) : (
            ROLE_ORDER.map((role) => {
              const list = roleCounts[role];
              if (list.length === 0) return null;
              return (
                <div key={role}>
                  <div className="flex items-center justify-between mb-2">
                    <span
                      className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider ${ROLE_COLORS[role]}`}
                    >
                      {role}s ({list.length})
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {list.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between rounded-xl bg-white/[0.03] border border-white/8 px-3.5 py-2.5 hover:bg-white/[0.06] transition"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-white">
                              {p.name}
                            </span>
                            <span className="text-xs" title={p.nationality}>
                              {getCountryFlag(p.nationality)}
                            </span>
                            {p.isOverseas && (
                              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                                OS
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Form {p.recentFormRating} • Legacy {p.iplLegacyRating} •{" "}
                            <span className="capitalize">{p.battingOrderHint}</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-bold font-mono text-amber-300 tabular-nums">
                            {formatINR(p.soldPrice, true)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Base {formatINR(p.basePrice, true)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
