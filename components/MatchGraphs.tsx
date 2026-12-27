"use client";

import React, { useState } from "react";
import { BarChart2, TrendingUp } from "lucide-react";
import { MatchResult } from "@/lib/types";
import { IPL_TEAMS } from "@/lib/teams";

interface MatchGraphsProps {
  match: MatchResult;
}

export function MatchGraphs({ match }: MatchGraphsProps) {
  const [chartType, setChartType] = useState<"worm" | "manhattan">("worm");

  const inn1 = match.firstInnings;
  const inn2 = match.secondInnings;
  const team1 = IPL_TEAMS[inn1.battingTeam];
  const team2 = IPL_TEAMS[inn2.battingTeam];

  const color1 = team1.accentColor || "#38BDF8";
  const color2 =
    team2.accentColor === color1 ? "#F59E0B" : team2.accentColor || "#10B981";

  const width = 680;
  const height = 230;
  const padL = 42;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxCumRuns = Math.max(
    120,
    inn1.totalRuns,
    inn2.totalRuns,
    ...inn1.overByOver.map((o) => o.cumulativeRuns),
    ...inn2.overByOver.map((o) => o.cumulativeRuns)
  );
  const yMaxWorm = Math.ceil(maxCumRuns / 25) * 25;

  const maxOverRuns = Math.max(
    18,
    ...inn1.overByOver.map((o) => o.runsInOver),
    ...inn2.overByOver.map((o) => o.runsInOver)
  );
  const yMaxBar = Math.ceil(maxOverRuns / 5) * 5;

  const xForOver = (over: number) => padL + (over / 20) * plotW;
  const yForWorm = (runs: number) => padT + plotH - (runs / yMaxWorm) * plotH;

  const buildPolyline = (overs: typeof inn1.overByOver) => {
    const pts = [`${xForOver(0)},${yForWorm(0)}`];
    for (const o of overs) {
      pts.push(`${xForOver(o.over)},${yForWorm(o.cumulativeRuns)}`);
    }
    return pts.join(" ");
  };

  return (
    <div className="glass-panel rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3 mb-4">
        <div className="flex items-center gap-4">
          <h4 className="text-sm font-extrabold uppercase tracking-wider text-white flex items-center gap-2">
            {chartType === "worm" ? (
              <TrendingUp className="h-4 w-4 text-sky-400" />
            ) : (
              <BarChart2 className="h-4 w-4 text-amber-400" />
            )}
            {chartType === "worm"
              ? "Innings Worm Graph (Runs Progression)"
              : "Manhattan Chart (Runs per Over)"}
          </h4>
        </div>

        <div className="flex items-center gap-3">
          {/* Legend */}
          <div className="hidden sm:flex items-center gap-3 text-xs font-bold">
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: color1 }}
              />
              {inn1.battingTeam} ({inn1.totalRuns}/{inn1.wickets})
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: color2 }}
              />
              {inn2.battingTeam} ({inn2.totalRuns}/{inn2.wickets})
            </span>
          </div>

          <div className="flex rounded-xl bg-slate-950/80 border border-white/10 p-1">
            <button
              onClick={() => setChartType("worm")}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                chartType === "worm"
                  ? "bg-blue-600 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Worm
            </button>
            <button
              onClick={() => setChartType("manhattan")}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                chartType === "manhattan"
                  ? "bg-amber-500 text-slate-950"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Manhattan
            </button>
          </div>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto min-w-[500px]"
          role="img"
          aria-label="Match progression chart"
        >
          {/* Horizontal grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padT + plotH * (1 - frac);
            const val = Math.round((chartType === "worm" ? yMaxWorm : yMaxBar) * frac);
            return (
              <g key={frac}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="rgba(148,163,184,0.14)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* X-axis labels (overs) */}
          {[1, 5, 10, 15, 20].map((ov) => (
            <text
              key={ov}
              x={
                chartType === "worm"
                  ? xForOver(ov)
                  : padL + ((ov - 0.5) / 20) * plotW
              }
              y={height - 8}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="10"
              fontFamily="monospace"
            >
              Ov {ov}
            </text>
          ))}

          {chartType === "worm" ? (
            <>
              {/* Innings 1 Line */}
              <polyline
                fill="none"
                stroke={color1}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={buildPolyline(inn1.overByOver)}
              />
              {/* Innings 2 Line */}
              <polyline
                fill="none"
                stroke={color2}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="6 3"
                points={buildPolyline(inn2.overByOver)}
              />

              {/* Wicket dots for Innings 1 */}
              {inn1.overByOver
                .filter((o) => o.wicketsInOver > 0)
                .map((o) => (
                  <circle
                    key={`w1-${o.over}`}
                    cx={xForOver(o.over)}
                    cy={yForWorm(o.cumulativeRuns)}
                    r="4.2"
                    fill="#ef4444"
                    stroke="#0f172a"
                    strokeWidth="1.5"
                  >
                    <title>
                      {inn1.battingTeam} Over {o.over}: {o.wicketsInOver} wicket(s) ({o.cumulativeRuns}/{o.cumulativeWickets})
                    </title>
                  </circle>
                ))}

              {/* Wicket dots for Innings 2 */}
              {inn2.overByOver
                .filter((o) => o.wicketsInOver > 0)
                .map((o) => (
                  <circle
                    key={`w2-${o.over}`}
                    cx={xForOver(o.over)}
                    cy={yForWorm(o.cumulativeRuns)}
                    r="4.2"
                    fill="#f97316"
                    stroke="#0f172a"
                    strokeWidth="1.5"
                  >
                    <title>
                      {inn2.battingTeam} Over {o.over}: {o.wicketsInOver} wicket(s) ({o.cumulativeRuns}/{o.cumulativeWickets})
                    </title>
                  </circle>
                ))}
            </>
          ) : (
            <>
              {/* Manhattan Grouped Bars (Overs 1..20) */}
              {Array.from({ length: 20 }, (_, i) => i + 1).map((ov) => {
                const o1 = inn1.overByOver.find((x) => x.over === ov);
                const o2 = inn2.overByOver.find((x) => x.over === ov);
                const slotW = plotW / 20;
                const barW = Math.max(4, slotW * 0.36);
                const baseX = padL + (ov - 1) * slotW + slotW * 0.12;

                const h1 = o1 ? (o1.runsInOver / yMaxBar) * plotH : 0;
                const h2 = o2 ? (o2.runsInOver / yMaxBar) * plotH : 0;

                return (
                  <g key={`bar-${ov}`}>
                    {o1 && (
                      <>
                        <rect
                          x={baseX}
                          y={padT + plotH - h1}
                          width={barW}
                          height={Math.max(1, h1)}
                          rx="2"
                          fill={color1}
                          opacity="0.9"
                        >
                          <title>
                            {inn1.battingTeam} Ov {ov}: {o1.runsInOver} runs, {o1.wicketsInOver}W
                          </title>
                        </rect>
                        {o1.wicketsInOver > 0 && (
                          <circle
                            cx={baseX + barW / 2}
                            cy={Math.max(padT + 4, padT + plotH - h1 - 5)}
                            r="3"
                            fill="#ef4444"
                          />
                        )}
                      </>
                    )}
                    {o2 && (
                      <>
                        <rect
                          x={baseX + barW + 2}
                          y={padT + plotH - h2}
                          width={barW}
                          height={Math.max(1, h2)}
                          rx="2"
                          fill={color2}
                          opacity="0.9"
                        >
                          <title>
                            {inn2.battingTeam} Ov {ov}: {o2.runsInOver} runs, {o2.wicketsInOver}W
                          </title>
                        </rect>
                        {o2.wicketsInOver > 0 && (
                          <circle
                            cx={baseX + barW + 2 + barW / 2}
                            cy={Math.max(padT + 4, padT + plotH - h2 - 5)}
                            r="3"
                            fill="#f97316"
                          />
                        )}
                      </>
                    )}
                  </g>
                );
              })}
            </>
          )}
        </svg>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>Red/Orange markers indicate wickets falling in that over.</span>
        <span>
          1st Inn RR: <strong className="text-white">{inn1.runRate}</strong> • 2nd Inn RR:{" "}
          <strong className="text-white">{inn2.runRate}</strong>
        </span>
      </div>
    </div>
  );
}
