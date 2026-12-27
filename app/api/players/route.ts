import { NextResponse } from "next/server";
import { loadPlayersDataset } from "@/lib/player-store";

export async function GET() {
  const dataset = loadPlayersDataset();
  return NextResponse.json({
    ok: true,
    source: dataset.source,
    lastSyncedAt: dataset.lastSyncedAt,
    totalCount: dataset.totalCount,
    players: dataset.players,
  });
}
