import { Player, PlayerRole } from "./types";

export interface LegendPreset {
  name: string;
  role: PlayerRole;
  nationality: string;
  isOverseas: boolean;
  battingOrderHint: Player["battingOrderHint"];
  recentFormRating: number;
  iplLegacyRating: number;
}

/**
 * Curated iconic IPL & T20 Legends catalog so Custom Player autocomplete
 * prevents typos and auto-fills authentic roles & ratings.
 */
export const IPL_LEGENDS_CATALOG: LegendPreset[] = [
  { name: "AB de Villiers", role: "Batter", nationality: "South Africa", isOverseas: true, battingOrderHint: "middle", recentFormRating: 95, iplLegacyRating: 99 },
  { name: "Chris Gayle", role: "Batter", nationality: "West Indies", isOverseas: true, battingOrderHint: "opener", recentFormRating: 93, iplLegacyRating: 99 },
  { name: "Suresh Raina", role: "Batter", nationality: "India", isOverseas: false, battingOrderHint: "top", recentFormRating: 91, iplLegacyRating: 98 },
  { name: "Lasith Malinga", role: "Fast Bowler", nationality: "Sri Lanka", isOverseas: true, battingOrderHint: "tail", recentFormRating: 94, iplLegacyRating: 99 },
  { name: "Sachin Tendulkar", role: "Batter", nationality: "India", isOverseas: false, battingOrderHint: "opener", recentFormRating: 92, iplLegacyRating: 99 },
  { name: "Kieron Pollard", role: "All-Rounder", nationality: "West Indies", isOverseas: true, battingOrderHint: "finisher", recentFormRating: 91, iplLegacyRating: 97 },
  { name: "Dwayne Bravo", role: "All-Rounder", nationality: "West Indies", isOverseas: true, battingOrderHint: "finisher", recentFormRating: 90, iplLegacyRating: 97 },
  { name: "Shane Watson", role: "All-Rounder", nationality: "Australia", isOverseas: true, battingOrderHint: "opener", recentFormRating: 91, iplLegacyRating: 96 },
  { name: "David Warner", role: "Batter", nationality: "Australia", isOverseas: true, battingOrderHint: "opener", recentFormRating: 90, iplLegacyRating: 98 },
  { name: "Shikhar Dhawan", role: "Batter", nationality: "India", isOverseas: false, battingOrderHint: "opener", recentFormRating: 88, iplLegacyRating: 95 },
  { name: "Gautam Gambhir", role: "Batter", nationality: "India", isOverseas: false, battingOrderHint: "opener", recentFormRating: 88, iplLegacyRating: 95 },
  { name: "Yuvraj Singh", role: "All-Rounder", nationality: "India", isOverseas: false, battingOrderHint: "middle", recentFormRating: 89, iplLegacyRating: 95 },
  { name: "Virender Sehwag", role: "Batter", nationality: "India", isOverseas: false, battingOrderHint: "opener", recentFormRating: 90, iplLegacyRating: 95 },
  { name: "Adam Gilchrist", role: "Wicketkeeper", nationality: "Australia", isOverseas: true, battingOrderHint: "opener", recentFormRating: 90, iplLegacyRating: 95 },
  { name: "Brendon McCullum", role: "Wicketkeeper", nationality: "New Zealand", isOverseas: true, battingOrderHint: "opener", recentFormRating: 89, iplLegacyRating: 93 },
  { name: "Dale Steyn", role: "Fast Bowler", nationality: "South Africa", isOverseas: true, battingOrderHint: "tail", recentFormRating: 92, iplLegacyRating: 96 },
  { name: "Zaheer Khan", role: "Fast Bowler", nationality: "India", isOverseas: false, battingOrderHint: "tail", recentFormRating: 88, iplLegacyRating: 94 },
  { name: "Harbhajan Singh", role: "Spinner", nationality: "India", isOverseas: false, battingOrderHint: "tail", recentFormRating: 88, iplLegacyRating: 95 },
  { name: "Shane Warne", role: "Spinner", nationality: "Australia", isOverseas: true, battingOrderHint: "tail", recentFormRating: 90, iplLegacyRating: 96 },
  { name: "Anil Kumble", role: "Spinner", nationality: "India", isOverseas: false, battingOrderHint: "tail", recentFormRating: 89, iplLegacyRating: 94 },
  { name: "Muttiah Muralitharan", role: "Spinner", nationality: "Sri Lanka", isOverseas: true, battingOrderHint: "tail", recentFormRating: 90, iplLegacyRating: 95 },
  { name: "Jacques Kallis", role: "All-Rounder", nationality: "South Africa", isOverseas: true, battingOrderHint: "top", recentFormRating: 90, iplLegacyRating: 95 },
  { name: "Michael Hussey", role: "Batter", nationality: "Australia", isOverseas: true, battingOrderHint: "opener", recentFormRating: 90, iplLegacyRating: 94 },
  { name: "Matthew Hayden", role: "Batter", nationality: "Australia", isOverseas: true, battingOrderHint: "opener", recentFormRating: 89, iplLegacyRating: 93 },
  { name: "Shaun Marsh", role: "Batter", nationality: "Australia", isOverseas: true, battingOrderHint: "opener", recentFormRating: 88, iplLegacyRating: 92 },
  { name: "Ambati Rayudu", role: "Batter", nationality: "India", isOverseas: false, battingOrderHint: "middle", recentFormRating: 87, iplLegacyRating: 93 },
  { name: "Robin Uthappa", role: "Wicketkeeper", nationality: "India", isOverseas: false, battingOrderHint: "opener", recentFormRating: 87, iplLegacyRating: 93 },
  { name: "Dinesh Karthik", role: "Wicketkeeper", nationality: "India", isOverseas: false, battingOrderHint: "finisher", recentFormRating: 89, iplLegacyRating: 94 },
  { name: "Yusuf Pathan", role: "All-Rounder", nationality: "India", isOverseas: false, battingOrderHint: "finisher", recentFormRating: 88, iplLegacyRating: 93 },
  { name: "Irfan Pathan", role: "All-Rounder", nationality: "India", isOverseas: false, battingOrderHint: "middle", recentFormRating: 86, iplLegacyRating: 90 },
  { name: "Imran Tahir", role: "Spinner", nationality: "South Africa", isOverseas: true, battingOrderHint: "tail", recentFormRating: 89, iplLegacyRating: 93 },
  { name: "Amit Mishra", role: "Spinner", nationality: "India", isOverseas: false, battingOrderHint: "tail", recentFormRating: 86, iplLegacyRating: 93 },
  { name: "Piyush Chawla", role: "Spinner", nationality: "India", isOverseas: false, battingOrderHint: "tail", recentFormRating: 86, iplLegacyRating: 92 },
  { name: "Brett Lee", role: "Fast Bowler", nationality: "Australia", isOverseas: true, battingOrderHint: "tail", recentFormRating: 88, iplLegacyRating: 92 },
  { name: "Mitchell Johnson", role: "Fast Bowler", nationality: "Australia", isOverseas: true, battingOrderHint: "tail", recentFormRating: 89, iplLegacyRating: 92 },
  { name: "Morne Morkel", role: "Fast Bowler", nationality: "South Africa", isOverseas: true, battingOrderHint: "tail", recentFormRating: 88, iplLegacyRating: 92 },
  { name: "Albie Morkel", role: "All-Rounder", nationality: "South Africa", isOverseas: true, battingOrderHint: "finisher", recentFormRating: 87, iplLegacyRating: 91 },
  { name: "Ashish Nehra", role: "Fast Bowler", nationality: "India", isOverseas: false, battingOrderHint: "tail", recentFormRating: 88, iplLegacyRating: 92 },
  { name: "Praveen Kumar", role: "Fast Bowler", nationality: "India", isOverseas: false, battingOrderHint: "tail", recentFormRating: 85, iplLegacyRating: 89 },
  { name: "RP Singh", role: "Fast Bowler", nationality: "India", isOverseas: false, battingOrderHint: "tail", recentFormRating: 86, iplLegacyRating: 90 },
  { name: "Kumar Sangakkara", role: "Wicketkeeper", nationality: "Sri Lanka", isOverseas: true, battingOrderHint: "top", recentFormRating: 88, iplLegacyRating: 91 },
  { name: "Mahela Jayawardene", role: "Batter", nationality: "Sri Lanka", isOverseas: true, battingOrderHint: "top", recentFormRating: 87, iplLegacyRating: 90 },
  { name: "Rahul Dravid", role: "Batter", nationality: "India", isOverseas: false, battingOrderHint: "opener", recentFormRating: 86, iplLegacyRating: 91 },
  { name: "Sourav Ganguly", role: "Batter", nationality: "India", isOverseas: false, battingOrderHint: "opener", recentFormRating: 85, iplLegacyRating: 90 },
  { name: "Kevin Pietersen", role: "Batter", nationality: "England", isOverseas: true, battingOrderHint: "top", recentFormRating: 88, iplLegacyRating: 90 },
  { name: "Eoin Morgan", role: "Batter", nationality: "England", isOverseas: true, battingOrderHint: "middle", recentFormRating: 86, iplLegacyRating: 89 },
  { name: "Ben Stokes", role: "All-Rounder", nationality: "England", isOverseas: true, battingOrderHint: "middle", recentFormRating: 90, iplLegacyRating: 93 },
  { name: "Kane Williamson", role: "Batter", nationality: "New Zealand", isOverseas: true, battingOrderHint: "top", recentFormRating: 88, iplLegacyRating: 93 },
  { name: "Steve Smith", role: "Batter", nationality: "Australia", isOverseas: true, battingOrderHint: "top", recentFormRating: 88, iplLegacyRating: 92 },
  { name: "Faf du Plessis", role: "Batter", nationality: "South Africa", isOverseas: true, battingOrderHint: "opener", recentFormRating: 89, iplLegacyRating: 95 },
  { name: "Shane Bond", role: "Fast Bowler", nationality: "New Zealand", isOverseas: true, battingOrderHint: "tail", recentFormRating: 89, iplLegacyRating: 90 },
  { name: "Glenn McGrath", role: "Fast Bowler", nationality: "Australia", isOverseas: true, battingOrderHint: "tail", recentFormRating: 89, iplLegacyRating: 92 },
  { name: "Murali Vijay", role: "Batter", nationality: "India", isOverseas: false, battingOrderHint: "opener", recentFormRating: 86, iplLegacyRating: 91 },
  { name: "Parthiv Patel", role: "Wicketkeeper", nationality: "India", isOverseas: false, battingOrderHint: "opener", recentFormRating: 84, iplLegacyRating: 89 },
  { name: "Wriddhiman Saha", role: "Wicketkeeper", nationality: "India", isOverseas: false, battingOrderHint: "opener", recentFormRating: 85, iplLegacyRating: 90 },
  { name: "Umesh Yadav", role: "Fast Bowler", nationality: "India", isOverseas: false, battingOrderHint: "tail", recentFormRating: 84, iplLegacyRating: 90 },
  { name: "Ishant Sharma", role: "Fast Bowler", nationality: "India", isOverseas: false, battingOrderHint: "tail", recentFormRating: 84, iplLegacyRating: 89 },
  { name: "Mandeep Singh", role: "Batter", nationality: "India", isOverseas: false, battingOrderHint: "middle", recentFormRating: 80, iplLegacyRating: 84 },
  { name: "Manish Pandey", role: "Batter", nationality: "India", isOverseas: false, battingOrderHint: "top", recentFormRating: 83, iplLegacyRating: 89 },
  { name: "Chris Morris", role: "All-Rounder", nationality: "South Africa", isOverseas: true, battingOrderHint: "finisher", recentFormRating: 88, iplLegacyRating: 90 },
  { name: "Shakib Al Hasan", role: "All-Rounder", nationality: "Bangladesh", isOverseas: true, battingOrderHint: "middle", recentFormRating: 87, iplLegacyRating: 91 },
  { name: "Ross Taylor", role: "Batter", nationality: "New Zealand", isOverseas: true, battingOrderHint: "middle", recentFormRating: 87, iplLegacyRating: 90 },
  { name: "JP Duminy", role: "All-Rounder", nationality: "South Africa", isOverseas: true, battingOrderHint: "middle", recentFormRating: 86, iplLegacyRating: 90 },
  { name: "Brad Hogg", role: "Spinner", nationality: "Australia", isOverseas: true, battingOrderHint: "tail", recentFormRating: 86, iplLegacyRating: 89 },
  { name: "Andrew Symonds", role: "All-Rounder", nationality: "Australia", isOverseas: true, battingOrderHint: "middle", recentFormRating: 88, iplLegacyRating: 91 },
];

export type PlayerSuggestion =
  | { kind: "pool"; score: number; player: Player }
  | { kind: "legend"; score: number; legend: LegendPreset };

/** Lightweight edit distance for typo suggestions (e.g. "Kholi" -> "Kohli", "Bhumra" -> "Bumrah") */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = prev[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + cost);
      diag = temp;
    }
  }
  return prev[b.length];
}

function matchScore(queryRaw: string, candidateName: string): number {
  const q = queryRaw.trim().toLowerCase();
  if (!q) return 0;
  const name = candidateName.toLowerCase();
  const words = name.split(/\s+/);

  if (name === q) return 1000;
  if (name.startsWith(q)) return 900 - (name.length - q.length);
  if (words.some((w) => w.startsWith(q))) return 800 - name.length;
  if (name.includes(q)) return 650 - name.indexOf(q);

  // Fuzzy match per token or full string (catches minor spelling errors!)
  if (q.length >= 3) {
    const qTokens = q.split(/\s+/).filter((t) => t.length >= 3);
    let bestDist = levenshtein(q, name);
    for (const qt of qTokens) {
      for (const w of words) {
        const d = levenshtein(qt, w.slice(0, Math.max(qt.length, w.length)));
        if (d < bestDist) bestDist = d;
      }
    }
    if (bestDist === 1) return 520;
    if (bestDist === 2 && q.length >= 4) return 420;
  }

  return 0;
}

/**
 * Returns top ranked player name suggestions as the user types letters,
 * combining the active 231-player IPL pool and the Legends catalog (deduped).
 */
export function getPlayerNameSuggestions(
  query: string,
  poolPlayers: Player[],
  includeLegends = true,
  limit = 8
): PlayerSuggestion[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const results: PlayerSuggestion[] = [];
  const seenNames = new Set<string>();

  for (const p of poolPlayers) {
    const s = matchScore(trimmed, p.name);
    if (s > 0) {
      seenNames.add(p.name.toLowerCase());
      results.push({
        kind: "pool",
        score: s + p.recentFormRating * 0.1,
        player: p,
      });
    }
  }

  if (includeLegends) {
    for (const leg of IPL_LEGENDS_CATALOG) {
      if (seenNames.has(leg.name.toLowerCase())) continue;
      const s = matchScore(trimmed, leg.name);
      if (s > 0) {
        seenNames.add(leg.name.toLowerCase());
        results.push({
          kind: "legend",
          score: s - 10 + leg.iplLegacyRating * 0.08,
          legend: leg,
        });
      }
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}
