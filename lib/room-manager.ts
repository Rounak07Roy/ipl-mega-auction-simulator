import fs from "fs";
import path from "path";
import {
  AuctionPhase,
  BidLogEntry,
  BoughtPlayer,
  ChatMessage,
  GavelEvent,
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
} from "./ai-bidder";

type BroadcastFn = (roomCode: string, state: RoomState) => void;

interface InternalRoom {
  state: RoomState;
  pool: Player[];
  acceleratedRoundUsed: boolean;
  tickInterval: ReturnType<typeof setInterval> | null;
  aiTimeout: ReturnType<typeof setTimeout> | null;
  gavelTimeout: ReturnType<typeof setTimeout> | null;
  lastTickAt: number;
  inGavelTransition: boolean;
  participants: Map<string, { name: string; teamId: TeamId | null }>;
}

interface PersistedRoomSnapshot {
  state: RoomState;
  pool: Player[];
  acceleratedRoundUsed: boolean;
}

const ROOMS_STORE_PATH = path.join(process.cwd(), "data", "rooms-store.json");
const RTM_DECISION_MS = 10000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const DEFAULT_SETTINGS: RoomSettings = {
  roomName: "IPL Mega Auction 2026",
  bidTimerSeconds: 10,
  snipeProtection: false,
  purseLakhs: 12000,
  rtmCardsPerTeam: 2,
  squadMode: "standard",
  minSquadSize: 18,
  maxSquadSize: 25,
  maxOverseas: 8,
};

function createInitialTeams(settings: RoomSettings): Record<TeamId, RoomTeamState> {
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

function makeLog(entry: Omit<BidLogEntry, "id" | "timestamp">): BidLogEntry {
  return {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
  };
}

export class AuctionRoomManager {
  private rooms = new Map<string, InternalRoom>();
  private broadcast: BroadcastFn = () => {};
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.hydrateFromDisk();
  }

  setBroadcaster(fn: BroadcastFn) {
    this.broadcast = fn;
  }

  getRoomState(code: string): RoomState | null {
    return this.rooms.get(code.toUpperCase())?.state ?? null;
  }

  listActiveRooms(): {
    code: string;
    name: string;
    phase: AuctionPhase;
    humans: number;
    soldCount: number;
    updatedAt: number;
  }[] {
    const out: {
      code: string;
      name: string;
      phase: AuctionPhase;
      humans: number;
      soldCount: number;
      updatedAt: number;
    }[] = [];
    for (const room of this.rooms.values()) {
      const humans = Object.values(room.state.teams).filter(
        (t) => t.controllerType === "human"
      ).length;
      out.push({
        code: room.state.code,
        name: room.state.settings.roomName,
        phase: room.state.phase,
        humans,
        soldCount: room.state.soldCount,
        updatedAt: room.state.updatedAt || room.state.createdAt,
      });
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12);
  }

  createRoom(
    hostSocketId: string,
    hostName: string,
    hostTeamId: TeamId,
    partialSettings?: Partial<RoomSettings>
  ): RoomState {
    let code = generateRoomCode();
    while (this.rooms.has(code)) {
      code = generateRoomCode();
    }

    const dataset = loadPlayersDataset();
    const pool = buildAuctionOrderPool(dataset.players);

    const settings: RoomSettings = {
      roomName: (partialSettings?.roomName || DEFAULT_SETTINGS.roomName)
        .trim()
        .slice(0, 48),
      bidTimerSeconds: Math.min(
        15,
        Math.max(5, Math.round(partialSettings?.bidTimerSeconds ?? 10))
      ),
      snipeProtection: Boolean(partialSettings?.snipeProtection),
      purseLakhs: Math.max(
        4000,
        Math.min(25000, Math.round(partialSettings?.purseLakhs ?? 12000))
      ),
      rtmCardsPerTeam: Math.min(
        3,
        Math.max(0, Math.round(partialSettings?.rtmCardsPerTeam ?? 2))
      ),
      squadMode: "standard",
      minSquadSize: 18,
      maxSquadSize: 25,
      maxOverseas: Math.min(
        8,
        Math.max(4, Math.round(partialSettings?.maxOverseas ?? 8))
      ),
    };

    const teams = createInitialTeams(settings);

    const safeHostName = (hostName || "Auction Host").trim().slice(0, 24);
    teams[hostTeamId] = {
      ...teams[hostTeamId],
      controllerType: "human",
      managerName: safeHostName,
      socketId: hostSocketId,
      connected: true,
    };

    const now = Date.now();
    const state: RoomState = {
      code,
      hostSocketId,
      hostName: safeHostName,
      settings,
      phase: "lobby",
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
          message: `${safeHostName} created room "${settings.roomName}" and claimed ${IPL_TEAMS[hostTeamId].name}.`,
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

    const internal: InternalRoom = {
      state,
      pool,
      acceleratedRoundUsed: false,
      tickInterval: null,
      aiTimeout: null,
      gavelTimeout: null,
      lastTickAt: now,
      inGavelTransition: false,
      participants: new Map([
        [hostSocketId, { name: safeHostName, teamId: hostTeamId }],
      ]),
    };

    this.rooms.set(code, internal);
    this.scheduleSaveToDisk();
    return state;
  }

  createSoloDemoRoom(
    hostSocketId: string,
    hostName: string,
    hostTeamId: TeamId,
    partialSettings?: Partial<RoomSettings>
  ): RoomState {
    const state = this.createRoom(
      hostSocketId,
      hostName || "You (Host)",
      hostTeamId,
      {
        roomName: partialSettings?.roomName || "Solo Mega Auction Arena",
        bidTimerSeconds: partialSettings?.bidTimerSeconds ?? 8,
        snipeProtection: partialSettings?.snipeProtection ?? false,
        purseLakhs: partialSettings?.purseLakhs ?? 12000,
        rtmCardsPerTeam: partialSettings?.rtmCardsPerTeam ?? 2,
        squadMode: "standard",
        maxOverseas: partialSettings?.maxOverseas ?? 8,
      }
    );
    this.startAuction(state.code, hostSocketId);
    return this.rooms.get(state.code)!.state;
  }

  joinRoom(
    rawCode: string,
    socketId: string,
    playerName: string,
    preferredTeamId?: TeamId
  ): { state?: RoomState; error?: string; assignedTeamId?: TeamId | null } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return {
        error: `Room "${code}" not found. Check the 6-character code or create a new room.`,
      };
    }

    const safeName = (playerName || "Manager").trim().slice(0, 24);
    let assignedTeamId: TeamId | null = null;

    for (const t of Object.values(room.state.teams)) {
      if (t.socketId === socketId) {
        t.connected = true;
        assignedTeamId = t.teamId;
        break;
      }
    }

    // Reclaim disconnected human team (including after server restart!)
    if (!assignedTeamId) {
      for (const t of Object.values(room.state.teams)) {
        if (
          t.controllerType === "human" &&
          !t.connected &&
          t.managerName.toLowerCase() === safeName.toLowerCase()
        ) {
          t.socketId = socketId;
          t.connected = true;
          assignedTeamId = t.teamId;
          if (room.state.hostName.toLowerCase() === safeName.toLowerCase()) {
            room.state.hostSocketId = socketId;
          }
          break;
        }
      }
    }

    // If host rejoined after a restart with same name even if team was different
    if (room.state.hostName.toLowerCase() === safeName.toLowerCase()) {
      const hostTeamDisconnected = Object.values(room.state.teams).every(
        (t) => t.socketId !== room.state.hostSocketId || !t.connected
      );
      if (hostTeamDisconnected) {
        room.state.hostSocketId = socketId;
      }
    }

    if (!assignedTeamId && preferredTeamId && room.state.phase === "lobby") {
      const target = room.state.teams[preferredTeamId];
      if (target && target.controllerType === "unclaimed") {
        target.controllerType = "human";
        target.managerName = safeName;
        target.socketId = socketId;
        target.connected = true;
        assignedTeamId = preferredTeamId;
      }
    }

    room.participants.set(socketId, { name: safeName, teamId: assignedTeamId });
    this.emitRoom(room);
    return { state: room.state, assignedTeamId };
  }

  claimTeam(
    rawCode: string,
    socketId: string,
    teamId: TeamId,
    playerName: string
  ): { state?: RoomState; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { error: "Room not found" };

    const target = room.state.teams[teamId];
    if (!target) return { error: "Invalid team" };

    const isLobby = room.state.phase === "lobby";
    if (target.controllerType === "human" && target.socketId !== socketId && target.connected) {
      return {
        error: `${IPL_TEAMS[teamId].shortName} is already controlled by ${target.managerName}.`,
      };
    }

    const safeName = (playerName || "Manager").trim().slice(0, 24);

    for (const t of Object.values(room.state.teams)) {
      if (t.socketId === socketId && t.teamId !== teamId) {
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
    target.managerName = safeName;
    target.socketId = socketId;
    target.connected = true;

    room.participants.set(socketId, { name: safeName, teamId });
    room.state.bidHistory.unshift(
      makeLog({
        type: "system",
        teamId,
        managerName: safeName,
        message: `${safeName} took charge of ${IPL_TEAMS[teamId].name}.`,
      })
    );
    room.state.bidHistory = room.state.bidHistory.slice(0, 120);

    this.scheduleSaveToDisk();
    this.emitRoom(room);
    return { state: room.state };
  }

  addChatMessage(
    rawCode: string,
    socketId: string,
    senderName: string,
    text: string
  ): { ok: boolean; message?: ChatMessage; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: "Room not found" };

    const cleaned = text.trim().slice(0, 240);
    if (!cleaned) return { ok: false, error: "Empty message" };

    const team = Object.values(room.state.teams).find(
      (t) => t.controllerType === "human" && t.socketId === socketId
    );
    const msg: ChatMessage = {
      id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      senderName: (senderName || team?.managerName || "Manager").trim().slice(0, 24),
      teamId: team?.teamId ?? null,
      text: cleaned,
    };

    room.state.chatMessages.push(msg);
    if (room.state.chatMessages.length > 100) {
      room.state.chatMessages = room.state.chatMessages.slice(-100);
    }

    this.scheduleSaveToDisk();
    this.emitRoom(room);
    return { ok: true, message: msg };
  }

  startAuction(
    rawCode: string,
    hostSocketId: string
  ): { state?: RoomState; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { error: "Room not found" };
    if (room.state.hostSocketId !== hostSocketId) {
      return { error: "Only the room host can start the auction." };
    }
    if (room.state.phase !== "lobby") {
      return { error: "Auction has already started." };
    }

    let aiCount = 0;
    for (const t of Object.values(room.state.teams)) {
      if (t.controllerType === "unclaimed") {
        t.controllerType = "ai";
        t.managerName = `${t.teamId} AI Director`;
        t.socketId = null;
        t.connected = true;
        aiCount++;
      }
    }

    room.state.phase = "live";
    room.state.bidHistory.unshift(
      makeLog({
        type: "system",
        message: `Auction LIVE! ${aiCount} unclaimed franchise${aiCount === 1 ? "" : "s"} auto-assigned to AI Directors.`,
      })
    );

    this.advanceToNextPlayer(room);
    this.startRoomLoop(room);
    this.scheduleSaveToDisk();
    this.emitRoom(room);
    return { state: room.state };
  }

  placeBid(
    rawCode: string,
    teamId: TeamId,
    actorSocketId: string | "AI"
  ): { ok: boolean; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: "Room not found" };
    if (
      room.state.phase !== "live" ||
      room.inGavelTransition ||
      room.state.rtmState !== null ||
      !room.state.currentPlayer
    ) {
      return { ok: false, error: "Bidding is not currently open." };
    }

    const team = room.state.teams[teamId];
    if (!team) return { ok: false, error: "Invalid team." };

    if (actorSocketId !== "AI") {
      if (team.controllerType !== "human" || team.socketId !== actorSocketId) {
        return { ok: false, error: "You do not control this franchise." };
      }
    } else if (team.controllerType !== "ai") {
      return { ok: false, error: "Team is no longer AI controlled." };
    }

    const eligibility = checkBidEligibility(
      team,
      room.state.currentPlayer,
      room.state.currentBid,
      room.state.highestBidder,
      room.state.settings
    );
    if (!eligibility.allowed) {
      return { ok: false, error: eligibility.reason };
    }

    const hadPriorBid = room.state.highestBidder !== null;
    const newBid = getNextBidAmount(
      room.state.currentBid,
      room.state.currentPlayer.basePrice,
      hadPriorBid
    );

    room.state.currentBid = newBid;
    room.state.highestBidder = teamId;

    const fullMs = room.state.settings.bidTimerSeconds * 1000;
    if (room.state.settings.snipeProtection && hadPriorBid) {
      room.state.timerRemainingMs = Math.max(
        room.state.timerRemainingMs,
        Math.min(fullMs, 4000)
      );
    } else {
      room.state.timerRemainingMs = fullMs;
    }
    room.state.timerTotalMs = fullMs;
    room.lastTickAt = Date.now();

    room.state.bidHistory.unshift(
      makeLog({
        type: "bid",
        teamId,
        managerName: team.managerName,
        isAI: team.controllerType === "ai",
        playerName: room.state.currentPlayer.name,
        amountLakhs: newBid,
        message: `${teamId} bids ${formatINR(newBid)} for ${room.state.currentPlayer.name}`,
      })
    );
    room.state.bidHistory = room.state.bidHistory.slice(0, 120);

    this.clearAITimeout(room);
    this.scheduleNextAIBid(room);
    this.emitRoom(room);
    return { ok: true };
  }

  /**
   * Right to Match (RTM) decision by the player's previous franchise:
   * - In `awaiting_rtm_decision`: accept -> move to counter-raise window for winning team; decline -> sell to winning team.
   * - In `awaiting_rtm_final`: accept -> RTM team wins at raised price & consumes 1 RTM card; decline -> winning team wins at raised price.
   */
  respondRTM(
    rawCode: string,
    actorSocketId: string | "AI",
    accept: boolean
  ): { ok: boolean; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room || !room.state.rtmState) {
      return { ok: false, error: "No active RTM window." };
    }

    const rtm = room.state.rtmState;
    if (
      rtm.stage !== "awaiting_rtm_decision" &&
      rtm.stage !== "awaiting_rtm_final"
    ) {
      return { ok: false, error: "Not waiting on RTM franchise decision." };
    }

    const rtmTeam = room.state.teams[rtm.rtmTeamId];
    if (actorSocketId !== "AI") {
      if (rtmTeam.controllerType !== "human" || rtmTeam.socketId !== actorSocketId) {
        return { ok: false, error: `Only ${rtm.rtmTeamId} can make this RTM decision.` };
      }
    }

    this.clearAITimeout(room);

    if (rtm.stage === "awaiting_rtm_decision") {
      if (!accept) {
        room.state.bidHistory.unshift(
          makeLog({
            type: "rtm",
            teamId: rtm.rtmTeamId,
            playerName: rtm.player.name,
            message: `${rtm.rtmTeamId} declined RTM for ${rtm.player.name}.`,
          })
        );
        room.state.rtmState = null;
        this.finalizeSale(room, rtm.player, rtm.winningTeamId, rtm.originalBidLakhs, false);
        return { ok: true };
      }

      // RTM Exercised! Check if winningTeam can make a counter-raise
      const winningTeam = room.state.teams[rtm.winningTeamId];
      const maxWinBid = getMaxAffordableBid(winningTeam, room.state.settings);
      const minRaise = rtm.originalBidLakhs + 25;

      room.state.bidHistory.unshift(
        makeLog({
          type: "rtm",
          teamId: rtm.rtmTeamId,
          playerName: rtm.player.name,
          amountLakhs: rtm.originalBidLakhs,
          message: `RTM CARD PLAYED! ${rtm.rtmTeamId} matches ${formatINR(rtm.originalBidLakhs)} for ${rtm.player.name}! ${rtm.winningTeamId} gets one final raise.`,
        })
      );

      if (maxWinBid < minRaise) {
        // Winning team cannot raise further -> RTM team wins immediately!
        rtmTeam.rtmCardsRemaining = Math.max(0, rtmTeam.rtmCardsRemaining - 1);
        room.state.rtmState = null;
        this.finalizeSale(room, rtm.player, rtm.rtmTeamId, rtm.originalBidLakhs, true);
        return { ok: true };
      }

      rtm.stage = "awaiting_counter_raise";
      rtm.timerRemainingMs = RTM_DECISION_MS;
      rtm.timerTotalMs = RTM_DECISION_MS;
      room.lastTickAt = Date.now();
      this.scheduleAIRTMAction(room);
      this.emitRoom(room);
      return { ok: true };
    }

    // stage === "awaiting_rtm_final"
    if (accept) {
      const maxRtmAff = getMaxAffordableBid(rtmTeam, room.state.settings);
      if (rtm.currentPriceLakhs > maxRtmAff) {
        return { ok: false, error: "Insufficient purse to match the final raise." };
      }
      rtmTeam.rtmCardsRemaining = Math.max(0, rtmTeam.rtmCardsRemaining - 1);
      room.state.bidHistory.unshift(
        makeLog({
          type: "rtm",
          teamId: rtm.rtmTeamId,
          playerName: rtm.player.name,
          amountLakhs: rtm.currentPriceLakhs,
          message: `${rtm.rtmTeamId} MATCHED the final raise of ${formatINR(rtm.currentPriceLakhs)} via RTM!`,
        })
      );
      room.state.rtmState = null;
      this.finalizeSale(room, rtm.player, rtm.rtmTeamId, rtm.currentPriceLakhs, true);
      return { ok: true };
    } else {
      room.state.bidHistory.unshift(
        makeLog({
          type: "rtm",
          teamId: rtm.rtmTeamId,
          playerName: rtm.player.name,
          message: `${rtm.rtmTeamId} walked away from ${formatINR(rtm.currentPriceLakhs)} (RTM card preserved).`,
        })
      );
      room.state.rtmState = null;
      this.finalizeSale(room, rtm.player, rtm.winningTeamId, rtm.currentPriceLakhs, false);
      return { ok: true };
    }
  }

  /**
   * Original winning bidder's ONE final counter-raise in response to RTM.
   * Pass `newAmountLakhs = null` to hold at the original bid.
   */
  submitRTMCounterRaise(
    rawCode: string,
    actorSocketId: string | "AI",
    newAmountLakhs: number | null
  ): { ok: boolean; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room || !room.state.rtmState || room.state.rtmState.stage !== "awaiting_counter_raise") {
      return { ok: false, error: "Not waiting on a counter-raise." };
    }

    const rtm = room.state.rtmState;
    const winningTeam = room.state.teams[rtm.winningTeamId];
    const rtmTeam = room.state.teams[rtm.rtmTeamId];

    if (actorSocketId !== "AI") {
      if (winningTeam.controllerType !== "human" || winningTeam.socketId !== actorSocketId) {
        return { ok: false, error: `Only ${rtm.winningTeamId} can submit a counter-raise.` };
      }
    }

    this.clearAITimeout(room);

    if (newAmountLakhs === null || newAmountLakhs <= rtm.originalBidLakhs) {
      // No raise -> RTM team wins at original price & uses 1 RTM card
      rtmTeam.rtmCardsRemaining = Math.max(0, rtmTeam.rtmCardsRemaining - 1);
      room.state.bidHistory.unshift(
        makeLog({
          type: "rtm",
          teamId: rtm.winningTeamId,
          playerName: rtm.player.name,
          message: `${rtm.winningTeamId} held at ${formatINR(rtm.originalBidLakhs)} — ${rtm.rtmTeamId} claims ${rtm.player.name} via RTM!`,
        })
      );
      room.state.rtmState = null;
      this.finalizeSale(room, rtm.player, rtm.rtmTeamId, rtm.originalBidLakhs, true);
      return { ok: true };
    }

    const rounded = Math.round(newAmountLakhs / 25) * 25;
    const maxWinAff = getMaxAffordableBid(winningTeam, room.state.settings);
    if (rounded > maxWinAff) {
      return { ok: false, error: `Exceeds your max safe bid (${formatINR(maxWinAff)}).` };
    }

    rtm.currentPriceLakhs = rounded;
    rtm.counterRaised = true;
    room.state.currentBid = rounded;

    room.state.bidHistory.unshift(
      makeLog({
        type: "rtm",
        teamId: rtm.winningTeamId,
        playerName: rtm.player.name,
        amountLakhs: rounded,
        message: `FINAL RAISE! ${rtm.winningTeamId} bumps the price to ${formatINR(rounded)}!`,
      })
    );

    const maxRtmAff = getMaxAffordableBid(rtmTeam, room.state.settings);
    if (rounded > maxRtmAff) {
      // RTM team priced out -> winning team gets the player!
      room.state.bidHistory.unshift(
        makeLog({
          type: "rtm",
          teamId: rtm.rtmTeamId,
          playerName: rtm.player.name,
          message: `${rtm.rtmTeamId} priced out at ${formatINR(rounded)} — ${rtm.winningTeamId} keeps ${rtm.player.name}!`,
        })
      );
      room.state.rtmState = null;
      this.finalizeSale(room, rtm.player, rtm.winningTeamId, rounded, false);
      return { ok: true };
    }

    rtm.stage = "awaiting_rtm_final";
    rtm.timerRemainingMs = RTM_DECISION_MS;
    rtm.timerTotalMs = RTM_DECISION_MS;
    room.lastTickAt = Date.now();
    this.scheduleAIRTMAction(room);
    this.emitRoom(room);
    return { ok: true };
  }

  togglePause(
    rawCode: string,
    hostSocketId: string
  ): { state?: RoomState; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { error: "Room not found" };
    if (room.state.hostSocketId !== hostSocketId) {
      return { error: "Only the host can pause or resume." };
    }

    if (room.state.phase === "live") {
      room.state.phase = "paused";
      this.clearAITimeout(room);
      room.state.bidHistory.unshift(
        makeLog({ type: "system", message: "Host paused the auction." })
      );
    } else if (room.state.phase === "paused") {
      room.state.phase = "live";
      room.lastTickAt = Date.now();
      if (!room.tickInterval) {
        this.startRoomLoop(room);
      }
      room.state.bidHistory.unshift(
        makeLog({ type: "system", message: "Host resumed the auction." })
      );
      if (room.state.rtmState) {
        this.scheduleAIRTMAction(room);
      } else if (!room.inGavelTransition && room.state.currentPlayer) {
        this.scheduleNextAIBid(room);
      }
    }

    this.scheduleSaveToDisk();
    this.emitRoom(room);
    return { state: room.state };
  }

  skipCurrentPlayer(
    rawCode: string,
    hostSocketId: string
  ): { state?: RoomState; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { error: "Room not found" };
    if (room.state.hostSocketId !== hostSocketId) {
      return { error: "Only the host can fast-track/skip players." };
    }
    if (
      (room.state.phase !== "live" && room.state.phase !== "paused") ||
      !room.state.currentPlayer ||
      room.inGavelTransition
    ) {
      return { error: "No active player to resolve." };
    }

    this.clearAITimeout(room);
    if (room.state.rtmState) {
      const rtm = room.state.rtmState;
      room.state.rtmState = null;
      this.finalizeSale(room, rtm.player, rtm.winningTeamId, rtm.currentPriceLakhs, false);
    } else {
      this.resolveCurrentPlayer(room);
    }
    return { state: room.state };
  }

  replaceWithAI(
    rawCode: string,
    hostSocketId: string,
    teamId: TeamId
  ): { state?: RoomState; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { error: "Room not found" };
    if (room.state.hostSocketId !== hostSocketId) {
      return { error: "Only the host can replace managers with AI." };
    }

    const team = room.state.teams[teamId];
    if (!team) return { error: "Invalid team" };
    if (team.socketId === hostSocketId) {
      return { error: "Host cannot kick themselves." };
    }

    const oldName = team.managerName;
    team.controllerType = "ai";
    team.managerName = `${teamId} AI Director`;
    team.socketId = null;
    team.connected = true;

    room.state.bidHistory.unshift(
      makeLog({
        type: "system",
        teamId,
        message: `Host replaced ${oldName} (${teamId}) with AI Director.`,
      })
    );

    if (room.state.phase === "live" && !room.inGavelTransition) {
      this.clearAITimeout(room);
      if (room.state.rtmState) {
        this.scheduleAIRTMAction(room);
      } else if (room.state.currentPlayer) {
        this.scheduleNextAIBid(room);
      }
    }

    this.scheduleSaveToDisk();
    this.emitRoom(room);
    return { state: room.state };
  }

  fastFinishAuction(
    rawCode: string,
    hostSocketId: string
  ): { state?: RoomState; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { error: "Room not found" };
    if (room.state.hostSocketId !== hostSocketId) {
      return { error: "Only the host can auto-complete the auction." };
    }
    if (room.state.phase === "lobby" || room.state.phase === "completed") {
      return { error: "Auction is not active." };
    }

    this.stopAllTimers(room);
    room.inGavelTransition = false;
    room.state.rtmState = null;

    const remaining: Player[] = [];
    if (room.state.currentPlayer) {
      remaining.push(room.state.currentPlayer);
    }
    for (let i = room.state.currentPlayerIndex + 1; i < room.pool.length; i++) {
      remaining.push(room.pool[i]);
    }
    const fallbackPool = [...room.state.unsoldPlayers];

    const simulatePlayer = (player: Player, allowDiscountBase: boolean) => {
      const valuations: { teamId: TeamId; val: number }[] = [];
      for (const team of Object.values(room.state.teams)) {
        const effPlayer = allowDiscountBase
          ? { ...player, basePrice: Math.min(player.basePrice, 30) }
          : player;
        const elig = checkBidEligibility(
          team,
          effPlayer,
          0,
          null,
          room.state.settings
        );
        if (!elig.allowed) continue;

        let val = computeAIValuationLakhs(
          team,
          effPlayer,
          room.state.settings,
          room.state.code
        );
        if (
          allowDiscountBase &&
          team.squad.length < room.state.settings.minSquadSize
        ) {
          val = Math.max(val, effPlayer.basePrice);
        }
        if (val >= effPlayer.basePrice) {
          valuations.push({ teamId: team.teamId, val });
        }
      }

      if (valuations.length === 0) {
        room.state.unsoldCount++;
        if (!allowDiscountBase) {
          fallbackPool.push(player);
        }
        return;
      }

      valuations.sort((a, b) => b.val - a.val);
      const winner = valuations[0];
      const runnerUp = valuations[1];
      const baseP = allowDiscountBase
        ? Math.min(player.basePrice, 30)
        : player.basePrice;
      const price = runnerUp
        ? Math.min(winner.val, Math.max(baseP, runnerUp.val + 25))
        : baseP;

      const team = room.state.teams[winner.teamId];
      const bought: BoughtPlayer = {
        ...player,
        soldPrice: price,
        boughtBy: winner.teamId,
        soldAtTimestamp: Date.now(),
      };
      team.squad.push(bought);
      team.purseRemaining -= price;
      if (player.isOverseas) team.overseasCount++;
      room.state.soldCount++;
    };

    for (const p of remaining) {
      const allDone = Object.values(room.state.teams).every(
        (t) => t.squad.length >= room.state.settings.minSquadSize
      );
      if (allDone) break;
      simulatePlayer(p, false);
    }

    for (const p of fallbackPool) {
      const allMin = Object.values(room.state.teams).every(
        (t) => t.squad.length >= room.state.settings.minSquadSize
      );
      if (allMin) break;
      simulatePlayer(p, true);
    }

    this.completeAuction(
      room,
      "Host auto-completed remaining auction lots via AI Valuation Engine."
    );
    return { state: room.state };
  }

  unlockPostAuction(
    rawCode: string,
    hostSocketId: string
  ): { state?: RoomState; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { error: "Room not found" };
    if (room.state.hostSocketId !== hostSocketId) {
      return { error: "Only the host can enter Post-Auction Hub." };
    }
    if (!room.state.canUnlockPostAuction) {
      return {
        error:
          `All 10 teams need at least ${room.state.settings.minSquadSize} players first (or use Auto-Finish & Sim).`,
      };
    }

    this.completeAuction(room, "All squads ready! Post-Auction Hub unlocked.");
    return { state: room.state };
  }

  savePlayingXI(
    rawCode: string,
    socketId: string,
    config: PlayingXIConfig
  ): { state?: RoomState; error?: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { error: "Room not found" };

    const team = room.state.teams[config.teamId];
    if (!team) return { error: "Invalid team" };

    const isHost = room.state.hostSocketId === socketId;
    const isOwner = team.socketId === socketId;
    if (!isHost && !isOwner) {
      return { error: "You can only edit your own Playing XI." };
    }

    const requiredXI = Math.min(11, team.squad.length);
    if (config.playerIds.length !== requiredXI) {
      return { error: `Playing XI must have ${requiredXI} players.` };
    }

    const squadIds = new Set(team.squad.map((p) => p.id));
    if (!config.playerIds.every((id) => squadIds.has(id))) {
      return { error: "All selected players must belong to the squad." };
    }

    const safeImpactSubs = (config.impactSubIds || [])
      .filter((id) => squadIds.has(id) && !config.playerIds.includes(id))
      .slice(0, 4);

    room.state.playingXIs[config.teamId] = {
      ...config,
      impactSubIds: safeImpactSubs,
    };
    this.scheduleSaveToDisk();
    this.emitRoom(room);
    return { state: room.state };
  }

  handleDisconnect(socketId: string) {
    for (const room of this.rooms.values()) {
      let changed = false;
      for (const team of Object.values(room.state.teams)) {
        if (team.socketId === socketId) {
          team.connected = false;
          changed = true;
          room.state.bidHistory.unshift(
            makeLog({
              type: "system",
              teamId: team.teamId,
              message: `${team.managerName} (${team.teamId}) disconnected. Host can replace with AI anytime.`,
            })
          );
        }
      }
      if (changed) {
        this.scheduleSaveToDisk();
        this.emitRoom(room);
      }
    }
  }

  // --- Internal Loop & Transitions ---

  private startRoomLoop(room: InternalRoom) {
    if (room.tickInterval) clearInterval(room.tickInterval);
    room.lastTickAt = Date.now();

    room.tickInterval = setInterval(() => {
      if (room.state.phase !== "live" || room.inGavelTransition) {
        room.lastTickAt = Date.now();
        return;
      }

      const now = Date.now();
      const delta = now - room.lastTickAt;
      room.lastTickAt = now;

      // Active RTM countdown
      if (room.state.rtmState) {
        room.state.rtmState.timerRemainingMs = Math.max(
          0,
          room.state.rtmState.timerRemainingMs - delta
        );
        if (room.state.rtmState.timerRemainingMs <= 0) {
          this.clearAITimeout(room);
          const stage = room.state.rtmState.stage;
          if (stage === "awaiting_rtm_decision") {
            this.respondRTM(room.state.code, "AI", false);
          } else if (stage === "awaiting_counter_raise") {
            this.submitRTMCounterRaise(room.state.code, "AI", null);
          } else {
            this.respondRTM(room.state.code, "AI", false);
          }
        } else {
          this.emitRoom(room);
        }
        return;
      }

      if (!room.state.currentPlayer) return;

      room.state.timerRemainingMs = Math.max(
        0,
        room.state.timerRemainingMs - delta
      );

      if (room.state.timerRemainingMs <= 0) {
        this.clearAITimeout(room);
        this.resolveCurrentPlayer(room);
      } else {
        this.emitRoom(room);
      }
    }, 250);
  }

  private scheduleNextAIBid(room: InternalRoom) {
    this.clearAITimeout(room);
    if (
      room.state.phase !== "live" ||
      room.inGavelTransition ||
      room.state.rtmState !== null ||
      !room.state.currentPlayer
    ) {
      return;
    }

    const decision = evaluateNextAIBid(
      room.state.teams,
      room.state.currentPlayer,
      room.state.currentBid,
      room.state.highestBidder,
      room.state.settings,
      room.state.code,
      room.state.timerRemainingMs
    );

    if (!decision || !decision.shouldBid) return;

    room.aiTimeout = setTimeout(() => {
      if (room.state.phase !== "live" || room.inGavelTransition || room.state.rtmState) return;
      this.placeBid(room.state.code, decision.teamId, "AI");
    }, decision.delayMs);
  }

  private scheduleAIRTMAction(room: InternalRoom) {
    this.clearAITimeout(room);
    const rtm = room.state.rtmState;
    if (!rtm || room.state.phase !== "live") return;

    if (rtm.stage === "awaiting_rtm_decision" || rtm.stage === "awaiting_rtm_final") {
      const rtmTeam = room.state.teams[rtm.rtmTeamId];
      if (rtmTeam.controllerType !== "ai") return;

      const delay = 1400 + Math.round(Math.random() * 900);
      room.aiTimeout = setTimeout(() => {
        if (!room.state.rtmState || room.state.phase !== "live") return;
        const accept = evaluateAIRTMDecision(
          rtmTeam,
          rtm.player,
          rtm.currentPriceLakhs,
          room.state.settings,
          room.state.code,
          rtm.stage === "awaiting_rtm_final"
        );
        this.respondRTM(room.state.code, "AI", accept);
      }, delay);
    } else if (rtm.stage === "awaiting_counter_raise") {
      const winTeam = room.state.teams[rtm.winningTeamId];
      if (winTeam.controllerType !== "ai") return;

      const delay = 1400 + Math.round(Math.random() * 900);
      room.aiTimeout = setTimeout(() => {
        if (!room.state.rtmState || room.state.phase !== "live") return;
        const raiseTo = evaluateAIRTMCounterRaise(
          winTeam,
          rtm.player,
          rtm.originalBidLakhs,
          room.state.settings,
          room.state.code
        );
        this.submitRTMCounterRaise(room.state.code, "AI", raiseTo);
      }, delay);
    }
  }

  private resolveCurrentPlayer(room: InternalRoom) {
    const player = room.state.currentPlayer;
    if (!player) return;

    // Check Right to Match (RTM) eligibility!
    if (
      room.state.highestBidder &&
      room.state.currentBid > 0 &&
      player.previousTeam &&
      player.previousTeam !== room.state.highestBidder
    ) {
      const rtmTeam = room.state.teams[player.previousTeam];
      const maxAff = getMaxAffordableBid(rtmTeam, room.state.settings);
      const canUseRTM =
        rtmTeam.rtmCardsRemaining > 0 &&
        rtmTeam.squad.length < room.state.settings.maxSquadSize &&
        (!player.isOverseas || rtmTeam.overseasCount < room.state.settings.maxOverseas) &&
        room.state.currentBid <= maxAff;

      if (canUseRTM) {
        const rtmState: RTMState = {
          stage: "awaiting_rtm_decision",
          player,
          rtmTeamId: player.previousTeam,
          winningTeamId: room.state.highestBidder,
          originalBidLakhs: room.state.currentBid,
          currentPriceLakhs: room.state.currentBid,
          counterRaised: false,
          timerRemainingMs: RTM_DECISION_MS,
          timerTotalMs: RTM_DECISION_MS,
        };
        room.state.rtmState = rtmState;
        room.state.timerRemainingMs = 0;
        room.lastTickAt = Date.now();
        room.state.bidHistory.unshift(
          makeLog({
            type: "rtm",
            teamId: player.previousTeam,
            playerName: player.name,
            amountLakhs: room.state.currentBid,
            message: `RTM WINDOW! ${player.previousTeam} can match ${formatINR(room.state.currentBid)} for ${player.name}.`,
          })
        );
        this.scheduleAIRTMAction(room);
        this.emitRoom(room);
        return;
      }
    }

    if (room.state.highestBidder && room.state.currentBid > 0) {
      this.finalizeSale(
        room,
        player,
        room.state.highestBidder,
        room.state.currentBid,
        false
      );
    } else {
      this.finalizeUnsold(room, player);
    }
  }

  private finalizeSale(
    room: InternalRoom,
    player: Player,
    winnerId: TeamId,
    price: number,
    viaRTM: boolean
  ) {
    room.inGavelTransition = true;
    room.state.timerRemainingMs = 0;

    const team = room.state.teams[winnerId];
    const bought: BoughtPlayer = {
      ...player,
      soldPrice: price,
      boughtBy: winnerId,
      soldAtTimestamp: Date.now(),
      viaRTM,
    };
    team.squad.push(bought);
    team.purseRemaining -= price;
    if (player.isOverseas) team.overseasCount++;
    room.state.soldCount++;

    const gavel: GavelEvent = {
      type: "SOLD",
      player,
      soldTo: winnerId,
      soldPrice: price,
      viaRTM,
      isMarquee: player.auctionSet === "Marquee" || price >= 1000,
      timestamp: Date.now(),
    };

    room.state.bidHistory.unshift(
      makeLog({
        type: "sold",
        teamId: winnerId,
        playerName: player.name,
        amountLakhs: price,
        message: `SOLD${viaRTM ? " (RTM)" : ""}! ${player.name} goes to ${IPL_TEAMS[winnerId].shortName} for ${formatINR(price)}!`,
      })
    );

    room.state.lastGavel = gavel;
    room.state.bidHistory = room.state.bidHistory.slice(0, 120);
    room.state.canUnlockPostAuction = Object.values(room.state.teams).every(
      (t) => t.squad.length >= room.state.settings.minSquadSize
    );

    this.scheduleSaveToDisk();
    this.emitRoom(room);

    room.gavelTimeout = setTimeout(() => {
      room.inGavelTransition = false;
      room.state.lastGavel = null;
      this.advanceToNextPlayer(room);
      this.emitRoom(room);
    }, 2400);
  }

  private finalizeUnsold(room: InternalRoom, player: Player) {
    room.inGavelTransition = true;
    room.state.timerRemainingMs = 0;
    room.state.unsoldCount++;
    room.state.unsoldPlayers.push(player);

    room.state.lastGavel = {
      type: "UNSOLD",
      player,
      isMarquee: false,
      timestamp: Date.now(),
    };

    room.state.bidHistory.unshift(
      makeLog({
        type: "unsold",
        playerName: player.name,
        message: `UNSOLD — ${player.name} (${formatINR(player.basePrice)} base) passes.`,
      })
    );
    room.state.bidHistory = room.state.bidHistory.slice(0, 120);
    this.scheduleSaveToDisk();
    this.emitRoom(room);

    room.gavelTimeout = setTimeout(() => {
      room.inGavelTransition = false;
      room.state.lastGavel = null;
      this.advanceToNextPlayer(room);
      this.emitRoom(room);
    }, 2200);
  }

  private advanceToNextPlayer(room: InternalRoom) {
    const allFull = Object.values(room.state.teams).every(
      (t) => t.squad.length >= room.state.settings.maxSquadSize
    );
    if (allFull) {
      this.completeAuction(
        room,
        "All 10 franchises have completed their full squads!"
      );
      return;
    }

    room.state.currentPlayerIndex++;

    if (room.state.currentPlayerIndex >= room.pool.length) {
      const anyUnderMin = Object.values(room.state.teams).some(
        (t) => t.squad.length < room.state.settings.minSquadSize
      );
      if (
        anyUnderMin &&
        !room.acceleratedRoundUsed &&
        room.state.unsoldPlayers.length > 0
      ) {
        room.acceleratedRoundUsed = true;
        const discounted = room.state.unsoldPlayers.map((p) => ({
          ...p,
          basePrice: Math.min(p.basePrice, 50),
        }));
        room.state.unsoldPlayers = [];
        room.pool.push(...discounted);
        room.state.totalPlayersInPool = room.pool.length;
        room.state.bidHistory.unshift(
          makeLog({
            type: "system",
            message: `Accelerated Unsold Round begins! ${discounted.length} players return at reduced base prices.`,
          })
        );
      } else {
        this.completeAuction(
          room,
          "Mega Auction concluded! Proceeding to Post-Auction Hub."
        );
        return;
      }
    }

    const nextPlayer = room.pool[room.state.currentPlayerIndex];
    room.state.currentPlayer = nextPlayer;
    room.state.currentBid = 0;
    room.state.highestBidder = null;
    room.state.rtmState = null;
    room.state.timerTotalMs = room.state.settings.bidTimerSeconds * 1000;
    room.state.timerRemainingMs = room.state.timerTotalMs;
    room.lastTickAt = Date.now();
    room.state.upcomingQueue = room.pool.slice(
      room.state.currentPlayerIndex + 1,
      room.state.currentPlayerIndex + 13
    );

    if (room.state.phase === "live") {
      this.scheduleNextAIBid(room);
    }
  }

  private completeAuction(room: InternalRoom, reason: string) {
    this.stopAllTimers(room);
    room.inGavelTransition = false;
    room.state.phase = "completed";
    room.state.currentPlayer = null;
    room.state.lastGavel = null;
    room.state.rtmState = null;
    room.state.canUnlockPostAuction = true;

    for (const id of TEAM_IDS) {
      if (!room.state.playingXIs[id]) {
        room.state.playingXIs[id] = selectOptimalPlayingXI(
          id,
          room.state.teams[id].squad
        );
      }
    }

    room.state.bidHistory.unshift(makeLog({ type: "system", message: reason }));
    this.scheduleSaveToDisk();
    this.emitRoom(room);
  }

  private clearAITimeout(room: InternalRoom) {
    if (room.aiTimeout) {
      clearTimeout(room.aiTimeout);
      room.aiTimeout = null;
    }
  }

  private stopAllTimers(room: InternalRoom) {
    if (room.tickInterval) {
      clearInterval(room.tickInterval);
      room.tickInterval = null;
    }
    this.clearAITimeout(room);
    if (room.gavelTimeout) {
      clearTimeout(room.gavelTimeout);
      room.gavelTimeout = null;
    }
  }

  private emitRoom(room: InternalRoom) {
    room.state.updatedAt = Date.now();
    this.broadcast(room.state.code, room.state);
  }

  // --- Disk Auto-Save & Hydration ---

  private scheduleSaveToDisk() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushToDisk();
    }, 350);
  }

  private flushToDisk() {
    try {
      const now = Date.now();
      const snapshots: PersistedRoomSnapshot[] = [];
      for (const room of this.rooms.values()) {
        if (now - (room.state.updatedAt || room.state.createdAt) > SEVEN_DAYS_MS) {
          continue;
        }
        snapshots.push({
          state: {
            ...room.state,
            lastGavel: null,
          },
          pool: room.pool,
          acceleratedRoundUsed: room.acceleratedRoundUsed,
        });
      }
      fs.mkdirSync(path.dirname(ROOMS_STORE_PATH), { recursive: true });
      const tmpPath = `${ROOMS_STORE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(snapshots, null, 2), "utf8");
      fs.renameSync(tmpPath, ROOMS_STORE_PATH);
    } catch {
      // Non-fatal persistence error
    }
  }

  private hydrateFromDisk() {
    try {
      if (!fs.existsSync(ROOMS_STORE_PATH)) return;
      const raw = fs.readFileSync(ROOMS_STORE_PATH, "utf8");
      const snapshots = JSON.parse(raw) as PersistedRoomSnapshot[];
      if (!Array.isArray(snapshots)) return;

      const now = Date.now();
      for (const snap of snapshots) {
        if (!snap?.state?.code) continue;
        if (now - (snap.state.updatedAt || snap.state.createdAt || 0) > SEVEN_DAYS_MS) {
          continue;
        }
        // Reset live rooms safely to paused so reconnecting friends don't miss bids
        const safePhase: AuctionPhase =
          snap.state.phase === "live" ? "paused" : snap.state.phase;

        for (const t of Object.values(snap.state.teams)) {
          if (t.controllerType === "human") {
            t.connected = false;
            t.socketId = null;
          }
          if (typeof t.rtmCardsRemaining !== "number") {
            t.rtmCardsRemaining = snap.state.settings.rtmCardsPerTeam ?? 2;
          }
        }

        const hydratedState: RoomState = {
          ...snap.state,
          phase: safePhase,
          rtmState: null,
          lastGavel: null,
          chatMessages: Array.isArray(snap.state.chatMessages)
            ? snap.state.chatMessages
            : [],
        };

        this.rooms.set(hydratedState.code, {
          state: hydratedState,
          pool: Array.isArray(snap.pool) ? snap.pool : [],
          acceleratedRoundUsed: Boolean(snap.acceleratedRoundUsed),
          tickInterval: null,
          aiTimeout: null,
          gavelTimeout: null,
          lastTickAt: now,
          inGavelTransition: false,
          participants: new Map(),
        });
      }
    } catch {
      // Ignore corrupt store file
    }
  }
}

const globalForAuction = globalThis as unknown as {
  __iplAuctionRoomManager?: AuctionRoomManager;
};

export const roomManager =
  globalForAuction.__iplAuctionRoomManager ?? new AuctionRoomManager();
globalForAuction.__iplAuctionRoomManager = roomManager;
