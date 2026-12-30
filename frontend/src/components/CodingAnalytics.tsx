import { DecodeText } from "./effects";
import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import type { CodingProblem, CodingProfile } from "../lib/types";
import { Card, StatCard } from "./ui";
import { Donut, SeriesBar, SeriesLine, TrendArea } from "./charts";

type Daily = Record<string, number>;
interface Rated { t: number; name: string; rating: number; old?: number; rank?: number; solved?: number }
interface Recent { key: string; title: string; url: string; meta: string }

const RED = "var(--chart-1)";
const GREY = "var(--chart-2)";
const DAY = 86400000;
const isoUTC = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const localKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const shortDate = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "2-digit" });
const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

function streaks(days: string[], today: string) {
  const set = new Set(days);
  const before = (key: string) => isoUTC(Date.parse(key) - DAY);
  let cursor = set.has(today) ? today : before(today);
  let current = 0;
  while (set.has(cursor)) { current += 1; cursor = before(cursor); }
  let longest = 0;
  let run = 0;
  let previous = "";
  for (const key of [...set].sort()) {
    run = previous && before(key) === previous ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = key;
  }
  return { current, longest };
}

function Panel({ title, empty, children }: { title: string; empty: string | false; children: ReactNode }) {
  return (
    <Card className="card-hover min-w-0">
      <h3 className="mb-3 text-sm font-semibold text-ink-200">{title}</h3>
      {empty ? <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-10 text-center text-xs text-ink-500">{empty}</p> : children}
    </Card>
  );
}

/** Charts built from one platform's data only. */
function Activity({ daily, problems, noDaily }: { daily?: Daily; problems: CodingProblem[]; noDaily: string }) {
  const last30 = Array.from({ length: 30 }, (_, i) => {
    const key = isoUTC(Date.now() - (29 - i) * DAY);
    return { label: key.slice(5), count: daily?.[key] ?? 0 };
  });
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date();
    const key = isoUTC(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 11 + i, 1)).slice(0, 7);
    const count = Object.entries(daily ?? {}).reduce((sum, [day, n]) => (day.startsWith(key) ? sum + n : sum), 0);
    return { label: key.slice(2), count };
  });
  const topicMap = new Map<string, number>();
  for (const p of problems) topicMap.set(p.topic || "General", (topicMap.get(p.topic || "General") ?? 0) + 1);
  const topics = [...topicMap].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([topic, count]) => ({ topic, count }));
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Panel title="Submissions, last 30 days" empty={!daily && noDaily}>
        <TrendArea data={last30} xKey="label" series={[{ key: "count", name: "Submissions", color: RED }]} height={200} />
      </Panel>
      <Panel title="Submissions by month" empty={!daily && noDaily}>
        <SeriesBar data={months} xKey="label" series={[{ key: "count", name: "Submissions", color: GREY }]} height={200} />
      </Panel>
      <Panel title="Top topics in your log" empty={!topics.length && "No solved problems logged for this platform."}>
        <SeriesBar data={topics} xKey="topic" layout="vertical" series={[{ key: "count", name: "Solved", color: GREY }]} height={200} />
      </Panel>
    </div>
  );
}

function RecentList({ items, empty }: { items: Recent[]; empty: string }) {
  return (
    <Panel title="Recent activity" empty={!items.length && empty}>
      <div className="space-y-2">
        {items.map((item) => (
          <a key={item.key} href={item.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-xs text-ink-300 transition hover:text-accent-bright">
            <span className="min-w-0 flex-1 truncate">{item.title}</span>
            <span className="shrink-0 text-ink-500">{item.meta}</span>
            <ExternalLink size={12} className="shrink-0" />
          </a>
        ))}
      </div>
    </Panel>
  );
}

function Ratings({ history, empty }: { history: Rated[]; empty: string }) {
  return (
    <Panel title="Contest rating over time" empty={!history.length && empty}>
      <SeriesLine data={history.map((h) => ({ label: shortDate(h.t), rating: h.rating }))} xKey="label" series={[{ key: "rating", name: "Rating", color: RED }]} height={220} />
    </Panel>
  );
}

const Stats = ({ items }: { items: Array<[string, unknown, string?]> }) => (
  <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
    {items.map(([label, value, hint]) => <StatCard key={label} label={label} value={show(value)} hint={hint} accent={GREY} />)}
  </div>
);

interface Props { profile?: CodingProfile; problems: CodingProblem[] }

export function LeetCodeSection({ profile, problems }: Props) {
  const s = (profile?.stats ?? {}) as Record<string, any>;
  const solved = problems.filter((p) => p.platform === "LeetCode" && p.status === "solved");
  const daily = s.daily_submissions as Daily | undefined;
  const active = Object.keys(daily ?? {}).filter((k) => daily![k] > 0);
  const run = streaks(active, isoUTC(Date.now()));
  const mix = [["Easy", s.easy_solved], ["Medium", s.medium_solved], ["Hard", s.hard_solved]].map(([name, value]) => ({ name: String(name), value: Number(value ?? 0) }));
  const logRun = streaks(solved.map((p) => p.date_solved).filter((d): d is string => Boolean(d)), localKey(new Date()));
  const recent: Recent[] = ((s.recent_submissions ?? []) as Array<{ title: string; title_slug: string; timestamp: string }>).slice(0, 8).map((r) => ({
    key: `${r.title_slug}-${r.timestamp}`, title: r.title, url: `https://leetcode.com/problems/${r.title_slug}/`, meta: r.timestamp ? shortDate(Number(r.timestamp)) : "",
  }));
  const unavailable = profile?.stats ? "LeetCode did not return this data. Sync again from Profiles." : "Not connected. Add your username in Profiles.";
  return (
    <section aria-label="LeetCode analytics" className="mt-6 space-y-4">
      <h2 className="text-xl font-bold text-ink-50"><DecodeText text="LeetCode" /></h2>
      <Stats items={[
        ["Total solved", s.total_solved, `${solved.length} in your log`],
        ["Acceptance rate", s.acceptance_rate === undefined ? undefined : `${s.acceptance_rate}%`],
        ["Contest rating", s.contest_rating, s.contests_attended ? `${s.contests_attended} contests` : "No rated data"],
        ["Global ranking", s.contest_ranking, s.top_percentage ? `Top ${s.top_percentage}%` : "Contest ranking"],
        ["Submission streak", daily ? `${run.current} d` : undefined, daily ? `Longest in past year: ${run.longest} d` : undefined],
        ["Active days", daily ? active.length : undefined, "Past year"],
        ["Logged solve streak", `${logRun.current} d`, `Longest: ${logRun.longest} d`],
      ]} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Difficulty distribution" empty={!mix.some((d) => d.value > 0) && unavailable}>
          <Donut data={mix} colors={["var(--chart-4)", "var(--chart-3)", RED]} height={220} centerLabel="solved" centerValue={show(s.total_solved)} />
        </Panel>
        <Ratings history={(s.rating_history ?? []) as Rated[]} empty={profile?.stats ? "No LeetCode contest history available." : unavailable} />
        <RecentList items={recent} empty={unavailable} />
      </div>
      <Activity daily={daily} problems={solved} noDaily={unavailable} />
    </section>
  );
}

export function CodeforcesSection({ profile, problems }: Props) {
  const s = (profile?.stats ?? {}) as Record<string, any>;
  const solved = problems.filter((p) => p.platform === "Codeforces" && p.status === "solved");
  const daily = s.daily_submissions as Daily | undefined;
  const history = (s.rating_history ?? []) as Rated[];
  const active = Object.keys(daily ?? {});
  const run = streaks(active, isoUTC(Date.now()));
  const recent: Recent[] = ((s.recent_submissions ?? []) as Array<Record<string, any>>).map((r, i) => ({
    key: `${r.t}-${i}`, title: r.name ?? "Problem",
    url: `https://codeforces.com/problemset/problem/${r.contest_id}/${r.index}`,
    meta: `${r.verdict === "OK" ? "Accepted" : String(r.verdict ?? "Pending").replace(/_/g, " ").toLowerCase()}, ${shortDate(r.t)}`,
  }));
  const unavailable = profile?.stats ? "Sync from Profiles to load this data." : "Not connected. Add your handle in Profiles.";
  return (
    <section aria-label="Codeforces analytics" className="mt-10 space-y-4">
      <h2 className="text-xl font-bold text-ink-50"><DecodeText text="Codeforces" /></h2>
      <Stats items={[
        ["Current rating", s.rating, s.rank],
        ["Max rating", s.max_rating, s.max_rank],
        ["Problems solved", s.problems_synced, `${solved.length} in your log`],
        ["Rated contests", s.contests_synced],
        ["Current rank", s.rank],
        ["Max rank", s.max_rank],
        ["Submission streak", daily ? `${run.current} d` : undefined, daily ? `Longest: ${run.longest} d` : undefined],
        ["Active days", daily ? active.length : undefined, "From synced submissions"],
      ]} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Ratings history={history} empty={profile?.stats && s.contests_synced === 0 ? "No rated contests yet." : unavailable} />
        <Panel title="Rating change, last 15 contests" empty={!history.length && unavailable}>
          <SeriesBar data={history.slice(-15).map((h) => ({ label: shortDate(h.t), change: h.rating - (h.old ?? h.rating) }))} xKey="label" series={[{ key: "change", name: "Rating change", color: GREY }]} height={220} />
        </Panel>
        <RecentList items={recent} empty={unavailable} />
      </div>
      <Activity daily={daily} problems={solved} noDaily={unavailable} />
    </section>
  );
}
