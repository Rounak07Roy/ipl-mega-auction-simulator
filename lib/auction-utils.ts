import { Player, RoomSettings, RoomTeamState, TeamId } from "./types";

/**
 * Formats an amount in Lakhs into broadcast-style INR currency:
 * e.g. 12000 -> "₹120.00 Cr", 250 -> "₹2.50 Cr", 75 -> "₹75 L"
 */
export function formatINR(lakhs: number, compact = false): string {
  if (lakhs <= 0) return "₹0";
  if (lakhs >= 100) {
    const cr = lakhs / 100;
    const formatted = compact
      ? Number(cr.toFixed(2)).toString()
      : cr.toFixed(2);
    return `₹${formatted} Cr`;
  }
  return `₹${Math.round(lakhs)} L`;
}

/**
 * Realistic IPL bid increment slabs (all values in Lakhs):
 * - Under ₹1 Cr (< 100L): +₹0.20 Cr (+20L)
 * - ₹1 Cr to ₹5 Cr (100L to < 500L): +₹0.25 Cr (+25L)
 * - ₹5 Cr and above (>= 500L): +₹0.50 Cr (+50L)
 */
export function getBidIncrement(currentBidLakhs: number): number {
  if (currentBidLakhs < 100) return 20;
  if (currentBidLakhs < 500) return 25;
  return 50;
}

/**
 * Computes the next valid bid amount in Lakhs.
 * If no one has bid yet (highestBidder === null), the opening bid is the player's basePrice.
 */
export function getNextBidAmount(
  currentBidLakhs: number,
  basePriceLakhs: number,
  hasAnyBid: boolean
): number {
  if (!hasAnyBid || currentBidLakhs === 0) {
    return basePriceLakhs;
  }
  return currentBidLakhs + getBidIncrement(currentBidLakhs);
}

/**
 * Minimum base price reserve per remaining required slot (30 Lakhs = ₹0.30 Cr)
 */
export const MIN_SLOT_RESERVE_LAKHS = 30;

/**
 * Calculates maximum bid a team can safely place while still being able to fill minSquadSize.
 */
export function getMaxAffordableBid(
  team: RoomTeamState,
  settings: RoomSettings
): number {
  const remainingRequiredAfterThis = Math.max(
    0,
    settings.minSquadSize - (team.squad.length + 1)
  );
  const reserveNeeded = remainingRequiredAfterThis * MIN_SLOT_RESERVE_LAKHS;
  return Math.max(0, team.purseRemaining - reserveNeeded);
}

export interface BidEligibility {
  allowed: boolean;
  reason?: string;
  nextBid: number;
  maxAffordable: number;
}

export function checkBidEligibility(
  team: RoomTeamState,
  player: Player | null,
  currentBidLakhs: number,
  highestBidder: TeamId | null,
  settings: RoomSettings
): BidEligibility {
  if (!player) {
    return {
      allowed: false,
      reason: "No active player on the block",
      nextBid: 0,
      maxAffordable: 0,
    };
  }

  const nextBid = getNextBidAmount(
    currentBidLakhs,
    player.basePrice,
    highestBidder !== null
  );
  const maxAffordable = getMaxAffordableBid(team, settings);

  if (highestBidder === team.teamId) {
    return {
      allowed: false,
      reason: "You already hold the highest bid",
      nextBid,
      maxAffordable,
    };
  }

  if (team.squad.length >= settings.maxSquadSize) {
    return {
      allowed: false,
      reason: `Squad full (${settings.maxSquadSize}/${settings.maxSquadSize})`,
      nextBid,
      maxAffordable,
    };
  }

  if (player.isOverseas && team.overseasCount >= settings.maxOverseas) {
    return {
      allowed: false,
      reason: `Overseas limit reached (${settings.maxOverseas}/${settings.maxOverseas})`,
      nextBid,
      maxAffordable,
    };
  }

  if (team.purseRemaining < nextBid) {
    return {
      allowed: false,
      reason: `Insufficient purse (${formatINR(team.purseRemaining)} left)`,
      nextBid,
      maxAffordable,
    };
  }

  if (nextBid > maxAffordable) {
    return {
      allowed: false,
      reason: `Must reserve ${formatINR(team.purseRemaining - maxAffordable)} to complete ${settings.minSquadSize}-player squad`,
      nextBid,
      maxAffordable,
    };
  }

  return {
    allowed: true,
    nextBid,
    maxAffordable,
  };
}

export function generateRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function getCountryFlag(nationality: string): string {
  const map: Record<string, string> = {
    India: "🇮🇳",
    Australia: "🇦🇺",
    England: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    "South Africa": "🇿🇦",
    "New Zealand": "🇳🇿",
    "West Indies": "🏝️",
    Afghanistan: "🇦🇫",
    "Sri Lanka": "🇱🇰",
    Bangladesh: "🇧🇩",
    Ireland: "🇮🇪",
    Zimbabwe: "🇿🇼",
    Singapore: "🇸🇬",
    USA: "🇺🇸",
    Namibia: "🇳🇦",
  };
  return map[nationality] || "🌍";
}

export function getAuctionSetOrder(set: Player["auctionSet"]): number {
  const order: Record<Player["auctionSet"], number> = {
    Marquee: 0,
    Batters: 1,
    "All-Rounders": 2,
    Wicketkeepers: 3,
    "Fast Bowlers": 4,
    Spinners: 5,
    "Uncapped Gems": 6,
  };
  return order[set] ?? 99;
}
