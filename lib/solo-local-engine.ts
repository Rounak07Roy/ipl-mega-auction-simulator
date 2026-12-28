"use client";

import playersData from "@/data/players.json";
import {
  BidLogEntry,
  BoughtPlayer,
  ChatMessage,
  MatchResult,
  PitchCondition,
  Player,
  PlayingXIConfig,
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
  getAuctionSetOrder,
  getMaxAffordableBid,
  getNextBidAmount,
} from "./auction-utils";
import {
  computeAIValuationLakhs,
  evaluateAIRTMCounterRaise,
  evaluateAIRTMDecision,
  evaluateNextAIBid,
  selectOptimalPlayingXI,
  simulateFastForwardAuction,
} from "./ai-bidder";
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

export interface LocalSoloRecord {
  state: RoomState;
  pool: Player[];
  acceleratedRoundUsed: boolean;
  bidDeadlineAt: number | null;
  gavelEndsAt: number | null;
  rtmDeadlineAt: number | null;
  nextAIBidAt: number | null;
  nextAIBidTeamId: TeamId | null;
  nextAIRTMAt: number | null;
}

const RTM_DECISION_MS = 10000;
const GAVEL_DURATION_MS = 2200;

function makeLog(entry: Omit<BidLogEntry, "id" | "timestamp">): BidLogEntry {
  return {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
  };
}

function buildShuffledPool(): Player[] {
  const players = playersData as Player[];
  const buckets = new Map<number, Player[]>();
  for (const p of players) {
    const order = getAuctionSetOrder(p.auctionSet);
    const list = buckets.get(order) ?? [];
    list.push(p);
    buckets.set(order, list);
  }
  const out: Player[] = [];
  for (const k of Array.from(buckets.keys()).sort((a, b) => a - b)) {
    const g = buckets.get(k) ?? [];
    for (let i = g.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [g[i], g[j]] = [g[j], g[i]];
    }
    out.push(...g);
  }
  return out;
}

export const MAX_LOCAL_SAVED_ROOMS = 5;

export function saveLocalSoloRecord(record: LocalSoloRecord) {
  if (typeof window === "undefined") return;
  try {
    const code = record.state.code.toUpperCase();
    localStorage.setItem(`ipl_solo_room_${code}`, JSON.stringify(record));

    // Update lightweight solo index for Homepage Resume Saved Rooms (capped at 5)
    const idxRaw = localStorage.getItem("ipl_solo_rooms_index");
    const list: {
      code: string;
      name: string;
      phase: RoomState["phase"];
      humans: number;
      soldCount: number;
      updatedAt: number;
      isLocalSolo: true;
    }[] = idxRaw ? JSON.parse(idxRaw) : [];

    const filtered = list.filter((x) => x.code !== code);
    filtered.unshift({
      code,
      name: record.state.settings.roomName,
      phase: record.state.phase,
      humans: 1,
      soldCount: record.state.soldCount,
      updatedAt: Date.now(),
      isLocalSolo: true,
    });

    // Evict any rooms beyond the 5-game limit to free localStorage space
    const evicted = filtered.slice(MAX_LOCAL_SAVED_ROOMS);
    for (const old of evicted) {
      try {
        localStorage.removeItem(`ipl_solo_room_${old.code.toUpperCase()}`);
        localStorage.removeItem(`ipl_wishlist_${old.code.toUpperCase()}`);
      } catch {}
    }

    localStorage.setItem(
      "ipl_solo_rooms_index",
      JSON.stringify(filtered.slice(0, MAX_LOCAL_SAVED_ROOMS))
    );
  } catch {}
}

export function loadLocalSoloRecord(code: string): LocalSoloRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(`ipl_solo_room_${code.toUpperCase()}`);
    if (!raw) return null;
    return JSON.parse(raw) as LocalSoloRecord;
  } catch {
    return null;
  }
}

export function deleteLocalSoloRoom(rawCode: string) {
  if (typeof window === "undefined") return;
  try {
    const code = rawCode.trim().toUpperCase();
    localStorage.removeItem(`ipl_solo_room_${code}`);
    localStorage.removeItem(`ipl_wishlist_${code}`);
    const idxRaw = localStorage.getItem("ipl_solo_rooms_index");
    if (idxRaw) {
      const list = JSON.parse(idxRaw) as { code: string }[];
      const next = list.filter((x) => x.code.toUpperCase() !== code);
      localStorage.setItem("ipl_solo_rooms_index", JSON.stringify(next));
    }
  } catch {}
}

export function listLocalSoloRooms(): {
  code: string;
  name: string;
  phase: RoomState["phase"];
  humans: number;
  soldCount: number;
  updatedAt: number;
  isLocalSolo: true;
}[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("ipl_solo_rooms_index");
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, MAX_LOCAL_SAVED_ROOMS) : [];
  } catch {
    return [];
  }
}

function scheduleAI(rec: LocalSoloRecord, now: number) {
  rec.nextAIBidAt = null;
  rec.nextAIBidTeamId = null;
  if (
    rec.state.phase !== "live" ||
    rec.gavelEndsAt !== null ||
    rec.state.rtmState !== null ||
    !rec.state.currentPlayer ||
    !rec.bidDeadlineAt
  ) {
    return;
  }
  const rem = Math.max(0, rec.bidDeadlineAt - now);
  const dec = evaluateNextAIBid(
    rec.state.teams,
    rec.state.currentPlayer,
    rec.state.currentBid,
    rec.state.highestBidder,
    rec.state.settings,
    rec.state.code,
    rem
  );
  if (!dec || !dec.shouldBid) return;
  rec.nextAIBidAt = now + dec.delayMs;
  rec.nextAIBidTeamId = dec.teamId;
}

function scheduleAIRTM(rec: LocalSoloRecord, now: number) {
  rec.nextAIRTMAt = null;
  const rtm = rec.state.rtmState;
  if (!rtm || rec.state.phase !== "live") return;
  const acting =
    rtm.stage === "awaiting_counter_raise"
      ? rec.state.teams[rtm.winningTeamId]
      : rec.state.teams[rtm.rtmTeamId];
  if (acting.controllerType !== "ai") return;
  rec.nextAIRTMAt = now + 1200 + Math.round(Math.random() * 800);
}

function completeLocal(rec: LocalSoloRecord, reason: string) {
  rec.state.phase = "completed";
  rec.state.currentPlayer = null;
  rec.state.lastGavel = null;
  rec.state.rtmState = null;
  rec.state.canUnlockPostAuction = true;
  rec.bidDeadlineAt = null;
  rec.gavelEndsAt = null;
  rec.rtmDeadlineAt = null;
  rec.nextAIBidAt = null;
  rec.nextAIBidTeamId = null;
  rec.nextAIRTMAt = null;
  for (const id of TEAM_IDS) {
    if (!rec.state.playingXIs[id]) {
      rec.state.playingXIs[id] = selectOptimalPlayingXI(
        id,
        rec.state.teams[id].squad
      );
    }
  }
  rec.state.bidHistory.unshift(makeLog({ type: "system", message: reason }));
}

function advanceNextPlayer(rec: LocalSoloRecord, now: number) {
  if (
    Object.values(rec.state.teams).every(
      (t) => t.squad.length >= rec.state.settings.maxSquadSize
    )
  ) {
    completeLocal(rec, "All 10 franchises have completed their full squads!");
    return;
  }

  rec.state.currentPlayerIndex++;
  if (rec.state.currentPlayerIndex >= rec.pool.length) {
    const anyUnderMin = Object.values(rec.state.teams).some(
      (t) => t.squad.length < rec.state.settings.minSquadSize
    );
    if (
      anyUnderMin &&
      !rec.acceleratedRoundUsed &&
      rec.state.unsoldPlayers.length > 0
    ) {
      rec.acceleratedRoundUsed = true;
      const discounted = rec.state.unsoldPlayers.map((p) => ({
        ...p,
        basePrice: Math.min(p.basePrice, 50),
      }));
      rec.state.unsoldPlayers = [];
      rec.pool.push(...discounted);
      rec.state.totalPlayersInPool = rec.pool.length;
      rec.state.bidHistory.unshift(
        makeLog({
          type: "system",
          message: `Accelerated Unsold Round! ${discounted.length} players return at reduced base prices.`,
        })
      );
    } else {
      completeLocal(rec, "Mega Auction concluded! Proceeding to Post-Auction Hub.");
      return;
    }
  }

  const nextP = rec.pool[rec.state.currentPlayerIndex];
  const fullMs = rec.state.settings.bidTimerSeconds * 1000;
  rec.state.currentPlayer = nextP;
  rec.state.currentBid = 0;
  rec.state.highestBidder = null;
  rec.state.rtmState = null;
  rec.state.lastGavel = null;
  rec.state.timerTotalMs = fullMs;
  rec.state.timerRemainingMs = fullMs;
  rec.state.upcomingQueue = rec.pool.slice(
    rec.state.currentPlayerIndex + 1,
    rec.state.currentPlayerIndex + 13
  );
  rec.gavelEndsAt = null;
  rec.rtmDeadlineAt = null;
  rec.nextAIRTMAt = null;
  rec.bidDeadlineAt = rec.state.phase === "live" ? now + fullMs : null;

  if (rec.state.phase === "live") {
    scheduleAI(rec, now);
  }
}

function finalizeLocalSale(
  rec: LocalSoloRecord,
  player: Player,
  winnerId: TeamId,
  price: number,
  viaRTM: boolean,
  now: number
) {
  const team = rec.state.teams[winnerId];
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
  rec.state.soldCount++;

  rec.state.lastGavel = {
    type: "SOLD",
    player,
    soldTo: winnerId,
    soldPrice: price,
    viaRTM,
    isMarquee: player.auctionSet === "Marquee" || price >= 1000,
    timestamp: now,
  };
  rec.state.rtmState = null;
  rec.state.timerRemainingMs = 0;
  rec.bidDeadlineAt = null;
  rec.rtmDeadlineAt = null;
  rec.nextAIBidAt = null;
  rec.nextAIBidTeamId = null;
  rec.nextAIRTMAt = null;
  rec.gavelEndsAt = now + GAVEL_DURATION_MS;

  rec.state.bidHistory.unshift(
    makeLog({
      type: "sold",
      teamId: winnerId,
      playerName: player.name,
      amountLakhs: price,
      message: `SOLD${viaRTM ? " (RTM)" : ""}! ${player.name} goes to ${IPL_TEAMS[winnerId].shortName} for ${formatINR(price)}!`,
    })
  );
  rec.state.bidHistory = rec.state.bidHistory.slice(0, 120);
  rec.state.canUnlockPostAuction = Object.values(rec.state.teams).every(
    (t) => t.squad.length >= rec.state.settings.minSquadSize
  );
}

function finalizeLocalUnsold(rec: LocalSoloRecord, player: Player, now: number) {
  rec.state.unsoldCount++;
  rec.state.unsoldPlayers.push(player);
  rec.state.lastGavel = {
    type: "UNSOLD",
    player,
    isMarquee: false,
    timestamp: now,
  };
  rec.state.timerRemainingMs = 0;
  rec.bidDeadlineAt = null;
  rec.nextAIBidAt = null;
  rec.nextAIBidTeamId = null;
  rec.gavelEndsAt = now + GAVEL_DURATION_MS;
  rec.state.bidHistory.unshift(
    makeLog({
      type: "unsold",
      playerName: player.name,
      message: `UNSOLD — ${player.name} (${formatINR(player.basePrice)} base) passes.`,
    })
  );
  rec.state.bidHistory = rec.state.bidHistory.slice(0, 120);
}

function resolveLocalLot(rec: LocalSoloRecord, now: number) {
  const player = rec.state.currentPlayer;
  if (!player) return;

  if (
    rec.state.highestBidder &&
    rec.state.currentBid > 0 &&
    player.previousTeam &&
    player.previousTeam !== rec.state.highestBidder
  ) {
    const rtmTeam = rec.state.teams[player.previousTeam];
    const maxAff = getMaxAffordableBid(rtmTeam, rec.state.settings);
    const canUse =
      rtmTeam.rtmCardsRemaining > 0 &&
      rtmTeam.squad.length < rec.state.settings.maxSquadSize &&
      (!player.isOverseas ||
        rtmTeam.overseasCount < rec.state.settings.maxOverseas) &&
      rec.state.currentBid <= maxAff;

    if (canUse) {
      const rtmState: RTMState = {
        stage: "awaiting_rtm_decision",
        player,
        rtmTeamId: player.previousTeam,
        winningTeamId: rec.state.highestBidder,
        originalBidLakhs: rec.state.currentBid,
        currentPriceLakhs: rec.state.currentBid,
        counterRaised: false,
        timerRemainingMs: RTM_DECISION_MS,
        timerTotalMs: RTM_DECISION_MS,
      };
      rec.state.rtmState = rtmState;
      rec.state.timerRemainingMs = 0;
      rec.bidDeadlineAt = null;
      rec.nextAIBidAt = null;
      rec.nextAIBidTeamId = null;
      rec.rtmDeadlineAt = now + RTM_DECISION_MS;
      rec.state.bidHistory.unshift(
        makeLog({
          type: "rtm",
          teamId: player.previousTeam,
          playerName: player.name,
          amountLakhs: rec.state.currentBid,
          message: `RTM WINDOW! ${player.previousTeam} can match ${formatINR(rec.state.currentBid)} for ${player.name}.`,
        })
      );
      scheduleAIRTM(rec, now);
      return;
    }
  }

  if (rec.state.highestBidder && rec.state.currentBid > 0) {
    finalizeLocalSale(
      rec,
      player,
      rec.state.highestBidder,
      rec.state.currentBid,
      false,
      now
    );
  } else {
    finalizeLocalUnsold(rec, player, now);
  }
}

export function createLocalSoloRoom(params: {
  hostClientId: string;
  hostName: string;
  hostTeamId: TeamId;
  settings?: Partial<RoomSettings>;
}): LocalSoloRecord {
  const code = generateRoomCode();
  const pool = buildShuffledPool();
  const partial = params.settings || {};

  const settings: RoomSettings = {
    roomName: (partial.roomName || `${params.hostTeamId} Solo Mega Auction`)
      .trim()
      .slice(0, 48),
    bidTimerSeconds: Math.min(
      15,
      Math.max(5, Math.round(partial.bidTimerSeconds ?? 8))
    ),
    snipeProtection: Boolean(partial.snipeProtection),
    purseLakhs: Math.max(
      4000,
      Math.min(25000, Math.round(partial.purseLakhs ?? 12000))
    ),
    rtmCardsPerTeam: Math.min(
      3,
      Math.max(0, Math.round(partial.rtmCardsPerTeam ?? 2))
    ),
    squadMode: "standard",
    minSquadSize: 18,
    maxSquadSize: 25,
    maxOverseas: Math.min(
      8,
      Math.max(4, Math.round(partial.maxOverseas ?? 8))
    ),
  };

  const teams = {} as Record<TeamId, RoomTeamState>;
  const safeHost = (params.hostName || "Captain").trim().slice(0, 24);
  for (const id of TEAM_IDS) {
    const isHuman = id === params.hostTeamId;
    teams[id] = {
      teamId: id,
      controllerType: isHuman ? "human" : "ai",
      managerName: isHuman ? safeHost : `${id} AI Director`,
      socketId: isHuman ? params.hostClientId : null,
      connected: true,
      purseRemaining: settings.purseLakhs,
      initialPurse: settings.purseLakhs,
      rtmCardsRemaining: settings.rtmCardsPerTeam,
      squad: [],
      overseasCount: 0,
    };
  }

  const now = Date.now();
  const state: RoomState = {
    code,
    hostSocketId: params.hostClientId,
    hostName: safeHost,
    settings,
    phase: "live",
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
        message: `Solo Arena LIVE (0ms Local Mode)! ${safeHost} leads ${IPL_TEAMS[params.hostTeamId].name} vs 9 Smart AI Directors.`,
      }),
    ],
    chatMessages: [],
    upcomingQueue: pool.slice(0, 12),
    totalPlayersInPool: pool.length,
    soldCount: 0,
    unsoldCount: 0,
    unsoldPlayers: [],
    lastGavel: null,
    playingXIs: {},
    canUnlockPostAuction: false,
    createdAt: now,
    updatedAt: now,
  };

  const rec: LocalSoloRecord = {
    state,
    pool,
    acceleratedRoundUsed: false,
    bidDeadlineAt: null,
    gavelEndsAt: null,
    rtmDeadlineAt: null,
    nextAIBidAt: null,
    nextAIBidTeamId: null,
    nextAIRTMAt: null,
  };

  advanceNextPlayer(rec, now);
  saveLocalSoloRecord(rec);
  return rec;
}

export function applyLocalBid(
  rec: LocalSoloRecord,
  teamId: TeamId,
  now = Date.now()
): { ok: boolean; error?: string } {
  if (
    rec.state.phase !== "live" ||
    rec.gavelEndsAt !== null ||
    rec.state.rtmState !== null ||
    !rec.state.currentPlayer
  ) {
    return { ok: false, error: "Bidding is not open right now." };
  }
  const team = rec.state.teams[teamId];
  const elig = checkBidEligibility(
    team,
    rec.state.currentPlayer,
    rec.state.currentBid,
    rec.state.highestBidder,
    rec.state.settings
  );
  if (!elig.allowed) return { ok: false, error: elig.reason };

  const hadPrior = rec.state.highestBidder !== null;
  const newBid = getNextBidAmount(
    rec.state.currentBid,
    rec.state.currentPlayer.basePrice,
    hadPrior
  );
  rec.state.currentBid = newBid;
  rec.state.highestBidder = teamId;

  const fullMs = rec.state.settings.bidTimerSeconds * 1000;
  const curRem = rec.bidDeadlineAt
    ? Math.max(0, rec.bidDeadlineAt - now)
    : fullMs;
  const nextRem =
    rec.state.settings.snipeProtection && hadPrior
      ? Math.max(curRem, Math.min(fullMs, 4000))
      : fullMs;

  rec.state.timerTotalMs = fullMs;
  rec.state.timerRemainingMs = nextRem;
  rec.bidDeadlineAt = now + nextRem;

  rec.state.bidHistory.unshift(
    makeLog({
      type: "bid",
      teamId,
      managerName: team.managerName,
      isAI: team.controllerType === "ai",
      playerName: rec.state.currentPlayer.name,
      amountLakhs: newBid,
      message: `${teamId} bids ${formatINR(newBid)} for ${rec.state.currentPlayer.name}`,
    })
  );
  rec.state.bidHistory = rec.state.bidHistory.slice(0, 120);
  scheduleAI(rec, now);
  rec.state.updatedAt = now;
  return { ok: true };
}

/**
 * Instant Pass: Human is not interested in this player — resolve immediately among AI teams!
 */
export function passLocalLot(rec: LocalSoloRecord, now = Date.now()) {
  const player = rec.state.currentPlayer;
  if (!player || rec.gavelEndsAt !== null || rec.state.rtmState !== null) return;

  // Evaluate all AI teams for this player so it goes to a realistic AI buyer (or UNSOLD)
  const valuations: { teamId: TeamId; val: number }[] = [];
  for (const t of Object.values(rec.state.teams)) {
    if (t.controllerType !== "ai") continue;
    const elig = checkBidEligibility(
      t,
      player,
      rec.state.currentBid,
      rec.state.highestBidder,
      rec.state.settings
    );
    if (!elig.allowed) continue;
    const val = computeAIValuationLakhs(t, player, rec.state.settings, rec.state.code);
    if (val >= elig.nextBid) valuations.push({ teamId: t.teamId, val });
  }

  if (valuations.length > 0) {
    valuations.sort((a, b) => b.val - a.val);
    const top = valuations[0];
    const second = valuations[1];
    const minPrice = getNextBidAmount(
      rec.state.currentBid,
      player.basePrice,
      rec.state.highestBidder !== null
    );
    const price = second
      ? Math.min(top.val, Math.max(minPrice, second.val + 25))
      : minPrice;
    const rounded = Math.round(price / 5) * 5;
    rec.state.highestBidder = top.teamId;
    rec.state.currentBid = rounded;
  }

  resolveLocalLot(rec, now);
  saveLocalSoloRecord(rec);
}

export function respondLocalRTM(
  rec: LocalSoloRecord,
  accept: boolean,
  now = Date.now()
) {
  const rtm = rec.state.rtmState;
  if (!rtm) return;
  const rtmTeam = rec.state.teams[rtm.rtmTeamId];
  rec.nextAIRTMAt = null;

  if (rtm.stage === "awaiting_rtm_decision") {
    if (!accept) {
      finalizeLocalSale(rec, rtm.player, rtm.winningTeamId, rtm.originalBidLakhs, false, now);
      return;
    }
    const winTeam = rec.state.teams[rtm.winningTeamId];
    const maxWin = getMaxAffordableBid(winTeam, rec.state.settings);
    if (maxWin < rtm.originalBidLakhs + 25) {
      rtmTeam.rtmCardsRemaining = Math.max(0, rtmTeam.rtmCardsRemaining - 1);
      finalizeLocalSale(rec, rtm.player, rtm.rtmTeamId, rtm.originalBidLakhs, true, now);
      return;
    }
    rtm.stage = "awaiting_counter_raise";
    rtm.timerRemainingMs = RTM_DECISION_MS;
    rtm.timerTotalMs = RTM_DECISION_MS;
    rec.rtmDeadlineAt = now + RTM_DECISION_MS;
    scheduleAIRTM(rec, now);
    return;
  }

  if (accept) {
    rtmTeam.rtmCardsRemaining = Math.max(0, rtmTeam.rtmCardsRemaining - 1);
    finalizeLocalSale(rec, rtm.player, rtm.rtmTeamId, rtm.currentPriceLakhs, true, now);
  } else {
    finalizeLocalSale(rec, rtm.player, rtm.winningTeamId, rtm.currentPriceLakhs, false, now);
  }
}

export function submitLocalRTMCounterRaise(
  rec: LocalSoloRecord,
  amountLakhs: number | null,
  now = Date.now()
) {
  const rtm = rec.state.rtmState;
  if (!rtm || rtm.stage !== "awaiting_counter_raise") return;
  const rtmTeam = rec.state.teams[rtm.rtmTeamId];
  rec.nextAIRTMAt = null;

  if (amountLakhs === null || amountLakhs <= rtm.originalBidLakhs) {
    rtmTeam.rtmCardsRemaining = Math.max(0, rtmTeam.rtmCardsRemaining - 1);
    finalizeLocalSale(rec, rtm.player, rtm.rtmTeamId, rtm.originalBidLakhs, true, now);
    return;
  }

  const rounded = Math.round(amountLakhs / 25) * 25;
  rtm.currentPriceLakhs = rounded;
  rtm.counterRaised = true;
  rec.state.currentBid = rounded;

  const maxRtm = getMaxAffordableBid(rtmTeam, rec.state.settings);
  if (rounded > maxRtm) {
    finalizeLocalSale(rec, rtm.player, rtm.winningTeamId, rounded, false, now);
    return;
  }

  rtm.stage = "awaiting_rtm_final";
  rtm.timerRemainingMs = RTM_DECISION_MS;
  rtm.timerTotalMs = RTM_DECISION_MS;
  rec.rtmDeadlineAt = now + RTM_DECISION_MS;
  scheduleAIRTM(rec, now);
}

export function tickLocalSoloRoom(rec: LocalSoloRecord, now = Date.now()): boolean {
  if (rec.state.phase !== "live") return false;
  let persist = false;

  if (rec.gavelEndsAt !== null) {
    if (now >= rec.gavelEndsAt) {
      advanceNextPlayer(rec, now);
      persist = true;
    }
    if (persist) saveLocalSoloRecord(rec);
    return true;
  }

  if (rec.state.rtmState && rec.rtmDeadlineAt !== null) {
    if (rec.nextAIRTMAt !== null && now >= rec.nextAIRTMAt) {
      const rtm = rec.state.rtmState;
      if (rtm.stage === "awaiting_counter_raise") {
        const raiseTo = evaluateAIRTMCounterRaise(
          rec.state.teams[rtm.winningTeamId],
          rtm.player,
          rtm.originalBidLakhs,
          rec.state.settings,
          rec.state.code
        );
        submitLocalRTMCounterRaise(rec, raiseTo, now);
      } else {
        const acc = evaluateAIRTMDecision(
          rec.state.teams[rtm.rtmTeamId],
          rtm.player,
          rtm.currentPriceLakhs,
          rec.state.settings,
          rec.state.code,
          rtm.stage === "awaiting_rtm_final"
        );
        respondLocalRTM(rec, acc, now);
      }
      saveLocalSoloRecord(rec);
      return true;
    }

    if (now >= rec.rtmDeadlineAt) {
      if (rec.state.rtmState.stage === "awaiting_counter_raise") {
        submitLocalRTMCounterRaise(rec, null, now);
      } else {
        respondLocalRTM(rec, false, now);
      }
      saveLocalSoloRecord(rec);
      return true;
    }

    rec.state.rtmState.timerRemainingMs = Math.max(0, rec.rtmDeadlineAt - now);
    return true;
  }

  if (!rec.state.currentPlayer || rec.bidDeadlineAt === null) return false;

  if (
    rec.nextAIBidAt !== null &&
    rec.nextAIBidTeamId !== null &&
    rec.nextAIBidAt <= rec.bidDeadlineAt &&
    now >= rec.nextAIBidAt
  ) {
    const aiTeam = rec.nextAIBidTeamId;
    rec.nextAIBidAt = null;
    rec.nextAIBidTeamId = null;
    applyLocalBid(rec, aiTeam, now);
    return true;
  }

  if (now >= rec.bidDeadlineAt) {
    resolveLocalLot(rec, now);
    saveLocalSoloRecord(rec);
    return true;
  }

  rec.state.timerRemainingMs = Math.max(0, rec.bidDeadlineAt - now);
  return true;
}

export function toggleLocalPause(rec: LocalSoloRecord, now = Date.now()) {
  if (rec.state.phase === "live") {
    rec.state.phase = "paused";
    rec.bidDeadlineAt = null;
    rec.rtmDeadlineAt = null;
    rec.nextAIBidAt = null;
    rec.nextAIRTMAt = null;
  } else if (rec.state.phase === "paused") {
    rec.state.phase = "live";
    if (rec.state.rtmState) {
      rec.rtmDeadlineAt = now + Math.max(2000, rec.state.rtmState.timerRemainingMs);
      scheduleAIRTM(rec, now);
    } else if (rec.state.currentPlayer) {
      rec.bidDeadlineAt = now + Math.max(2000, rec.state.timerRemainingMs);
      scheduleAI(rec, now);
    }
  }
  saveLocalSoloRecord(rec);
}

export function fastFinishLocal(rec: LocalSoloRecord, now = Date.now()) {
  const remaining: Player[] = [];
  if (rec.state.currentPlayer && !rec.gavelEndsAt) {
    remaining.push(rec.state.currentPlayer);
  }
  for (let i = rec.state.currentPlayerIndex + 1; i < rec.pool.length; i++) {
    remaining.push(rec.pool[i]);
  }

  const ffRes = simulateFastForwardAuction({
    teams: Object.values(rec.state.teams).filter((t) => t.controllerType !== "unclaimed"),
    remainingPool: remaining,
    unsoldPool: [...rec.state.unsoldPlayers],
    settings: rec.state.settings,
    roomCode: rec.state.code,
    now,
  });

  rec.state.soldCount += ffRes.soldDelta;
  rec.state.unsoldCount += ffRes.unsoldDelta;
  rec.state.unsoldPlayers = ffRes.remainingUnsold;

  completeLocal(
    rec,
    "Auto-completed remaining auction lots with Role-Balanced AI Simulation."
  );
  saveLocalSoloRecord(rec);
}

export function addLocalChat(
  rec: LocalSoloRecord,
  senderName: string,
  teamId: TeamId | null,
  text: string
) {
  const cleaned = text.trim().slice(0, 240);
  if (!cleaned) return;
  const msg: ChatMessage = {
    id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    senderName,
    teamId,
    text: cleaned,
  };
  rec.state.chatMessages.push(msg);
  if (rec.state.chatMessages.length > 100) {
    rec.state.chatMessages = rec.state.chatMessages.slice(-100);
  }
  saveLocalSoloRecord(rec);
}

export function saveLocalXI(rec: LocalSoloRecord, config: PlayingXIConfig) {
  rec.state.playingXIs[config.teamId] = config;
  saveLocalSoloRecord(rec);
}

export function saveLocalMatchResult(rec: LocalSoloRecord, match: MatchResult) {
  rec.state.latestMatch = match;
  rec.state.updatedAt = Date.now();
  saveLocalSoloRecord(rec);
}

export function startLocalDuel(
  rec: LocalSoloRecord,
  teamA: TeamId,
  teamB: TeamId,
  format: "single" | "bo3" | "bo5",
  pitch: PitchCondition
) {
  rec.state.liveDuel = startLiveDuel(rec.state, teamA, teamB, format, pitch);
  rec.state.updatedAt = Date.now();
  saveLocalSoloRecord(rec);
}

export function lockLocalDuelXI(
  rec: LocalSoloRecord,
  config: PlayingXIConfig
) {
  if (!rec.state.liveDuel) return;
  rec.state.liveDuel = lockDuelXIForTeam(
    rec.state,
    rec.state.liveDuel,
    config.teamId,
    config
  );
  rec.state.updatedAt = Date.now();
  saveLocalSoloRecord(rec);
}

export function callLocalDuelToss(
  rec: LocalSoloRecord,
  decision: "bat" | "bowl"
) {
  if (!rec.state.liveDuel) return;
  rec.state.liveDuel = submitDuelTossDecision(
    rec.state,
    rec.state.liveDuel,
    decision
  );
  rec.state.updatedAt = Date.now();
  saveLocalSoloRecord(rec);
}

export function nextLocalDuelGame(
  rec: LocalSoloRecord,
  nextPitch?: PitchCondition
) {
  if (!rec.state.liveDuel) return;
  rec.state.liveDuel = advanceDuelNextGame(
    rec.state,
    rec.state.liveDuel,
    nextPitch
  );
  rec.state.updatedAt = Date.now();
  saveLocalSoloRecord(rec);
}

export function rematchLocalDuel(
  rec: LocalSoloRecord,
  format?: "single" | "bo3" | "bo5",
  pitch?: PitchCondition
) {
  if (!rec.state.liveDuel) return;
  const cur = rec.state.liveDuel;
  rec.state.liveDuel = startLiveDuel(
    rec.state,
    cur.teamA,
    cur.teamB,
    format || cur.format,
    pitch || cur.pitchCondition
  );
  rec.state.updatedAt = Date.now();
  saveLocalSoloRecord(rec);
}

export function resetLocalDuel(rec: LocalSoloRecord) {
  rec.state.liveDuel = null;
  rec.state.updatedAt = Date.now();
  saveLocalSoloRecord(rec);
}

export function createLocalCustomSeriesRoom(params: {
  hostClientId: string;
  hostName: string;
  hostTeamId: TeamId;
  seriesFormat?: "single" | "bo3" | "bo5";
}): LocalSoloRecord {
  const code = generateRoomCode();
  const pool = buildShuffledPool();
  const seriesFormat = params.seriesFormat || "bo3";
  const settings: RoomSettings = {
    roomName: `${params.hostTeamId} Custom XI Series`,
    bidTimerSeconds: 10,
    snipeProtection: false,
    purseLakhs: 12000,
    rtmCardsPerTeam: 0,
    squadMode: "standard",
    auctionMode: "custom_series",
    seriesFormat,
    minSquadSize: 11,
    maxSquadSize: 15,
    maxOverseas: 8,
  };

  const teams = {} as Record<TeamId, RoomTeamState>;
  const safeHost = (params.hostName || "Captain").trim().slice(0, 24);
  for (const id of TEAM_IDS) {
    const isHuman = id === params.hostTeamId;
    teams[id] = {
      teamId: id,
      controllerType: isHuman ? "human" : "unclaimed",
      managerName: isHuman ? safeHost : "Open Slot",
      socketId: isHuman ? params.hostClientId : null,
      connected: isHuman,
      purseRemaining: settings.purseLakhs,
      initialPurse: settings.purseLakhs,
      rtmCardsRemaining: 0,
      squad: [],
      overseasCount: 0,
    };
  }

  const now = Date.now();
  const state: RoomState = {
    code,
    hostSocketId: params.hostClientId,
    hostName: safeHost,
    settings,
    phase: "custom_builder",
    teams,
    currentPlayerIndex: -1,
    currentPlayer: null,
    currentBid: 0,
    highestBidder: null,
    timerRemainingMs: 0,
    timerTotalMs: 0,
    rtmState: null,
    bidHistory: [],
    chatMessages: [],
    upcomingQueue: [],
    totalPlayersInPool: pool.length,
    soldCount: 0,
    unsoldCount: 0,
    unsoldPlayers: [],
    lastGavel: null,
    playingXIs: {},
    liveDuel: null,
    customBuilder: createInitialCustomBuilder(seriesFormat, "dew"),
    canUnlockPostAuction: false,
    createdAt: now,
    updatedAt: now,
  };

  const rec: LocalSoloRecord = {
    state,
    pool,
    acceleratedRoundUsed: false,
    bidDeadlineAt: null,
    gavelEndsAt: null,
    rtmDeadlineAt: null,
    nextAIBidAt: null,
    nextAIBidTeamId: null,
    nextAIRTMAt: null,
  };
  saveLocalSoloRecord(rec);
  return rec;
}

export function addLocalCustomPlayer(rec: LocalSoloRecord, player: Player) {
  if (!rec.state.customBuilder) return;
  rec.state.customBuilder.customPlayers.push({
    ...player,
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  });
  saveLocalSoloRecord(rec);
}

export function lockLocalCustomSquad(
  rec: LocalSoloRecord,
  params: Parameters<typeof lockCustomSquad>[2]
) {
  const res = lockCustomSquad(rec.state, rec.pool, params, Date.now());
  if (res.ok) saveLocalSoloRecord(rec);
  return res;
}

export function unlockLocalCustomSquad(rec: LocalSoloRecord, teamId: TeamId) {
  unlockCustomSquad(rec.state, teamId);
  saveLocalSoloRecord(rec);
}

export function fillLocalAIRival(rec: LocalSoloRecord, rivalTeamId: TeamId) {
  const res = autoBuildAndLockAIRival(rec.state, rec.pool, rivalTeamId, Date.now());
  if (res.ok) saveLocalSoloRecord(rec);
  return res;
}
