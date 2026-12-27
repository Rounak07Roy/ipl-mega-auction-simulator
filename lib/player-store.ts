import fs from "fs";
import path from "path";
import { Player } from "./types";
import { getAuctionSetOrder } from "./auction-utils";

const DATA_DIR = path.join(process.cwd(), "data");
const BASE_PLAYERS_PATH = path.join(DATA_DIR, "players.json");
const SYNC_CACHE_PATH = path.join(DATA_DIR, "players-cache.json");

export interface PlayersDatasetMeta {
  players: Player[];
  source: "local-seed" | "web-synced";
  lastSyncedAt: string | null;
  totalCount: number;
}

export function loadPlayersDataset(): PlayersDatasetMeta {
  // Prefer synced cache if valid and non-empty
  try {
    if (fs.existsSync(SYNC_CACHE_PATH)) {
      const raw = fs.readFileSync(SYNC_CACHE_PATH, "utf8");
      const parsed = JSON.parse(raw) as {
        players?: Player[];
        lastSyncedAt?: string;
      };
      if (Array.isArray(parsed.players) && parsed.players.length >= 40) {
        return {
          players: parsed.players,
          source: "web-synced",
          lastSyncedAt: parsed.lastSyncedAt ?? null,
          totalCount: parsed.players.length,
        };
      }
    }
  } catch {
    // Fall back silently to base seeded JSON
  }

  const rawBase = fs.readFileSync(BASE_PLAYERS_PATH, "utf8");
  const basePlayers = JSON.parse(rawBase) as Player[];
  return {
    players: basePlayers,
    source: "local-seed",
    lastSyncedAt: null,
    totalCount: basePlayers.length,
  };
}

export function saveSyncedPlayersCache(players: Player[]): string {
  const now = new Date().toISOString();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(
    SYNC_CACHE_PATH,
    JSON.stringify({ lastSyncedAt: now, players }, null, 2),
    "utf8"
  );
  return now;
}

/**
 * Returns players grouped by official IPL Auction Set order,
 * shuffled within each set so every auction feels fresh and unpredictable.
 */
export function buildAuctionOrderPool(players: Player[]): Player[] {
  const buckets = new Map<number, Player[]>();
  for (const p of players) {
    const order = getAuctionSetOrder(p.auctionSet);
    const list = buckets.get(order) ?? [];
    list.push(p);
    buckets.set(order, list);
  }

  const result: Player[] = [];
  const sortedKeys = Array.from(buckets.keys()).sort((a, b) => a - b);
  for (const key of sortedKeys) {
    const group = buckets.get(key) ?? [];
    // Fisher-Yates shuffle within set
    for (let i = group.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [group[i], group[j]] = [group[j], group[i]];
    }
    result.push(...group);
  }
  return result;
}
