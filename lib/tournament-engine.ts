import {
  MatchResult,
  PitchCondition,
  PlayingXIConfig,
  PointsTableRow,
  RoomTeamState,
  SeasonAwardEntry,
  TeamId,
  TournamentResult,
} from "./types";
import { IPL_TEAMS, TEAM_IDS } from "./teams";
import { simulateT20Match } from "./match-simulator";

const HOME_PITCH_PROFILE: Record<TeamId, PitchCondition> = {
  CSK: "spin",
  MI: "dew",
  RCB: "flat",
  KKR: "spin",
  SRH: "flat",
  RR: "flat",
  DC: "spin",
  PBKS: "seam",
  LSG: "spin",
  GT: "seam",
};

function generateRoundRobinFixtures(format: "single" | "double"): { home: TeamId; away: TeamId }[] {
  const fixtures: { home: TeamId; away: TeamId }[] = [];
  for (let i = 0; i < TEAM_IDS.length; i++) {
    for (let j = i + 1; j < TEAM_IDS.length; j++) {
      fixtures.push({ home: TEAM_IDS[i], away: TEAM_IDS[j] });
      if (format === "double") {
        fixtures.push({ home: TEAM_IDS[j], away: TEAM_IDS[i] });
      }
    }
  }
  // Shuffle fixture order for realistic tournament pacing
  for (let i = fixtures.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [fixtures[i], fixtures[j]] = [fixtures[j], fixtures[i]];
  }
  return fixtures;
}

export function simulateFullTournament(
  teams: Record<TeamId, RoomTeamState>,
  playingXIs: Partial<Record<TeamId, PlayingXIConfig>>,
  format: "single" | "double" = "single"
): TournamentResult {
  const fixtures = generateRoundRobinFixtures(format);
  const leagueMatches: MatchResult[] = [];

  const tableMap = new Map<TeamId, PointsTableRow>();
  for (const id of TEAM_IDS) {
    tableMap.set(id, {
      teamId: id,
      played: 0,
      won: 0,
      lost: 0,
      points: 0,
      runsFor: 0,
      oversFor: 0,
      runsAgainst: 0,
      oversAgainst: 0,
      nrr: 0,
      recentForm: [],
    });
  }

  // Simulate league stage
  fixtures.forEach((fix, idx) => {
    const condition = HOME_PITCH_PROFILE[fix.home];
    const result = simulateT20Match({
      teamA: fix.home,
      teamB: fix.away,
      squadA: teams[fix.home].squad,
      squadB: teams[fix.away].squad,
      xiA: playingXIs[fix.home],
      xiB: playingXIs[fix.away],
      condition,
      venue: IPL_TEAMS[fix.home].homeVenue,
      label: `Match ${idx + 1}`,
      stage: "league",
    });

    leagueMatches.push(result);

    // Update Points Table & NRR
    const wRow = tableMap.get(result.winner)!;
    const lRow = tableMap.get(result.loser)!;

    wRow.played++;
    wRow.won++;
    wRow.points += 2;
    wRow.recentForm = [...wRow.recentForm.slice(-4), "W"];

    lRow.played++;
    lRow.lost++;
    lRow.recentForm = [...lRow.recentForm.slice(-4), "L"];

    const first = result.firstInnings;
    const second = result.secondInnings;

    const firstBatRow = tableMap.get(first.battingTeam)!;
    const secondBatRow = tableMap.get(second.battingTeam)!;

    firstBatRow.runsFor += first.totalRuns;
    firstBatRow.oversFor += first.oversDecimal;
    firstBatRow.runsAgainst += second.totalRuns;
    firstBatRow.oversAgainst += second.oversDecimal;

    secondBatRow.runsFor += second.totalRuns;
    secondBatRow.oversFor += second.oversDecimal;
    secondBatRow.runsAgainst += first.totalRuns;
    secondBatRow.oversAgainst += first.oversDecimal;
  });

  const pointsTable = Array.from(tableMap.values())
    .map((row) => {
      const rateFor = row.oversFor > 0 ? row.runsFor / row.oversFor : 0;
      const rateAgainst = row.oversAgainst > 0 ? row.runsAgainst / row.oversAgainst : 0;
      return {
        ...row,
        nrr: Number((rateFor - rateAgainst).toFixed(3)),
      };
    })
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.nrr !== a.nrr) return b.nrr - a.nrr;
      return b.won - a.won;
    });

  // Top 4 qualify for IPL Playoffs
  const seed1 = pointsTable[0].teamId;
  const seed2 = pointsTable[1].teamId;
  const seed3 = pointsTable[2].teamId;
  const seed4 = pointsTable[3].teamId;

  const qualifier1 = simulateT20Match({
    teamA: seed1,
    teamB: seed2,
    squadA: teams[seed1].squad,
    squadB: teams[seed2].squad,
    xiA: playingXIs[seed1],
    xiB: playingXIs[seed2],
    condition: "dew",
    venue: "Narendra Modi Stadium, Ahmedabad",
    label: "Qualifier 1",
    stage: "qualifier1",
  });

  const eliminator = simulateT20Match({
    teamA: seed3,
    teamB: seed4,
    squadA: teams[seed3].squad,
    squadB: teams[seed4].squad,
    xiA: playingXIs[seed3],
    xiB: playingXIs[seed4],
    condition: "flat",
    venue: "M. Chinnaswamy Stadium, Bengaluru",
    label: "Eliminator",
    stage: "eliminator",
  });

  const qualifier2 = simulateT20Match({
    teamA: qualifier1.loser,
    teamB: eliminator.winner,
    squadA: teams[qualifier1.loser].squad,
    squadB: teams[eliminator.winner].squad,
    xiA: playingXIs[qualifier1.loser],
    xiB: playingXIs[eliminator.winner],
    condition: "spin",
    venue: "MA Chidambaram Stadium, Chepauk",
    label: "Qualifier 2",
    stage: "qualifier2",
  });

  const final = simulateT20Match({
    teamA: qualifier1.winner,
    teamB: qualifier2.winner,
    squadA: teams[qualifier1.winner].squad,
    squadB: teams[qualifier2.winner].squad,
    xiA: playingXIs[qualifier1.winner],
    xiB: playingXIs[qualifier2.winner],
    condition: "dew",
    venue: "Wankhede Stadium, Mumbai",
    label: "IPL Mega Final",
    stage: "final",
  });

  // Aggregate Season Awards across all matches (League + Playoffs)
  const allMatches = [...leagueMatches, qualifier1, eliminator, qualifier2, final];

  const batterAgg = new Map<
    string,
    { playerId: string; name: string; teamId: TeamId; runs: number; balls: number; innings: number; outs: number }
  >();
  const bowlerAgg = new Map<
    string,
    { playerId: string; name: string; teamId: TeamId; wickets: number; runs: number; balls: number }
  >();
  const mvpAgg = new Map<
    string,
    { playerId: string; name: string; teamId: TeamId; pts: number; potmCount: number }
  >();

  for (const m of allMatches) {
    // POTM bonus
    const potm = m.playerOfTheMatch;
    if (potm.playerId) {
      const prev = mvpAgg.get(potm.playerId) ?? {
        playerId: potm.playerId,
        name: potm.name,
        teamId: potm.teamId,
        pts: 0,
        potmCount: 0,
      };
      prev.pts += 25;
      prev.potmCount += 1;
      mvpAgg.set(potm.playerId, prev);
    }

    for (const inn of [m.firstInnings, m.secondInnings]) {
      for (const b of inn.batting) {
        if (b.balls === 0 && !b.isOut) continue;
        const prev = batterAgg.get(b.playerId) ?? {
          playerId: b.playerId,
          name: b.name,
          teamId: inn.battingTeam,
          runs: 0,
          balls: 0,
          innings: 0,
          outs: 0,
        };
        prev.runs += b.runs;
        prev.balls += b.balls;
        prev.innings++;
        if (b.isOut) prev.outs++;
        batterAgg.set(b.playerId, prev);

        const mvp = mvpAgg.get(b.playerId) ?? {
          playerId: b.playerId,
          name: b.name,
          teamId: inn.battingTeam,
          pts: 0,
          potmCount: 0,
        };
        mvp.pts += b.runs + b.fours * 1.5 + b.sixes * 2.5;
        mvpAgg.set(b.playerId, mvp);
      }

      for (const bw of inn.bowling) {
        const prev = bowlerAgg.get(bw.playerId) ?? {
          playerId: bw.playerId,
          name: bw.name,
          teamId: inn.bowlingTeam,
          wickets: 0,
          runs: 0,
          balls: 0,
        };
        prev.wickets += bw.wickets;
        prev.runs += bw.runsConceded;
        prev.balls += bw.ballsBowled;
        bowlerAgg.set(bw.playerId, prev);

        const mvp = mvpAgg.get(bw.playerId) ?? {
          playerId: bw.playerId,
          name: bw.name,
          teamId: inn.bowlingTeam,
          pts: 0,
          potmCount: 0,
        };
        mvp.pts += bw.wickets * 24 + bw.maidens * 10;
        mvpAgg.set(bw.playerId, mvp);
      }
    }
  }

  const orangeCap: SeasonAwardEntry[] = Array.from(batterAgg.values())
    .sort((a, b) => b.runs - a.runs)
    .slice(0, 8)
    .map((b) => ({
      playerId: b.playerId,
      name: b.name,
      teamId: b.teamId,
      value: b.runs,
      secondaryStat: `SR ${b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : "0.0"} • Avg ${b.outs > 0 ? (b.runs / b.outs).toFixed(1) : b.runs.toFixed(1)}`,
    }));

  const purpleCap: SeasonAwardEntry[] = Array.from(bowlerAgg.values())
    .sort((a, b) => {
      if (b.wickets !== a.wickets) return b.wickets - a.wickets;
      const econA = a.balls > 0 ? (a.runs / a.balls) * 6 : 99;
      const econB = b.balls > 0 ? (b.runs / b.balls) * 6 : 99;
      return econA - econB;
    })
    .slice(0, 8)
    .map((bw) => ({
      playerId: bw.playerId,
      name: bw.name,
      teamId: bw.teamId,
      value: bw.wickets,
      secondaryStat: `Econ ${bw.balls > 0 ? ((bw.runs / bw.balls) * 6).toFixed(2) : "0.00"}`,
    }));

  const mvpLeaderboard: SeasonAwardEntry[] = Array.from(mvpAgg.values())
    .sort((a, b) => b.pts - a.pts)
    .slice(0, 8)
    .map((m) => ({
      playerId: m.playerId,
      name: m.name,
      teamId: m.teamId,
      value: Math.round(m.pts),
      secondaryStat: `${m.potmCount} POTM Award${m.potmCount === 1 ? "" : "s"}`,
    }));

  return {
    format,
    leagueMatches,
    pointsTable,
    playoffs: {
      qualifier1,
      eliminator,
      qualifier2,
      final,
    },
    champion: final.winner,
    runnerUp: final.loser,
    orangeCap,
    purpleCap,
    mvpLeaderboard,
  };
}
