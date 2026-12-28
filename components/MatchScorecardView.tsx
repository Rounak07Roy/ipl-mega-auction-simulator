"use client";

import React, { useEffect, useState } from "react";
import {
  Award,
  BarChart3,
  CheckCircle2,
  Coins,
  FastForward,
  Flame,
  MapPin,
  Play,
  Sparkles,
  Trophy,
  Zap,
} from "lucide-react";
import { InningsScorecard, MatchResult } from "@/lib/types";
import { IPL_TEAMS } from "@/lib/teams";
import { PITCH_CONDITIONS } from "@/lib/match-simulator";
import { TeamBadge } from "./TeamBadge";
import { MatchGraphs } from "./MatchGraphs";

interface MatchScorecardViewProps {
  match: MatchResult;
  animateCheckpoints?: boolean;
}

export function MatchScorecardView({
  match,
  animateCheckpoints = false,
}: MatchScorecardViewProps) {
  const totalSteps =
    match.firstInnings.checkpoints.length + match.secondInnings.checkpoints.length;

  const [revealedSteps, setRevealedSteps] = useState<number>(
    animateCheckpoints ? 1 : totalSteps
  );
  const [activeInningsTab, setActiveInningsTab] = useState<1 | 2>(1);

  useEffect(() => {
    setRevealedSteps(animateCheckpoints ? 1 : totalSteps);
    setActiveInningsTab(1);
  }, [match.id, animateCheckpoints, totalSteps]);

  useEffect(() => {
    if (!animateCheckpoints || revealedSteps >= totalSteps) return;
    const timer = setTimeout(() => {
      setRevealedSteps((s) => Math.min(totalSteps, s + 1));
    }, 1150);
    return () => clearTimeout(timer);
  }, [animateCheckpoints, revealedSteps, totalSteps]);

  const isFullyRevealed = revealedSteps >= totalSteps;
  const firstCount = match.firstInnings.checkpoints.length;
  const shownFirst = match.firstInnings.checkpoints.slice(
    0,
    Math.min(firstCount, revealedSteps)
  );
  const shownSecond = match.secondInnings.checkpoints.slice(
    0,
    Math.max(0, revealedSteps - firstCount)
  );

  const condInfo = PITCH_CONDITIONS[match.condition];
  const activeInnings: InningsScorecard =
    activeInningsTab === 1 ? match.firstInnings : match.secondInnings;

  return (
    <div className="space-y-5">
      {/* Match Header Banner */}
      <div className="glass-panel-gold rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 mb-4">
          <div className="flex items-center gap-2">
            {match.label && (
              <span className="rounded-full bg-amber-400/20 border border-amber-400/40 px-2.5 py-0.5 font-extrabold uppercase tracking-wider text-amber-300">
                {match.label}
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-slate-300">
              <MapPin className="h-3.5 w-3.5 text-sky-400" /> {match.venue}
            </span>
          </div>
          <span className="rounded-full bg-white/10 border border-white/15 px-3 py-0.5 font-semibold text-sky-200">
            {condInfo.label}
          </span>
        </div>

        {/* Scoreboard Face-off */}
        <div className="grid sm:grid-cols-3 gap-4 items-center">
          {/* First Innings Team */}
          <div className="flex items-center gap-3">
            <TeamBadge teamId={match.firstInnings.battingTeam} size={52} />
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                1st Innings
              </div>
              <div className="text-lg font-extrabold text-white">
                {IPL_TEAMS[match.firstInnings.battingTeam].shortName}
              </div>
              <div className="text-2xl font-extrabold font-mono text-amber-300 tabular-nums">
                {shownFirst.length > 0
                  ? `${shownFirst[shownFirst.length - 1].runs}/${shownFirst[shownFirst.length - 1].wickets}`
                  : "—"}
                <span className="text-xs font-normal text-slate-400 ml-1.5">
                  ({isFullyRevealed || shownFirst.length === firstCount
                    ? `${match.firstInnings.oversDisplay} ov`
                    : `${shownFirst[shownFirst.length - 1]?.over ?? 0}.0 ov`})
                </span>
              </div>
            </div>
          </div>

          {/* Center Result / Live Chase Status */}
          <div className="text-center rounded-xl bg-slate-950/70 border border-white/10 px-4 py-3">
            {isFullyRevealed ? (
              <>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-emerald-400 mb-1">
                  <Trophy className="h-3.5 w-3.5" /> Final Result
                </div>
                <div className="text-sm sm:text-base font-extrabold text-white">
                  {match.marginText}
                </div>
              </>
            ) : (
              <>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-amber-300 animate-pulse mb-1">
                  <Play className="h-3 w-3" /> Live Simulation
                </div>
                <div className="text-xs text-slate-300 mb-2">
                  Revealing 5-over checkpoints ({revealedSteps}/{totalSteps})
                </div>
                <button
                  onClick={() => setRevealedSteps(totalSteps)}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/12 hover:bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white transition cursor-pointer"
                >
                  <FastForward className="h-3 w-3" /> Skip to Full Scorecard
                </button>
              </>
            )}
          </div>

          {/* Second Innings Team */}
          <div className="flex items-center sm:justify-end gap-3">
            <div className="sm:text-right">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                2nd Innings Chase
              </div>
              <div className="text-lg font-extrabold text-white">
                {IPL_TEAMS[match.secondInnings.battingTeam].shortName}
              </div>
              <div className="text-2xl font-extrabold font-mono text-sky-300 tabular-nums">
                {shownSecond.length > 0
                  ? `${shownSecond[shownSecond.length - 1].runs}/${shownSecond[shownSecond.length - 1].wickets}`
                  : "Yet to bat"}
                {shownSecond.length > 0 && (
                  <span className="text-xs font-normal text-slate-400 ml-1.5">
                    ({isFullyRevealed
                      ? `${match.secondInnings.oversDisplay} ov`
                      : `${shownSecond[shownSecond.length - 1]?.over ?? 0}.0 ov`})
                  </span>
                )}
              </div>
            </div>
            <TeamBadge teamId={match.secondInnings.battingTeam} size={52} />
          </div>
        </div>

        {/* Toss & Venue Impact */}
        <div className="mt-4 rounded-xl bg-white/5 border border-white/10 px-4 py-2.5 text-xs text-slate-300 flex items-start gap-2.5">
          <Coins className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            <strong className="text-amber-200">Toss &amp; Conditions Impact:</strong>{" "}
            {match.tossImpactSummary}
          </span>
        </div>

        {/* Official IPL Impact Players Deployed */}
        {match.impactSubsUsed && match.impactSubsUsed.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {match.impactSubsUsed.map((imp) => (
              <div
                key={`${imp.teamId}-${imp.playerInId}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/12 border border-emerald-400/30 px-3 py-1.5 text-[11px] text-emerald-200"
              >
                <Zap className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span>
                  <strong>{imp.teamId} Impact Sub:</strong> {imp.playerInName} in for{" "}
                  {imp.playerOutName} ({imp.reason})
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 5-Over Checkpoint Progression Cards */}
      <div className="grid md:grid-cols-2 gap-4">
        {[
          {
            title: `${match.firstInnings.battingTeam} — 1st Innings Progression`,
            list: shownFirst,
            target: null as number | null,
          },
          {
            title: `${match.secondInnings.battingTeam} — Chase Progression (Target ${match.firstInnings.totalRuns + 1})`,
            list: shownSecond,
            target: match.firstInnings.totalRuns + 1,
          },
        ].map((block) => (
          <div key={block.title} className="glass-panel rounded-2xl p-4">
            <h4 className="text-xs font-extrabold uppercase tracking-widest text-slate-300 mb-3">
              {block.title}
            </h4>
            {block.list.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Waiting for 1st innings to conclude...
              </div>
            ) : (
              <div className="space-y-2.5">
                {block.list.map((cp) => (
                  <div
                    key={cp.over}
                    className="rounded-xl bg-slate-950/65 border border-white/10 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-blue-600/25 border border-blue-400/35 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-300">
                        After Over {cp.over}
                      </span>
                      <div className="flex items-center gap-3 font-mono">
                        <span className="text-base font-extrabold text-white tabular-nums">
                          {cp.runs}/{cp.wickets}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          RR {cp.runRate.toFixed(2)}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-300 mt-1.5">{cp.commentary}</p>
                    <p className="text-[11px] text-amber-300/90 mt-1 font-medium">
                      Key Moment: {cp.keyMoment}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Reveal Full Scorecard, POTM & Tactical Breakdown once checkpoints complete */}
      {isFullyRevealed && (
        <>
          {/* Player of the Match */}
          <div className="rounded-2xl bg-gradient-to-r from-amber-500/20 via-slate-900/90 to-slate-900/90 border border-amber-400/40 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-400/20 border border-amber-400/50 text-amber-300">
                <Award className="h-7 w-7" />
              </div>
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" /> Player of the Match
                </div>
                <div className="text-xl font-extrabold text-white flex items-center gap-2 mt-0.5">
                  <span>{match.playerOfTheMatch.name}</span>
                  <TeamBadge teamId={match.playerOfTheMatch.teamId} size={24} />
                </div>
                <div className="text-xs text-slate-300 mt-0.5">
                  {match.playerOfTheMatch.summary}
                </div>
              </div>
            </div>
            <div className="rounded-xl bg-slate-950/70 border border-amber-400/25 px-4 py-2 text-center">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Match Impact
              </div>
              <div className="text-xl font-extrabold font-mono text-amber-300 tabular-nums">
                {match.playerOfTheMatch.impactPoints} pts
              </div>
            </div>
          </div>

          {/* Over-by-Over Worm & Manhattan Run-Rate Graphs */}
          {match.firstInnings.overByOver?.length > 0 && (
            <MatchGraphs match={match} />
          )}

          {/* Final 2 Overs Ball-by-Ball Thriller Commentary Feed */}
          {match.finalTwoOversCommentary &&
            match.finalTwoOversCommentary.length > 0 && (
              <div className="glass-panel rounded-2xl p-5 border border-amber-400/25">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3 mb-3.5">
                  <h4 className="text-sm font-extrabold uppercase tracking-wider text-amber-300 flex items-center gap-2">
                    <Flame className="h-4 w-4 text-rose-400" /> Final 2 Overs — Ball-by-Ball Thriller
                  </h4>
                  <span className="rounded-full bg-rose-500/15 border border-rose-400/35 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-rose-300">
                    {match.secondInnings.battingTeam} Chase Climax
                  </span>
                </div>

                <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                  {match.finalTwoOversCommentary.map((ball, idx) => {
                    const pillStyle =
                      ball.outcome === "6"
                        ? "bg-amber-400 text-slate-950 border-amber-300"
                        : ball.outcome === "4"
                          ? "bg-sky-500 text-slate-950 border-sky-300"
                          : ball.outcome === "W"
                            ? "bg-rose-600 text-white border-rose-400"
                            : ball.outcome === "WD"
                              ? "bg-violet-500/30 text-violet-200 border-violet-400/50"
                              : "bg-slate-800 text-slate-200 border-white/15";

                    return (
                      <div
                        key={`${ball.ballLabel}-${idx}`}
                        className={`rounded-xl border px-3.5 py-2.5 flex items-start justify-between gap-3 ${
                          ball.outcome === "6"
                            ? "bg-amber-500/10 border-amber-400/35"
                            : ball.outcome === "W"
                              ? "bg-rose-500/10 border-rose-400/35"
                              : ball.outcome === "4"
                                ? "bg-sky-500/10 border-sky-400/30"
                                : "bg-slate-950/65 border-white/8"
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="font-mono text-xs font-extrabold text-slate-400 shrink-0 mt-0.5 w-9">
                            {ball.ballLabel}
                          </span>
                          <span
                            className={`inline-flex h-6 min-w-[26px] items-center justify-center rounded-md border px-1.5 font-mono text-xs font-extrabold shrink-0 ${pillStyle}`}
                          >
                            {ball.outcome}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs text-slate-100 leading-snug">
                              {ball.commentary}
                            </p>
                            {ball.equationText && (
                              <p className="text-[11px] font-bold text-amber-300/95 mt-0.5">
                                {ball.equationText}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="font-mono text-xs font-bold text-slate-300 shrink-0 tabular-nums">
                          {ball.scoreAfter}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          {/* Full Detailed Scorecard */}
          <div className="glass-panel rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5 mb-4">
              <h4 className="text-sm font-extrabold uppercase tracking-wider text-white flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" /> Full Match Scorecard
              </h4>
              <div className="flex gap-1.5 rounded-xl bg-slate-950/80 p-1 border border-white/10">
                <button
                  onClick={() => setActiveInningsTab(1)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    activeInningsTab === 1
                      ? "bg-blue-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {match.firstInnings.battingTeam} ({match.firstInnings.totalRuns}/{match.firstInnings.wickets})
                </button>
                <button
                  onClick={() => setActiveInningsTab(2)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    activeInningsTab === 2
                      ? "bg-blue-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {match.secondInnings.battingTeam} ({match.secondInnings.totalRuns}/{match.secondInnings.wickets})
                </button>
              </div>
            </div>

            {/* Batting Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3">Batter</th>
                    <th className="py-2 pr-3">Dismissal</th>
                    <th className="py-2 px-2 text-right">R</th>
                    <th className="py-2 px-2 text-right">B</th>
                    <th className="py-2 px-2 text-right">4s</th>
                    <th className="py-2 px-2 text-right">6s</th>
                    <th className="py-2 pl-2 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {activeInnings.batting.map((b, idx) => (
                    <tr key={b.playerId} className="hover:bg-white/[0.03]">
                      <td className="py-2 pr-3 font-semibold text-white whitespace-nowrap">
                        <span className="text-slate-500 font-mono mr-1.5">{idx + 1}.</span>
                        {b.name}
                        {b.isCaptain && (
                          <span className="ml-1 text-[10px] font-bold text-amber-300">(c)</span>
                        )}
                        {b.isWK && (
                          <span className="ml-1 text-[10px] font-bold text-sky-300">(wk)</span>
                        )}
                        {b.isImpactPlayer && (
                          <span className="ml-1.5 rounded bg-emerald-500/20 px-1 py-0.2 text-[9px] font-extrabold text-emerald-300">
                            IMP
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-slate-400">{b.dismissal}</td>
                      <td className="py-2 px-2 text-right font-mono font-bold text-white tabular-nums">
                        {b.dismissal === "did not bat" ? "—" : b.runs}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-300 tabular-nums">
                        {b.dismissal === "did not bat" ? "—" : b.balls}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-300 tabular-nums">
                        {b.dismissal === "did not bat" ? "—" : b.fours}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-300 tabular-nums">
                        {b.dismissal === "did not bat" ? "—" : b.sixes}
                      </td>
                      <td className="py-2 pl-2 text-right font-mono text-sky-300 tabular-nums">
                        {b.dismissal === "did not bat" ? "—" : b.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-2 flex items-center justify-between text-xs text-slate-400 border-t border-white/10 pt-2">
                <span>Extras: {activeInnings.extras}</span>
                <span className="font-mono font-bold text-white">
                  Total: {activeInnings.totalRuns}/{activeInnings.wickets} ({activeInnings.oversDisplay} ov • RR {activeInnings.runRate})
                </span>
              </div>
            </div>

            {/* Bowling Table */}
            <div className="mt-6 overflow-x-auto">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-300 mb-2">
                {IPL_TEAMS[activeInnings.bowlingTeam].name} Bowling
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3">Bowler</th>
                    <th className="py-2 px-2 text-right">O</th>
                    <th className="py-2 px-2 text-right">M</th>
                    <th className="py-2 px-2 text-right">R</th>
                    <th className="py-2 px-2 text-right">W</th>
                    <th className="py-2 pl-2 text-right">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {activeInnings.bowling.map((bw) => (
                    <tr key={bw.playerId} className="hover:bg-white/[0.03]">
                      <td className="py-2 pr-3 font-semibold text-white">
                        {bw.name}
                        {bw.isImpactPlayer && (
                          <span className="ml-1.5 rounded bg-emerald-500/20 px-1 py-0.2 text-[9px] font-extrabold text-emerald-300">
                            IMP
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-300 tabular-nums">
                        {bw.overs}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-400 tabular-nums">
                        {bw.maidens}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-300 tabular-nums">
                        {bw.runsConceded}
                      </td>
                      <td className="py-2 px-2 text-right font-mono font-bold text-emerald-400 tabular-nums">
                        {bw.wickets}
                      </td>
                      <td className="py-2 pl-2 text-right font-mono text-amber-300 tabular-nums">
                        {bw.economy.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Detailed Tactical Breakdown */}
          <div className="glass-panel rounded-2xl p-5">
            <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-4">
              <h4 className="text-sm font-extrabold uppercase tracking-wider text-white flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-sky-400" /> Tactical Matchup Breakdown
              </h4>
              <div className="flex items-center gap-3 text-xs font-bold">
                <span className="text-sky-300">{match.teamA}</span>
                <span className="text-slate-500">vs</span>
                <span className="text-amber-300">{match.teamB}</span>
              </div>
            </div>

            <div className="space-y-4">
              {match.tacticalBreakdown.map((t) => (
                <div key={t.category} className="rounded-xl bg-slate-950/60 border border-white/8 p-3.5">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-bold text-white">{t.category}</span>
                    <span className="rounded-full bg-white/8 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                      Edge: {t.advantage}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 items-center mb-1.5">
                    <div>
                      <div className="flex justify-between text-[11px] font-mono mb-1">
                        <span className="text-sky-300 font-bold">{match.teamA}</span>
                        <span className="text-white">{t.teamAScore}/100</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400"
                          style={{ width: `${t.teamAScore}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] font-mono mb-1">
                        <span className="text-amber-300 font-bold">{match.teamB}</span>
                        <span className="text-white">{t.teamBScore}/100</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber-500 to-yellow-300"
                          style={{ width: `${t.teamBScore}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400">{t.insight}</p>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
