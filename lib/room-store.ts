import fs from "fs";
import path from "path";
import { Player, ReactionEvent, RoomState, TeamId } from "./types";

export interface ServerlessRoomRecord {
  state: RoomState;
  pool: Player[];
  acceleratedRoundUsed: boolean;
  /** Deterministic scheduling timestamps (epoch ms) for serverless execution */
  bidDeadlineAt: number | null;
  gavelEndsAt: number | null;
  rtmDeadlineAt: number | null;
  nextAIBidAt: number | null;
  nextAIBidTeamId: TeamId | null;
  nextAIRTMAt: number | null;
  recentReactions: ReactionEvent[];
}

const IS_VERCEL = Boolean(process.env.VERCEL);
const STORE_PATH = IS_VERCEL
  ? "/tmp/ipl-rooms-store.json"
  : path.join(process.cwd(), "data", "rooms-store.json");

const REDIS_URL =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
const REDIS_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
const USE_REDIS = Boolean(REDIS_URL && REDIS_TOKEN);

const ROOM_TTL_SECONDS = 60 * 60 * 24 * 3; // 3 days

// In-memory warm cache shared across requests in the same serverless instance
const globalStore = globalThis as unknown as {
  __iplServerlessRooms?: Map<string, ServerlessRoomRecord>;
  __iplStoreHydrated?: boolean;
};

const memMap =
  globalStore.__iplServerlessRooms ?? new Map<string, ServerlessRoomRecord>();
globalStore.__iplServerlessRooms = memMap;

async function redisCommand(args: (string | number)[]): Promise<unknown> {
  const res = await fetch(REDIS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Redis HTTP ${res.status}`);
  const data = (await res.json()) as { result?: unknown };
  return data.result;
}

function hydrateLocalDiskOnce() {
  if (globalStore.__iplStoreHydrated) return;
  globalStore.__iplStoreHydrated = true;
  try {
    if (!fs.existsSync(STORE_PATH)) return;
    const raw = fs.readFileSync(STORE_PATH, "utf8");
    const list = JSON.parse(raw) as ServerlessRoomRecord[];
    if (!Array.isArray(list)) return;
    for (const rec of list) {
      if (rec?.state?.code) {
        memMap.set(rec.state.code.toUpperCase(), rec);
      }
    }
  } catch {
    // Ignore corrupt cache
  }
}

function flushLocalDisk() {
  try {
    const dir = path.dirname(STORE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const list = Array.from(memMap.values()).slice(0, 30);
    fs.writeFileSync(STORE_PATH, JSON.stringify(list), "utf8");
  } catch {
    // Non-fatal on read-only FS
  }
}

export async function getStoredRoom(
  rawCode: string
): Promise<ServerlessRoomRecord | null> {
  const code = rawCode.trim().toUpperCase();
  hydrateLocalDiskOnce();

  if (USE_REDIS) {
    try {
      const raw = (await redisCommand(["GET", `ipl:room:${code}`])) as
        | string
        | null;
      if (raw) {
        const parsed = JSON.parse(raw) as ServerlessRoomRecord;
        memMap.set(code, parsed);
        return parsed;
      }
    } catch {
      // Fallback to warm memory
    }
  }

  return memMap.get(code) ?? null;
}

export async function saveStoredRoom(
  record: ServerlessRoomRecord
): Promise<void> {
  const code = record.state.code.toUpperCase();
  memMap.set(code, record);

  if (USE_REDIS) {
    try {
      await redisCommand([
        "SET",
        `ipl:room:${code}`,
        JSON.stringify(record),
        "EX",
        ROOM_TTL_SECONDS,
      ]);
      await redisCommand(["SADD", "ipl:rooms:index", code]);
      return;
    } catch {
      // Fallback to local disk/memory
    }
  }

  flushLocalDisk();
}

export async function listStoredRooms(): Promise<
  {
    code: string;
    name: string;
    phase: RoomState["phase"];
    humans: number;
    soldCount: number;
    updatedAt: number;
  }[]
> {
  hydrateLocalDiskOnce();

  if (USE_REDIS) {
    try {
      const codes = (await redisCommand(["SMEMBERS", "ipl:rooms:index"])) as
        | string[]
        | null;
      if (Array.isArray(codes) && codes.length > 0) {
        const fetched = await Promise.all(
          codes.slice(0, 20).map((c) => getStoredRoom(c))
        );
        for (const r of fetched) {
          if (r) memMap.set(r.state.code, r);
        }
      }
    } catch {
      // Fall back to warm memory
    }
  }

  return Array.from(memMap.values())
    .map((r) => ({
      code: r.state.code,
      name: r.state.settings.roomName,
      phase: r.state.phase,
      humans: Object.values(r.state.teams).filter(
        (t) => t.controllerType === "human"
      ).length,
      soldCount: r.state.soldCount,
      updatedAt: r.state.updatedAt || r.state.createdAt,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 12);
}

export function isRedisConfigured(): boolean {
  return USE_REDIS;
}
