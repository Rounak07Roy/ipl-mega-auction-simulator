import {
  LiveDuelState,
  PitchCondition,
  PlayingXIConfig,
  RoomState,
  TeamId,
} from "./types";
import { selectOptimalPlayingXI } from "./ai-bidder";
import { simulateT20Match } from "./match-simulator";

const PITCH_ROTATION: PitchCondition[] = ["dew", "flat", "spin", "seam"];

function autoPickTossDecision(condition: PitchCondition): "bat" | "bowl" {
  if (condition === "dew") return "bowl";
  if (condition === "seam") return "bowl";
  if (condition === "spin") return "bat";
  return Math.random() < 0.55 ? "bowl" : "bat";
}

function finalizeDuelMatch(
  state: RoomState,
  duel: LiveDuelState,
  tossWinner: TeamId,
  tossDecision: "bat" | "bowl"
): LiveDuelState {
  const squadA = state.teams[duel.teamA].squad;
  const squadB = state.teams[duel.teamB].squad;
  const xiA =
    duel.lockedXIA ||
    state.playingXIs[duel.teamA] ||
    selectOptimalPlayingXI(duel.teamA, squadA);
  const xiB =
    duel.lockedXIB ||
    state.playingXIs[duel.teamB] ||
    selectOptimalPlayingXI(duel.teamB, squadB);

  const totalGames = duel.format === "bo5" ? 5 : duel.format === "bo3" ? 3 : 1;
  const label =
    duel.format === "single"
      ? "Live Online 1v1 Showdown"
      : `1v1 Series — Game ${duel.gameNumber} of ${totalGames}`;

  const match = simulateT20Match({
    teamA: duel.teamA,
    teamB: duel.teamB,
    squadA,
    squadB,
    xiA,
    xiB,
    condition: duel.pitchCondition,
    label,
    stage: "exhibition",
    forcedTossWinner: tossWinner,
    forcedTossDecision: tossDecision,
  });

  const winsA = duel.winsA + (match.winner === duel.teamA ? 1 : 0);
  const winsB = duel.winsB + (match.winner === duel.teamB ? 1 : 0);
  const seriesOver = winsA >= duel.targetWins || winsB >= duel.targetWins;

  state.latestMatch = match;

  return {
    ...duel,
    lockedXIA: xiA,
    lockedXIB: xiB,
    tossWinner,
    tossDecision,
    currentMatch: match,
    matchHistory: [...duel.matchHistory, match],
    winsA,
    winsB,
    stage: seriesOver ? "series_complete" : "live_match",
    updatedAt: Date.now(),
  };
}

export function startLiveDuel(
  state: RoomState,
  teamA: TeamId,
  teamB: TeamId,
  format: "single" | "bo3" | "bo5",
  pitchCondition: PitchCondition,
  preLockedBoth = false
): LiveDuelState {
  const tA = state.teams[teamA];
  const tB = state.teams[teamB];

  // Auto-lock AI side immediately so solo/vs-AI testing never waits on AI!
  const aIsAI = tA.controllerType !== "human";
  const bIsAI = tB.controllerType !== "human";

  const lockedXIA =
    aIsAI || preLockedBoth
      ? state.playingXIs[teamA] || selectOptimalPlayingXI(teamA, tA.squad)
      : null;
  const lockedXIB =
    bIsAI || preLockedBoth
      ? state.playingXIs[teamB] || selectOptimalPlayingXI(teamB, tB.squad)
      : null;

  const targetWins: 1 | 2 | 3 = format === "bo5" ? 3 : format === "bo3" ? 2 : 1;

  let duel: LiveDuelState = {
    id: `duel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    teamA,
    teamB,
    format,
    targetWins,
    gameNumber: 1,
    winsA: 0,
    winsB: 0,
    pitchCondition,
    stage: "xi_lock",
    lockedXIA,
    lockedXIB,
    readyA: aIsAI || preLockedBoth,
    readyB: bIsAI || preLockedBoth,
    tossWinner: null,
    tossDecision: null,
    currentMatch: null,
    matchHistory: [],
    h2hRecorded: false,
    updatedAt: Date.now(),
  };

  // If both sides are ready (either both AI or pre-locked from Custom XI Builder), flip toss!
  if (duel.readyA && duel.readyB) {
    const winner: TeamId = Math.random() < 0.5 ? teamA : teamB;
    const winnerTeam = state.teams[winner];
    if (winnerTeam.controllerType !== "human") {
      duel = finalizeDuelMatch(
        state,
        duel,
        winner,
        autoPickTossDecision(pitchCondition)
      );
    } else {
      duel = {
        ...duel,
        stage: "toss_decision",
        tossWinner: winner,
        tossDecision: null,
      };
    }
  }

  return duel;
}

export function lockDuelXIForTeam(
  state: RoomState,
  duel: LiveDuelState,
  teamId: TeamId,
  config: PlayingXIConfig
): LiveDuelState {
  if (duel.stage !== "xi_lock") return duel;

  // Persist Playing XI on room as well
  state.playingXIs[teamId] = config;

  let next: LiveDuelState = {
    ...duel,
    lockedXIA: teamId === duel.teamA ? config : duel.lockedXIA,
    lockedXIB: teamId === duel.teamB ? config : duel.lockedXIB,
    readyA: teamId === duel.teamA ? true : duel.readyA,
    readyB: teamId === duel.teamB ? true : duel.readyB,
    updatedAt: Date.now(),
  };

  // Both locked? Flip the live coin!
  if (next.readyA && next.readyB) {
    const tossWinner: TeamId = Math.random() < 0.5 ? duel.teamA : duel.teamB;
    const winnerTeam = state.teams[tossWinner];

    if (winnerTeam.controllerType !== "human") {
      // AI won toss -> decide & launch match immediately!
      next = finalizeDuelMatch(
        state,
        next,
        tossWinner,
        autoPickTossDecision(next.pitchCondition)
      );
    } else {
      next = {
        ...next,
        stage: "toss_decision",
        tossWinner,
        tossDecision: null,
        updatedAt: Date.now(),
      };
    }
  }

  return next;
}

export function submitDuelTossDecision(
  state: RoomState,
  duel: LiveDuelState,
  decision: "bat" | "bowl"
): LiveDuelState {
  if (duel.stage !== "toss_decision" || !duel.tossWinner) return duel;
  return finalizeDuelMatch(state, duel, duel.tossWinner, decision);
}

export function advanceDuelNextGame(
  state: RoomState,
  duel: LiveDuelState,
  nextPitch?: PitchCondition
): LiveDuelState {
  const nextIdx = (PITCH_ROTATION.indexOf(duel.pitchCondition) + 1) % PITCH_ROTATION.length;
  const condition = nextPitch || PITCH_ROTATION[nextIdx];
  const aIsAI = state.teams[duel.teamA].controllerType !== "human";
  const bIsAI = state.teams[duel.teamB].controllerType !== "human";

  let next: LiveDuelState = {
    ...duel,
    gameNumber: duel.gameNumber + 1,
    pitchCondition: condition,
    stage: "xi_lock",
    readyA: aIsAI,
    readyB: bIsAI,
    lockedXIA: aIsAI ? duel.lockedXIA : null,
    lockedXIB: bIsAI ? duel.lockedXIB : null,
    tossWinner: null,
    tossDecision: null,
    currentMatch: null,
    updatedAt: Date.now(),
  };

  if (next.readyA && next.readyB) {
    const winner: TeamId = Math.random() < 0.5 ? duel.teamA : duel.teamB;
    next = finalizeDuelMatch(state, next, winner, autoPickTossDecision(condition));
  }
  return next;
}
