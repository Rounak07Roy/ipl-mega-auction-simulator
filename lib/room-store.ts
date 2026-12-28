import fs from "fs";
import path from "path";
import { createClient, type RedisClientType } from "redis";
import { Player, ReactionEvent, RoomState, TeamId } from "./types";

/**
 * Hot room state stored in Redis on every bid/poll (tiny ~5-8KB JSON).
 * The 231-player `pool` is stored separately ONCE per room so every bid/poll
 * is 15-20x faster with zero 100KB serialization overhead.
 */
export interface HotRoomData {
  state: RoomState;
  acceleratedRoundUsed: boolean;
  bidDeadlineAt: number | null;
  gavelEndsAt: number | null;
  rtmDeadlineAt: number | null;
  nextAIBidAt: number | null;
  nextAIBidTeamId: TeamId | null;
  nextAIRTMAt: number | null;
  recentReactions: ReactionEvent[];
  /** Map of clientId -> unique managerName for every human who joined this room */
  participants: Record<string, string>;
  /** Map of clientId -> last heartbeat timestamp (ms) for seamless disconnect AI takeover */
  clientHeartbeats?: Record<string, number>;
}

export interface ServerlessRoomRecord extends HotRoomData {
  pool: Player[];
}

const IS_VERCEL = Boolean(process.env.VERCEL);
const STORE_PATH = IS_VERCEL
  ? "/tmp/ipl-rooms-store.json"
  : path.join(process.cwd(), "data", "rooms-store.json");

const REDIS_TCP_URL = process.env.REDIS_URL || "";
const UPSTASH_URL =
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
const UPSTASH_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";

const USE_TCP_REDIS = Boolean(REDIS_TCP_URL);
const USE_UPSTASH_REST = !USE_TCP_REDIS && Boolean(UPSTASH_URL && UPSTASH_TOKEN);

const ROOM_TTL_SECONDS = 60 * 60 * 24 * 3; // 3 days
export const MAX_SAVED_ROOMS = 5;

const globalStore = globalThis as unknown as {
  __iplServerlessRooms?: Map<string, ServerlessRoomRecord>;
  __iplPoolCache?: Map<string, Player[]>;
  __iplStoreHydrated?: boolean;
  __iplRedisClient?: RedisClientType;
  __iplRedisConnecting?: Promise<RedisClientType> | null;
};

const memMap =
  globalStore.__iplServerlessRooms ?? new Map<string, ServerlessRoomRecord>();
globalStore.__iplServerlessRooms = memMap;

const poolCache = globalStore.__iplPoolCache ?? new Map<string, Player[]>();
globalStore.__iplPoolCache = poolCache;

const TCP_OP_TIMEOUT_MS = 1200;

function withTimeout<T>(promise: Promise<T>, ms = TCP_OP_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Redis timeout")), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function resetTcpRedisClient() {
  const existing = globalStore.__iplRedisClient;
  globalStore.__iplRedisClient = undefined;
  globalStore.__iplRedisConnecting = null;
  if (existing) {
    try {
      existing.disconnect().catch(() => {});
    } catch {}
  }
}

async function getTcpRedisClient(): Promise<RedisClientType> {
  if (globalStore.__iplRedisClient?.isOpen) {
    return globalStore.__iplRedisClient;
  }
  if (globalStore.__iplRedisConnecting) {
    return globalStore.__iplRedisConnecting;
  }

  const client = createClient({
    url: REDIS_TCP_URL,
    socket: {
      connectTimeout: 2500,
      keepAlive: true,
      keepAliveInitialDelay: 5000,
      reconnectStrategy: (retries) => (retries > 1 ? false : 150),
    },
  }) as RedisClientType;

  client.on("error", () => {
    resetTcpRedisClient();
  });

  globalStore.__iplRedisConnecting = withTimeout(client.connect(), 2800)
    .then(() => {
      globalStore.__iplRedisClient = client;
      globalStore.__iplRedisConnecting = null;
      return client;
    })
    .catch((err) => {
      resetTcpRedisClient();
      throw err;
    });

  return globalStore.__iplRedisConnecting;
}

async function upstashCommand(args: (string | number)[]): Promise<unknown> {
  const res = await fetch(UPSTASH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${UPSTASH_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Redis REST HTTP ${res.status}`);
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
        const code = rec.state.code.toUpperCase();
        if (!rec.participants) rec.participants = {};
        memMap.set(code, rec);
        if (Array.isArray(rec.pool)) poolCache.set(code, rec.pool);
      }
    }
  } catch {}
}

function flushLocalDisk() {
  try {
    const dir = path.dirname(STORE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const list = Array.from(memMap.values())
      .sort(
        (a, b) =>
          (b.state.updatedAt || b.state.createdAt) -
          (a.state.updatedAt || a.state.createdAt)
      )
      .slice(0, MAX_SAVED_ROOMS);
    fs.writeFileSync(STORE_PATH, JSON.stringify(list), "utf8");
  } catch {}
}

export async function deleteStoredRoom(rawCode: string): Promise<void> {
  const code = rawCode.trim().toUpperCase();
  memMap.delete(code);
  poolCache.delete(code);

  if (USE_TCP_REDIS) {
    try {
      const client = await getTcpRedisClient();
      await withTimeout(
        Promise.all([
          client.del(`ipl:room:${code}`),
          client.del(`ipl:room:${code}:pool`),
          client.sRem("ipl:rooms:index", code),
        ])
      );
      return;
    } catch {
      resetTcpRedisClient();
    }
  } else if (USE_UPSTASH_REST) {
    try {
      await withTimeout(
        Promise.all([
          upstashCommand(["DEL", `ipl:room:${code}`]),
          upstashCommand(["DEL", `ipl:room:${code}:pool`]),
          upstashCommand(["SREM", "ipl:rooms:index", code]),
        ])
      );
      return;
    } catch {}
  }

  flushLocalDisk();
}

/**
 * Keeps at most MAX_SAVED_ROOMS (5) rooms in Redis/memory to minimize storage usage.
 */
async function pruneOldRoomsIfNeeded(): Promise<void> {
  try {
    const all = await listStoredRooms(20);
    if (all.length <= MAX_SAVED_ROOMS) return;
    const toDelete = all.slice(MAX_SAVED_ROOMS);
    await Promise.all(toDelete.map((r) => deleteStoredRoom(r.code)));
  } catch {}
}

function splitHot(record: ServerlessRoomRecord): HotRoomData {
  const { pool: _pool, ...hot } = record;
  void _pool;
  return hot;
}

export async function getStoredRoom(
  rawCode: string
): Promise<ServerlessRoomRecord | null> {
  const code = rawCode.trim().toUpperCase();
  hydrateLocalDiskOnce();

  if (USE_TCP_REDIS) {
    try {
      const client = await getTcpRedisClient();
      const cachedPool = poolCache.get(code);

      if (cachedPool) {
        // Fast path: only fetch the tiny hot room state (~5KB) with strict 1.8s timeout!
        const rawHot = await withTimeout(client.get(`ipl:room:${code}`));
        if (rawHot) {
          const parsed = JSON.parse(rawHot) as HotRoomData & { pool?: Player[] };
          const full: ServerlessRoomRecord = {
            ...parsed,
            participants: parsed.participants || {},
            pool: parsed.pool || cachedPool,
          };
          memMap.set(code, full);
          return full;
        }
      } else {
        // Cold instance: fetch hot state + pool in parallel with strict timeout!
        const [rawHot, rawPool] = await withTimeout(
          Promise.all([
            client.get(`ipl:room:${code}`),
            client.get(`ipl:room:${code}:pool`),
          ])
        );
        if (rawHot) {
          const parsed = JSON.parse(rawHot) as HotRoomData & { pool?: Player[] };
          const pool = rawPool
            ? (JSON.parse(rawPool) as Player[])
            : parsed.pool || [];
          poolCache.set(code, pool);
          const full: ServerlessRoomRecord = {
            ...parsed,
            participants: parsed.participants || {},
            pool,
          };
          memMap.set(code, full);
          return full;
        }
      }
    } catch {
      // Destroy zombie TCP socket immediately so next call opens a clean connection
      resetTcpRedisClient();
    }
  } else if (USE_UPSTASH_REST) {
    try {
      const cachedPool = poolCache.get(code);
      const rawHot = (await upstashCommand(["GET", `ipl:room:${code}`])) as
        | string
        | null;
      if (rawHot) {
        const parsed = JSON.parse(rawHot) as HotRoomData & { pool?: Player[] };
        let pool = cachedPool || parsed.pool;
        if (!pool) {
          const rawPool = (await upstashCommand([
            "GET",
            `ipl:room:${code}:pool`,
          ])) as string | null;
          pool = rawPool ? (JSON.parse(rawPool) as Player[]) : [];
        }
        poolCache.set(code, pool);
        const full: ServerlessRoomRecord = {
          ...parsed,
          participants: parsed.participants || {},
          pool,
        };
        memMap.set(code, full);
        return full;
      }
    } catch {}
  }

  return memMap.get(code) ?? null;
}

/**
 * Saves hot room state. Pass `savePool = true` ONLY when creating the room
 * or appending the accelerated unsold round!
 */
export async function saveStoredRoom(
  record: ServerlessRoomRecord,
  savePool = false
): Promise<void> {
  const code = record.state.code.toUpperCase();
  memMap.set(code, record);
  poolCache.set(code, record.pool);

  const hotJson = JSON.stringify(splitHot(record));

  if (USE_TCP_REDIS) {
    try {
      const client = await getTcpRedisClient();
      const ops: Promise<unknown>[] = [
        client.set(`ipl:room:${code}`, hotJson, { EX: ROOM_TTL_SECONDS }),
      ];
      if (savePool) {
        ops.push(
          client.set(`ipl:room:${code}:pool`, JSON.stringify(record.pool), {
            EX: ROOM_TTL_SECONDS,
          }),
          client.sAdd("ipl:rooms:index", code)
        );
      }
      await withTimeout(Promise.all(ops));
      if (savePool) {
        // Fire-and-forget pruning of oldest rooms beyond 5 so create stays fast
        void pruneOldRoomsIfNeeded();
      }
      return;
    } catch {
      resetTcpRedisClient();
    }
  } else if (USE_UPSTASH_REST) {
    try {
      const ops: Promise<unknown>[] = [
        upstashCommand(["SET", `ipl:room:${code}`, hotJson, "EX", ROOM_TTL_SECONDS]),
      ];
      if (savePool) {
        ops.push(
          upstashCommand([
            "SET",
            `ipl:room:${code}:pool`,
            JSON.stringify(record.pool),
            "EX",
            ROOM_TTL_SECONDS,
          ]),
          upstashCommand(["SADD", "ipl:rooms:index", code])
        );
      }
      await withTimeout(Promise.all(ops));
      if (savePool) {
        void pruneOldRoomsIfNeeded();
      }
      return;
    } catch {
      resetTcpRedisClient();
    }
  }

  flushLocalDisk();
}

export async function listStoredRooms(limit = MAX_SAVED_ROOMS): Promise<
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

  if (USE_TCP_REDIS) {
    try {
      const client = await getTcpRedisClient();
      const codes = await withTimeout(client.sMembers("ipl:rooms:index"));
      if (Array.isArray(codes) && codes.length > 0) {
        const hotList = await withTimeout(
          Promise.all(codes.slice(0, 20).map((c) => client.get(`ipl:room:${c}`)))
        );
        const rooms: {
          code: string;
          name: string;
          phase: RoomState["phase"];
          humans: number;
          soldCount: number;
          updatedAt: number;
        }[] = [];
        for (const raw of hotList) {
          if (!raw) continue;
          const r = JSON.parse(raw) as HotRoomData;
          rooms.push({
            code: r.state.code,
            name: r.state.settings.roomName,
            phase: r.state.phase,
            humans: Object.values(r.state.teams).filter(
              (t) => t.controllerType === "human"
            ).length,
            soldCount: r.state.soldCount,
            updatedAt: r.state.updatedAt || r.state.createdAt,
          });
        }
        return rooms.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
      }
    } catch {
      resetTcpRedisClient();
    }
  } else if (USE_UPSTASH_REST) {
    try {
      const codes = (await upstashCommand(["SMEMBERS", "ipl:rooms:index"])) as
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
    } catch {}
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
    .slice(0, limit);
}

export function isRedisConfigured(): boolean {
  return USE_TCP_REDIS || USE_UPSTASH_REST;
}

// --- Shared Generic KV Helpers (used by Friends Store & H2H Profiles) ---
const globalKV = globalThis as unknown as {
  __iplGenericKV?: Map<string, string>;
};
const memKV = globalKV.__iplGenericKV ?? new Map<string, string>();
globalKV.__iplGenericKV = memKV;

export async function kvGet(key: string): Promise<string | null> {
  if (USE_TCP_REDIS) {
    try {
      const client = await getTcpRedisClient();
      const val = await withTimeout(client.get(key));
      if (val !== null) {
        memKV.set(key, val);
        return val;
      }
      return null;
    } catch {
      resetTcpRedisClient();
    }
  } else if (USE_UPSTASH_REST) {
    try {
      const val = (await withTimeout(upstashCommand(["GET", key]))) as
        | string
        | null;
      if (val !== null) {
        memKV.set(key, val);
        return val;
      }
      return null;
    } catch {}
  }
  return memKV.get(key) ?? null;
}

export async function kvSet(
  key: string,
  value: string,
  ttlSeconds = 60 * 60 * 24 * 30
): Promise<void> {
  memKV.set(key, value);
  if (USE_TCP_REDIS) {
    try {
      const client = await getTcpRedisClient();
      await withTimeout(client.set(key, value, { EX: ttlSeconds }));
      return;
    } catch {
      resetTcpRedisClient();
    }
  } else if (USE_UPSTASH_REST) {
    try {
      await withTimeout(upstashCommand(["SET", key, value, "EX", ttlSeconds]));
      return;
    } catch {}
  }
}

export async function kvDel(key: string): Promise<void> {
  memKV.delete(key);
  if (USE_TCP_REDIS) {
    try {
      const client = await getTcpRedisClient();
      await withTimeout(client.del(key));
      return;
    } catch {
      resetTcpRedisClient();
    }
  } else if (USE_UPSTASH_REST) {
    try {
      await withTimeout(upstashCommand(["DEL", key]));
      return;
    } catch {}
  }
}
