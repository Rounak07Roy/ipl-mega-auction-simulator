import { NextRequest, NextResponse } from "next/server";
import {
  clearFriendChallenge,
  getHydratedFriendData,
  recordFriendH2H,
  removeFriendLink,
  renameFriendProfile,
  respondFriendRequest,
  restoreFriendProfile,
  sendFriendChallenge,
  sendFriendRequest,
} from "@/lib/friends-store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const clientId = req.nextUrl.searchParams.get("clientId") || "";
  const name = req.nextUrl.searchParams.get("name") || "Captain";
  if (!clientId) {
    return NextResponse.json(
      { ok: false, error: "Missing clientId" },
      { status: 400 }
    );
  }
  const data = await getHydratedFriendData(clientId, name);
  return NextResponse.json({ ok: true, ...data });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action: string;
      clientId: string;
      name?: string;
      targetCode?: string;
      friendCode?: string;
      accept?: boolean;
      roomCode?: string;
      auctionMode?: "full10" | "duel2" | "custom_series";
      seriesFormat?: "single" | "bo3" | "bo5";
      winnerCode?: string;
      loserCode?: string;
    };

    const clientId = String(body.clientId || "");
    const name = String(body.name || "Captain");
    if (!clientId) {
      return NextResponse.json(
        { ok: false, error: "Missing clientId" },
        { status: 400 }
      );
    }

    switch (body.action) {
      case "rename": {
        await renameFriendProfile(clientId, name);
        const data = await getHydratedFriendData(clientId, name);
        return NextResponse.json({ ok: true, ...data });
      }
      case "restore": {
        const res = await restoreFriendProfile(clientId, body.friendCode || "");
        if (!res.ok) {
          return NextResponse.json({ ok: false, error: res.error }, { status: 404 });
        }
        const data = await getHydratedFriendData(clientId, res.profile?.name || name);
        return NextResponse.json({ ok: true, message: "Profile restored!", ...data });
      }
      case "sendRequest": {
        const res = await sendFriendRequest(clientId, name, body.targetCode || "");
        const data = await getHydratedFriendData(clientId, name);
        return NextResponse.json(
          { ok: res.ok, message: res.message, error: res.error, ...data },
          { status: res.ok ? 200 : 400 }
        );
      }
      case "respondRequest": {
        await respondFriendRequest(
          clientId,
          name,
          body.targetCode || "",
          Boolean(body.accept)
        );
        const data = await getHydratedFriendData(clientId, name);
        return NextResponse.json({ ok: true, ...data });
      }
      case "removeFriend": {
        await removeFriendLink(clientId, name, body.targetCode || "");
        const data = await getHydratedFriendData(clientId, name);
        return NextResponse.json({ ok: true, ...data });
      }
      case "challenge": {
        const res = await sendFriendChallenge({
          clientId,
          myName: name,
          targetRawCode: body.targetCode || "",
          roomCode: body.roomCode || "",
          auctionMode:
            body.auctionMode === "duel2" || body.auctionMode === "custom_series"
              ? body.auctionMode
              : "full10",
          seriesFormat:
            body.seriesFormat === "bo5" || body.seriesFormat === "bo3"
              ? body.seriesFormat
              : "single",
        });
        const data = await getHydratedFriendData(clientId, name);
        return NextResponse.json(
          { ok: res.ok, challenge: res.challenge, error: res.error, ...data },
          { status: res.ok ? 200 : 400 }
        );
      }
      case "clearChallenge": {
        await clearFriendChallenge(clientId, name);
        const data = await getHydratedFriendData(clientId, name);
        return NextResponse.json({ ok: true, ...data });
      }
      case "recordH2H": {
        await recordFriendH2H(body.winnerCode || "", body.loserCode || "");
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json(
          { ok: false, error: `Unknown action: ${body.action}` },
          { status: 400 }
        );
    }
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Friends API failed" },
      { status: 500 }
    );
  }
}
