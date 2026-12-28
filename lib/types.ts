export type TeamId =
  | "CSK"
  | "MI"
  | "RCB"
  | "KKR"
  | "SRH"
  | "RR"
  | "DC"
  | "PBKS"
  | "LSG"
  | "GT";

export type PlayerRole =
  | "Batter"
  | "Wicketkeeper"
  | "All-Rounder"
  | "Fast Bowler"
  | "Spinner";

export type AuctionSet =
  | "Marquee"
  | "Batters"
  | "All-Rounders"
  | "Wicketkeepers"
  | "Fast Bowlers"
  | "Spinners"
  | "Uncapped Gems";

export type BattingOrderHint = "opener" | "top" | "middle" | "finisher" | "tail";

export interface PlayerStats {
  matches: number;
  runs: number;
  strikeRate: number;
  average: number;
  wickets: number;
  economy: number;
}

export interface Player {
  id: string;
  name: string;
  role: PlayerRole;
  auctionSet: AuctionSet;
  nationality: string;
  isOverseas: boolean;
  /** Stored in Lakhs (e.g., 200 = ₹2.00 Cr, 30 = ₹30L) for exact integer arithmetic */
  basePrice: number;
  recentFormRating: number; // 0-100
  iplLegacyRating: number; // 0-100
  battingStyle: string;
  bowlingStyle: string;
  battingOrderHint: BattingOrderHint;
  /** Previous IPL franchise eligible to exercise Right to Match (RTM) */
  previousTeam?: TeamId;
  stats: PlayerStats;
}

export interface TeamInfo {
  id: TeamId;
  name: string;
  shortName: TeamId;
  city: string;
  homeVenue: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  tagline: string;
  titles: number;
}

export interface BoughtPlayer extends Player {
  soldPrice: number; // in Lakhs
  boughtBy: TeamId;
  soldAtTimestamp: number;
  viaRTM?: boolean;
}

export interface RoomTeamState {
  teamId: TeamId;
  controllerType: "human" | "ai" | "unclaimed";
  managerName: string;
  socketId: string | null;
  connected: boolean;
  /** Preserved when a human drops mid-auction and AI Auto-Pilot takes over, allowing seamless reconnect */
  disconnectedOwner?: { socketId: string; managerName: string } | null;
  purseRemaining: number; // in Lakhs
  initialPurse: number; // in Lakhs
  rtmCardsRemaining: number;
  squad: BoughtPlayer[];
  overseasCount: number;
}

export interface RoomSettings {
  roomName: string;
  bidTimerSeconds: number; // 5 to 15
  snipeProtection: boolean; // resets timer to at least 4s if below 4s
  purseLakhs: number; // default 12000 (₹120 Cr)
  rtmCardsPerTeam: number; // 0 to 3 (default 2)
  squadMode: "standard" | "quick11";
  /** full10 = all 10 franchises (231 pool), duel2 = 2-player head-to-head elite 55 pool */
  auctionMode?: "full10" | "duel2";
  /** Default 1v1 match series format when playing with a friend */
  seriesFormat?: "single" | "bo3";
  minSquadSize: number; // 18 for standard, 15 for duel2
  maxSquadSize: number; // 25 for standard, 18 for duel2
  maxOverseas: number; // default 8
}

export interface BidLogEntry {
  id: string;
  timestamp: number;
  type: "bid" | "sold" | "unsold" | "rtm" | "system";
  teamId?: TeamId;
  managerName?: string;
  isAI?: boolean;
  playerName?: string;
  amountLakhs?: number;
  message: string;
}

export interface ChatMessage {
  id: string;
  timestamp: number;
  senderName: string;
  teamId: TeamId | null;
  text: string;
}

export interface ReactionEvent {
  id: string;
  emoji: string;
  senderName: string;
  teamId: TeamId | null;
  timestamp: number;
}

export type AuctionPhase = "lobby" | "live" | "paused" | "completed";

export type RTMStage =
  | "awaiting_rtm_decision"
  | "awaiting_counter_raise"
  | "awaiting_rtm_final";

export interface RTMState {
  stage: RTMStage;
  player: Player;
  rtmTeamId: TeamId;
  winningTeamId: TeamId;
  originalBidLakhs: number;
  currentPriceLakhs: number;
  counterRaised: boolean;
  timerRemainingMs: number;
  timerTotalMs: number;
}

export interface GavelEvent {
  type: "SOLD" | "UNSOLD";
  player: Player;
  soldTo?: TeamId;
  soldPrice?: number;
  viaRTM?: boolean;
  isMarquee: boolean;
  timestamp: number;
}

export interface PlayingXIConfig {
  teamId: TeamId;
  playerIds: string[]; // ordered 1..11 batting order
  captainId: string;
  wicketkeeperId: string;
  /** Up to 4 Impact Player substitutes from the bench */
  impactSubIds: string[];
}

export type PitchCondition = "flat" | "spin" | "seam" | "dew";

export type LiveDuelStage =
  | "xi_lock"
  | "toss_decision"
  | "live_match"
  | "series_complete";

export interface LiveDuelState {
  id: string;
  teamA: TeamId;
  teamB: TeamId;
  format: "single" | "bo3";
  targetWins: 1 | 2;
  gameNumber: number; // 1, 2, or 3
  winsA: number;
  winsB: number;
  pitchCondition: PitchCondition;
  stage: LiveDuelStage;
  lockedXIA?: PlayingXIConfig | null;
  lockedXIB?: PlayingXIConfig | null;
  readyA: boolean;
  readyB: boolean;
  tossWinner?: TeamId | null;
  tossDecision?: "bat" | "bowl" | null;
  currentMatch?: MatchResult | null;
  matchHistory: MatchResult[];
  h2hRecorded?: boolean;
  updatedAt: number;
}

export interface FriendRequest {
  fromCode: string;
  fromName: string;
  createdAt: number;
}

export interface FriendChallenge {
  id: string;
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  roomCode: string;
  auctionMode: "full10" | "duel2";
  seriesFormat: "single" | "bo3";
  createdAt: number;
}

export interface FriendProfile {
  friendCode: string; // e.g. ROUNAK#4821
  clientId: string;
  name: string;
  friends: string[]; // list of friendCodes
  incomingRequests: FriendRequest[];
  outgoingRequests: string[];
  h2h: Record<string, { wins: number; losses: number }>;
  activeChallenge?: FriendChallenge | null;
  lastSeenAt: number;
}

export interface FriendSummary {
  friendCode: string;
  name: string;
  online: boolean;
  wins: number;
  losses: number;
}

export interface RoomState {
  code: string;
  hostSocketId: string;
  hostName: string;
  settings: RoomSettings;
  phase: AuctionPhase;
  teams: Record<TeamId, RoomTeamState>;
  currentPlayerIndex: number;
  currentPlayer: Player | null;
  currentBid: number; // in Lakhs (0 if no bid yet)
  highestBidder: TeamId | null;
  timerRemainingMs: number;
  timerTotalMs: number;
  rtmState: RTMState | null;
  bidHistory: BidLogEntry[];
  chatMessages: ChatMessage[];
  upcomingQueue: Player[];
  totalPlayersInPool: number;
  soldCount: number;
  unsoldCount: number;
  unsoldPlayers: Player[];
  lastGavel: GavelEvent | null;
  playingXIs: Partial<Record<TeamId, PlayingXIConfig>>;
  /** Latest simulated 1v1 match synced across all humans in the room */
  latestMatch?: MatchResult | null;
  /** Interactive online 1v1 showdown state (Secret XI Lock-In + Live Toss + Best-of-3) */
  liveDuel?: LiveDuelState | null;
  /** Optional Friend Codes linked to teams in this room for H2H tracking */
  teamFriendCodes?: Partial<Record<TeamId, string>>;
  canUnlockPostAuction: boolean;
  createdAt: number;
  updatedAt: number;
}

// --- Match & Tournament Types ---

export interface BattingEntry {
  playerId: string;
  name: string;
  role: PlayerRole;
  isCaptain: boolean;
  isWK: boolean;
  isImpactPlayer?: boolean;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  dismissal: string;
  isOut: boolean;
}

export interface BowlingEntry {
  playerId: string;
  name: string;
  isImpactPlayer?: boolean;
  overs: string; // e.g. "4.0" or "3.2"
  ballsBowled: number;
  maidens: number;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface OverSummary {
  over: number; // 1..20
  runsInOver: number;
  wicketsInOver: number;
  cumulativeRuns: number;
  cumulativeWickets: number;
}

export interface BallCommentaryEntry {
  ballLabel: string; // e.g. "18.4", "19.6"
  outcome: "0" | "1" | "2" | "4" | "6" | "W" | "WD";
  batter: string;
  bowler: string;
  scoreAfter: string; // e.g. "184/5"
  equationText: string; // e.g. "4 needed off 2 balls"
  commentary: string;
}

export interface CheckpointSnapshot {
  over: 5 | 10 | 15 | 20;
  runs: number;
  wickets: number;
  runRate: number;
  commentary: string;
  keyMoment: string;
}

export interface ImpactSubUsed {
  teamId: TeamId;
  playerInId: string;
  playerInName: string;
  playerOutName: string;
  reason: string;
}

export interface InningsScorecard {
  battingTeam: TeamId;
  bowlingTeam: TeamId;
  totalRuns: number;
  wickets: number;
  oversDisplay: string;
  oversDecimal: number; // for NRR calculation
  runRate: number;
  extras: number;
  batting: BattingEntry[];
  bowling: BowlingEntry[];
  checkpoints: CheckpointSnapshot[];
  overByOver: OverSummary[];
}

export interface TacticalMetric {
  category:
    | "Top Order"
    | "Middle Order"
    | "Death Bowling"
    | "Spin Control"
    | "Captaincy Edge";
  teamAScore: number; // 0-100
  teamBScore: number; // 0-100
  advantage: TeamId | "Even";
  insight: string;
}

export interface MatchResult {
  id: string;
  label?: string;
  stage?:
    | "league"
    | "qualifier1"
    | "eliminator"
    | "qualifier2"
    | "final"
    | "exhibition";
  teamA: TeamId;
  teamB: TeamId;
  venue: string;
  condition: PitchCondition;
  tossWinner: TeamId;
  tossDecision: "bat" | "bowl";
  tossImpactSummary: string;
  impactSubsUsed: ImpactSubUsed[];
  finalTwoOversCommentary?: BallCommentaryEntry[];
  firstInnings: InningsScorecard;
  secondInnings: InningsScorecard;
  winner: TeamId;
  loser: TeamId;
  marginText: string;
  playerOfTheMatch: {
    playerId: string;
    name: string;
    teamId: TeamId;
    summary: string;
    impactPoints: number;
  };
  tacticalBreakdown: TacticalMetric[];
}

export interface PointsTableRow {
  teamId: TeamId;
  played: number;
  won: number;
  lost: number;
  points: number;
  runsFor: number;
  oversFor: number;
  runsAgainst: number;
  oversAgainst: number;
  nrr: number;
  recentForm: ("W" | "L")[];
}

export interface SeasonAwardEntry {
  playerId: string;
  name: string;
  teamId: TeamId;
  value: number;
  secondaryStat: string;
}

export interface TournamentResult {
  format: "single" | "double";
  leagueMatches: MatchResult[];
  pointsTable: PointsTableRow[];
  playoffs: {
    qualifier1: MatchResult;
    eliminator: MatchResult;
    qualifier2: MatchResult;
    final: MatchResult;
  };
  champion: TeamId;
  runnerUp: TeamId;
  orangeCap: SeasonAwardEntry[];
  purpleCap: SeasonAwardEntry[];
  mvpLeaderboard: SeasonAwardEntry[];
}
