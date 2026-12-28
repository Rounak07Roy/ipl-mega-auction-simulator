import {
  FriendChallenge,
  FriendProfile,
  FriendSummary,
} from "./types";
import { kvGet, kvSet } from "./room-store";

const PROFILE_TTL = 60 * 60 * 24 * 45; // 45 days
const ONLINE_WINDOW_MS = 75_000;
const CHALLENGE_TTL_MS = 15 * 60 * 1000; // 15 minutes

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

function generateFriendCode(name: string): string {
  const prefix =
    name
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 7) || "PLAYER";
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}#${digits}`;
}

async function loadProfileByCode(code: string): Promise<FriendProfile | null> {
  const norm = normalizeCode(code);
  if (!norm) return null;
  const raw = await kvGet(`ipl:friend:${norm}`);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as FriendProfile;
    if (!p.friends) p.friends = [];
    if (!p.incomingRequests) p.incomingRequests = [];
    if (!p.outgoingRequests) p.outgoingRequests = [];
    if (!p.h2h) p.h2h = {};
    // Expire stale challenges automatically
    if (
      p.activeChallenge &&
      Date.now() - p.activeChallenge.createdAt > CHALLENGE_TTL_MS
    ) {
      p.activeChallenge = null;
    }
    return p;
  } catch {
    return null;
  }
}

async function saveProfile(profile: FriendProfile): Promise<void> {
  const norm = normalizeCode(profile.friendCode);
  await kvSet(`ipl:friend:${norm}`, JSON.stringify(profile), PROFILE_TTL);
}

export async function getOrCreateFriendProfile(
  clientId: string,
  name: string
): Promise<FriendProfile> {
  const cleanName = (name || "Captain").trim().slice(0, 24) || "Captain";
  const mappedCode = await kvGet(`ipl:client:${clientId}`);

  if (mappedCode) {
    const existing = await loadProfileByCode(mappedCode);
    if (existing) {
      existing.lastSeenAt = Date.now();
      if (cleanName && cleanName !== "Captain" && existing.name !== cleanName) {
        existing.name = cleanName;
      }
      await saveProfile(existing);
      return existing;
    }
  }

  let code = generateFriendCode(cleanName);
  for (let i = 0; i < 6; i++) {
    const taken = await loadProfileByCode(code);
    if (!taken) break;
    code = generateFriendCode(cleanName);
  }

  const fresh: FriendProfile = {
    friendCode: code,
    clientId,
    name: cleanName,
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    h2h: {},
    activeChallenge: null,
    lastSeenAt: Date.now(),
  };

  await Promise.all([
    saveProfile(fresh),
    kvSet(`ipl:client:${clientId}`, code, PROFILE_TTL),
  ]);
  return fresh;
}

export async function getHydratedFriendData(
  clientId: string,
  name: string
): Promise<{ profile: FriendProfile; friends: FriendSummary[] }> {
  const profile = await getOrCreateFriendProfile(clientId, name);
  const friendProfiles = await Promise.all(
    profile.friends.slice(0, 30).map((fc) => loadProfileByCode(fc))
  );

  const now = Date.now();
  const friends: FriendSummary[] = [];
  for (const fp of friendProfiles) {
    if (!fp) continue;
    const rec = profile.h2h[fp.friendCode] || { wins: 0, losses: 0 };
    friends.push({
      friendCode: fp.friendCode,
      name: fp.name,
      online: now - (fp.lastSeenAt || 0) < ONLINE_WINDOW_MS,
      wins: rec.wins,
      losses: rec.losses,
    });
  }

  friends.sort((a, b) => Number(b.online) - Number(a.online) || b.wins - a.wins);
  return { profile, friends };
}

export async function restoreFriendProfile(
  clientId: string,
  rawFriendCode: string
): Promise<{ ok: boolean; profile?: FriendProfile; error?: string }> {
  const norm = normalizeCode(rawFriendCode);
  const existing = await loadProfileByCode(norm);
  if (!existing) {
    return {
      ok: false,
      error: `Friend Code "${norm}" was not found. Double-check spelling & #digits.`,
    };
  }
  existing.clientId = clientId;
  existing.lastSeenAt = Date.now();
  await Promise.all([
    saveProfile(existing),
    kvSet(`ipl:client:${clientId}`, existing.friendCode, PROFILE_TTL),
  ]);
  return { ok: true, profile: existing };
}

export async function renameFriendProfile(
  clientId: string,
  newName: string
): Promise<FriendProfile> {
  const profile = await getOrCreateFriendProfile(clientId, newName);
  const clean = newName.trim().slice(0, 24);
  if (clean) {
    profile.name = clean;
    profile.lastSeenAt = Date.now();
    await saveProfile(profile);
  }
  return profile;
}

export async function sendFriendRequest(
  clientId: string,
  myName: string,
  targetRawCode: string
): Promise<{ ok: boolean; message?: string; error?: string }> {
  const me = await getOrCreateFriendProfile(clientId, myName);
  const targetCode = normalizeCode(targetRawCode);

  if (!targetCode || !targetCode.includes("#")) {
    return { ok: false, error: "Enter a valid Friend Code like RAHUL#4821." };
  }
  if (targetCode === me.friendCode) {
    return { ok: false, error: "You cannot add your own Friend Code." };
  }
  if (me.friends.includes(targetCode)) {
    return { ok: false, error: `${targetCode} is already on your Friends List!` };
  }

  const target = await loadProfileByCode(targetCode);
  if (!target) {
    return {
      ok: false,
      error: `No player found with Friend Code "${targetCode}". Ask them to open the homepage once!`,
    };
  }

  // Mutual auto-accept if target already sent us a request
  const mutual = me.incomingRequests.some((r) => r.fromCode === targetCode);
  if (mutual) {
    me.incomingRequests = me.incomingRequests.filter(
      (r) => r.fromCode !== targetCode
    );
    target.outgoingRequests = target.outgoingRequests.filter(
      (c) => c !== me.friendCode
    );
    if (!me.friends.includes(targetCode)) me.friends.push(targetCode);
    if (!target.friends.includes(me.friendCode)) target.friends.push(me.friendCode);
    await Promise.all([saveProfile(me), saveProfile(target)]);
    return { ok: true, message: `You and ${target.name} are now friends!` };
  }

  if (!target.incomingRequests.some((r) => r.fromCode === me.friendCode)) {
    target.incomingRequests.unshift({
      fromCode: me.friendCode,
      fromName: me.name,
      createdAt: Date.now(),
    });
  }
  if (!me.outgoingRequests.includes(targetCode)) {
    me.outgoingRequests.push(targetCode);
  }

  await Promise.all([saveProfile(me), saveProfile(target)]);
  return { ok: true, message: `Friend request sent to ${target.name} (${targetCode})!` };
}

export async function respondFriendRequest(
  clientId: string,
  myName: string,
  fromRawCode: string,
  accept: boolean
): Promise<{ ok: boolean; error?: string }> {
  const me = await getOrCreateFriendProfile(clientId, myName);
  const fromCode = normalizeCode(fromRawCode);
  const sender = await loadProfileByCode(fromCode);

  me.incomingRequests = me.incomingRequests.filter((r) => r.fromCode !== fromCode);
  if (sender) {
    sender.outgoingRequests = sender.outgoingRequests.filter(
      (c) => c !== me.friendCode
    );
  }

  if (accept && sender) {
    if (!me.friends.includes(fromCode)) me.friends.push(fromCode);
    if (!sender.friends.includes(me.friendCode)) sender.friends.push(me.friendCode);
  }

  await Promise.all([saveProfile(me), ...(sender ? [saveProfile(sender)] : [])]);
  return { ok: true };
}

export async function removeFriendLink(
  clientId: string,
  myName: string,
  targetRawCode: string
): Promise<{ ok: boolean }> {
  const me = await getOrCreateFriendProfile(clientId, myName);
  const targetCode = normalizeCode(targetRawCode);
  me.friends = me.friends.filter((c) => c !== targetCode);
  const target = await loadProfileByCode(targetCode);
  if (target) {
    target.friends = target.friends.filter((c) => c !== me.friendCode);
    await Promise.all([saveProfile(me), saveProfile(target)]);
  } else {
    await saveProfile(me);
  }
  return { ok: true };
}

export async function sendFriendChallenge(params: {
  clientId: string;
  myName: string;
  targetRawCode: string;
  roomCode: string;
  auctionMode: "full10" | "duel2" | "custom_series";
  seriesFormat: "single" | "bo3" | "bo5";
}): Promise<{ ok: boolean; challenge?: FriendChallenge; error?: string }> {
  const me = await getOrCreateFriendProfile(params.clientId, params.myName);
  const targetCode = normalizeCode(params.targetRawCode);
  const target = await loadProfileByCode(targetCode);
  if (!target) {
    return { ok: false, error: `Friend ${targetCode} not found.` };
  }

  const challenge: FriendChallenge = {
    id: `chg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fromCode: me.friendCode,
    fromName: me.name,
    toCode: target.friendCode,
    toName: target.name,
    roomCode: params.roomCode.toUpperCase(),
    auctionMode: params.auctionMode,
    seriesFormat: params.seriesFormat,
    createdAt: Date.now(),
  };

  target.activeChallenge = challenge;
  await saveProfile(target);
  return { ok: true, challenge };
}

export async function clearFriendChallenge(
  clientId: string,
  myName: string
): Promise<{ ok: boolean }> {
  const me = await getOrCreateFriendProfile(clientId, myName);
  me.activeChallenge = null;
  await saveProfile(me);
  return { ok: true };
}

export async function recordFriendH2H(
  winnerRawCode: string,
  loserRawCode: string
): Promise<void> {
  const wCode = normalizeCode(winnerRawCode);
  const lCode = normalizeCode(loserRawCode);
  if (!wCode || !lCode || wCode === lCode) return;

  const [winner, loser] = await Promise.all([
    loadProfileByCode(wCode),
    loadProfileByCode(lCode),
  ]);
  if (!winner || !loser) return;

  const wRec = winner.h2h[lCode] || { wins: 0, losses: 0 };
  wRec.wins += 1;
  winner.h2h[lCode] = wRec;

  const lRec = loser.h2h[wCode] || { wins: 0, losses: 0 };
  lRec.losses += 1;
  loser.h2h[wCode] = lRec;

  await Promise.all([saveProfile(winner), saveProfile(loser)]);
}
