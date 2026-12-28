import { BoughtPlayer, RoomState, TeamId } from "./types";
import { TEAM_IDS } from "./teams";
import { analyzeSquadComposition } from "./ai-bidder";

export interface FranchiseGradeReport {
  teamId: TeamId;
  grade: "A+" | "A" | "A-" | "B+" | "B" | "B-" | "C+" | "C";
  overallScore: number; // 0-100
  balanceScore: number; // 0-100
  valueScore: number; // 0-100
  starPowerScore: number; // 0-100
  mostExpensive: BoughtPlayer | null;
  bestSteal: { player: BoughtPlayer; surplusLakhs: number } | null;
  verdict: string;
}

export interface AuctionReportCard {
  franchises: FranchiseGradeReport[];
  mostExpensiveOverall: BoughtPlayer | null;
  biggestStealOverall: { player: BoughtPlayer; fairValueLakhs: number; surplusLakhs: number } | null;
  biggestOverpayOverall: { player: BoughtPlayer; fairValueLakhs: number; overpayLakhs: number } | null;
}

/**
 * Intrinsic market fair value (in Lakhs) independent of team needs,
 * used to objectively grade steals vs overpays.
 */
function intrinsicFairValueLakhs(p: BoughtPlayer, purseLakhs: number): number {
  const q = p.recentFormRating * 0.58 + p.iplLegacyRating * 0.42;
  const scale = purseLakhs / 12000;
  let val: number;
  if (q >= 93) val = 1350 + (q - 93) * 140;
  else if (q >= 88) val = 750 + (q - 88) * 120;
  else if (q >= 83) val = 360 + (q - 83) * 78;
  else if (q >= 77) val = 130 + (q - 77) * 38;
  else val = 40 + Math.max(0, q - 65) * 8;

  if (!p.isOverseas) val *= 1.18;
  if (p.auctionSet === "Marquee") val *= 1.12;
  return Math.round(val * scale);
}

function scoreToGrade(score: number): FranchiseGradeReport["grade"] {
  if (score >= 90) return "A+";
  if (score >= 85) return "A";
  if (score >= 80) return "A-";
  if (score >= 75) return "B+";
  if (score >= 70) return "B";
  if (score >= 65) return "B-";
  if (score >= 58) return "C+";
  return "C";
}

export function generateAuctionReportCard(room: RoomState): AuctionReportCard {
  const allBought: BoughtPlayer[] = [];
  const franchises: FranchiseGradeReport[] = [];

  let mostExpensiveOverall: BoughtPlayer | null = null;
  let biggestStealOverall: AuctionReportCard["biggestStealOverall"] = null;
  let biggestOverpayOverall: AuctionReportCard["biggestOverpayOverall"] = null;

  for (const id of TEAM_IDS) {
    const team = room.teams[id];
    const squad = team.squad;
    allBought.push(...squad);

    const comp = analyzeSquadComposition(squad);

    // 1. Squad Balance Score (0-100)
    let balance = 50;
    if (comp.wk >= 1) balance += 10;
    if (comp.wk >= 2) balance += 4;
    if (comp.opener >= 2) balance += 8;
    if (comp.middleTop >= 3) balance += 7;
    if (comp.finisher >= 2) balance += 6;
    if (comp.allRounder >= 2) balance += 7;
    if (comp.pace >= 4) balance += 8;
    else if (comp.pace >= 3) balance += 4;
    if (comp.spin >= 2) balance += 6;
    else if (comp.spin >= 1) balance += 3;
    balance = Math.min(100, balance);

    // 2. Top-11 Star Power Score (0-100)
    const top11 = [...squad]
      .sort(
        (a, b) =>
          b.recentFormRating * 0.6 +
          b.iplLegacyRating * 0.4 -
          (a.recentFormRating * 0.6 + a.iplLegacyRating * 0.4)
      )
      .slice(0, 11);
    const starPower =
      top11.length > 0
        ? Math.round(
            top11.reduce(
              (s, p) => s + p.recentFormRating * 0.6 + p.iplLegacyRating * 0.4,
              0
            ) / top11.length
          )
        : 60;

    // 3. Value-for-Money Score & Steals/Overpays
    let totalFair = 0;
    let totalPaid = 0;
    let mostExp: BoughtPlayer | null = null;
    let bestSteal: { player: BoughtPlayer; surplusLakhs: number } | null = null;

    for (const p of squad) {
      const fair = intrinsicFairValueLakhs(p, room.settings.purseLakhs);
      totalFair += fair;
      totalPaid += p.soldPrice;
      const surplus = fair - p.soldPrice;

      if (!mostExp || p.soldPrice > mostExp.soldPrice) mostExp = p;
      if (!mostExpensiveOverall || p.soldPrice > mostExpensiveOverall.soldPrice) {
        mostExpensiveOverall = p;
      }

      if (!bestSteal || surplus > bestSteal.surplusLakhs) {
        bestSteal = { player: p, surplusLakhs: surplus };
      }
      if (!biggestStealOverall || surplus > biggestStealOverall.surplusLakhs) {
        biggestStealOverall = { player: p, fairValueLakhs: fair, surplusLakhs: surplus };
      }
      const overpay = p.soldPrice - fair;
      if (!biggestOverpayOverall || overpay > biggestOverpayOverall.overpayLakhs) {
        biggestOverpayOverall = { player: p, fairValueLakhs: fair, overpayLakhs: overpay };
      }
    }

    const ratio = totalPaid > 0 ? totalFair / totalPaid : 1;
    const valueScore = Math.max(45, Math.min(99, Math.round(68 + (ratio - 1) * 45)));

    const overallScore = Math.round(
      balance * 0.36 + starPower * 0.4 + valueScore * 0.24
    );
    const grade = scoreToGrade(overallScore);

    let verdict = "Balanced squad with solid depth across departments.";
    if (grade === "A+" || grade === "A") {
      verdict = "Title contenders — elite top-XI firepower with sharp value buys.";
    } else if (balance < 75) {
      verdict = "Strong individuals, though a few key role slots look thin.";
    } else if (valueScore >= 85) {
      verdict = "Moneyball masterclass — maximized every rupee of the purse.";
    }

    franchises.push({
      teamId: id,
      grade,
      overallScore,
      balanceScore: balance,
      valueScore,
      starPowerScore: starPower,
      mostExpensive: mostExp,
      bestSteal,
      verdict,
    });
  }

  franchises.sort((a, b) => b.overallScore - a.overallScore);

  return {
    franchises,
    mostExpensiveOverall,
    biggestStealOverall,
    biggestOverpayOverall,
  };
}
