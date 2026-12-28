import {
  BidLogEntry,
  BoughtPlayer,
  ChatMessage,
  GavelEvent,
  PitchCondition,
  Player,
  PlayingXIConfig,
  ReactionEvent,
  RoomSettings,
  RoomState,
  RoomTeamState,
  RTMState,
  TeamId,
} from "./types";
import { IPL_TEAMS, TEAM_IDS } from "./teams";
import {
  checkBidEligibility,
  formatINR,
  generateRoomCode,
  getMaxAffordableBid,
  getNextBidAmount,
} from "./auction-utils";
import { buildAuctionOrderPool, loadPlayersDataset } from "./player-store";
import {
  computeAIValuationLakhs,
  evaluateAIRTMCounterRaise,
  evaluateAIRTMDecision,
  evaluateNextAIBid,
  selectOptimalPlayingXI,
  simulateFastForwardAuction,
} from "./ai-bidder";
import {
  getStoredRoom,
  saveStoredRoom,
  ServerlessRoomRecord,
} from "./room-store";
import {
  advanceDuelNextGame,
  lockDuelXIForTeam,
  startLiveDuel,
  submitDuelTossDecision,
} from "./duel-engine";
import {
  autoBuildAndLockAIRival,
  createInitialCustomBuilder,
  lockCustomSquad,
  unlockCustomSquad,
} from "./custom-series-engine";
import { recordFriendH2H } from "./friends-store";

function activeTeams(record: ServerlessRoomRecord): RoomTeamState[] {
  const list = Object.values(record.state.teams).filter(
    (t) => t.controllerType !== "unclaimed"
  );
  return list.length > 0 ? list : Object.values(record.state.teams);
}

/**
 * Curated 55-player Elite Superstars pool for Fast 2-Team 1v1 Duel mode.
 * Ensures a balanced mix of Batters, WKs, All-Rounders, Fast Bowlers, and Spinners.
 */
function buildEliteDuelPool(allPlayers: Player[]): Player[] {
  const score = (p: Player) =>
    p.recentFormRating * 0.6 + p.iplLegacyRating * 0.4 + (p.auctionSet === "Marquee" ? 6 : 0);

  const byRole = (role: Player["role"], count: number) =>
    allPlayers
      .filter((p) => p.role === role)
      .sort((a, b) => score(b) - score(a))
      .slice(0, count);

  const picked = [
    ...byRole("Batter", 15),
    ...byRole("Wicketkeeper", 7),
    ...byRole("All-Rounder", 13),
    ...byRole("Fast Bowler", 12),
    ...byRole("Spinner", 8),
  ];

  // Order by auction set using existing builder
  return buildAuctionOrderPool(picked);
}

const RTM_DECISION_MS = 10000;
const GAVEL_DURATION_MS = 2400;
const DISCONNECT_AI_TIMEOUT_MS = 25000; // 25s without poll/action -> seamless AI Auto-Pilot takeover

function touchClientHeartbeat(
  record: ServerlessRoomRecord,
  clientId: string | undefined,
  now: number
): boolean {
  if (!clientId) return false;
  if (!record.clientHeartbeats) record.clientHeartbeats = {};
  record.clientHeartbeats[clientId] = now;

  // Seamless Reconnect: if this human was temporarily handed to AI Auto-Pilot, restore their seat!
  let restored = false;
  for (const t of Object.values(record.state.teams)) {
    if (
      t.controllerType === "ai" &&
      t.disconnectedOwner &&
      t.disconnectedOwner.socketId === clientId
    ) {
      const origName = t.disconnectedOwner.managerName;
      t.controllerType = "human";
      t.socketId = clientId;
      t.managerName = origName;
      t.connected = true;
      t.disconnectedOwner = null;
      record.state.bidHistory.unshift(
        makeLog({
          type: "system",
          teamId: t.teamId,
          message: `✅ ${origName} reconnected and resumed control of ${t.teamId}!`,
        })
      );
      record.state.bidHistory = record.state.bidHistory.slice(0, 45);
      restored = true;
    }
  }
  return restored;
}

function makeLog(entry: Omit<BidLogEntry, "id" | "timestamp">): BidLogEntry {
  return {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
  };
}

function createInitialTeams(
  settings: RoomSettings
): Record<TeamId, RoomTeamState> {
  const teams = {} as Record<TeamId, RoomTeamState>;
  for (const id of TEAM_IDS) {
    teams[id] = {
      teamId: id,
      controllerType: "unclaimed",
      managerName: "Open Slot",
      socketId: null,
      connected: false,
      purseRemaining: settings.purseLakhs,
      initialPurse: settings.purseLakhs,
      rtmCardsRemaining: settings.rtmCardsPerTeam,
      squad: [],
      overseasCount: 0,
    };
  }
  return teams;
}

function scheduleNextAI(record: ServerlessRoomRecord, now: number) {
  record.nextAIBidAt = null;
  record.nextAIBidTeamId = null;
  if (
    record.state.phase !== "live" ||
    record.gavelEndsAt !== null ||
    record.state.rtmState !== null ||
    !record.state.currentPlayer ||
    !record.bidDeadlineAt
  ) {
    return;
  }

  const remainingMs = Math.max(0, record.bidDeadlineAt - now);
  const decision = evaluateNextAIBid(
    record.state.teams,
    record.state.currentPlayer,
    record.state.currentBid,
    record.state.highestBidder,
    record.state.settings,
    record.state.code,
    remainingMs
  );

  if (!decision || !decision.shouldBid) return;
  record.nextAIBidAt = now + decision.delayMs;
  record.nextAIBidTeamId = decision.teamId;
}

function scheduleNextAIRTM(record: ServerlessRoomRecord, now: number) {
  record.nextAIRTMAt = null;
  const rtm = record.state.rtmState;
  if (!rtm || record.state.phase !== "live") return;

  const actingTeam =
    rtm.stage === "awaiting_counter_raise"
      ? record.state.teams[rtm.winningTeamId]
      : record.state.teams[rtm.rtmTeamId];

  if (actingTeam.controllerType !== "ai") return;
  record.nextAIRTMAt = now + 1400 + Math.round(Math.random() * 900);
}

function completeAuctionInternal(record: ServerlessRoomRecord, reason: string) {
  record.state.phase = "completed";
  record.state.currentPlayer = null;
  record.state.lastGavel = null;
  record.state.rtmState = null;
  record.state.canUnlockPostAuction = true;
  record.bidDeadlineAt = null;
  record.gavelEndsAt = null;
  record.rtmDeadlineAt = null;
  record.nextAIBidAt = null;
  record.nextAIBidTeamId = null;
  record.nextAIRTMAt = null;

  for (const id of TEAM_IDS) {
    if (!record.state.playingXIs[id]) {
      record.state.playingXIs[id] = selectOptimalPlayingXI(
        id,
        record.state.teams[id].squad
      );
    }
  }

  record.state.bidHistory.unshift(makeLog({ type: "system", message: reason }));
  record.state.bidHistory = record.state.bidHistory.slice(0, 45);
}

function advanceToNextPlayerInternal(record: ServerlessRoomRecord, now: number) {
  const participating = activeTeams(record);
  const allFull = participating.every(
    (t) => t.squad.length >= record.state.settings.maxSquadSize
  );
  if (allFull) {
    completeAuctionInternal(
      record,
      "All franchises have completed their full squads!"
    );
    return;
  }

  record.state.currentPlayerIndex++;

  if (record.state.currentPlayerIndex >= record.pool.length) {
    const anyUnderMin = participating.some(
      (t) => t.squad.length < record.state.settings.minSquadSize
    );
    if (
      anyUnderMin &&
      !record.acceleratedRoundUsed &&
      record.state.unsoldPlayers.length > 0
    ) {
      record.acceleratedRoundUsed = true;
      const discounted = record.state.unsoldPlayers.map((p) => ({
        ...p,
        basePrice: Math.min(p.basePrice, 50),
      }));
      record.state.unsoldPlayers = [];
      record.pool.push(...discounted);
      record.state.totalPlayersInPool = record.pool.length;
      record.state.bidHistory.unshift(
        makeLog({
          type: "system",
          message: `Accelerated Unsold Round begins! ${discounted.length} players return at reduced base prices.`,
        })
      );
    } else {
      completeAuctionInternal(
        record,
        "Mega Auction concluded! Proceeding to Post-Auction Hub."
      );
      return;
    }
  }

  const nextPlayer = record.pool[record.state.currentPlayerIndex];
  const fullMs = record.state.settings.bidTimerSeconds * 1000;
  record.state.currentPlayer = nextPlayer;
  record.state.currentBid = 0;
  record.state.highestBidder = null;
  record.state.rtmState = null;
  record.state.lastGavel = null;
  record.state.timerTotalMs = fullMs;
  record.state.timerRemainingMs = fullMs;
  record.state.upcomingQueue = record.pool.slice(
    record.state.currentPlayerIndex + 1,
    record.state.currentPlayerIndex + 7
  );
  record.gavelEndsAt = null;
  record.rtmDeadlineAt = null;
  record.nextAIRTMAt = null;
  record.bidDeadlineAt = record.state.phase === "live" ? now + fullMs : null;

  if (record.state.phase === "live") {
    scheduleNextAI(record, now);
  }
}

function finalizeSaleInternal(
  record: ServerlessRoomRecord,
  player: Player,
  winnerId: TeamId,
  price: number,
  viaRTM: boolean,
  now: number
) {
  const team = record.state.teams[winnerId];
  const bought: BoughtPlayer = {
    ...player,
    soldPrice: price,
    boughtBy: winnerId,
    soldAtTimestamp: now,
    viaRTM,
  };
  team.squad.push(bought);
  team.purseRemaining -= price;
  if (player.isOverseas) team.overseasCount++;
  record.state.soldCount++;

  const gavel: GavelEvent = {
    type: "SOLD",
    player,
    soldTo: winnerId,
    soldPrice: price,
    viaRTM,
    isMarquee: player.auctionSet === "Marquee" || price >= 1000,
    timestamp: now,
  };

  record.state.lastGavel = gavel;
  record.state.rtmState = null;
  record.state.timerRemainingMs = 0;
  record.bidDeadlineAt = null;
  record.rtmDeadlineAt = null;
  record.nextAIBidAt = null;
  record.nextAIBidTeamId = null;
  record.nextAIRTMAt = null;
  record.gavelEndsAt = now + GAVEL_DURATION_MS;

  record.state.bidHistory.unshift(
    makeLog({
      type: "sold",
      teamId: winnerId,
      playerName: player.name,
      amountLakhs: price,
      message: `SOLD${viaRTM ? " (RTM)" : ""}! ${player.name} goes to ${IPL_TEAMS[winnerId].shortName} for ${formatINR(price)}!`,
    })
  );
  record.state.bidHistory = record.state.bidHistory.slice(0, 45);
  record.state.canUnlockPostAuction = activeTeams(record).every(
    (t) => t.squad.length >= record.state.settings.minSquadSize
  );
}

function finalizeUnsoldInternal(
  record: ServerlessRoomRecord,
  player: Player,
  now: number
) {
  record.state.unsoldCount++;
  record.state.unsoldPlayers.push(player);
  record.state.lastGavel = {
    type: "UNSOLD",
    player,
    isMarquee: false,
    timestamp: now,
  };
  record.state.timerRemainingMs = 0;
  record.bidDeadlineAt = null;
  record.nextAIBidAt = null;
  record.nextAIBidTeamId = null;
  record.gavelEndsAt = now + GAVEL_DURATION_MS;

  record.state.bidHistory.unshift(
    makeLog({
      type: "unsold",
      playerName: player.name,
      message: `UNSOLD — ${player.name} (${formatINR(player.basePrice)} base) passes.`,
    })
  );
  record.state.bidHistory = record.state.bidHistory.slice(0, 45);
}

function resolveCurrentPlayerInternal(record: ServerlessRoomRecord, now: number) {
  const player = record.state.currentPlayer;
  if (!player) return;

  // Check RTM eligibility
  if (
    record.state.highestBidder &&
    record.state.currentBid > 0 &&
    player.previousTeam &&
    player.previousTeam !== record.state.highestBidder
  ) {
    const rtmTeam = record.state.teams[player.previousTeam];
    const maxAff = getMaxAffordableBid(rtmTeam, record.state.settings);
    const canUseRTM =
      rtmTeam.rtmCardsRemaining > 0 &&
      rtmTeam.squad.length < record.state.settings.maxSquadSize &&
      (!player.isOverseas ||
        rtmTeam.overseasCount < record.state.settings.maxOverseas) &&
      record.state.currentBid <= maxAff;

    if (canUseRTM) {
      const rtmState: RTMState = {
        stage: "awaiting_rtm_decision",
        player,
        rtmTeamId: player.previousTeam,
        winningTeamId: record.state.highestBidder,
        originalBidLakhs: record.state.currentBid,
        currentPriceLakhs: record.state.currentBid,
        counterRaised: false,
        timerRemainingMs: RTM_DECISION_MS,
        timerTotalMs: RTM_DECISION_MS,
      };
      record.state.rtmState = rtmState;
      record.state.timerRemainingMs = 0;
      record.bidDeadlineAt = null;
      record.nextAIBidAt = null;
      record.nextAIBidTeamId = null;
      record.rtmDeadlineAt = now + RTM_DECISION_MS;

      record.state.bidHistory.unshift(
        makeLog({
          type: "rtm",
          teamId: player.previousTeam,
          playerName: player.name,
          amountLakhs: record.state.currentBid,
          message: `RTM WINDOW! ${player.previousTeam} can match ${formatINR(record.state.currentBid)} for ${player.name}.`,
        })
      );
      scheduleNextAIRTM(record, now);
      return;
    }
  }

  if (record.state.highestBidder && record.state.currentBid > 0) {
    finalizeSaleInternal(
      record,
      player,
      record.state.highestBidder,
      record.state.currentBid,
      false,
      now
    );
  } else {
    finalizeUnsoldInternal(record, player, now);
  }
}

function applyBidInternal(
  record: ServerlessRoomRecord,
  teamId: TeamId,
  actorId: string | "AI",
  now: number
): { ok: boolean; error?: string } {
  if (
    record.state.phase !== "live" ||
    record.gavelEndsAt !== null ||
    record.state.rtmState !== null ||
    !record.state.currentPlayer
  ) {
    return { ok: false, error: "Bidding is not currently open." };
  }

  const team = record.state.teams[teamId];
  if (!team) return { ok: false, error: "Invalid team." };

  if (actorId !== "AI") {
    if (team.controllerType !== "human" || team.socketId !== actorId) {
      return { ok: false, error: "You do not control this franchise." };
    }
  } else if (team.controllerType !== "ai") {
    return { ok: false, error: "Team is no longer AI controlled." };
  }

  const eligibility = checkBidEligibility(
    team,
    record.state.currentPlayer,
    record.state.currentBid,
    record.state.highestBidder,
    record.state.settings
  );
  if (!eligibility.allowed) {
    return { ok: false, error: eligibility.reason };
  }

  const hadPriorBid = record.state.highestBidder !== null;
  const newBid = getNextBidAmount(
    record.state.currentBid,
    record.state.currentPlayer.basePrice,
    hadPriorBid
  );

  record.state.currentBid = newBid;
  record.state.highestBidder = teamId;

  const fullMs = record.state.settings.bidTimerSeconds * 1000;
  const currentRem = record.bidDeadlineAt
    ? Math.max(0, record.bidDeadlineAt - now)
    : fullMs;
  const nextRem =
    record.state.settings.snipeProtection && hadPriorBid
      ? Math.max(currentRem, Math.min(fullMs, 4000))
      : fullMs;

  record.state.timerTotalMs = fullMs;
  record.state.timerRemainingMs = nextRem;
  record.bidDeadlineAt = now + nextRem;

  record.state.bidHistory.unshift(
    makeLog({
      type: "bid",
      teamId,
      managerName: team.managerName,
      isAI: team.controllerType === "ai",
      playerName: record.state.currentPlayer.name,
      amountLakhs: newBid,
      message: `${teamId} bids ${formatINR(newBid)} for ${record.state.currentPlayer.name}`,
    })
  );
  record.state.bidHistory = record.state.bidHistory.slice(0, 45);

  scheduleNextAI(record, now);
  return { ok: true };
}

function applyRTMResponseInternal(
  record: ServerlessRoomRecord,
  actorId: string | "AI",
  accept: boolean,
  now: number
): { ok: boolean; error?: string } {
  const rtm = record.state.rtmState;
  if (!rtm) return { ok: false, error: "No active RTM window." };
  if (
    rtm.stage !== "awaiting_rtm_decision" &&
    rtm.stage !== "awaiting_rtm_final"
  ) {
    return { ok: false, error: "Not waiting on RTM franchise decision." };
  }

  const rtmTeam = record.state.teams[rtm.rtmTeamId];
  if (actorId !== "AI") {
    if (rtmTeam.controllerType !== "human" || rtmTeam.socketId !== actorId) {
      return { ok: false, error: `Only ${rtm.rtmTeamId} can decide on RTM.` };
    }
  }

  record.nextAIRTMAt = null;

  if (rtm.stage === "awaiting_rtm_decision") {
    if (!accept) {
      record.state.bidHistory.unshift(
        makeLog({
          type: "rtm",
          teamId: rtm.rtmTeamId,
          playerName: rtm.player.name,
          message: `${rtm.rtmTeamId} declined RTM for ${rtm.player.name}.`,
        })
      );
      finalizeSaleInternal(
        record,
        rtm.player,
        rtm.winningTeamId,
        rtm.originalBidLakhs,
        false,
        now
      );
      return { ok: true };
    }

    const winTeam = record.state.teams[rtm.winningTeamId];
    const maxWin = getMaxAffordableBid(winTeam, record.state.settings);
    record.state.bidHistory.unshift(
      makeLog({
        type: "rtm",
        teamId: rtm.rtmTeamId,
        playerName: rtm.player.name,
        amountLakhs: rtm.originalBidLakhs,
        message: `RTM CARD PLAYED! ${rtm.rtmTeamId} matches ${formatINR(rtm.originalBidLakhs)} — ${rtm.winningTeamId} gets 1 final raise.`,
      })
    );

    if (maxWin < rtm.originalBidLakhs + 25) {
      rtmTeam.rtmCardsRemaining = Math.max(0, rtmTeam.rtmCardsRemaining - 1);
      finalizeSaleInternal(
        record,
        rtm.player,
        rtm.rtmTeamId,
        rtm.originalBidLakhs,
        true,
        now
      );
      return { ok: true };
    }

    rtm.stage = "awaiting_counter_raise";
    rtm.timerRemainingMs = RTM_DECISION_MS;
    rtm.timerTotalMs = RTM_DECISION_MS;
    record.rtmDeadlineAt = now + RTM_DECISION_MS;
    scheduleNextAIRTM(record, now);
    return { ok: true };
  }

  // awaiting_rtm_final
  if (accept) {
    const maxRtm = getMaxAffordableBid(rtmTeam, record.state.settings);
    if (rtm.currentPriceLakhs > maxRtm) {
      return { ok: false, error: "Insufficient purse to match final raise." };
    }
    rtmTeam.rtmCardsRemaining = Math.max(0, rtmTeam.rtmCardsRemaining - 1);
    record.state.bidHistory.unshift(
      makeLog({
        type: "rtm",
        teamId: rtm.rtmTeamId,
        playerName: rtm.player.name,
        amountLakhs: rtm.currentPriceLakhs,
        message: `${rtm.rtmTeamId} MATCHED ${formatINR(rtm.currentPriceLakhs)} via RTM!`,
      })
    );
    finalizeSaleInternal(
      record,
      rtm.player,
      rtm.rtmTeamId,
      rtm.currentPriceLakhs,
      true,
      now
    );
    return { ok: true };
  } else {
    record.state.bidHistory.unshift(
      makeLog({
        type: "rtm",
        teamId: rtm.rtmTeamId,
        playerName: rtm.player.name,
        message: `${rtm.rtmTeamId} walked away from ${formatINR(rtm.currentPriceLakhs)} (RTM card preserved).`,
      })
    );
    finalizeSaleInternal(
      record,
      rtm.player,
      rtm.winningTeamId,
      rtm.currentPriceLakhs,
      false,
      now
    );
    return { ok: true };
  }
}

function applyRTMCounterRaiseInternal(
  record: ServerlessRoomRecord,
  actorId: string | "AI",
  amountLakhs: number | null,
  now: number
): { ok: boolean; error?: string } {
  const rtm = record.state.rtmState;
  if (!rtm || rtm.stage !== "awaiting_counter_raise") {
    return { ok: false, error: "Not waiting on a counter-raise." };
  }

  const winTeam = record.state.teams[rtm.winningTeamId];
  const rtmTeam = record.state.teams[rtm.rtmTeamId];

  if (actorId !== "AI") {
    if (winTeam.controllerType !== "human" || winTeam.socketId !== actorId) {
      return { ok: false, error: `Only ${rtm.winningTeamId} can submit a raise.` };
    }
  }

  record.nextAIRTMAt = null;

  if (amountLakhs === null || amountLakhs <= rtm.originalBidLakhs) {
    rtmTeam.rtmCardsRemaining = Math.max(0, rtmTeam.rtmCardsRemaining - 1);
    record.state.bidHistory.unshift(
      makeLog({
        type: "rtm",
        teamId: rtm.winningTeamId,
        playerName: rtm.player.name,
        message: `${rtm.winningTeamId} held at ${formatINR(rtm.originalBidLakhs)} — ${rtm.rtmTeamId} wins via RTM!`,
      })
    );
    finalizeSaleInternal(
      record,
      rtm.player,
      rtm.rtmTeamId,
      rtm.originalBidLakhs,
      true,
      now
    );
    return { ok: true };
  }

  const rounded = Math.round(amountLakhs / 25) * 25;
  const maxWin = getMaxAffordableBid(winTeam, record.state.settings);
  if (rounded > maxWin) {
    return { ok: false, error: `Exceeds max safe bid (${formatINR(maxWin)}).` };
  }

  rtm.currentPriceLakhs = rounded;
  rtm.counterRaised = true;
  record.state.currentBid = rounded;
  record.state.bidHistory.unshift(
    makeLog({
      type: "rtm",
      teamId: rtm.winningTeamId,
      playerName: rtm.player.name,
      amountLakhs: rounded,
      message: `FINAL RAISE! ${rtm.winningTeamId} bumps price to ${formatINR(rounded)}!`,
    })
  );

  const maxRtm = getMaxAffordableBid(rtmTeam, record.state.settings);
  if (rounded > maxRtm) {
    finalizeSaleInternal(record, rtm.player, rtm.winningTeamId, rounded, false, now);
    return { ok: true };
  }

  rtm.stage = "awaiting_rtm_final";
  rtm.timerRemainingMs = RTM_DECISION_MS;
  rtm.timerTotalMs = RTM_DECISION_MS;
  record.rtmDeadlineAt = now + RTM_DECISION_MS;
  scheduleNextAIRTM(record, now);
  return { ok: true };
}

/**
 * Deterministically advances the room clock up to `now` (works 100% on Vercel Serverless!).
 * Applies at most ONE AI bid per call (anchored at `now`) so the price NEVER jumps multiple
 * increments during a network hiccup.
 */
export function advanceRoomClock(
  record: ServerlessRoomRecord,
  now = Date.now()
): { mutated: boolean; poolUpdated: boolean } {
  let mutated = false;
  let poolUpdated = false;

  // Prune reactions older than 4 seconds
  const freshRx = (record.recentReactions || []).filter(
    (r) => now - r.timestamp < 4000
  );
  if (freshRx.length !== (record.recentReactions || []).length) {
    record.recentReactions = freshRx;
  }

  if (record.state.phase !== "live") return { mutated, poolUpdated };

  // Disconnect Fallback: if a human stops polling for 25s mid-auction, seamlessly hand
  // their seat to AI Auto-Pilot so the room NEVER stalls (and restore if they reconnect).
  if (record.clientHeartbeats) {
    let anyAutoPilotTaken = false;
    for (const t of Object.values(record.state.teams)) {
      if (t.controllerType !== "human" || !t.socketId) continue;
      const lastSeen = record.clientHeartbeats[t.socketId];
      if (lastSeen && now - lastSeen > DISCONNECT_AI_TIMEOUT_MS) {
        const origName = t.managerName;
        const origSocket = t.socketId;
        t.disconnectedOwner = { socketId: origSocket, managerName: origName };
        t.controllerType = "ai";
        t.connected = false;
        t.socketId = null;
        t.managerName = `${origName} (AI Auto-Pilot)`;
        record.state.bidHistory.unshift(
          makeLog({
            type: "system",
            teamId: t.teamId,
            message: `⚡ ${origName} disconnected — AI Auto-Pilot seamlessly took over ${t.teamId}!`,
          })
        );
        record.state.bidHistory = record.state.bidHistory.slice(0, 45);
        anyAutoPilotTaken = true;
        mutated = true;
      }
    }
    if (anyAutoPilotTaken) {
      if (record.state.rtmState) scheduleNextAIRTM(record, now);
      else if (record.nextAIBidAt === null) scheduleNextAI(record, now);
    }
  }

  for (let step = 0; step < 3; step++) {
    // 1. Gavel transition finished?
    if (record.gavelEndsAt !== null) {
      if (now >= record.gavelEndsAt) {
        const beforeLen = record.pool.length;
        advanceToNextPlayerInternal(record, now);
        if (record.pool.length !== beforeLen) poolUpdated = true;
        mutated = true;
        break;
      }
      break;
    }

    // 2. Active RTM window?
    if (record.state.rtmState && record.rtmDeadlineAt !== null) {
      if (record.nextAIRTMAt !== null && now >= record.nextAIRTMAt) {
        const rtm = record.state.rtmState;
        if (rtm.stage === "awaiting_counter_raise") {
          const raiseTo = evaluateAIRTMCounterRaise(
            record.state.teams[rtm.winningTeamId],
            rtm.player,
            rtm.originalBidLakhs,
            record.state.settings,
            record.state.code
          );
          applyRTMCounterRaiseInternal(record, "AI", raiseTo, now);
        } else {
          const accept = evaluateAIRTMDecision(
            record.state.teams[rtm.rtmTeamId],
            rtm.player,
            rtm.currentPriceLakhs,
            record.state.settings,
            record.state.code,
            rtm.stage === "awaiting_rtm_final"
          );
          applyRTMResponseInternal(record, "AI", accept, now);
        }
        mutated = true;
        break;
      }

      if (now >= record.rtmDeadlineAt) {
        const stage = record.state.rtmState.stage;
        if (stage === "awaiting_counter_raise") {
          applyRTMCounterRaiseInternal(record, "AI", null, now);
        } else {
          applyRTMResponseInternal(record, "AI", false, now);
        }
        mutated = true;
        break;
      }

      record.state.rtmState.timerRemainingMs = Math.max(
        0,
        record.rtmDeadlineAt - now
      );
      break;
    }

    // 3. Active Bidding Lot
    if (!record.state.currentPlayer || record.bidDeadlineAt === null) break;

    if (
      record.nextAIBidAt !== null &&
      record.nextAIBidTeamId !== null &&
      record.nextAIBidAt <= record.bidDeadlineAt &&
      now >= record.nextAIBidAt
    ) {
      const aiTeam = record.nextAIBidTeamId;
      record.nextAIBidAt = null;
      record.nextAIBidTeamId = null;
      // Anchor at `now` and break so only 1 AI bid occurs per tick — never jumps!
      const res = applyBidInternal(record, aiTeam, "AI", now);
      if (res.ok) {
        mutated = true;
        break;
      }
    }

    if (now >= record.bidDeadlineAt) {
      resolveCurrentPlayerInternal(record, now);
      mutated = true;
      break;
    }

    record.state.timerRemainingMs = Math.max(0, record.bidDeadlineAt - now);
    break;
  }

  if (mutated) {
    record.state.updatedAt = now;
  }
  return { mutated, poolUpdated };
}

function isNameTakenByOther(
  record: ServerlessRoomRecord,
  clientId: string,
  candidateName: string
): boolean {
  const norm = candidateName.trim().toLowerCase();
  if (!norm) return false;

  for (const [cid, name] of Object.entries(record.participants || {})) {
    if (cid !== clientId && name.trim().toLowerCase() === norm) {
      return true;
    }
  }
  for (const t of Object.values(record.state.teams)) {
    if (
      t.controllerType === "human" &&
      t.socketId &&
      t.socketId !== clientId &&
      t.managerName.trim().toLowerCase() === norm
    ) {
      return true;
    }
  }
  return false;
}

// --- Public Serverless Actions ---

export async function createServerlessRoom(params: {
  hostClientId: string;
  hostName: string;
  hostTeamId: TeamId;
  hostFriendCode?: string;
  settings?: Partial<RoomSettings>;
  soloMode?: boolean;
}): Promise<ServerlessRoomRecord> {
  let code = generateRoomCode();
  for (let i = 0; i < 6; i++) {
    const existing = await getStoredRoom(code);
    if (!existing) break;
    code = generateRoomCode();
  }

  const dataset = loadPlayersDataset();
  const partial = params.settings || {};
  const auctionMode: "full10" | "duel2" | "custom_series" =
    partial.auctionMode === "custom_series"
      ? "custom_series"
      : partial.auctionMode === "duel2"
        ? "duel2"
        : "full10";
  const seriesFormat: "single" | "bo3" | "bo5" =
    partial.seriesFormat === "bo5"
      ? "bo5"
      : partial.seriesFormat === "bo3"
        ? "bo3"
        : "single";

  const pool =
    auctionMode === "duel2"
      ? buildEliteDuelPool(dataset.players)
      : buildAuctionOrderPool(dataset.players);

  const settings: RoomSettings = {
    roomName: (
      partial.roomName ||
      (auctionMode === "custom_series"
        ? `${params.hostTeamId} Custom XI Series`
        : auctionMode === "duel2"
          ? `${params.hostTeamId} 1v1 Elite Duel`
          : params.soloMode
            ? `${params.hostTeamId} Solo Mega Auction`
            : "IPL Mega Auction 2027")
    )
      .trim()
      .slice(0, 48),
    bidTimerSeconds: Math.min(
      15,
      Math.max(
        5,
        Math.round(partial.bidTimerSeconds ?? (params.soloMode ? 8 : 10))
      )
    ),
    snipeProtection: Boolean(partial.snipeProtection),
    purseLakhs: Math.max(
      4000,
      Math.min(
        25000,
        Math.round(partial.purseLakhs ?? (auctionMode === "duel2" ? 10000 : 12000))
      )
    ),
    rtmCardsPerTeam:
      auctionMode === "duel2" || auctionMode === "custom_series"
        ? 0
        : Math.min(3, Math.max(0, Math.round(partial.rtmCardsPerTeam ?? 2))),
    squadMode: "standard",
    auctionMode,
    seriesFormat,
    minSquadSize: auctionMode === "custom_series" ? 11 : auctionMode === "duel2" ? 15 : 18,
    maxSquadSize: auctionMode === "custom_series" ? 15 : auctionMode === "duel2" ? 18 : 25,
    maxOverseas: Math.min(
      8,
      Math.max(4, Math.round(partial.maxOverseas ?? 8))
    ),
  };

  const teams = createInitialTeams(settings);
  const safeHostName = (params.hostName || "Captain").trim().slice(0, 24);
  teams[params.hostTeamId] = {
    ...teams[params.hostTeamId],
    controllerType: "human",
    managerName: safeHostName,
    socketId: params.hostClientId,
    connected: true,
  };

  const now = Date.now();
  const state: RoomState = {
    code,
    hostSocketId: params.hostClientId,
    hostName: safeHostName,
    settings,
    phase: auctionMode === "custom_series" ? "custom_builder" : "lobby",
    teams,
    currentPlayerIndex: -1,
    currentPlayer: null,
    currentBid: 0,
    highestBidder: null,
    timerRemainingMs: settings.bidTimerSeconds * 1000,
    timerTotalMs: settings.bidTimerSeconds * 1000,
    rtmState: null,
    bidHistory: [
      makeLog({
        type: "system",
        message: `${safeHostName} created room "${settings.roomName}" and claimed ${IPL_TEAMS[params.hostTeamId].name}.`,
      }),
    ],
    chatMessages: [],
    upcomingQueue: pool.slice(0, 6),
    totalPlayersInPool: pool.length,
    soldCount: 0,
    unsoldCount: 0,
    unsoldPlayers: [],
    lastGavel: null,
    playingXIs: {},
    liveDuel: null,
    customBuilder:
      auctionMode === "custom_series"
        ? createInitialCustomBuilder(seriesFormat, "dew")
        : null,
    teamFriendCodes: params.hostFriendCode
      ? { [params.hostTeamId]: params.hostFriendCode.trim().toUpperCase() }
      : {},
    canUnlockPostAuction: false,
    createdAt: now,
    updatedAt: now,
  };

  const record: ServerlessRoomRecord = {
    state,
    pool,
    acceleratedRoundUsed: false,
    bidDeadlineAt: null,
    gavelEndsAt: null,
    rtmDeadlineAt: null,
    nextAIBidAt: null,
    nextAIBidTeamId: null,
    nextAIRTMAt: null,
    recentReactions: [],
    participants: { [params.hostClientId]: safeHostName },
    clientHeartbeats: { [params.hostClientId]: now },
  };

  if (params.soloMode) {
    for (const t of Object.values(record.state.teams)) {
      if (t.controllerType === "unclaimed") {
        t.controllerType = "ai";
        t.managerName = `${t.teamId} AI Director`;
        t.socketId = null;
        t.connected = true;
      }
    }
    record.state.phase = "live";
    record.state.bidHistory.unshift(
      makeLog({
        type: "system",
        message: "Solo Arena LIVE! 9 unclaimed franchises auto-assigned to AI Directors.",
      })
    );
    advanceToNextPlayerInternal(record, now);
  }

  await saveStoredRoom(record, true);
  return record;
}

export async function getLiveRoomState(
  code: string,
  clientId?: string
): Promise<{
  record: ServerlessRoomRecord | null;
}> {
  const record = await getStoredRoom(code);
  if (!record) return { record: null };
  const now = Date.now();
  const prevHb = clientId ? record.clientHeartbeats?.[clientId] ?? 0 : now;
  const restored = touchClientHeartbeat(record, clientId, now);
  const { mutated, poolUpdated } = advanceRoomClock(record, now);
  // Persist heartbeat every ~8s so Redis stays warm for disconnect detection without extra writes
  const shouldPersistHeartbeat = Boolean(clientId && now - prevHb >= 8000);
  if (mutated || restored || shouldPersistHeartbeat) {
    if (restored) record.state.updatedAt = now;
    await saveStoredRoom(record, poolUpdated);
  }
  return { record };
}

export async function executeRoomAction(
  code: string,
  action: string,
  payload: Record<string, unknown>
): Promise<{
  ok: boolean;
  state?: RoomState;
  reactions?: ReactionEvent[];
  error?: string;
  errorCode?: string;
}> {
  const record = await getStoredRoom(code);
  if (!record) {
    return {
      ok: false,
      error: `Room "${code.toUpperCase()}" not found. Create a new room or check the 6-character code.`,
    };
  }

  const now = Date.now();
  // When a human submits a live bid, let the human's bid win cleanly without
  // firing a queued AI bid in the exact same millisecond (prevents double-jumps & lag).
  const skipPreAdvanceForHumanBid =
    action === "bid" &&
    record.state.phase === "live" &&
    record.gavelEndsAt === null &&
    record.state.rtmState === null &&
    record.state.currentPlayer !== null &&
    record.bidDeadlineAt !== null &&
    now <= record.bidDeadlineAt + 600;

  const { poolUpdated } = skipPreAdvanceForHumanBid
    ? { poolUpdated: false }
    : advanceRoomClock(record, now);

  const clientId = String(payload.clientId || "");
  const playerName = String(payload.playerName || "Manager").trim().slice(0, 24);
  if (!record.participants) record.participants = {};
  touchClientHeartbeat(record, clientId, now);

  let error: string | undefined;
  let errorCode: string | undefined;

  switch (action) {
    case "join": {
      if (isNameTakenByOther(record, clientId, playerName)) {
        error = `The name "${playerName}" is already taken in this room. Please choose a unique name.`;
        errorCode = "NAME_TAKEN";
        break;
      }
      record.participants[clientId] = playerName;
      const friendCode =
        typeof payload.friendCode === "string"
          ? payload.friendCode.trim().toUpperCase()
          : "";
      for (const t of Object.values(record.state.teams)) {
        if (t.socketId === clientId) {
          t.connected = true;
          t.managerName = playerName;
          if (friendCode) {
            if (!record.state.teamFriendCodes) record.state.teamFriendCodes = {};
            record.state.teamFriendCodes[t.teamId] = friendCode;
          }
          break;
        }
      }
      break;
    }

    case "claimTeam": {
      if (isNameTakenByOther(record, clientId, playerName)) {
        error = `The name "${playerName}" is already taken in this room. Please choose a unique name.`;
        errorCode = "NAME_TAKEN";
        break;
      }
      record.participants[clientId] = playerName;
      const friendCode =
        typeof payload.friendCode === "string"
          ? payload.friendCode.trim().toUpperCase()
          : "";
      const teamId = payload.teamId as TeamId;
      const target = record.state.teams[teamId];
      if (!target) {
        error = "Invalid franchise.";
        break;
      }
      const isLobby =
        record.state.phase === "lobby" ||
        record.state.phase === "custom_builder";
      if (
        target.controllerType === "human" &&
        target.socketId !== clientId &&
        target.connected
      ) {
        error = `${teamId} is already controlled by ${target.managerName}.`;
        break;
      }

      for (const t of Object.values(record.state.teams)) {
        if (t.socketId === clientId && t.teamId !== teamId) {
          if (isLobby) {
            t.controllerType = "unclaimed";
            t.managerName = "Open Slot";
            t.socketId = null;
            t.connected = false;
          } else {
            t.controllerType = "ai";
            t.managerName = `${t.teamId} AI Director`;
            t.socketId = null;
            t.connected = true;
          }
        }
      }

      target.controllerType = "human";
      target.managerName = playerName;
      target.socketId = clientId;
      target.connected = true;
      if (friendCode) {
        if (!record.state.teamFriendCodes) record.state.teamFriendCodes = {};
        record.state.teamFriendCodes[teamId] = friendCode;
      }
      record.state.bidHistory.unshift(
        makeLog({
          type: "system",
          teamId,
          managerName: playerName,
          message: `${playerName} took charge of ${IPL_TEAMS[teamId].name}.`,
        })
      );
      break;
    }

    case "start": {
      if (record.state.hostSocketId !== clientId) {
        error = "Only the room host can start the auction.";
        break;
      }
      if (record.state.phase !== "lobby") {
        error = "Auction has already started.";
        break;
      }
      if (record.state.settings.auctionMode === "duel2") {
        const humans = Object.values(record.state.teams).filter(
          (t) => t.controllerType === "human"
        );
        if (humans.length < 2) {
          // If only 1 human joined, add 1 AI rival so solo testing works cleanly
          const rival = Object.values(record.state.teams).find(
            (t) => t.controllerType === "unclaimed"
          );
          if (rival) {
            rival.controllerType = "ai";
            rival.managerName = `${rival.teamId} AI Rival`;
            rival.connected = true;
          }
        }
        record.state.phase = "live";
        record.state.bidHistory.unshift(
          makeLog({
            type: "system",
            message: `1v1 ELITE DUEL LIVE! Head-to-head draft over ${record.pool.length} IPL superstars.`,
          })
        );
        advanceToNextPlayerInternal(record, now);
        break;
      }
      let aiCount = 0;
      for (const t of Object.values(record.state.teams)) {
        if (t.controllerType === "unclaimed") {
          t.controllerType = "ai";
          t.managerName = `${t.teamId} AI Director`;
          t.socketId = null;
          t.connected = true;
          aiCount++;
        }
      }
      record.state.phase = "live";
      record.state.bidHistory.unshift(
        makeLog({
          type: "system",
          message: `Auction LIVE! ${aiCount} unclaimed franchise${aiCount === 1 ? "" : "s"} auto-assigned to AI Directors.`,
        })
      );
      advanceToNextPlayerInternal(record, now);
      break;
    }

    case "bid": {
      const res = applyBidInternal(
        record,
        payload.teamId as TeamId,
        clientId,
        now
      );
      if (!res.ok) error = res.error;
      break;
    }

    case "rtmRespond": {
      const res = applyRTMResponseInternal(
        record,
        clientId,
        Boolean(payload.accept),
        now
      );
      if (!res.ok) error = res.error;
      break;
    }

    case "rtmCounterRaise": {
      const amt =
        payload.amountLakhs === null || payload.amountLakhs === undefined
          ? null
          : Number(payload.amountLakhs);
      const res = applyRTMCounterRaiseInternal(record, clientId, amt, now);
      if (!res.ok) error = res.error;
      break;
    }

    case "chat": {
      const text = String(payload.text || "").trim().slice(0, 240);
      if (!text) break;
      const team = Object.values(record.state.teams).find(
        (t) => t.controllerType === "human" && t.socketId === clientId
      );
      const msg: ChatMessage = {
        id: `chat-${now}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: now,
        senderName: playerName || team?.managerName || "Manager",
        teamId: team?.teamId ?? null,
        text,
      };
      record.state.chatMessages.push(msg);
      if (record.state.chatMessages.length > 100) {
        record.state.chatMessages = record.state.chatMessages.slice(-100);
      }
      break;
    }

    case "reaction": {
      const rx: ReactionEvent = {
        id: `rx-${now}-${Math.random().toString(36).slice(2, 6)}`,
        emoji: String(payload.emoji || "🔥").slice(0, 4),
        senderName: playerName,
        teamId: (payload.teamId as TeamId) || null,
        timestamp: now,
      };
      record.recentReactions = [
        ...(record.recentReactions || []).slice(-6),
        rx,
      ];
      break;
    }

    case "togglePause": {
      if (record.state.hostSocketId !== clientId) {
        error = "Only the host can pause or resume.";
        break;
      }
      if (record.state.phase === "live") {
        record.state.phase = "paused";
        record.bidDeadlineAt = null;
        record.rtmDeadlineAt = null;
        record.nextAIBidAt = null;
        record.nextAIRTMAt = null;
        record.state.bidHistory.unshift(
          makeLog({ type: "system", message: "Host paused the auction." })
        );
      } else if (record.state.phase === "paused") {
        record.state.phase = "live";
        if (record.state.rtmState) {
          record.rtmDeadlineAt =
            now + Math.max(2000, record.state.rtmState.timerRemainingMs);
          scheduleNextAIRTM(record, now);
        } else if (record.state.currentPlayer) {
          record.bidDeadlineAt =
            now + Math.max(2000, record.state.timerRemainingMs);
          scheduleNextAI(record, now);
        }
        record.state.bidHistory.unshift(
          makeLog({ type: "system", message: "Host resumed the auction." })
        );
      }
      break;
    }

    case "skip": {
      if (record.state.hostSocketId !== clientId) {
        error = "Only the host can fast-track players.";
        break;
      }
      if (record.state.rtmState) {
        const rtm = record.state.rtmState;
        finalizeSaleInternal(
          record,
          rtm.player,
          rtm.winningTeamId,
          rtm.currentPriceLakhs,
          false,
          now
        );
      } else if (record.state.currentPlayer && !record.gavelEndsAt) {
        resolveCurrentPlayerInternal(record, now);
      }
      break;
    }

    case "passLot": {
      const player = record.state.currentPlayer;
      if (!player || record.gavelEndsAt !== null || record.state.rtmState !== null) {
        break;
      }
      const humanCount = Object.values(record.state.teams).filter(
        (t) => t.controllerType === "human"
      ).length;
      if (humanCount <= 1 || record.state.hostSocketId === clientId) {
        // Resolve realistically among AI teams when human(s) pass
        const vals: { teamId: TeamId; val: number }[] = [];
        for (const t of Object.values(record.state.teams)) {
          if (t.controllerType !== "ai") continue;
          const elig = checkBidEligibility(
            t,
            player,
            record.state.currentBid,
            record.state.highestBidder,
            record.state.settings
          );
          if (!elig.allowed) continue;
          const val = computeAIValuationLakhs(
            t,
            player,
            record.state.settings,
            record.state.code
          );
          if (val >= elig.nextBid) vals.push({ teamId: t.teamId, val });
        }
        if (vals.length > 0) {
          vals.sort((a, b) => b.val - a.val);
          const top = vals[0];
          const second = vals[1];
          const minPrice = getNextBidAmount(
            record.state.currentBid,
            player.basePrice,
            record.state.highestBidder !== null
          );
          const price = second
            ? Math.min(top.val, Math.max(minPrice, second.val + 25))
            : minPrice;
          record.state.highestBidder = top.teamId;
          record.state.currentBid = Math.round(price / 5) * 5;
        }
        resolveCurrentPlayerInternal(record, now);
      }
      break;
    }

    case "replaceWithAI": {
      if (record.state.hostSocketId !== clientId) {
        error = "Only the host can replace managers with AI.";
        break;
      }
      const tid = payload.teamId as TeamId;
      const t = record.state.teams[tid];
      if (!t || t.socketId === clientId) {
        error = "Cannot replace this team.";
        break;
      }
      const oldName = t.managerName;
      t.controllerType = "ai";
      t.managerName = `${tid} AI Director`;
      t.socketId = null;
      t.connected = true;
      record.state.bidHistory.unshift(
        makeLog({
          type: "system",
          teamId: tid,
          message: `Host replaced ${oldName} (${tid}) with AI Director.`,
        })
      );
      if (record.state.phase === "live") {
        if (record.state.rtmState) scheduleNextAIRTM(record, now);
        else scheduleNextAI(record, now);
      }
      break;
    }

    case "fastFinish": {
      if (record.state.hostSocketId !== clientId) {
        error = "Only the host can auto-complete the auction.";
        break;
      }
      const remaining: Player[] = [];
      if (record.state.currentPlayer && !record.gavelEndsAt) {
        remaining.push(record.state.currentPlayer);
      }
      for (let i = record.state.currentPlayerIndex + 1; i < record.pool.length; i++) {
        remaining.push(record.pool[i]);
      }

      const ffRes = simulateFastForwardAuction({
        teams: activeTeams(record),
        remainingPool: remaining,
        unsoldPool: [...record.state.unsoldPlayers],
        settings: record.state.settings,
        roomCode: record.state.code,
        now,
      });

      record.state.soldCount += ffRes.soldDelta;
      record.state.unsoldCount += ffRes.unsoldDelta;
      record.state.unsoldPlayers = ffRes.remainingUnsold;

      completeAuctionInternal(
        record,
        "Host auto-completed remaining auction lots with Role-Balanced AI Simulation."
      );
      break;
    }

    case "unlockPost": {
      if (record.state.hostSocketId !== clientId) {
        error = "Only the host can unlock Post-Auction Hub.";
        break;
      }
      if (!record.state.canUnlockPostAuction) {
        error = `All 10 teams need at least ${record.state.settings.minSquadSize} players first (or use Auto-Finish & Sim).`;
        break;
      }
      completeAuctionInternal(record, "All squads ready! Post-Auction Hub unlocked.");
      break;
    }

    case "saveXI": {
      const config = payload.config as PlayingXIConfig;
      const team = record.state.teams[config.teamId];
      if (!team) {
        error = "Invalid team.";
        break;
      }
      const isHost = record.state.hostSocketId === clientId;
      const isOwner = team.socketId === clientId;
      if (!isHost && !isOwner) {
        error = "You can only edit your own Playing XI.";
        break;
      }
      const requiredXI = Math.min(11, team.squad.length);
      if (config.playerIds.length !== requiredXI) {
        error = `Playing XI must have ${requiredXI} players.`;
        break;
      }
      const squadIds = new Set(team.squad.map((p) => p.id));
      record.state.playingXIs[config.teamId] = {
        ...config,
        impactSubIds: (config.impactSubIds || [])
          .filter((id) => squadIds.has(id) && !config.playerIds.includes(id))
          .slice(0, 4),
      };
      break;
    }

    case "saveMatchResult": {
      if (payload.match) {
        record.state.latestMatch = payload.match as RoomState["latestMatch"];
      }
      break;
    }

    case "duelStart": {
      const teamA = payload.teamA as TeamId;
      const teamB = payload.teamB as TeamId;
      const format =
        payload.format === "bo5"
          ? "bo5"
          : payload.format === "bo3"
            ? "bo3"
            : "single";
      const pitch = (payload.pitchCondition as PitchCondition) || "dew";
      if (!teamA || !teamB || teamA === teamB) {
        error = "Select two different franchises for a 1v1 showdown.";
        break;
      }
      record.state.liveDuel = startLiveDuel(
        record.state,
        teamA,
        teamB,
        format,
        pitch
      );
      break;
    }

    case "duelLockXI": {
      const duel = record.state.liveDuel;
      if (!duel || duel.stage !== "xi_lock") {
        error = "No active Secret XI Lock-In window.";
        break;
      }
      const config = payload.config as PlayingXIConfig;
      if (!config || (config.teamId !== duel.teamA && config.teamId !== duel.teamB)) {
        error = "Invalid franchise for this 1v1 showdown.";
        break;
      }
      const t = record.state.teams[config.teamId];
      if (t.controllerType === "human" && t.socketId !== clientId && record.state.hostSocketId !== clientId) {
        error = "You can only lock your own franchise's Playing XI.";
        break;
      }
      record.state.liveDuel = lockDuelXIForTeam(
        record.state,
        duel,
        config.teamId,
        config
      );
      break;
    }

    case "duelTossCall": {
      const duel = record.state.liveDuel;
      if (!duel || duel.stage !== "toss_decision" || !duel.tossWinner) {
        error = "Toss decision is not open right now.";
        break;
      }
      const winTeam = record.state.teams[duel.tossWinner];
      if (
        winTeam.controllerType === "human" &&
        winTeam.socketId !== clientId &&
        record.state.hostSocketId !== clientId
      ) {
        error = `Only ${duel.tossWinner} can call Bat or Bowl!`;
        break;
      }
      const decision = payload.decision === "bat" ? "bat" : "bowl";
      const updated = submitDuelTossDecision(record.state, duel, decision);
      record.state.liveDuel = updated;

      // Record lifetime H2H win/loss between linked friends when series completes!
      if (
        updated.stage === "series_complete" &&
        !updated.h2hRecorded &&
        record.state.teamFriendCodes
      ) {
        const winnerTeam =
          updated.winsA >= updated.winsB ? updated.teamA : updated.teamB;
        const loserTeam =
          winnerTeam === updated.teamA ? updated.teamB : updated.teamA;
        const winCode = record.state.teamFriendCodes[winnerTeam];
        const loseCode = record.state.teamFriendCodes[loserTeam];
        if (winCode && loseCode) {
          updated.h2hRecorded = true;
          void recordFriendH2H(winCode, loseCode);
        }
      }
      break;
    }

    case "duelNextGame": {
      const duel = record.state.liveDuel;
      if (!duel || duel.stage !== "live_match") {
        error = "Cannot advance to next game right now.";
        break;
      }
      const nextPitch = payload.pitchCondition as PitchCondition | undefined;
      record.state.liveDuel = advanceDuelNextGame(record.state, duel, nextPitch);
      break;
    }

    case "duelRematch": {
      const duel = record.state.liveDuel;
      if (!duel) {
        error = "No active 1v1 showdown to rematch.";
        break;
      }
      const format =
        payload.format === "bo5" || payload.format === "bo3" || payload.format === "single"
          ? payload.format
          : duel.format;
      const pitch = (payload.pitchCondition as PitchCondition) || duel.pitchCondition;
      record.state.liveDuel = startLiveDuel(
        record.state,
        duel.teamA,
        duel.teamB,
        format,
        pitch
      );
      break;
    }

    case "duelReset": {
      record.state.liveDuel = null;
      break;
    }

    case "customAddPlayer": {
      if (record.state.phase !== "custom_builder" || !record.state.customBuilder) {
        error = "Custom Builder is not active.";
        break;
      }
      const cp = payload.player as Player;
      if (!cp || !cp.name?.trim()) {
        error = "Player name is required.";
        break;
      }
      const cleanPlayer: Player = {
        ...cp,
        id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cp.name.trim().slice(0, 32),
      };
      record.state.customBuilder.customPlayers.push(cleanPlayer);
      break;
    }

    case "customLockSquad": {
      if (record.state.phase !== "custom_builder") {
        error = "Custom Builder is no longer active.";
        break;
      }
      const tid = payload.teamId as TeamId;
      const team = record.state.teams[tid];
      if (!team || (team.socketId !== clientId && record.state.hostSocketId !== clientId)) {
        error = "You can only lock your own franchise's Custom XI.";
        break;
      }
      const res = lockCustomSquad(
        record.state,
        record.pool,
        {
          teamId: tid,
          squadPlayerIds: (payload.squadPlayerIds as string[]) || [],
          xiPlayerIds: (payload.xiPlayerIds as string[]) || [],
          captainId: String(payload.captainId || ""),
          wicketkeeperId: String(payload.wicketkeeperId || ""),
          impactSubIds: (payload.impactSubIds as string[]) || [],
          seriesFormat: payload.seriesFormat as "single" | "bo3" | "bo5" | undefined,
          pitchCondition: payload.pitchCondition as PitchCondition | undefined,
        },
        now
      );
      if (!res.ok) {
        error = res.error;
      }
      break;
    }

    case "customUnlockSquad": {
      if (record.state.phase !== "custom_builder") break;
      const tid = payload.teamId as TeamId;
      const team = record.state.teams[tid];
      if (team && (team.socketId === clientId || record.state.hostSocketId === clientId)) {
        unlockCustomSquad(record.state, tid);
      }
      break;
    }

    case "customFillAIRival": {
      if (record.state.phase !== "custom_builder") {
        error = "Custom Builder is not active.";
        break;
      }
      if (record.state.hostSocketId !== clientId) {
        error = "Only the host can assign an AI rival.";
        break;
      }
      const rivalTeamId = payload.rivalTeamId as TeamId;
      const res = autoBuildAndLockAIRival(record.state, record.pool, rivalTeamId, now);
      if (!res.ok) error = res.error;
      break;
    }

    default:
      error = `Unknown action: ${action}`;
  }

  record.state.updatedAt = now;
  await saveStoredRoom(record, poolUpdated);

  if (error) {
    return {
      ok: false,
      error,
      errorCode,
      state: errorCode === "NAME_TAKEN" ? undefined : record.state,
      reactions: record.recentReactions,
    };
  }

  return {
    ok: true,
    state: record.state,
    reactions: record.recentReactions,
  };
}
