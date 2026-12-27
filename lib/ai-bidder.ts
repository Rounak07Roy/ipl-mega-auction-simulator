import {
  BoughtPlayer,
  Player,
  PlayingXIConfig,
  RoomSettings,
  RoomTeamState,
  TeamId,
} from "./types";
import {
  checkBidEligibility,
  getMaxAffordableBid,
  MIN_SLOT_RESERVE_LAKHS,
} from "./auction-utils";

interface RoleTargets {
  wk: number;
  opener: number;
  middleTop: number;
  finisher: number;
  allRounder: number;
  pace: number;
  spin: number;
}

const FRANCHISE_PERSONALITY: Record<
  TeamId,
  {
    aggression: number;
    spinBias: number;
    paceBias: number;
    battingBias: number;
    legacyBias: number;
    youthBias: number;
  }
> = {
  CSK: { aggression: 0.96, spinBias: 1.15, paceBias: 0.98, battingBias: 1.02, legacyBias: 1.12, youthBias: 0.96 },
  MI: { aggression: 1.08, spinBias: 0.98, paceBias: 1.14, battingBias: 1.08, legacyBias: 1.06, youthBias: 1.08 },
  RCB: { aggression: 1.12, spinBias: 0.95, paceBias: 1.04, battingBias: 1.15, legacyBias: 1.08, youthBias: 1.02 },
  KKR: { aggression: 1.05, spinBias: 1.16, paceBias: 1.02, battingBias: 1.05, legacyBias: 1.0, youthBias: 1.06 },
  SRH: { aggression: 1.1, spinBias: 0.96, paceBias: 1.1, battingBias: 1.14, legacyBias: 0.98, youthBias: 1.05 },
  RR: { aggression: 1.0, spinBias: 1.08, paceBias: 1.05, battingBias: 1.04, legacyBias: 0.97, youthBias: 1.14 },
  DC: { aggression: 1.04, spinBias: 1.05, paceBias: 1.04, battingBias: 1.04, legacyBias: 0.98, youthBias: 1.1 },
  PBKS: { aggression: 1.14, spinBias: 0.96, paceBias: 1.08, battingBias: 1.08, legacyBias: 1.0, youthBias: 1.06 },
  LSG: { aggression: 1.02, spinBias: 1.06, paceBias: 1.08, battingBias: 1.02, legacyBias: 1.01, youthBias: 1.04 },
  GT: { aggression: 1.0, spinBias: 1.08, paceBias: 1.12, battingBias: 1.02, legacyBias: 1.02, youthBias: 1.06 },
};

function getRoleTargets(settings: RoomSettings): RoleTargets {
  if (settings.squadMode === "quick11") {
    return {
      wk: 1,
      opener: 2,
      middleTop: 2,
      finisher: 1,
      allRounder: 2,
      pace: 3,
      spin: 2,
    };
  }
  return {
    wk: 2,
    opener: 3,
    middleTop: 4,
    finisher: 3,
    allRounder: 4,
    pace: 5,
    spin: 3,
  };
}

export interface SquadComposition {
  wk: number;
  opener: number;
  middleTop: number;
  finisher: number;
  allRounder: number;
  pace: number;
  spin: number;
  batters: number;
  bowlers: number;
  overseas: number;
}

export function analyzeSquadComposition(squad: BoughtPlayer[]): SquadComposition {
  let wk = 0;
  let opener = 0;
  let middleTop = 0;
  let finisher = 0;
  let allRounder = 0;
  let pace = 0;
  let spin = 0;
  let batters = 0;
  let bowlers = 0;
  let overseas = 0;

  for (const p of squad) {
    if (p.isOverseas) overseas++;
    if (p.role === "Wicketkeeper") wk++;
    if (p.role === "All-Rounder") allRounder++;
    if (p.role === "Fast Bowler") {
      pace++;
      bowlers++;
    }
    if (p.role === "Spinner") {
      spin++;
      bowlers++;
    }
    if (p.role === "Batter") batters++;
    if (p.battingOrderHint === "opener") opener++;
    if (p.battingOrderHint === "top" || p.battingOrderHint === "middle") middleTop++;
    if (p.battingOrderHint === "finisher") finisher++;
  }

  return {
    wk,
    opener,
    middleTop,
    finisher,
    allRounder,
    pace,
    spin,
    batters,
    bowlers,
    overseas,
  };
}

/**
 * Deterministic hash in [0, 1) so each team has a consistent hidden valuation
 * preference for each player within a room session.
 */
function seededUnit(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

/**
 * Valuation Model (in Lakhs):
 * Combines form rating, IPL legacy, role scarcity, Indian core premium,
 * auction set hype, and franchise-specific needs & budget discipline.
 */
export function computeAIValuationLakhs(
  team: RoomTeamState,
  player: Player,
  settings: RoomSettings,
  roomCode: string
): number {
  const personality = FRANCHISE_PERSONALITY[team.teamId];
  const comp = analyzeSquadComposition(team.squad);
  const targets = getRoleTargets(settings);

  // 1. Base intrinsic quality (0 - 100)
  const formWeight = 0.58;
  const legacyWeight = 0.42;
  const quality =
    player.recentFormRating * formWeight +
    player.iplLegacyRating * legacyWeight * (personality.legacyBias > 1 ? 1.03 : 0.99);

  // 2. Nonlinear IPL Mega Auction valuation curve (in Lakhs)
  // Scales cleanly with purse relative to standard 120 Cr (12000L)
  const purseScale = settings.purseLakhs / 12000;
  let fairValue: number;

  if (quality >= 93) {
    fairValue = 1350 + (quality - 93) * 145; // ₹13.5 Cr - ₹23.5 Cr
  } else if (quality >= 88) {
    fairValue = 750 + (quality - 88) * 120; // ₹7.5 Cr - ₹13.5 Cr
  } else if (quality >= 83) {
    fairValue = 360 + (quality - 83) * 78; // ₹3.6 Cr - ₹7.5 Cr
  } else if (quality >= 77) {
    fairValue = 130 + (quality - 77) * 38; // ₹1.3 Cr - ₹3.6 Cr
  } else {
    fairValue = 40 + Math.max(0, quality - 65) * 8; // ₹0.40 Cr - ₹1.3 Cr
  }

  // 3. Auction Set prestige
  if (player.auctionSet === "Marquee") {
    fairValue *= 1.18;
  } else if (player.auctionSet === "Uncapped Gems" && player.recentFormRating >= 84) {
    fairValue *= 1.25 * personality.youthBias;
  }

  // 4. Indian core scarcity premium
  if (!player.isOverseas) {
    fairValue *= 1.22;
    if (player.role === "Fast Bowler" || player.role === "Wicketkeeper" || player.role === "All-Rounder") {
      fairValue *= 1.08;
    }
  } else {
    // Overseas slot management: tighter as slots fill up
    const remainingOS = settings.maxOverseas - comp.overseas;
    if (remainingOS <= 1 && quality < 89) {
      fairValue *= 0.62;
    } else if (remainingOS <= 2 && quality < 85) {
      fairValue *= 0.78;
    }
  }

  // 5. Role & franchise preference bias
  if (player.role === "Spinner") fairValue *= personality.spinBias;
  if (player.role === "Fast Bowler") fairValue *= personality.paceBias;
  if (player.role === "Batter" || player.role === "Wicketkeeper") {
    fairValue *= personality.battingBias;
  }

  // 6. Squad-Aware Need Multiplier
  let needMultiplier = 1.0;

  if (player.role === "Wicketkeeper") {
    if (comp.wk === 0) needMultiplier += 0.34;
    else if (comp.wk < targets.wk) needMultiplier += 0.1;
    else needMultiplier -= 0.42;
  } else if (player.role === "Fast Bowler") {
    if (comp.pace < 2) needMultiplier += 0.3;
    else if (comp.pace < targets.pace) needMultiplier += 0.12;
    else needMultiplier -= 0.35;
  } else if (player.role === "Spinner") {
    if (comp.spin === 0) needMultiplier += 0.28;
    else if (comp.spin < targets.spin) needMultiplier += 0.1;
    else needMultiplier -= 0.38;
  } else if (player.role === "All-Rounder") {
    if (comp.allRounder < 2) needMultiplier += 0.26;
    else if (comp.allRounder < targets.allRounder) needMultiplier += 0.12;
    else needMultiplier -= 0.28;
  } else if (player.role === "Batter") {
    if (player.battingOrderHint === "opener") {
      if (comp.opener < 2) needMultiplier += 0.26;
      else if (comp.opener < targets.opener) needMultiplier += 0.08;
      else needMultiplier -= 0.3;
    } else if (player.battingOrderHint === "finisher") {
      if (comp.finisher < 1) needMultiplier += 0.25;
      else if (comp.finisher < targets.finisher) needMultiplier += 0.1;
      else needMultiplier -= 0.25;
    } else {
      if (comp.middleTop < 2) needMultiplier += 0.22;
      else if (comp.middleTop < targets.middleTop) needMultiplier += 0.08;
      else needMultiplier -= 0.28;
    }
  }

  // Desperation boost if team is far behind on squad size late in the auction
  const slotsLeftToMin = Math.max(0, settings.minSquadSize - team.squad.length);
  if (slotsLeftToMin >= 6 && team.purseRemaining > slotsLeftToMin * 350) {
    needMultiplier += 0.12;
  }

  fairValue *= Math.max(0.4, needMultiplier);

  // 7. Team-specific hidden variance per room+player so bidding wars happen naturally
  const u = seededUnit(`${roomCode}:${team.teamId}:${player.id}`);
  const variance = 0.78 + u * 0.46; // 0.78x to 1.24x
  fairValue *= variance * personality.aggression * purseScale;

  // 8. Budget Discipline Cap
  const maxAffordable = getMaxAffordableBid(team, settings);
  const remainingSlots = Math.max(1, settings.minSquadSize - team.squad.length);
  const avgPerSlot = team.purseRemaining / remainingSlots;

  // Don't blow >32% of remaining purse on a single non-elite player when many slots remain
  let disciplineCap = maxAffordable;
  if (remainingSlots >= 8 && quality < 91) {
    disciplineCap = Math.min(disciplineCap, Math.max(player.basePrice, avgPerSlot * 2.6));
  } else if (remainingSlots >= 4 && quality < 86) {
    disciplineCap = Math.min(disciplineCap, Math.max(player.basePrice, avgPerSlot * 2.1));
  }

  // Never allow going below basePrice if team genuinely wants them at base
  const capped = Math.min(fairValue, disciplineCap, maxAffordable);

  // Round to nearest 5L
  return Math.floor(capped / 5) * 5;
}

export interface AIBidDecision {
  teamId: TeamId;
  shouldBid: boolean;
  maxWillingBid: number;
  delayMs: number;
}

/**
 * Evaluates all AI teams for the current auction state and selects
 * the next AI bidder (if any) with realistic human-like reaction timing.
 */
export function evaluateNextAIBid(
  teams: Record<TeamId, RoomTeamState>,
  player: Player,
  currentBidLakhs: number,
  highestBidder: TeamId | null,
  settings: RoomSettings,
  roomCode: string,
  timerRemainingMs: number
): AIBidDecision | null {
  const candidates: { teamId: TeamId; margin: number; maxWilling: number }[] = [];

  for (const team of Object.values(teams)) {
    if (team.controllerType !== "ai") continue;

    const eligibility = checkBidEligibility(
      team,
      player,
      currentBidLakhs,
      highestBidder,
      settings
    );
    if (!eligibility.allowed) continue;

    let maxWilling = computeAIValuationLakhs(team, player, settings, roomCode);

    // Occasional bidding-war adrenaline (+50L to +100L) for Marquee stars
    if (
      player.auctionSet === "Marquee" &&
      highestBidder !== null &&
      maxWilling >= eligibility.nextBid - 50 &&
      Math.random() < 0.22
    ) {
      maxWilling = Math.min(eligibility.maxAffordable, maxWilling + 50);
    }

    // If a team still needs players and the player is at base price with no bids,
    // allow a sensible pick-up if they can easily afford it
    const needsBodies = team.squad.length < settings.minSquadSize;
    if (
      highestBidder === null &&
      needsBodies &&
      player.basePrice <= 100 &&
      maxWilling < player.basePrice &&
      team.purseRemaining > (settings.minSquadSize - team.squad.length) * (MIN_SLOT_RESERVE_LAKHS + 30) &&
      Math.random() < 0.45
    ) {
      maxWilling = player.basePrice;
    }

    if (maxWilling >= eligibility.nextBid) {
      // Dynamic early drop-out probability when price is near maxWilling
      const headroom = maxWilling - eligibility.nextBid;
      if (headroom < 30 && highestBidder !== null && Math.random() < 0.25) {
        continue;
      }
      candidates.push({
        teamId: team.teamId,
        margin: headroom + Math.random() * 120,
        maxWilling,
      });
    }
  }

  if (candidates.length === 0) return null;

  // Weight toward the most eager AI team, with randomness so multiple teams battle
  candidates.sort((a, b) => b.margin - a.margin);
  const topPool = candidates.slice(0, Math.min(3, candidates.length));
  const chosen = topPool[Math.floor(Math.random() * topPool.length)];

  // Realistic human-like delay (1.0s to 2.8s), clamped safely inside the remaining timer
  const safeMaxDelay = Math.max(450, Math.min(2800, timerRemainingMs - 1100));
  const minDelay = Math.min(950, safeMaxDelay * 0.6);
  const delayMs = Math.round(minDelay + Math.random() * Math.max(100, safeMaxDelay - minDelay));

  return {
    teamId: chosen.teamId,
    shouldBid: true,
    maxWillingBid: chosen.maxWilling,
    delayMs,
  };
}

/**
 * Automatically selects an optimal Playing XI, batting order, Captain, and Wicketkeeper
 * for any team (used by AI teams and as smart default for human teams).
 */
export function selectOptimalPlayingXI(
  teamId: TeamId,
  squad: BoughtPlayer[]
): PlayingXIConfig {
  if (squad.length === 0) {
    return { teamId, playerIds: [], captainId: "", wicketkeeperId: "", impactSubIds: [] };
  }

  const scorePlayer = (p: BoughtPlayer) =>
    p.recentFormRating * 0.62 + p.iplLegacyRating * 0.38;

  const sorted = [...squad].sort((a, b) => scorePlayer(b) - scorePlayer(a));
  const selected: BoughtPlayer[] = [];
  const usedIds = new Set<string>();
  let osCount = 0;

  const tryAdd = (p: BoughtPlayer | undefined, ignoreOS = false): boolean => {
    if (!p || usedIds.has(p.id) || selected.length >= 11) return false;
    if (!ignoreOS && p.isOverseas && osCount >= 4) return false;
    selected.push(p);
    usedIds.add(p.id);
    if (p.isOverseas) osCount++;
    return true;
  };

  // 1. Pick best Wicketkeeper
  tryAdd(sorted.find((p) => p.role === "Wicketkeeper"));

  // 2. Pick top 2 Openers
  for (const p of sorted.filter((x) => x.battingOrderHint === "opener")) {
    if (selected.filter((x) => x.battingOrderHint === "opener").length >= 2) break;
    tryAdd(p);
  }

  // 3. Pick at least 2 Fast Bowlers & 1 Spinner
  for (const p of sorted.filter((x) => x.role === "Fast Bowler")) {
    if (selected.filter((x) => x.role === "Fast Bowler").length >= 2) break;
    tryAdd(p);
  }
  tryAdd(sorted.find((x) => x.role === "Spinner"));

  // 4. Pick at least 2 All-Rounders
  for (const p of sorted.filter((x) => x.role === "All-Rounder")) {
    if (selected.filter((x) => x.role === "All-Rounder").length >= 2) break;
    tryAdd(p);
  }

  // 5. Fill remaining up to 11 with best players respecting max 4 overseas
  for (const p of sorted) {
    if (selected.length >= 11) break;
    tryAdd(p, false);
  }

  // 6. Fallback if squad had fewer than 7 Indian players
  if (selected.length < 11) {
    for (const p of sorted) {
      if (selected.length >= 11) break;
      tryAdd(p, true);
    }
  }

  // Sort into authentic batting order: opener -> top -> middle -> finisher -> tail
  const orderWeight: Record<Player["battingOrderHint"], number> = {
    opener: 1,
    top: 2,
    middle: 3,
    finisher: 4,
    tail: 5,
  };

  selected.sort((a, b) => {
    const diff = orderWeight[a.battingOrderHint] - orderWeight[b.battingOrderHint];
    if (diff !== 0) return diff;
    return b.stats.runs + b.recentFormRating * 10 - (a.stats.runs + a.recentFormRating * 10);
  });

  // Choose Captain (highest legacy + form, preferring experienced batters/all-rounders/WK)
  const captain =
    [...selected].sort((a, b) => {
      const aCap = a.iplLegacyRating * 0.65 + a.recentFormRating * 0.35 + (a.role !== "Fast Bowler" ? 3 : 0);
      const bCap = b.iplLegacyRating * 0.65 + b.recentFormRating * 0.35 + (b.role !== "Fast Bowler" ? 3 : 0);
      return bCap - aCap;
    })[0] ?? selected[0];

  // Choose WK
  const wk =
    selected.find((p) => p.role === "Wicketkeeper") ??
    selected.find((p) => p.role === "Batter") ??
    selected[0];

  return {
    teamId,
    playerIds: selected.map((p) => p.id),
    captainId: captain?.id ?? "",
    wicketkeeperId: wk?.id ?? "",
    impactSubIds: selectOptimalImpactSubs(squad, selected.map((p) => p.id)),
  };
}

/**
 * Picks up to 4 best Impact Player substitutes from the bench
 * (balancing batting firepower + pace/spin bowling options).
 */
export function selectOptimalImpactSubs(
  squad: BoughtPlayer[],
  startingXIIds: string[]
): string[] {
  const xiSet = new Set(startingXIIds);
  const bench = squad
    .filter((p) => !xiSet.has(p.id))
    .sort(
      (a, b) =>
        b.recentFormRating * 0.62 +
        b.iplLegacyRating * 0.38 -
        (a.recentFormRating * 0.62 + a.iplLegacyRating * 0.38)
    );

  const chosen: BoughtPlayer[] = [];
  const addFirst = (pred: (p: BoughtPlayer) => boolean) => {
    const found = bench.find((p) => pred(p) && !chosen.some((c) => c.id === p.id));
    if (found && chosen.length < 4) chosen.push(found);
  };

  // Prefer 1 Indian batter/finisher, 1 Indian bowler, 1 spinner/all-rounder, then best remaining
  addFirst((p) => !p.isOverseas && (p.role === "Batter" || p.role === "Wicketkeeper"));
  addFirst((p) => !p.isOverseas && (p.role === "Fast Bowler" || p.role === "Spinner"));
  addFirst((p) => p.role === "All-Rounder" || p.role === "Spinner");
  for (const p of bench) {
    if (chosen.length >= 4) break;
    if (!chosen.some((c) => c.id === p.id)) chosen.push(p);
  }
  return chosen.map((p) => p.id);
}

/**
 * AI decision on whether to exercise Right to Match (RTM) at currentPriceLakhs.
 */
export function evaluateAIRTMDecision(
  team: RoomTeamState,
  player: Player,
  currentPriceLakhs: number,
  settings: RoomSettings,
  roomCode: string,
  isFinalMatch: boolean
): boolean {
  if (team.rtmCardsRemaining <= 0) return false;
  const maxAffordable = getMaxAffordableBid(team, settings);
  if (currentPriceLakhs > maxAffordable) return false;
  if (team.squad.length >= settings.maxSquadSize) return false;
  if (player.isOverseas && team.overseasCount >= settings.maxOverseas) return false;

  const fairValue = computeAIValuationLakhs(team, player, settings, roomCode);
  // Save RTM cards for genuinely impactful players (unless bargain or marquee)
  const minWorthyPrice = player.auctionSet === "Marquee" ? 0 : 120;
  if (!isFinalMatch && fairValue < minWorthyPrice && currentPriceLakhs < 150) {
    return false;
  }
  // Slightly willing to stretch +10% for former star via RTM
  const threshold = isFinalMatch ? fairValue * 1.08 : fairValue * 1.12;
  return currentPriceLakhs <= threshold;
}

/**
 * AI decision for the original winning bidder's ONE final counter-raise against RTM.
 * Returns the new total bid in Lakhs, or null to hold at the current price.
 */
export function evaluateAIRTMCounterRaise(
  winningTeam: RoomTeamState,
  player: Player,
  currentPriceLakhs: number,
  settings: RoomSettings,
  roomCode: string
): number | null {
  const maxAffordable = getMaxAffordableBid(winningTeam, settings);
  const fairValue = computeAIValuationLakhs(winningTeam, player, settings, roomCode);

  const headroom = Math.min(maxAffordable, Math.round(fairValue * 1.14)) - currentPriceLakhs;
  if (headroom < 50) return null;

  // Smart tactical raise: 50L to 250L depending on headroom
  const raise =
    headroom >= 250
      ? 200
      : headroom >= 150
        ? 125
        : headroom >= 100
          ? 75
          : 50;

  const target = Math.floor((currentPriceLakhs + raise) / 25) * 25;
  if (target <= currentPriceLakhs || target > maxAffordable) return null;
  return target;
}
