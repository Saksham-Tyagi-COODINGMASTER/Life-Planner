import type { ReactNode } from "react";

/**
 * Anatomical front/back muscle map.
 *
 * Each figure is drawn as a symmetric half (x < 110) and mirrored around the
 * centre line. Muscle regions are grouped by the same muscle-group names used
 * by the exercise library and workout sets, so the map is lit only by real
 * logged sets from the last 30 days.
 */

interface MuscleMapProps {
  groups: Array<{ group: string; sets: number }>;
  colors: Record<string, string>;
  height?: number;
}

interface RegionDef {
  group: string;
  d: string;
  label?: string;
}

const CENTER = 110;
const INACTIVE_FILL = "#222c41";
const INACTIVE_STROKE = "#384665";
const BASE_FILL = "#1a2234";
const BASE_STROKE = "#2c3853";

/** Shapes that are not muscles: head, neck, hands, knees, feet, torso and limb cores. */
const BASE_WHOLE = [
  // head
  { d: "M110,13 C99,13 90.5,23 90.5,37 C90.5,51 99,62 110,62 C121,62 129.5,51 129.5,37 C129.5,23 121,13 110,13 Z" },
];

const BASE_HALF = [
  // neck and trapezius slope
  { d: "M99.5,57 L99.5,72 C98,80 93,85.5 86,88 L110,91 L110,57 Z" },
  // torso core (shows through the seams between muscle regions)
  { d: "M110,85 L86,87 C78,95 74,112 76,140 C78,164 84,190 86,212 C88,222 92,229 97,234 L110,240 Z" },
  // upper arm core
  { d: "M63,126 C55,150 51,196 50,247 L62,247 C64,204 73,160 78,132 Z" },
  // hand
  { d: "M50,246 C48,257 48.5,268 54,273 C60,271 63,262 62,246 Z" },
  // leg core
  { d: "M85,224 L104,224 C104,262 102,320 100,403 L88,403 C86,340 84,282 85,224 Z" },
  // knee cap
  { d: "M85.5,333 C85,340 89,344 94,344 C99,344 101.5,339 100.5,333 Z" },
  // foot
  { d: "M84,403 L100,403 C102,412 104,420 102,425 C98,428.5 86,428.5 80,426.5 C76,424 77,417 84,407 Z" },
];

const FRONT: RegionDef[] = [
  // deltoid
  { group: "Shoulders", label: "Shoulders (front deltoid)", d: "M86,88 C74,90 63,97 59,110 C56,119 60,126.5 68,126.5 C73,114 80,105 89,101 Z" },
  // pectoral
  { group: "Chest", label: "Chest (pectoral)", d: "M106,96 L88,91 C80,92 74,99 73,109 C72,123 82,137 106,141 Z" },
  // biceps
  { group: "Arms", label: "Arms (biceps)", d: "M63,125 C57,141 54,161 56,180 L71,180 C73,162 76,144 78,130 C74,123 68,121 63,125 Z" },
  // forearm
  { group: "Arms", label: "Arms (forearm)", d: "M56,184 L71,184 C70,204 66,226 62,246 L50,246 C51,224 53,203 56,184 Z" },
  // obliques
  { group: "Core", label: "Core (obliques)", d: "M86,144 C80,150 77,160 78,172 C79,184 82,192 86,198 C84,180 84,160 88,143 Z" },
  // abdominals
  { group: "Core", label: "Core (abdominals)", d: "M106,146 L88,143 C85,160 85,180 89,197 L106,201 Z" },
  // quadriceps
  { group: "Legs", label: "Legs (quadriceps)", d: "M80,212 C76,238 77,272 82,302 C84,315 86,325 88,333 L100,333 C103,315 104,290 105,262 C106,246 106,236 106,228 Z" },
  // shin / tibialis
  { group: "Legs", label: "Legs (shin)", d: "M86,347 L100,347 C101,365 100,385 96,402 L88,402 C86,385 85,365 86,347 Z" },
];

/** Tendon lines across the abdominals so the six-pack reads as separate segments. */
const ABS_LINES = ["M89,164 L105.5,166", "M89.5,181 L105.5,183"];

const BACK: RegionDef[] = [
  // rear deltoid
  { group: "Shoulders", label: "Shoulders (rear deltoid)", d: "M86,88 C74,90 63,97 59,110 C56,119 60,126.5 68,126.5 C73,114 80,105 89,101 Z" },
  // trapezius
  { group: "Back", label: "Back (trapezius)", d: "M106,84 L88,86 C82,92 80,100 84,108 L106,113 Z" },
  // latissimus
  { group: "Back", label: "Back (lats)", d: "M106,116 L84,109 C76,118 71,133 74,150 C77,164 84,175 93,183 L106,188 Z" },
  // lower back
  { group: "Back", label: "Back (lower back)", d: "M106,190 L94,184 C88,193 87,205 91,216 L106,222 Z" },
  // triceps
  { group: "Arms", label: "Arms (triceps)", d: "M64,123 C58,139 54,160 56,180 L70,180 C74,160 78,142 79,129 C75,123 69,121 64,123 Z" },
  // forearm
  { group: "Arms", label: "Arms (forearm)", d: "M56,184 L71,184 C70,204 66,226 62,246 L50,246 C51,224 53,203 56,184 Z" },
  // glutes
  { group: "Legs", label: "Legs (glutes)", d: "M106,222 L88,218 C80,221 74,231 76,244 C78,256 87,264 99,264 C102,264 105,262 106,258 Z" },
  // hamstrings
  { group: "Legs", label: "Legs (hamstrings)", d: "M82,264 L104,264 C104,286 102,312 98,333 L86,333 C82,314 80,288 82,264 Z" },
  // calves
  { group: "Legs", label: "Legs (calves)", d: "M88,346 C82,358 80,376 86,398 L90,404 L98,404 L100,396 C104,376 104,358 98,346 Z" },
];

/** Groups that are not tied to one body region, listed as small chips under the map. */
const NON_REGION_GROUPS = ["Cardio", "Full Body"];

function Mirror({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <g transform={`translate(${CENTER * 2},0) scale(-1,1)`}>{children}</g>
    </>
  );
}

function Region({
  def,
  sets,
  max,
  colors,
}: {
  def: RegionDef;
  sets: number;
  max: number;
  colors: Record<string, string>;
}) {
  const color = colors[def.group] ?? "#7c6cff";
  const active = sets > 0;
  const ratio = active ? 0.32 + 0.58 * (sets / max) : 0;
  return (
    <path
      d={def.d}
      fill={active ? color : INACTIVE_FILL}
      fillOpacity={active ? ratio : 1}
      stroke={active ? color : INACTIVE_STROKE}
      strokeOpacity={active ? 0.95 : 1}
      strokeWidth={active ? 1.1 : 0.8}
      strokeLinejoin="round"
      className="transition-all duration-300"
      style={active ? { filter: `drop-shadow(0 0 4px ${color}b0)` } : undefined}
    >
      <title>
        {def.label ?? def.group}: {sets} {sets === 1 ? "set" : "sets"} logged in the last 30 days
      </title>
    </path>
  );
}

function Figure({
  side,
  regions,
  setsFor,
  max,
  colors,
  height,
}: {
  side: "front" | "back";
  regions: RegionDef[];
  setsFor: (group: string) => number;
  max: number;
  colors: Record<string, string>;
  height: number;
}) {
  const isFront = side === "front";
  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox="0 0 220 446"
        style={{ height: `clamp(240px, ${height}px, 46vw)` }}
        className="w-auto overflow-visible"
        role="img"
        aria-label={`${isFront ? "Front" : "Back"} body muscle map. Brighter regions have more logged sets in the last 30 days.`}
      >
        {/* soft backdrop so the lit muscles stand out */}
        <defs>
          <radialGradient id={`mm-glow-${side}`} cx="50%" cy="42%" r="60%">
            <stop offset="0%" stopColor={isFront ? "#2dd4bf" : "#7c6cff"} stopOpacity="0.10" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="110" cy="190" rx="98" ry="200" fill={`url(#mm-glow-${side})`} />

        {/* silhouette base: head, neck, limb cores, hands, knees, feet */}
        <g fill={BASE_FILL} stroke={BASE_STROKE} strokeWidth={0.9} strokeLinejoin="round">
          {BASE_WHOLE.map((shape) => (
            <path key={shape.d} d={shape.d} />
          ))}
          <Mirror>
            {BASE_HALF.map((shape) => (
              <path key={shape.d} d={shape.d} />
            ))}
          </Mirror>
        </g>

        {/* muscle regions */}
        <g>
          <Mirror>
            {regions.map((def) => (
              <Region
                key={`${def.group}-${def.label ?? ""}`}
                def={def}
                sets={setsFor(def.group)}
                max={max}
                colors={colors}
              />
            ))}
          </Mirror>
        </g>

        {/* abdominal segmentation on the front view */}
        {isFront && (
          <Mirror>
            {ABS_LINES.map((d) => (
              <path key={d} d={d} fill="none" stroke="#101726" strokeOpacity={0.6} strokeWidth={1.4} strokeLinecap="round" />
            ))}
          </Mirror>
        )}
      </svg>
      <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-500">{isFront ? "Front" : "Back"}</p>
    </div>
  );
}

export default function MuscleMap({ groups, colors, height = 320 }: MuscleMapProps) {
  const max = Math.max(...groups.map((g) => g.sets), 1);
  const setsFor = (name: string) => groups.find((g) => g.group === name)?.sets ?? 0;

  const extraGroups = NON_REGION_GROUPS.filter((g) => setsFor(g) > 0);

  return (
    <div>
      <div className="flex items-start justify-center gap-3 sm:gap-8">
        <Figure side="front" regions={FRONT} setsFor={setsFor} max={max} colors={colors} height={height} />
        <Figure side="back" regions={BACK} setsFor={setsFor} max={max} colors={colors} height={height} />
      </div>

      {extraGroups.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {extraGroups.map((group) => (
            <span
              key={group}
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium"
              style={{
                borderColor: `${colors[group] ?? "#7c6cff"}55`,
                backgroundColor: `${colors[group] ?? "#7c6cff"}14`,
                color: colors[group] ?? "#7c6cff",
              }}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: colors[group] ?? "#7c6cff" }} />
              {group} · {setsFor(group)} {setsFor(group) === 1 ? "set" : "sets"}
            </span>
          ))}
        </div>
      )}

      <p className="mt-3 text-center text-[10px] leading-relaxed text-ink-500">
        Hover a muscle to see its name and sets. Cardio and full-body sessions have no single region, so they appear as tags.
      </p>
    </div>
  );
}
