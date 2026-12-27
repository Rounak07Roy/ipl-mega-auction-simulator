"use client";

import React from "react";
import { IPL_TEAMS } from "@/lib/teams";
import { TeamId } from "@/lib/types";

interface TeamBadgeProps {
  teamId: TeamId;
  size?: number;
  className?: string;
}

/**
 * Custom broadcast-grade SVG franchise shields for all 10 official IPL teams.
 */
export function TeamBadge({ teamId, size = 40, className = "" }: TeamBadgeProps) {
  const team = IPL_TEAMS[teamId];
  const gradId = `grad-${teamId}-${size}`;

  const renderEmblem = () => {
    switch (teamId) {
      case "CSK":
        // Crowned roaring lion crest motif
        return (
          <>
            <path d="M22 18 L27 12 L32 17 L37 12 L42 18 L40 24 L24 24 Z" fill="#1D418C" />
            <circle cx="32" cy="37" r="10" fill="none" stroke="#1D418C" strokeWidth="2.4" />
            <text x="32" y="42" textAnchor="middle" fill="#1D418C" fontWeight="900" fontSize="13" fontFamily="sans-serif">
              CSK
            </text>
          </>
        );
      case "MI":
        // Sudarshan Chakra / radiant wheel motif
        return (
          <>
            <circle cx="32" cy="24" r="7" fill="none" stroke="#D1AB3E" strokeWidth="2.2" strokeDasharray="3 2" />
            <circle cx="32" cy="24" r="3" fill="#D1AB3E" />
            <text x="32" y="45" textAnchor="middle" fill="#FFFFFF" fontWeight="900" fontSize="16" fontFamily="sans-serif">
              MI
            </text>
          </>
        );
      case "RCB":
        // Royal gold crown & bold crest
        return (
          <>
            <path d="M21 20 L25 13 L32 18 L39 13 L43 20 Z" fill="#F5C451" />
            <line x1="20" y1="24" x2="44" y2="24" stroke="#F5C451" strokeWidth="1.8" />
            <text x="32" y="43" textAnchor="middle" fill="#F5C451" fontWeight="900" fontSize="14" fontFamily="sans-serif">
              RCB
            </text>
          </>
        );
      case "KKR":
        // Knight visor helmet motif
        return (
          <>
            <path d="M23 17 L32 12 L41 17 L39 26 L32 23 L25 26 Z" fill="#D4AF37" />
            <text x="32" y="44" textAnchor="middle" fill="#F5D77F" fontWeight="900" fontSize="14" fontFamily="sans-serif">
              KKR
            </text>
          </>
        );
      case "SRH":
        // Rising sun & eagle wings motif
        return (
          <>
            <path d="M18 24 Q32 11 46 24" fill="none" stroke="#FFE08A" strokeWidth="2.6" />
            <circle cx="32" cy="21" r="4.5" fill="#FFE08A" />
            <text x="32" y="44" textAnchor="middle" fill="#FFFFFF" fontWeight="900" fontSize="14" fontFamily="sans-serif">
              SRH
            </text>
          </>
        );
      case "RR":
        // Royal diadem motif
        return (
          <>
            <path d="M21 21 L26 14 L32 19 L38 14 L43 21 Z" fill="#FFFFFF" />
            <circle cx="32" cy="13" r="2" fill="#FACC15" />
            <text x="32" y="44" textAnchor="middle" fill="#FFFFFF" fontWeight="900" fontSize="16" fontFamily="sans-serif">
              RR
            </text>
          </>
        );
      case "DC":
        // Twin tiger claw & star motif
        return (
          <>
            <polygon points="32,12 34.5,18.5 41,18.5 35.8,22.2 37.8,28.5 32,24.8 26.2,28.5 28.2,22.2 23,18.5 29.5,18.5" fill="#EF1B23" />
            <text x="32" y="45" textAnchor="middle" fill="#FFFFFF" fontWeight="900" fontSize="16" fontFamily="sans-serif">
              DC
            </text>
          </>
        );
      case "PBKS":
        // Shield sword & royal lion stripe
        return (
          <>
            <path d="M22 16 L42 16 L39 23 L25 23 Z" fill="#F8FAFC" opacity="0.9" />
            <text x="32" y="43" textAnchor="middle" fill="#FFFFFF" fontWeight="900" fontSize="12.5" fontFamily="sans-serif">
              PBKS
            </text>
          </>
        );
      case "LSG":
        // Winged bat & tricolour swoosh
        return (
          <>
            <path d="M16 20 Q32 12 48 20" fill="none" stroke="#F97316" strokeWidth="2.5" />
            <path d="M20 25 Q32 18 44 25" fill="none" stroke="#38BDF8" strokeWidth="2.2" />
            <text x="32" y="44" textAnchor="middle" fill="#FFFFFF" fontWeight="900" fontSize="14" fontFamily="sans-serif">
              LSG
            </text>
          </>
        );
      case "GT":
        // Lightning bolt & titan shield
        return (
          <>
            <polygon points="34,11 25,24 31,24 29,31 39,19 33,19" fill="#DBBE6E" />
            <text x="32" y="46" textAnchor="middle" fill="#F0D384" fontWeight="900" fontSize="16" fontFamily="sans-serif">
              GT
            </text>
          </>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 drop-shadow-md ${className}`}
      aria-label={team.name}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={team.primaryColor} />
          <stop offset="100%" stopColor={team.secondaryColor} />
        </linearGradient>
      </defs>
      {/* Shield Outer Frame */}
      <path
        d="M32 3 L57 12 V31 C57 46 46 56 32 61 C18 56 7 46 7 31 V12 L32 3 Z"
        fill={`url(#${gradId})`}
        stroke={team.accentColor}
        strokeWidth="2.8"
      />
      {/* Subtle Inner Gloss */}
      <path
        d="M32 6.5 L53.5 14.3 V31 C53.5 43.8 44 52.6 32 57.2 C20 52.6 10.5 43.8 10.5 31 V14.3 L32 6.5 Z"
        fill="none"
        stroke="rgba(255,255,255,0.22)"
        strokeWidth="1.2"
      />
      {renderEmblem()}
    </svg>
  );
}
