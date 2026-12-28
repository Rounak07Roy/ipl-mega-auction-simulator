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
  wkMax: number;
  opener: number;
  openerMax: number;
  middleTop: number;
  finisher: number;
  battersMax: number;
  allRounder: number;
  allRounderMax: number;
  pace: number;
  paceMax: number;
  spin: number;
  spinMax: number;
  bowlersMax: number;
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
  CSK: { aggression: 0.96, spinBias: 1.12, paceBias: 0.98, battingBias: 1.02, legacyBias: 1.08, youthBias: 0.97 },
  MI: { aggression: 1.05, spinBias: 0.98, paceBias: 1.1, battingBias: 1.05, legacyBias: 1.04, youthBias: 1.06 },
  RCB: { aggression: 1.07, spinBias: 0.96, paceBias: 1.03, battingBias: 1.09, legacyBias: 1.05, youthBias: 1.02 },
  KKR: { aggression: 1.03, spinBias: 1.12, paceBias: 1.01, battingBias: 1.03, legacyBias: 1.0, youthBias: 1.05 },
  SRH: { aggression: 1.06, spinBias: 0.97, paceBias: 1.08, battingBias: 1.08, legacyBias: 0.99, youthBias: 1.04 },
  RR: { aggression: 1.0, spinBias: 1.06, paceBias: 1.04, battingBias: 1.03, legacyBias: 0.98, youthBias: 1.1 },
  DC: { aggression: 1.02, spinBias: 1.04, paceBias: 1.04, battingBias: 1.03, legacyBias: 0.99, youthBias: 1.07 },
  PBKS: { aggression: 1.08, spinBias: 0.97, paceBias: 1.06, battingBias: 1.05, legacyBias: 1.0, youthBias: 1.05 },
  LSG: { aggression: 1.01, spinBias: 1.05, paceBias: 1.06, battingBias: 1.02, legacyBias: 1.01, youthBias: 1.03 },
  GT: { aggression: 1.0, spinBias: 1.06, paceBias: 1.09, battingBias: 1.02, legacyBias: 1.02, youthBias: 1.05 },
};

function getRoleTargets(settings: RoomSettings): RoleTargets {
  if (settings.squadMode === "quick11") {
    return {
      wk: 1,
      wkMax: 2,
      opener: 2,
      openerMax: 2,
      middleTop: 2,
      finisher: 1,
      battersMax: 4,
      allRounder: 2,
      allRounderMax: 3,
      pace: 3,
      paceMax: 4,
      spin: 2,
      spinMax: 3,
      bowlersMax: 5,
    };
  }
  if (settings.auctionMode === "duel2") {
    return {
      wk: 2,
      wkMax: 2,
      opener: 2,
      openerMax: 3,
      middleTop: 3,
      finisher: 2,
      battersMax: 5,
      allRounder: 3,
      allRounderMax: 5,
      pace: 4,
      paceMax: 5,
      spin: 2,
      spinMax: 3,
      bowlersMax: 7,
    };
  }
  // Standard 18–25 IPL Mega Auction squad targets & strict anti-hoarding caps
  return {
    wk: 2,
    wkMax: 3,
    opener: 3,
    openerMax: 4,
    middleTop: 4,
    finisher: 2,
    battersMax: 7,
    allRounder: 4,
    allRounderMax: 6,
    pace: 5,
    paceMax: 6,
    spin: 3,
    spinMax: 4,
    bowlersMax: 9,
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

  // 6. Strict Anti-Hoarding Role Hard Caps + Mandatory Slot Reservation
  // Never hoard 4+ WKs, 7+ pacers, 5+ spinners, 8+ pure batters, or 10+ bowlers!
  if (player.role === "Wicketkeeper" && comp.wk >= targets.wkMax) return 0;
  if (player.role === "Fast Bowler" && (comp.pace >= targets.paceMax || comp.bowlers >= targets.bowlersMax)) {
    return 0;
  }
  if (player.role === "Spinner" && (comp.spin >= targets.spinMax || comp.bowlers >= targets.bowlersMax)) {
    return 0;
  }
  if (player.role === "All-Rounder" && comp.allRounder >= targets.allRounderMax) return 0;
  if (player.role === "Batter" && comp.batters >= targets.battersMax) return 0;

  // Check mandatory core role deficits so late slots are reserved for missing positions
  const needWK = comp.wk < 1 ? 1 : 0;
  const needOpeners = Math.max(0, 2 - comp.opener);
  const needBatCore = Math.max(0, 4 - (comp.batters + comp.wk));
  const needAR = Math.max(0, 2 - comp.allRounder);
  const needPace = Math.max(0, 3 - comp.pace);
  const needSpin = Math.max(0, 2 - comp.spin);
  const mandatoryMissing =
    needWK + Math.max(needOpeners, needBatCore) + needAR + needPace + needSpin;

  const fillsMandatory =
    (player.role === "Wicketkeeper" && needWK > 0) ||
    (player.battingOrderHint === "opener" && needOpeners > 0) ||
    ((player.role === "Batter" || player.role === "Wicketkeeper") && needBatCore > 0) ||
    (player.role === "All-Rounder" && needAR > 0) ||
    (player.role === "Fast Bowler" && needPace > 0) ||
    (player.role === "Spinner" && needSpin > 0);

  const slotsLeftToMin = Math.max(0, settings.minSquadSize - team.squad.length);
  const slotsLeftToMax = Math.max(0, settings.maxSquadSize - team.squad.length);

  // If we're running low on remaining squad slots, ONLY buy roles we still desperately need
  if (mandatoryMissing > 0 && slotsLeftToMin <= mandatoryMissing + 1 && !fillsMandatory) {
    // Allow only if team already reached minSquadSize and has extra max slots
    if (team.squad.length < settings.minSquadSize || slotsLeftToMax <= mandatoryMissing) {
      return 0;
    }
  }

  // 7. Dynamic Positional Need Multiplier (sharply tapers once role targets are met)
  let needMultiplier = 1.0;

  if (player.role === "Wicketkeeper") {
    if (comp.wk === 0) needMultiplier += 0.42;
    else if (comp.wk === 1) needMultiplier += 0.1;
    else needMultiplier -= 0.58; // 2 WKs already -> stop bidding aggressively!
  } else if (player.role === "Fast Bowler") {
    if (comp.pace < 2) needMultiplier += 0.36;
    else if (comp.pace < 4) needMultiplier += 0.14;
    else if (comp.pace < targets.pace) needMultiplier -= 0.08;
    else needMultiplier -= 0.52;
  } else if (player.role === "Spinner") {
    if (comp.spin === 0) needMultiplier += 0.36;
    else if (comp.spin < 2) needMultiplier += 0.16;
    else if (comp.spin < targets.spin) needMultiplier -= 0.05;
    else needMultiplier -= 0.55;
  } else if (player.role === "All-Rounder") {
    if (comp.allRounder < 2) needMultiplier += 0.32;
    else if (comp.allRounder < targets.allRounder) needMultiplier += 0.1;
    else needMultiplier -= 0.48;
  } else if (player.role === "Batter") {
    if (player.battingOrderHint === "opener") {
      if (comp.opener < 2) needMultiplier += 0.34;
      else if (comp.opener === 2) needMultiplier += 0.02;
      else if (comp.opener >= targets.opener) needMultiplier -= 0.58; // Stop chasing openers after 2-3!
    } else if (player.battingOrderHint === "finisher") {
      if (comp.finisher < 1) needMultiplier += 0.3;
      else if (comp.finisher < targets.finisher) needMultiplier += 0.1;
      else needMultiplier -= 0.45;
    } else {
      if (comp.middleTop < 2) needMultiplier += 0.28;
      else if (comp.middleTop < targets.middleTop) needMultiplier += 0.06;
      else needMultiplier -= 0.45;
    }
    if (comp.batters >= 5) needMultiplier -= 0.22;
  }

  // Soft balance brake: if team is heavy on bowlers vs batters (or vice versa), tilt strongly to fix it
  const batUnit = comp.batters + comp.wk;
  if ((player.role === "Fast Bowler" || player.role === "Spinner") && comp.bowlers >= batUnit + 2) {
    needMultiplier -= 0.32;
  }
  if ((player.role === "Batter" || player.role === "Wicketkeeper") && batUnit >= comp.bowlers + 2) {
    needMultiplier -= 0.3;
  }

  // Desperation boost if team is behind on squad size with plenty of purse
  if (slotsLeftToMin >= 6 && team.purseRemaining > slotsLeftToMin * 450 && fillsMandatory) {
    needMultiplier += 0.14;
  }

  fairValue *= Math.max(0.28, needMultiplier);

  // 8. Team-specific hidden variance per room+player so bidding wars happen naturally
  const u = seededUnit(`${roomCode}:${team.teamId}:${player.id}`);
  const variance = 0.8 + u * 0.42; // 0.80x to 1.22x
  fairValue *= variance * personality.aggression * purseScale;

  // 9. Realistic Purse Pacing (scales max valuation cleanly with remainingPurse / remainingSlots!)
  // Prevents blowing 70% of budget in the Marquee set so late rounds stay competitive.
  const maxAffordable = getMaxAffordableBid(team, settings);
  const remainingSlots = Math.max(1, settings.minSquadSize - team.squad.length);
  const avgPerSlot = team.purseRemaining / remainingSlots;
  const bigSplashCount = team.squad.filter((p) => p.soldPrice >= 1000).length;

  // Conserve purse after 2 marquee ₹10Cr+ splashes while many slots remain
  if (bigSplashCount >= 2 && remainingSlots >= 10) {
    fairValue *= 0.82;
  } else if (bigSplashCount >= 3 && remainingSlots >= 7) {
    fairValue *= 0.72;
  }

  // Dynamic per-slot multiplier scaled strictly by player tier & remaining slots
  let pacingCap = maxAffordable;
  if (remainingSlots >= 10) {
    if (quality >= 93) {
      // Even generational superstars capped at ~22% of initial purse or 3.1x avgPerSlot
      pacingCap = Math.min(pacingCap, settings.purseLakhs * 0.22, avgPerSlot * 3.15);
    } else if (quality >= 88) {
      pacingCap = Math.min(pacingCap, avgPerSlot * 2.35);
    } else if (quality >= 83) {
      pacingCap = Math.min(pacingCap, avgPerSlot * 1.75);
    } else {
      pacingCap = Math.min(pacingCap, Math.max(player.basePrice, avgPerSlot * 1.15));
    }
  } else if (remainingSlots >= 5) {
    if (quality >= 91) {
      pacingCap = Math.min(pacingCap, avgPerSlot * 2.75);
    } else if (quality >= 85) {
      pacingCap = Math.min(pacingCap, avgPerSlot * 2.0);
    } else {
      pacingCap = Math.min(pacingCap, Math.max(player.basePrice, avgPerSlot * 1.35));
    }
  } else if (team.squad.length >= settings.minSquadSize) {
    // Already met min squad size — only spend surplus purse selectively on upgrades/needs
    pacingCap = Math.min(pacingCap, Math.max(player.basePrice, team.purseRemaining * 0.45));
  }

  const capped = Math.min(fairValue, pacingCap, maxAffordable);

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

/**
 * Realistic Role-Balanced Fast-Forward Auction Simulator:
 * 1) Interleaves remaining players across all 5 roles (sorted by quality) so teams NEVER
 *    spend their whole purse on Batters before Bowlers appear (or vice versa).
 * 2) Runs authentic second-price bidding using role hard caps & purse pacing.
 * 3) Runs a Role Gap-Fill pass so every single franchise guarantees balanced WKs, Openers,
 *    Batters, All-Rounders, Fast Bowlers, and Spinners.
 * 4) Completes every team up to minSquadSize (18) cleanly within purse & overseas caps.
 */
export function simulateFastForwardAuction(params: {
  teams: RoomTeamState[];
  remainingPool: Player[];
  unsoldPool: Player[];
  settings: RoomSettings;
  roomCode: string;
  now: number;
}): { soldDelta: number; unsoldDelta: number; remainingUnsold: Player[] } {
  const { teams, settings, roomCode, now } = params;
  const targets = getRoleTargets(settings);
  let soldDelta = 0;
  let unsoldDelta = 0;

  // Helper: Interleave players round-robin by role (highest quality first within each role)
  const qualityOf = (p: Player) =>
    p.recentFormRating * 0.6 +
    p.iplLegacyRating * 0.4 +
    (p.auctionSet === "Marquee" ? 5 : 0);

  const buckets: Record<Player["role"], Player[]> = {
    Batter: [],
    Wicketkeeper: [],
    "All-Rounder": [],
    "Fast Bowler": [],
    Spinner: [],
  };
  for (const p of params.remainingPool) {
    buckets[p.role].push(p);
  }
  for (const role of Object.keys(buckets) as Player["role"][]) {
    buckets[role].sort((a, b) => qualityOf(b) - qualityOf(a));
  }

  // Weighted interleave order matching realistic IPL squad ratios
  const pattern: Player["role"][] = [
    "Batter",
    "Fast Bowler",
    "All-Rounder",
    "Wicketkeeper",
    "Spinner",
    "Batter",
    "Fast Bowler",
    "All-Rounder",
  ];
  const interleaved: Player[] = [];
  let hasMore = true;
  while (hasMore) {
    hasMore = false;
    for (const role of pattern) {
      const next = buckets[role].shift();
      if (next) {
        interleaved.push(next);
        hasMore = true;
      }
    }
  }

  const unsoldAfterPass1: Player[] = [...params.unsoldPool];
  const soldIds = new Set<string>();
  for (const t of teams) {
    for (const bp of t.squad) soldIds.add(bp.id);
  }

  const awardPlayer = (team: RoomTeamState, player: Player, price: number) => {
    const cleanPrice = Math.max(20, Math.round(price / 5) * 5);
    team.squad.push({
      ...player,
      soldPrice: cleanPrice,
      boughtBy: team.teamId,
      soldAtTimestamp: now,
    });
    team.purseRemaining -= cleanPrice;
    if (player.isOverseas) team.overseasCount++;
    soldIds.add(player.id);
    soldDelta++;
  };

  // PASS 1: Competitive Role-Balanced Interleaved Auction
  const targetPass1Size = Math.min(settings.maxSquadSize, settings.minSquadSize + 1);
  for (const player of interleaved) {
    if (soldIds.has(player.id)) continue;
    if (teams.every((t) => t.squad.length >= targetPass1Size)) break;

    const bids: { team: RoomTeamState; val: number }[] = [];
    for (const team of teams) {
      if (team.squad.length >= targetPass1Size) continue;
      const elig = checkBidEligibility(team, player, 0, null, settings);
      if (!elig.allowed) continue;
      const val = computeAIValuationLakhs(team, player, settings, roomCode);
      if (val >= player.basePrice) {
        bids.push({ team, val });
      }
    }

    if (bids.length === 0) {
      unsoldDelta++;
      unsoldAfterPass1.push(player);
      continue;
    }

    bids.sort((a, b) => b.val - a.val);
    const win = bids[0];
    const runner = bids[1];
    const price = runner
      ? Math.min(win.val, Math.max(player.basePrice, runner.val + 25))
      : player.basePrice;
    awardPlayer(win.team, player, price);
  }

  // PASS 2: Mandatory Role Deficit Fill (Guarantees every team has WKs, Batters, ARs, Pace, Spin!)
  const poolForFill = [
    ...interleaved.filter((p) => !soldIds.has(p.id)),
    ...unsoldAfterPass1.filter((p) => !soldIds.has(p.id)),
  ].sort((a, b) => qualityOf(b) - qualityOf(a));

  const getRoleDeficitPriority = (team: RoomTeamState, player: Player): number => {
    const comp = analyzeSquadComposition(team.squad);
    if (player.role === "Wicketkeeper" && comp.wk < 1) return 100;
    if (player.role === "Fast Bowler" && comp.pace < 3) return 90 - comp.pace * 10;
    if (player.role === "Spinner" && comp.spin < 2) return 88 - comp.spin * 15;
    if (player.role === "All-Rounder" && comp.allRounder < 2) return 85 - comp.allRounder * 12;
    if (player.battingOrderHint === "opener" && comp.opener < 2) return 82 - comp.opener * 12;
    if (player.role === "Batter" && comp.batters + comp.wk < 5) return 75;
    if (player.role === "Wicketkeeper" && comp.wk < targets.wk) return 55;
    if (player.role === "Fast Bowler" && comp.pace < targets.pace) return 50;
    if (player.role === "Spinner" && comp.spin < targets.spin) return 48;
    if (player.role === "All-Rounder" && comp.allRounder < targets.allRounder) return 45;
    if (player.role === "Batter" && comp.batters < targets.battersMax - 1) return 42;
    return 0;
  };

  for (const player of poolForFill) {
    if (soldIds.has(player.id)) continue;
    const needing = teams
      .filter((t) => t.squad.length < settings.minSquadSize)
      .map((team) => {
        const discounted = { ...player, basePrice: Math.min(player.basePrice, 50) };
        const elig = checkBidEligibility(team, discounted, 0, null, settings);
        if (!elig.allowed) return null;
        const prio = getRoleDeficitPriority(team, player);
        if (prio <= 0) return null;
        return { team, prio, discounted };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (needing.length === 0) continue;
    needing.sort((a, b) => b.prio - a.prio || b.team.purseRemaining - a.team.purseRemaining);
    const chosen = needing[0];
    const fairVal = computeAIValuationLakhs(chosen.team, chosen.discounted, settings, roomCode);
    const price = Math.max(
      chosen.discounted.basePrice,
      Math.min(getMaxAffordableBid(chosen.team, settings), Math.max(chosen.discounted.basePrice, Math.round(fairVal * 0.75)))
    );
    awardPlayer(chosen.team, player, price);
  }

  // PASS 3: Final Squad-Minimum Guarantee (fills any remaining slot to minSquadSize respecting caps)
  for (const player of poolForFill) {
    if (soldIds.has(player.id)) continue;
    const underMin = teams
      .filter((t) => t.squad.length < settings.minSquadSize)
      .sort((a, b) => a.squad.length - b.squad.length);
    if (underMin.length === 0) break;

    const cheap = { ...player, basePrice: Math.min(player.basePrice, 30) };
    // Prefer team with fewest players of this role
    let bestTeam: RoomTeamState | null = null;
    let bestRoleCount = 999;
    for (const team of underMin) {
      const elig = checkBidEligibility(team, cheap, 0, null, settings);
      if (!elig.allowed) continue;
      const roleCount = team.squad.filter((p) => p.role === player.role).length;
      if (roleCount < bestRoleCount) {
        bestRoleCount = roleCount;
        bestTeam = team;
      }
    }
    if (bestTeam) {
      awardPlayer(bestTeam, player, cheap.basePrice);
    }
  }

  const remainingUnsold = poolForFill.filter((p) => !soldIds.has(p.id));
  return { soldDelta, unsoldDelta, remainingUnsold };
}
