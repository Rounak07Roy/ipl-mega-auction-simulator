import {
  BoughtPlayer,
  CustomBuilderState,
  CustomPlayerLock,
  PitchCondition,
  Player,
  PlayingXIConfig,
  RoomState,
  TeamId,
} from "./types";
import { selectOptimalPlayingXI } from "./ai-bidder";
import { startLiveDuel } from "./duel-engine";

export function createInitialCustomBuilder(
  seriesFormat: "single" | "bo3" | "bo5" = "bo3",
  pitchCondition: PitchCondition = "dew"
): CustomBuilderState {
  return {
    seriesFormat,
    pitchCondition,
    lockedOrder: [],
    lockedPlayersById: {},
    lockedTeams: {},
    customPlayers: [],
  };
}

export function buildAllAvailablePlayers(
  pool: Player[],
  builder: CustomBuilderState | null | undefined
): Map<string, Player> {
  const map = new Map<string, Player>();
  for (const p of pool) map.set(p.id, p);
  for (const cp of builder?.customPlayers || []) map.set(cp.id, cp);
  return map;
}

export interface LockCustomSquadParams {
  teamId: TeamId;
  squadPlayerIds: string[]; // 11..15 player IDs (starting XI + optional impact subs)
  xiPlayerIds: string[]; // exact 11 starting XI in batting order
  captainId: string;
  wicketkeeperId: string;
  impactSubIds: string[]; // up to 4 subs from squadPlayerIds not in xiPlayerIds
  seriesFormat?: "single" | "bo3" | "bo5";
  pitchCondition?: PitchCondition;
}

/**
 * Locks a franchise's Custom XI & Retentions squad.
 * Enforces FIRST-LOCKED-WINS duplicate protection: if another franchise locked
 * any of these players first, returns a warning list of the exact conflicts.
 */
export function lockCustomSquad(
  state: RoomState,
  pool: Player[],
  params: LockCustomSquadParams,
  now = Date.now()
): {
  ok: boolean;
  error?: string;
  duplicates?: CustomPlayerLock[];
  seriesStarted?: boolean;
} {
  if (!state.customBuilder) {
    state.customBuilder = createInitialCustomBuilder(
      state.settings.seriesFormat || "bo3",
      "dew"
    );
  }
  const builder = state.customBuilder;
  const team = state.teams[params.teamId];
  if (!team) return { ok: false, error: "Invalid franchise." };

  if (params.seriesFormat) builder.seriesFormat = params.seriesFormat;
  if (params.pitchCondition) builder.pitchCondition = params.pitchCondition;

  const uniqueSquadIds = Array.from(new Set(params.squadPlayerIds));
  if (uniqueSquadIds.length < 11) {
    return {
      ok: false,
      error: `Select at least 11 players for your Custom XI (${uniqueSquadIds.length}/11 selected).`,
    };
  }
  if (uniqueSquadIds.length > 15) {
    return {
      ok: false,
      error: "Custom Squad can have at most 15 players (11 Starting XI + 4 Impact Subs).",
    };
  }

  const allMap = buildAllAvailablePlayers(pool, builder);
  const resolvedSquad: Player[] = [];
  for (const id of uniqueSquadIds) {
    const p = allMap.get(id);
    if (!p) return { ok: false, error: `Unknown player ID: ${id}` };
    resolvedSquad.push(p);
  }

  // FIRST-LOCKED-WINS DUPLICATE CHECK
  const duplicates: CustomPlayerLock[] = [];
  for (const p of resolvedSquad) {
    const existing = builder.lockedPlayersById[p.id];
    if (existing && existing.teamId !== params.teamId) {
      duplicates.push(existing);
    }
  }

  if (duplicates.length > 0) {
    const names = duplicates
      .map((d) => `${d.playerName} (${d.teamId})`)
      .join(", ");
    return {
      ok: false,
      duplicates,
      error: `⚠️ Duplicate player warning! Locked first by opponent: ${names}. Swap them out to lock your squad.`,
    };
  }

  // Clear any previous locks held by this same team (if re-locking)
  for (const [pid, lock] of Object.entries(builder.lockedPlayersById)) {
    if (lock.teamId === params.teamId) {
      delete builder.lockedPlayersById[pid];
    }
  }

  // Populate squad & Playing XI
  const boughtSquad: BoughtPlayer[] = resolvedSquad.map((p) => ({
    ...p,
    soldPrice: p.basePrice,
    boughtBy: params.teamId,
    soldAtTimestamp: now,
  }));

  team.squad = boughtSquad;
  team.overseasCount = boughtSquad.filter((p) => p.isOverseas).length;

  const validXIIds = params.xiPlayerIds.filter((id) =>
    uniqueSquadIds.includes(id)
  );
  const finalXIIds =
    validXIIds.length === 11 ? validXIIds : uniqueSquadIds.slice(0, 11);
  const xiSet = new Set(finalXIIds);

  const finalImpactIds = params.impactSubIds
    .filter((id) => uniqueSquadIds.includes(id) && !xiSet.has(id))
    .slice(0, 4);

  const captainId = xiSet.has(params.captainId)
    ? params.captainId
    : finalXIIds[0];
  const wicketkeeperId = xiSet.has(params.wicketkeeperId)
    ? params.wicketkeeperId
    : boughtSquad.find((p) => xiSet.has(p.id) && p.role === "Wicketkeeper")
        ?.id || finalXIIds[0];

  const xiConfig: PlayingXIConfig = {
    teamId: params.teamId,
    playerIds: finalXIIds,
    captainId,
    wicketkeeperId,
    impactSubIds: finalImpactIds,
  };
  state.playingXIs[params.teamId] = xiConfig;

  // Stamp First-Locked-Wins ownership for every player in this squad
  for (const p of resolvedSquad) {
    builder.lockedPlayersById[p.id] = {
      playerId: p.id,
      playerName: p.name,
      teamId: params.teamId,
      managerName: team.managerName,
      lockedAt: now,
    };
  }
  builder.lockedTeams[params.teamId] = {
    lockedAt: now,
    squadSize: resolvedSquad.length,
  };
  if (!builder.lockedOrder.includes(params.teamId)) {
    builder.lockedOrder.push(params.teamId);
  }

  state.soldCount = Object.keys(builder.lockedPlayersById).length;

  // If 2 teams have locked their Custom XI & Retentions, launch the Series immediately!
  if (builder.lockedOrder.length >= 2) {
    const teamA = builder.lockedOrder[0];
    const teamB = builder.lockedOrder[1];
    state.phase = "completed";
    state.canUnlockPostAuction = true;
    state.liveDuel = startLiveDuel(
      state,
      teamA,
      teamB,
      builder.seriesFormat,
      builder.pitchCondition,
      true
    );
    state.updatedAt = now;
    return { ok: true, seriesStarted: true };
  }

  state.updatedAt = now;
  return { ok: true, seriesStarted: false };
}

export function unlockCustomSquad(state: RoomState, teamId: TeamId) {
  const builder = state.customBuilder;
  if (!builder) return;
  for (const [pid, lock] of Object.entries(builder.lockedPlayersById)) {
    if (lock.teamId === teamId) {
      delete builder.lockedPlayersById[pid];
    }
  }
  delete builder.lockedTeams[teamId];
  builder.lockedOrder = builder.lockedOrder.filter((id) => id !== teamId);
  state.updatedAt = Date.now();
}

/**
 * Builds a balanced 15-player AI opponent squad (prioritizing that franchise's real
 * IPL retentions that aren't already locked by the human, then best unclaimed players
 * across all roles) and locks it to start the series immediately!
 */
export function autoBuildAndLockAIRival(
  state: RoomState,
  pool: Player[],
  rivalTeamId: TeamId,
  now = Date.now()
): { ok: boolean; error?: string; seriesStarted?: boolean } {
  if (!state.customBuilder) {
    state.customBuilder = createInitialCustomBuilder(
      state.settings.seriesFormat || "bo3",
      "dew"
    );
  }
  const builder = state.customBuilder;
  const rival = state.teams[rivalTeamId];
  if (!rival) return { ok: false, error: "Invalid rival franchise." };

  rival.controllerType = "ai";
  rival.managerName = `${rivalTeamId} AI Rival`;
  rival.socketId = null;
  rival.connected = true;

  const takenIds = new Set(Object.keys(builder.lockedPlayersById));
  const available = pool.filter((p) => !takenIds.has(p.id));

  const scoreOf = (p: Player) =>
    p.recentFormRating * 0.6 +
    p.iplLegacyRating * 0.4 +
    (p.previousTeam === rivalTeamId ? 14 : 0);

  const sorted = [...available].sort((a, b) => scoreOf(b) - scoreOf(a));
  const picked: Player[] = [];
  const used = new Set<string>();
  let osCount = 0;

  const tryPick = (p: Player | undefined) => {
    if (!p || used.has(p.id) || picked.length >= 15) return false;
    if (p.isOverseas && osCount >= 6) return false;
    picked.push(p);
    used.add(p.id);
    if (p.isOverseas) osCount++;
    return true;
  };

  // 1. Prioritize real franchise retentions (up to 6)
  for (const p of sorted.filter((x) => x.previousTeam === rivalTeamId).slice(0, 6)) {
    tryPick(p);
  }
  // 2. Ensure balanced IPL roles
  const ensureRole = (role: Player["role"], minCount: number) => {
    for (const p of sorted.filter((x) => x.role === role)) {
      if (picked.filter((x) => x.role === role).length >= minCount) break;
      tryPick(p);
    }
  };
  ensureRole("Wicketkeeper", 2);
  ensureRole("Batter", 4);
  ensureRole("All-Rounder", 3);
  ensureRole("Fast Bowler", 4);
  ensureRole("Spinner", 2);
  // 3. Fill up to 15
  for (const p of sorted) {
    if (picked.length >= 15) break;
    tryPick(p);
  }

  const bought: BoughtPlayer[] = picked.map((p) => ({
    ...p,
    soldPrice: p.basePrice,
    boughtBy: rivalTeamId,
    soldAtTimestamp: now,
  }));
  const optXI = selectOptimalPlayingXI(rivalTeamId, bought);

  return lockCustomSquad(
    state,
    pool,
    {
      teamId: rivalTeamId,
      squadPlayerIds: picked.map((p) => p.id),
      xiPlayerIds: optXI.playerIds,
      captainId: optXI.captainId,
      wicketkeeperId: optXI.wicketkeeperId,
      impactSubIds: optXI.impactSubIds,
    },
    now
  );
}
