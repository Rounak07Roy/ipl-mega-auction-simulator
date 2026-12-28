import {
  BallCommentaryEntry,
  BattingEntry,
  BoughtPlayer,
  BowlingEntry,
  CheckpointSnapshot,
  ImpactSubUsed,
  InningsScorecard,
  MatchResult,
  OverSummary,
  PitchCondition,
  PlayingXIConfig,
  TacticalMetric,
  TeamId,
} from "./types";
import { IPL_TEAMS } from "./teams";
import { selectOptimalImpactSubs, selectOptimalPlayingXI } from "./ai-bidder";

export const PITCH_CONDITIONS: Record<
  PitchCondition,
  {
    label: string;
    shortLabel: string;
    description: string;
    runMultiplier: number;
    paceWicketMod: number;
    spinWicketMod: number;
    chaseDewBoost: number;
  }
> = {
  flat: {
    label: "Flat Batting Track",
    shortLabel: "Flat Track",
    description:
      "True bounce and lightning outfield — batters dominate for 200+ totals.",
    runMultiplier: 1.12,
    paceWicketMod: 0.9,
    spinWicketMod: 0.92,
    chaseDewBoost: 1.03,
  },
  spin: {
    label: "Spin-Friendly Surface",
    shortLabel: "Spin Track",
    description:
      "Dry, gripping surface where wrist-spinners and finger-spinners control the middle overs.",
    runMultiplier: 0.91,
    paceWicketMod: 0.96,
    spinWicketMod: 1.24,
    chaseDewBoost: 0.98,
  },
  seam: {
    label: "Windy / Seam-Friendly",
    shortLabel: "Seam Track",
    description:
      "Lively grass cover and breeze offer early swing and seam movement under lights.",
    runMultiplier: 0.94,
    paceWicketMod: 1.22,
    spinWicketMod: 0.95,
    chaseDewBoost: 1.01,
  },
  dew: {
    label: "Evening Dew Factor",
    shortLabel: "Evening Dew",
    description:
      "Heavy second-innings dew makes gripping the ball tough, heavily favoring the chasing side.",
    runMultiplier: 1.05,
    paceWicketMod: 0.98,
    spinWicketMod: 0.88,
    chaseDewBoost: 1.11,
  },
};

interface ResolvedXI {
  players: BoughtPlayer[];
  captainId: string;
  wkId: string;
  impactSubs: BoughtPlayer[];
  impactPlayerInId?: string;
}

function resolveXI(
  teamId: TeamId,
  squad: BoughtPlayer[],
  xi?: PlayingXIConfig
): ResolvedXI {
  const effectiveXI =
    xi && xi.playerIds.length === 11
      ? xi
      : selectOptimalPlayingXI(teamId, squad);

  const map = new Map(squad.map((p) => [p.id, p]));
  const players: BoughtPlayer[] = [];
  for (const id of effectiveXI.playerIds) {
    const p = map.get(id);
    if (p) players.push(p);
  }
  for (const p of squad) {
    if (players.length >= 11) break;
    if (!players.some((x) => x.id === p.id)) players.push(p);
  }

  const impactIds =
    effectiveXI.impactSubIds && effectiveXI.impactSubIds.length > 0
      ? effectiveXI.impactSubIds
      : selectOptimalImpactSubs(
          squad,
          players.map((p) => p.id)
        );
  const impactSubs = impactIds
    .map((id) => map.get(id))
    .filter(
      (p): p is BoughtPlayer =>
        Boolean(p) && !players.some((x) => x.id === p!.id)
    );

  const captainId =
    effectiveXI.captainId && players.some((p) => p.id === effectiveXI.captainId)
      ? effectiveXI.captainId
      : players[0]?.id ?? "";
  const wkId =
    effectiveXI.wicketkeeperId &&
    players.some((p) => p.id === effectiveXI.wicketkeeperId)
      ? effectiveXI.wicketkeeperId
      : players.find((p) => p.role === "Wicketkeeper")?.id ??
        players[0]?.id ??
        "";

  return { players, captainId, wkId, impactSubs };
}

/**
 * Applies the official IPL Impact Player Rule:
 * - Respects max 4 overseas players (if XI already has 4 OS, only Indian Impact Sub allowed).
 * - Mode "batting": swaps best batting sub in for lowest-batting specialist bowler.
 * - Mode "bowling": swaps best condition-matched bowling sub in for pure specialist batter.
 */
function applyImpactPlayer(
  teamId: TeamId,
  base: ResolvedXI,
  mode: "batting" | "bowling",
  condition: PitchCondition
): { resolved: ResolvedXI; used: ImpactSubUsed | null } {
  if (base.impactSubs.length === 0) return { resolved: base, used: null };

  const startingOS = base.players.filter((p) => p.isOverseas).length;
  const eligible = base.impactSubs.filter(
    (sub) => !sub.isOverseas || startingOS < 4
  );
  if (eligible.length === 0) return { resolved: base, used: null };

  if (mode === "batting") {
    const batSubs = eligible
      .filter((p) => p.role === "Batter" || p.role === "Wicketkeeper" || p.role === "All-Rounder")
      .sort(
        (a, b) =>
          b.recentFormRating * 0.65 +
          b.iplLegacyRating * 0.35 -
          (a.recentFormRating * 0.65 + a.iplLegacyRating * 0.35)
      );
    const chosen = batSubs[0];
    if (!chosen) return { resolved: base, used: null };

    // Replace lowest-batting tailender bowler (not captain/wk)
    const outCandidates = base.players
      .map((p, idx) => ({ p, idx }))
      .filter(
        ({ p }) =>
          (p.role === "Fast Bowler" || p.role === "Spinner") &&
          p.id !== base.captainId &&
          p.id !== base.wkId
      )
      .sort((a, b) => a.p.stats.runs - b.p.stats.runs);

    const out = outCandidates[0];
    if (!out) return { resolved: base, used: null };

    const nextPlayers = base.players.filter((_, idx) => idx !== out.idx);
    // Insert Impact Batter around position 6 (finisher/middle order)
    const insertAt = Math.min(5, nextPlayers.length);
    nextPlayers.splice(insertAt, 0, chosen);

    return {
      resolved: { ...base, players: nextPlayers, impactPlayerInId: chosen.id },
      used: {
        teamId,
        playerInId: chosen.id,
        playerInName: chosen.name,
        playerOutName: out.p.name,
        reason: `Added extra batting firepower for the chase`,
      },
    };
  } else {
    const bowlSubs = eligible
      .filter(
        (p) =>
          p.role === "Fast Bowler" ||
          p.role === "Spinner" ||
          (p.role === "All-Rounder" && p.bowlingStyle !== "None")
      )
      .sort((a, b) => {
        const condBonus = (p: BoughtPlayer) => {
          const isSpin = p.role === "Spinner" || /spin|break|orthodox/i.test(p.bowlingStyle);
          if (condition === "spin" && isSpin) return 8;
          if ((condition === "seam" || condition === "dew") && !isSpin) return 6;
          return 0;
        };
        return (
          b.recentFormRating * 0.65 +
          b.iplLegacyRating * 0.35 +
          condBonus(b) -
          (a.recentFormRating * 0.65 + a.iplLegacyRating * 0.35 + condBonus(a))
        );
      });
    const chosen = bowlSubs[0];
    if (!chosen) return { resolved: base, used: null };

    // Replace pure specialist batter (not captain/wk)
    const outCandidates = base.players
      .map((p, idx) => ({ p, idx }))
      .filter(
        ({ p }) =>
          p.role === "Batter" &&
          p.id !== base.captainId &&
          p.id !== base.wkId
      )
      .sort((a, b) => a.p.recentFormRating - b.p.recentFormRating);

    const out = outCandidates[0];
    if (!out) return { resolved: base, used: null };

    const nextPlayers = base.players.filter((_, idx) => idx !== out.idx);
    nextPlayers.push(chosen);

    return {
      resolved: { ...base, players: nextPlayers, impactPlayerInId: chosen.id },
      used: {
        teamId,
        playerInId: chosen.id,
        playerInName: chosen.name,
        playerOutName: out.p.name,
        reason: `Brought in extra ${chosen.role.toLowerCase()} to defend the target`,
      },
    };
  }
}

function getBatterRating(p: BoughtPlayer, phase: "pp" | "mid" | "death"): number {
  const base = p.recentFormRating * 0.6 + p.iplLegacyRating * 0.4;
  const roleMod =
    p.role === "Batter" || p.role === "Wicketkeeper"
      ? 1.06
      : p.role === "All-Rounder"
        ? 0.96
        : 0.64;

  let phaseMod = 1.0;
  if (phase === "pp" && (p.battingOrderHint === "opener" || p.battingOrderHint === "top")) {
    phaseMod = 1.07;
  } else if (phase === "mid" && (p.battingOrderHint === "middle" || p.battingOrderHint === "top")) {
    phaseMod = 1.05;
  } else if (phase === "death" && p.battingOrderHint === "finisher") {
    phaseMod = 1.12;
  } else if (p.battingOrderHint === "tail") {
    phaseMod = 0.72;
  }

  const srBoost =
    p.stats.strikeRate > 145 ? 1.05 : p.stats.strikeRate > 130 ? 1.0 : 0.94;
  return base * roleMod * phaseMod * srBoost;
}

function getBowlerRating(
  p: BoughtPlayer,
  phase: "pp" | "mid" | "death",
  condition: PitchCondition,
  isSecondInnings: boolean
): number {
  const base = p.recentFormRating * 0.62 + p.iplLegacyRating * 0.38;
  const isBowler = p.role === "Fast Bowler" || p.role === "Spinner";
  const isAR = p.role === "All-Rounder";
  const roleMod = isBowler ? 1.06 : isAR ? 0.93 : 0.65;

  const isSpin = p.role === "Spinner" || /break|spin|orthodox/i.test(p.bowlingStyle);
  const condSpec = PITCH_CONDITIONS[condition];

  let condMod = isSpin ? condSpec.spinWicketMod : condSpec.paceWicketMod;
  if (isSecondInnings && condition === "dew" && isSpin) {
    condMod *= 0.85;
  }

  let phaseMod = 1.0;
  if (phase === "mid" && isSpin) phaseMod = 1.08;
  if ((phase === "pp" || phase === "death") && !isSpin) phaseMod = 1.07;

  const econFactor =
    p.stats.economy > 0
      ? Math.max(0.86, Math.min(1.16, 1 + (8.4 - p.stats.economy) * 0.06))
      : 0.9;

  return base * roleMod * condMod * phaseMod * econFactor;
}

function pickBowlingOrder(bowlingXI: BoughtPlayer[]): BoughtPlayer[] {
  const ranked = [...bowlingXI].sort((a, b) => {
    const score = (p: BoughtPlayer) => {
      let s = p.recentFormRating * 0.6 + p.iplLegacyRating * 0.4;
      if (p.role === "Fast Bowler" || p.role === "Spinner") s += 35;
      else if (p.role === "All-Rounder" && p.bowlingStyle !== "None") s += 18;
      else if (p.bowlingStyle !== "None") s -= 15;
      else s -= 40;
      return s;
    };
    return score(b) - score(a);
  });

  return ranked.slice(0, Math.min(6, ranked.length));
}

function formatOvers(balls: number): string {
  const completed = Math.floor(balls / 6);
  const rem = balls % 6;
  return `${completed}.${rem}`;
}

function ballsToOversDecimal(balls: number, allOut: boolean): number {
  if (allOut) return 20;
  return Math.floor(balls / 6) + (balls % 6) / 6;
}

function simulateInnings(
  battingTeam: TeamId,
  bowlingTeam: TeamId,
  battingData: ResolvedXI,
  bowlingData: ResolvedXI,
  condition: PitchCondition,
  isSecondInnings: boolean,
  targetRuns: number | null
): { scorecard: InningsScorecard; finalTwoOvers: BallCommentaryEntry[] } {
  const condSpec = PITCH_CONDITIONS[condition];
  const batters = battingData.players;
  const bowlers = pickBowlingOrder(bowlingData.players);
  const wkName =
    bowlingData.players.find((p) => p.id === bowlingData.wkId)?.name ?? "WK";

  const batStats = new Map<string, BattingEntry>();
  for (const p of batters) {
    batStats.set(p.id, {
      playerId: p.id,
      name: p.name,
      role: p.role,
      isCaptain: p.id === battingData.captainId,
      isWK: p.id === battingData.wkId,
      isImpactPlayer: p.id === battingData.impactPlayerInId,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      dismissal: "not out",
      isOut: false,
    });
  }

  const bowlStats = new Map<string, BowlingEntry & { oversCap: number }>();
  for (const b of bowlers) {
    bowlStats.set(b.id, {
      playerId: b.id,
      name: b.name,
      isImpactPlayer: b.id === bowlingData.impactPlayerInId,
      overs: "0.0",
      ballsBowled: 0,
      maidens: 0,
      runsConceded: 0,
      wickets: 0,
      economy: 0,
      oversCap: 4,
    });
  }

  let totalRuns = 0;
  let wickets = 0;
  let extras = 0;
  let ballsBowledTotal = 0;

  let strikerIdx = 0;
  let nonStrikerIdx = 1;
  let nextBatterIdx = 2;
  let lastBowlerId = "";

  const checkpoints: CheckpointSnapshot[] = [];
  const overByOver: OverSummary[] = [];
  const overHighlights: string[] = [];
  const allBallCommentary: BallCommentaryEntry[] = [];

  const pushBallLine = (
    ovNum: number,
    ballInOv: number,
    outcome: BallCommentaryEntry["outcome"],
    batterName: string,
    bowlerName: string,
    commentary: string
  ) => {
    if (!isSecondInnings) return;
    const runsLeft = targetRuns !== null ? Math.max(0, targetRuns - totalRuns) : 0;
    const ballsLeft = Math.max(0, 120 - ballsBowledTotal);
    const equationText =
      targetRuns !== null && totalRuns >= targetRuns
        ? `${battingTeam} win the chase!`
        : targetRuns !== null
          ? `${runsLeft} needed off ${ballsLeft} ball${ballsLeft === 1 ? "" : "s"}`
          : "";
    allBallCommentary.push({
      ballLabel: `${ovNum - 1}.${ballInOv}`,
      outcome,
      batter: batterName,
      bowler: bowlerName,
      scoreAfter: `${totalRuns}/${wickets}`,
      equationText,
      commentary,
    });
  };

  for (let over = 1; over <= 20; over++) {
    if (wickets >= 10 || (targetRuns !== null && totalRuns >= targetRuns)) break;

    const phase: "pp" | "mid" | "death" =
      over <= 6 ? "pp" : over <= 15 ? "mid" : "death";

    const eligibleBowlers = bowlers.filter((b) => {
      const st = bowlStats.get(b.id)!;
      return st.ballsBowled < 24 && b.id !== lastBowlerId;
    });
    const fallbackBowlers = bowlers.filter(
      (b) => bowlStats.get(b.id)!.ballsBowled < 24
    );
    const pool = eligibleBowlers.length > 0 ? eligibleBowlers : fallbackBowlers;

    pool.sort((a, b) => {
      const ra = getBowlerRating(a, phase, condition, isSecondInnings);
      const rb = getBowlerRating(b, phase, condition, isSecondInnings);
      const ba = bowlStats.get(a.id)!.ballsBowled;
      const bb = bowlStats.get(b.id)!.ballsBowled;
      return rb - bb * 0.45 - (ra - ba * 0.45);
    });

    const bowler = pool[0] ?? bowlers[0];
    lastBowlerId = bowler.id;
    const bStat = bowlStats.get(bowler.id)!;

    let runsThisOver = 0;
    let wicketsThisOver = 0;
    let legalBallsInOver = 0;

    while (legalBallsInOver < 6) {
      if (wickets >= 10 || (targetRuns !== null && totalRuns >= targetRuns)) break;

      if (Math.random() < 0.042) {
        totalRuns += 1;
        extras += 1;
        runsThisOver += 1;
        bStat.runsConceded += 1;
        const strikerName = (batters[strikerIdx] ?? batters[batters.length - 1]).name;
        pushBallLine(
          over,
          Math.min(6, legalBallsInOver + 1),
          "WD",
          strikerName,
          bowler.name,
          `Wide down the leg side from ${bowler.name}! Pressure telling.`
        );
        if (targetRuns !== null && totalRuns >= targetRuns) break;
        continue;
      }

      const striker = batters[strikerIdx] ?? batters[batters.length - 1];
      const sEntry = batStats.get(striker.id)!;

      const batSkill = getBatterRating(striker, phase);
      const bowlSkill = getBowlerRating(bowler, phase, condition, isSecondInnings);

      let chaseAggression = 1.0;
      let chaseRisk = 1.0;
      if (isSecondInnings && targetRuns !== null) {
        const ballsLeft = Math.max(1, 120 - ballsBowledTotal);
        const runsNeeded = Math.max(0, targetRuns - totalRuns);
        const rrr = (runsNeeded / ballsLeft) * 6;
        if (rrr > 11.5) {
          chaseAggression = 1.18;
          chaseRisk = 1.24;
        } else if (rrr > 9.5) {
          chaseAggression = 1.08;
          chaseRisk = 1.1;
        } else if (rrr < 6.5) {
          chaseAggression = 0.92;
          chaseRisk = 0.85;
        }
      }

      const dewFactor = isSecondInnings ? condSpec.chaseDewBoost : 1.0;
      const advantage =
        (batSkill / Math.max(45, bowlSkill)) *
        condSpec.runMultiplier *
        dewFactor *
        chaseAggression;

      const phaseTempo = phase === "pp" ? 1.04 : phase === "mid" ? 0.94 : 1.18;
      const effectiveAdv = advantage * phaseTempo;

      const wicketProb = Math.max(
        0.024,
        Math.min(
          0.14,
          (0.046 / Math.max(0.65, advantage)) *
            (phase === "death" ? 1.32 : phase === "pp" ? 1.06 : 0.92) *
            chaseRisk
        )
      );

      const roll = Math.random();
      legalBallsInOver++;
      ballsBowledTotal++;
      bStat.ballsBowled++;
      sEntry.balls++;

      if (roll < wicketProb) {
        wickets++;
        wicketsThisOver++;
        bStat.wickets++;
        sEntry.isOut = true;

        const isSpin =
          bowler.role === "Spinner" || /break|spin|orthodox/i.test(bowler.bowlingStyle);
        const dRoll = Math.random();
        const fielder =
          bowlingData.players[Math.floor(Math.random() * bowlingData.players.length)]
            ?.name ?? "sub";

        if (dRoll < 0.56) {
          sEntry.dismissal = `c ${fielder} b ${bowler.name}`;
        } else if (dRoll < 0.76) {
          sEntry.dismissal = `b ${bowler.name}`;
        } else if (dRoll < 0.88) {
          sEntry.dismissal = `lbw b ${bowler.name}`;
        } else if (isSpin && dRoll < 0.95) {
          sEntry.dismissal = `st ${wkName} b ${bowler.name}`;
        } else {
          sEntry.dismissal = `run out (${fielder})`;
          bStat.wickets = Math.max(0, bStat.wickets - 1);
        }

        overHighlights.push(`${bowler.name} dismisses ${striker.name} (${sEntry.runs})`);
        pushBallLine(
          over,
          legalBallsInOver,
          "W",
          striker.name,
          bowler.name,
          `OUT! ${striker.name} departs (${sEntry.dismissal})! Huge moment in the chase!`
        );

        if (nextBatterIdx < batters.length) {
          strikerIdx = nextBatterIdx;
          nextBatterIdx++;
        } else {
          break;
        }
      } else {
        const remRoll = (roll - wicketProb) / (1 - wicketProb);
        const sixThreshold = Math.min(0.16, 0.055 * effectiveAdv);
        const fourThreshold = sixThreshold + Math.min(0.22, 0.115 * effectiveAdv);
        const twoThreshold = fourThreshold + 0.085;
        const oneThreshold = twoThreshold + 0.37;

        let runsScored = 0;
        if (remRoll < sixThreshold) {
          runsScored = 6;
          sEntry.sixes++;
        } else if (remRoll < fourThreshold) {
          runsScored = 4;
          sEntry.fours++;
        } else if (remRoll < twoThreshold) {
          runsScored = 2;
        } else if (remRoll < oneThreshold) {
          runsScored = 1;
        } else {
          runsScored = 0;
        }

        sEntry.runs += runsScored;
        totalRuns += runsScored;
        runsThisOver += runsScored;
        bStat.runsConceded += runsScored;

        const shotDesc =
          runsScored === 6
            ? `MASSIVE SIX! ${striker.name} launches ${bowler.name} high into the stands!`
            : runsScored === 4
              ? `CRACKING FOUR! ${striker.name} pierces the gap off ${bowler.name}!`
              : runsScored === 2
                ? `Hard-run two by ${striker.name} into the deep.`
                : runsScored === 1
                  ? `Smart single by ${striker.name} to rotate the strike.`
                  : `DOT BALL! Pinpoint delivery from ${bowler.name} under pressure!`;
        pushBallLine(
          over,
          legalBallsInOver,
          String(runsScored) as BallCommentaryEntry["outcome"],
          striker.name,
          bowler.name,
          shotDesc
        );

        if (runsScored % 2 === 1) {
          [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
        }
      }
    }

    if (legalBallsInOver === 6 && runsThisOver === 0) {
      bStat.maidens++;
    }

    overByOver.push({
      over,
      runsInOver: runsThisOver,
      wicketsInOver: wicketsThisOver,
      cumulativeRuns: totalRuns,
      cumulativeWickets: wickets,
    });

    [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];

    if (
      over === 5 ||
      over === 10 ||
      over === 15 ||
      over === 20 ||
      wickets >= 10 ||
      (targetRuns !== null && totalRuns >= targetRuns)
    ) {
      const checkpointOver =
        over <= 5 ? 5 : over <= 10 ? 10 : over <= 15 ? 15 : 20;
      const alreadyHas = checkpoints.some((c) => c.over === checkpointOver);
      if (
        !alreadyHas &&
        (over === checkpointOver ||
          wickets >= 10 ||
          (targetRuns !== null && totalRuns >= targetRuns))
      ) {
        const oversDec = Math.max(0.167, ballsBowledTotal / 6);
        const rr = Number((totalRuns / oversDec).toFixed(2));
        const activeStriker = batters[strikerIdx];
        const activeEntry = activeStriker ? batStats.get(activeStriker.id) : null;

        let commentary = "";
        if (checkpointOver === 5) {
          commentary =
            totalRuns >= 48
              ? `${battingTeam} come out blazing in the Powerplay at ${rr} RPO!`
              : wickets >= 2
                ? `${bowlingTeam} strike early with the new ball, pegging ${battingTeam} back.`
                : `Measured start by ${battingTeam} as both sides test the ${condSpec.shortLabel.toLowerCase()}.`;
        } else if (checkpointOver === 10) {
          commentary =
            totalRuns >= 90
              ? `Platform set! ${battingTeam} are cruising past the halfway mark.`
              : `${bowlingTeam}'s middle-over control keeps the scoring rate in check at ${rr}.`;
        } else if (checkpointOver === 15) {
          commentary =
            wickets <= 3
              ? `${battingTeam} have wickets in hand to launch an explosive death-overs assault.`
              : `Crucial phase — ${battingTeam} rely on their finishers with ${10 - wickets} wickets left.`;
        } else {
          commentary =
            targetRuns !== null && totalRuns >= targetRuns
              ? `${battingTeam} seal the chase with clinical composure!`
              : `${battingTeam} finish their innings at ${totalRuns}/${wickets} (${formatOvers(ballsBowledTotal)} ov).`;
        }

        const keyMoment =
          overHighlights.length > 0
            ? overHighlights[overHighlights.length - 1]
            : activeEntry
              ? `${activeEntry.name} unbeaten on ${activeEntry.runs} (${activeEntry.balls})`
              : `${runsThisOver} runs off over ${over}`;

        checkpoints.push({
          over: checkpointOver as 5 | 10 | 15 | 20,
          runs: totalRuns,
          wickets,
          runRate: rr,
          commentary,
          keyMoment,
        });
      }
    }
  }

  const battingList: BattingEntry[] = batters.map((p, idx) => {
    const entry = batStats.get(p.id)!;
    const batted =
      entry.balls > 0 || entry.isOut || idx === strikerIdx || idx === nonStrikerIdx;
    return {
      ...entry,
      strikeRate:
        entry.balls > 0 ? Number(((entry.runs / entry.balls) * 100).toFixed(1)) : 0,
      dismissal: batted ? entry.dismissal : "did not bat",
    };
  });

  const bowlingList: BowlingEntry[] = bowlers
    .map((b) => bowlStats.get(b.id)!)
    .filter((b) => b.ballsBowled > 0)
    .map((b) => ({
      playerId: b.playerId,
      name: b.name,
      isImpactPlayer: b.isImpactPlayer,
      overs: formatOvers(b.ballsBowled),
      ballsBowled: b.ballsBowled,
      maidens: b.maidens,
      runsConceded: b.runsConceded,
      wickets: b.wickets,
      economy: Number(((b.runsConceded / b.ballsBowled) * 6).toFixed(2)),
    }));

  const oversDecimal = ballsToOversDecimal(ballsBowledTotal, wickets >= 10);
  const runRate = oversDecimal > 0 ? Number((totalRuns / oversDecimal).toFixed(2)) : 0;

  return {
    scorecard: {
      battingTeam,
      bowlingTeam,
      totalRuns,
      wickets,
      oversDisplay: formatOvers(ballsBowledTotal),
      oversDecimal,
      runRate,
      extras,
      batting: battingList,
      bowling: bowlingList,
      checkpoints,
      overByOver,
    },
    finalTwoOvers: allBallCommentary.slice(-12),
  };
}

function buildTacticalBreakdown(
  teamA: TeamId,
  teamB: TeamId,
  xiA: ResolvedXI,
  xiB: ResolvedXI,
  condition: PitchCondition
): TacticalMetric[] {
  const avgScore = (list: BoughtPlayer[], fallback = 70) =>
    list.length === 0
      ? fallback
      : Math.round(
          list.reduce(
            (s, p) => s + p.recentFormRating * 0.6 + p.iplLegacyRating * 0.4,
            0
          ) / list.length
        );

  const topA = avgScore(xiA.players.slice(0, 3));
  const topB = avgScore(xiB.players.slice(0, 3));

  const midA = avgScore(xiA.players.slice(3, 7));
  const midB = avgScore(xiB.players.slice(3, 7));

  const paceA = xiA.players.filter((p) => p.role === "Fast Bowler");
  const paceB = xiB.players.filter((p) => p.role === "Fast Bowler");
  const deathA = Math.min(99, avgScore(paceA, 68) + (condition === "seam" ? 4 : 0));
  const deathB = Math.min(99, avgScore(paceB, 68) + (condition === "seam" ? 4 : 0));

  const spinA = xiA.players.filter(
    (p) => p.role === "Spinner" || /break|spin|orthodox/i.test(p.bowlingStyle)
  );
  const spinB = xiB.players.filter(
    (p) => p.role === "Spinner" || /break|spin|orthodox/i.test(p.bowlingStyle)
  );
  const spinScoreA = Math.min(
    99,
    avgScore(spinA, 65) + Math.min(6, spinA.length * 2) + (condition === "spin" ? 5 : 0)
  );
  const spinScoreB = Math.min(
    99,
    avgScore(spinB, 65) + Math.min(6, spinB.length * 2) + (condition === "spin" ? 5 : 0)
  );

  const capA = xiA.players.find((p) => p.id === xiA.captainId) ?? xiA.players[0];
  const capB = xiB.players.find((p) => p.id === xiB.captainId) ?? xiB.players[0];
  const capScoreA = capA
    ? Math.round(capA.iplLegacyRating * 0.7 + capA.recentFormRating * 0.3)
    : 75;
  const capScoreB = capB
    ? Math.round(capB.iplLegacyRating * 0.7 + capB.recentFormRating * 0.3)
    : 75;

  const pickAdv = (a: number, b: number): TeamId | "Even" =>
    Math.abs(a - b) <= 2 ? "Even" : a > b ? teamA : teamB;

  return [
    {
      category: "Top Order",
      teamAScore: topA,
      teamBScore: topB,
      advantage: pickAdv(topA, topB),
      insight:
        topA > topB
          ? `${teamA}'s top 3 (${xiA.players.slice(0, 3).map((p) => p.name.split(" ").pop()).join(", ")}) bring sharper Powerplay firepower.`
          : topB > topA
            ? `${teamB}'s top order holds the upper hand in setting the early tempo.`
            : `Both franchises boast evenly matched Powerplay openers.`,
    },
    {
      category: "Middle Order",
      teamAScore: midA,
      teamBScore: midB,
      advantage: pickAdv(midA, midB),
      insight:
        midA > midB
          ? `${teamA} pack deeper middle-overs acceleration and finishing muscle.`
          : midB > midA
            ? `${teamB}'s middle order and finishers provide superior late-innings surge.`
            : `Neck-and-neck finishing firepower from overs 11 to 20.`,
    },
    {
      category: "Death Bowling",
      teamAScore: deathA,
      teamBScore: deathB,
      advantage: pickAdv(deathA, deathB),
      insight:
        deathA > deathB
          ? `${teamA}'s pace attack holds the edge at the death with tighter yorker execution.`
          : deathB > deathA
            ? `${teamB} bring stronger pace firepower in overs 16–20.`
            : `Well-matched seam attacks capable of defending tight totals.`,
    },
    {
      category: "Spin Control",
      teamAScore: spinScoreA,
      teamBScore: spinScoreB,
      advantage: pickAdv(spinScoreA, spinScoreB),
      insight:
        spinScoreA > spinScoreB
          ? `${teamA}'s spin unit offers tighter middle-over stranglehold on this surface.`
          : spinScoreB > spinScoreA
            ? `${teamB} command the spin battle with greater wicket-taking variety.`
            : `Balanced spin options on both sides.`,
    },
    {
      category: "Captaincy Edge",
      teamAScore: capScoreA,
      teamBScore: capScoreB,
      advantage: pickAdv(capScoreA, capScoreB),
      insight:
        capScoreA > capScoreB
          ? `${capA?.name ?? teamA} brings higher IPL leadership pedigree in pressure moments.`
          : capScoreB > capScoreA
            ? `${capB?.name ?? teamB} gives ${teamB} a decisive tactical composure edge.`
            : `Both skippers bring comparable big-match IPL experience.`,
    },
  ];
}

function pickPlayerOfTheMatch(
  first: InningsScorecard,
  second: InningsScorecard,
  winner: TeamId
): MatchResult["playerOfTheMatch"] {
  const scores = new Map<
    string,
    {
      playerId: string;
      name: string;
      teamId: TeamId;
      pts: number;
      batText: string;
      bowlText: string;
    }
  >();

  const ingest = (inn: InningsScorecard) => {
    for (const b of inn.batting) {
      if (b.balls === 0 && !b.isOut) continue;
      const srBonus =
        b.runs >= 25 && b.strikeRate >= 150
          ? 12
          : b.runs >= 25 && b.strikeRate >= 135
            ? 6
            : 0;
      const pts = b.runs * 1.15 + b.fours * 1.5 + b.sixes * 2.5 + srBonus;
      const prev = scores.get(b.playerId) ?? {
        playerId: b.playerId,
        name: b.name,
        teamId: inn.battingTeam,
        pts: 0,
        batText: "",
        bowlText: "",
      };
      prev.pts += pts;
      prev.batText = `${b.runs}${b.isOut ? "" : "*"} (${b.balls})`;
      scores.set(b.playerId, prev);
    }

    for (const bw of inn.bowling) {
      const econBonus =
        bw.ballsBowled >= 18 && bw.economy <= 7.0
          ? 16
          : bw.ballsBowled >= 18 && bw.economy <= 8.0
            ? 8
            : 0;
      const pts = bw.wickets * 26 + bw.maidens * 12 + econBonus;
      const prev = scores.get(bw.playerId) ?? {
        playerId: bw.playerId,
        name: bw.name,
        teamId: inn.bowlingTeam,
        pts: 0,
        batText: "",
        bowlText: "",
      };
      prev.pts += pts;
      prev.bowlText = `${bw.wickets}/${bw.runsConceded} (${bw.overs} ov)`;
      scores.set(bw.playerId, prev);
    }
  };

  ingest(first);
  ingest(second);

  let best = {
    playerId: "",
    name: "Match MVP",
    teamId: winner,
    pts: -1,
    batText: "",
    bowlText: "",
  };

  for (const entry of scores.values()) {
    const adjusted = entry.pts + (entry.teamId === winner ? 14 : 0);
    if (adjusted > best.pts) {
      best = { ...entry, pts: adjusted };
    }
  }

  const summary =
    [best.batText, best.bowlText].filter(Boolean).join(" & ") ||
    "Match-winning spell";
  return {
    playerId: best.playerId,
    name: best.name,
    teamId: best.teamId,
    summary,
    impactPoints: Math.round(best.pts),
  };
}

export interface SimulateMatchInput {
  teamA: TeamId;
  teamB: TeamId;
  squadA: BoughtPlayer[];
  squadB: BoughtPlayer[];
  xiA?: PlayingXIConfig;
  xiB?: PlayingXIConfig;
  condition: PitchCondition;
  venue?: string;
  label?: string;
  stage?: MatchResult["stage"];
  forcedTossWinner?: TeamId;
  forcedTossDecision?: "bat" | "bowl";
}

export function simulateT20Match(input: SimulateMatchInput): MatchResult {
  const { teamA, teamB, condition } = input;
  const xiA = resolveXI(teamA, input.squadA, input.xiA);
  const xiB = resolveXI(teamB, input.squadB, input.xiB);

  const venue = input.venue || IPL_TEAMS[teamA].homeVenue;
  const tossWinner: TeamId =
    input.forcedTossWinner === teamA || input.forcedTossWinner === teamB
      ? input.forcedTossWinner
      : Math.random() < 0.5
        ? teamA
        : teamB;
  const tossLoser: TeamId = tossWinner === teamA ? teamB : teamA;

  let bowlProb = 0.6;
  if (condition === "dew") bowlProb = 0.92;
  else if (condition === "seam") bowlProb = 0.78;
  else if (condition === "spin") bowlProb = 0.32;
  const tossDecision: "bat" | "bowl" =
    input.forcedTossDecision === "bat" || input.forcedTossDecision === "bowl"
      ? input.forcedTossDecision
      : Math.random() < bowlProb
        ? "bowl"
        : "bat";

  const batFirst = tossDecision === "bat" ? tossWinner : tossLoser;
  const batSecond = batFirst === teamA ? teamB : teamA;

  const baseFirstBat = batFirst === teamA ? xiA : xiB;
  const baseFirstBowl = batSecond === teamA ? xiA : xiB;

  const firstRes = simulateInnings(
    batFirst,
    batSecond,
    baseFirstBat,
    baseFirstBowl,
    condition,
    false,
    null
  );
  const firstInnings = firstRes.scorecard;

  // Deploy Official IPL Impact Players for 2nd innings!
  // Chasing side brings in Batting Impact Sub; Defending side brings in Bowling Impact Sub
  const chaseImpact = applyImpactPlayer(batSecond, baseFirstBowl, "batting", condition);
  const defendImpact = applyImpactPlayer(batFirst, baseFirstBat, "bowling", condition);
  const impactSubsUsed: ImpactSubUsed[] = [
    ...(chaseImpact.used ? [chaseImpact.used] : []),
    ...(defendImpact.used ? [defendImpact.used] : []),
  ];

  const target = firstInnings.totalRuns + 1;
  const secondRes = simulateInnings(
    batSecond,
    batFirst,
    chaseImpact.resolved,
    defendImpact.resolved,
    condition,
    true,
    target
  );
  const secondInnings = secondRes.scorecard;
  const finalTwoOversCommentary = secondRes.finalTwoOvers;

  let winner: TeamId;
  let loser: TeamId;
  let marginText: string;

  if (secondInnings.totalRuns >= target) {
    winner = batSecond;
    loser = batFirst;
    const wicketsLeft = Math.max(1, 10 - secondInnings.wickets);
    const ballsLeft = Math.max(
      0,
      120 - Math.round(secondInnings.oversDecimal * 6)
    );
    marginText = `${IPL_TEAMS[winner].shortName} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}${ballsLeft > 0 ? ` (${ballsLeft} balls left)` : ""}`;
  } else if (firstInnings.totalRuns > secondInnings.totalRuns) {
    winner = batFirst;
    loser = batSecond;
    const runDiff = firstInnings.totalRuns - secondInnings.totalRuns;
    marginText = `${IPL_TEAMS[winner].shortName} won by ${runDiff} run${runDiff === 1 ? "" : "s"}`;
  } else {
    const aStrength =
      xiA.players.slice(0, 5).reduce((s, p) => s + p.recentFormRating, 0) +
      Math.random() * 40;
    const bStrength =
      xiB.players.slice(0, 5).reduce((s, p) => s + p.recentFormRating, 0) +
      Math.random() * 40;
    winner = aStrength >= bStrength ? teamA : teamB;
    loser = winner === teamA ? teamB : teamA;
    marginText = `Match Tied! ${IPL_TEAMS[winner].shortName} won the Super Over`;
  }

  const condSpec = PITCH_CONDITIONS[condition];
  const tossImpactSummary = `${IPL_TEAMS[tossWinner].shortName} won the toss and elected to ${tossDecision} first on a ${condSpec.label.toLowerCase()} at ${venue}. ${condSpec.description}`;

  const playerOfTheMatch = pickPlayerOfTheMatch(firstInnings, secondInnings, winner);
  const tacticalBreakdown = buildTacticalBreakdown(teamA, teamB, xiA, xiB, condition);

  return {
    id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: input.label,
    stage: input.stage ?? "exhibition",
    teamA,
    teamB,
    venue,
    condition,
    tossWinner,
    tossDecision,
    tossImpactSummary,
    impactSubsUsed,
    finalTwoOversCommentary,
    firstInnings,
    secondInnings,
    winner,
    loser,
    marginText,
    playerOfTheMatch,
    tacticalBreakdown,
  };
}
