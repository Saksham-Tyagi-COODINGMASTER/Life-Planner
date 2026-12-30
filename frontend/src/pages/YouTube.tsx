import { useEffect, useMemo, useState } from "react";
import {
  ExternalLink,
  Eye,
  BarChart3,
  Link2,
  Film,
  Pencil,
  Plus,
  RefreshCw,
  ThumbsUp,
  Trash2,
  TrendingUp,
  Users,
  Youtube,
} from "lucide-react";
import type { YouTubeChannel, YouTubeVideo } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { api } from "../lib/api";
import { cn, errorMessage, formatCompact, formatDate, formatNumber, relativeTime, todayISO } from "../lib/format";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageLoader,
  Select,
  StatCard,
  Textarea,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";
import { SeriesBar, SeriesLine } from "../components/charts";

interface ChannelForm {
  name: string;
  handle: string;
  channel_url: string;
  subscribers: string;
  total_videos: string;
  total_views: string;
  notes: string;
}

interface VideoForm {
  channel_id: string;
  title: string;
  url: string;
  published_at: string;
  views: string;
  likes: string;
  comments: string;
  watch_hours: string;
  notes: string;
}

const emptyChannel = (): ChannelForm => ({ name: "", handle: "", channel_url: "", subscribers: "0", total_videos: "0", total_views: "0", notes: "" });
const emptyVideo = (channelId = ""): VideoForm => ({ channel_id: channelId, title: "", url: "", published_at: todayISO(), views: "0", likes: "0", comments: "0", watch_hours: "", notes: "" });

export default function YouTube() {
  const channels = useCollection<YouTubeChannel>("youtube-channels");
  const videos = useCollection<YouTubeVideo>("youtube-videos");
  const { toast } = useToast();

  const [configured, setConfigured] = useState(false);
  const [setupHint, setSetupHint] = useState<string | null>(null);
  const [oauthConnected, setOauthConnected] = useState(false);
  const [oauthEmail, setOauthEmail] = useState<string | null>(null);
  const [channelRef, setChannelRef] = useState("");
  const [tracking, setTracking] = useState(false);
  const [analyticsDays, setAnalyticsDays] = useState(28);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsData, setAnalyticsData] = useState<{
    period_days: number;
    tracked_channels: number;
    successful_channels: number;
    failed_channels: number;
    totals: { views: number; watch_hours: number; subscribers_gained: number; net_subscribers: number; likes: number; comments: number };
    channels: Array<{ channel_id: number; channel_name: string; overview: { views: number; watch_hours: number; subscribers_gained: number; net_subscribers: number; likes: number; comments: number }; daily_performance: Array<{ day: string; views: number }>; top_videos: Array<{ video: string; title?: string; url?: string; views: number }> }>;
    errors: Array<{ channel_id: number; channel_name: string; error: string }>;
  } | null>(null);
  const [selectedAnalytics, setSelectedAnalytics] = useState<NonNullable<typeof analyticsData>["channels"][number] | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<number | "all">("all");
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);

  const [channelModal, setChannelModal] = useState(false);
  const [editingChannel, setEditingChannel] = useState<YouTubeChannel | null>(null);
  const [channelForm, setChannelForm] = useState<ChannelForm>(emptyChannel());
  const [videoModal, setVideoModal] = useState(false);
  const [editingVideo, setEditingVideo] = useState<YouTubeVideo | null>(null);
  const [videoForm, setVideoForm] = useState<VideoForm>(emptyVideo());
  const [deleteTarget, setDeleteTarget] = useState<{ type: "channel" | "video"; id: number; label: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const status = await api.get<{ configured: boolean; setup_hint: string | null; oauth?: { connected?: boolean; email?: string | null } }>("/integrations/youtube/status");
        setConfigured(status.configured);
        setSetupHint(status.setup_hint);
        setOauthConnected(Boolean(status.oauth?.connected));
        setOauthEmail(status.oauth?.email || null);
      } catch {
        setConfigured(false);
      }
    })();
  }, []);

  const channelById = useMemo(() => new Map(channels.items.map((c) => [c.id, c])), [channels.items]);

  const stats = useMemo(() => {
    const subs = channels.items.reduce((sum, c) => sum + c.subscribers, 0);
    const views = channels.items.reduce((sum, c) => sum + c.total_views, 0);
    const trackedViews = videos.items.reduce((sum, v) => sum + v.views, 0);
    const avgViews = videos.items.length ? trackedViews / videos.items.length : 0;
    const engagement = videos.items.length
      ? videos.items.reduce((sum, v) => sum + (v.views > 0 ? (v.likes / v.views) * 100 : 0), 0) / videos.items.length
      : null;
    return { subs, views, trackedViews, avgViews, engagement };
  }, [channels.items, videos.items]);

  const visibleVideos = useMemo(() => {
    const list = selectedChannel === "all" ? videos.items : videos.items.filter((v) => v.channel_id === selectedChannel);
    return [...list].sort((a, b) => (b.published_at || "").localeCompare(a.published_at || ""));
  }, [videos.items, selectedChannel]);

  const topVideos = useMemo(
    () =>
      [...visibleVideos]
        .sort((a, b) => b.views - a.views)
        .slice(0, 8)
        .map((v) => ({ label: v.title.length > 16 ? `${v.title.slice(0, 15)}…` : v.title, views: v.views, likes: v.likes })),
    [visibleVideos],
  );

  const privateDaily = useMemo(() => {
    const totals = new Map<string, number>();
    for (const channel of analyticsData?.channels || []) {
      for (const row of channel.daily_performance || []) {
        totals.set(row.day, (totals.get(row.day) || 0) + Number(row.views || 0));
      }
    }
    return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, views]) => ({ day: day.slice(5), views }));
  }, [analyticsData]);

  const trackByReference = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!channelRef.trim()) return;
    setTracking(true);
    try {
      const result = await api.post<{ message: string }>("/youtube/channels/track", { channel_ref: channelRef.trim() });
      toast(result.message);
      setChannelRef("");
      await channels.reload();
      setSelectedChannel("all");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setTracking(false);
    }
  };

  const connectYouTube = async () => {
    try {
      const result = await api.get<{ authorize_url: string }>("/integrations/youtube/authorize");
      window.location.assign(result.authorize_url);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const loadPrivateAnalytics = async () => {
    setAnalyticsLoading(true);
    try {
      const result = await api.get<NonNullable<typeof analyticsData>>(`/youtube/analytics/overview?days=${analyticsDays}`);
      setAnalyticsData(result);
      setSelectedAnalytics((current) => current ? result.channels.find((item) => item.channel_id === current.channel_id) || null : null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setAnalyticsLoading(false);
    }
  };

  useEffect(() => {
    if (oauthConnected && channels.items.length > 0) void loadPrivateAnalytics();
    // The explicit refresh button controls subsequent requests and period changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oauthConnected, channels.items.length]);

  // ---- channels
  const openChannel = (channel?: YouTubeChannel) => {
    if (channel) {
      setEditingChannel(channel);
      setChannelForm({
        name: channel.name,
        handle: channel.handle,
        channel_url: channel.channel_url,
        subscribers: String(channel.subscribers),
        total_videos: String(channel.total_videos),
        total_views: String(channel.total_views),
        notes: channel.notes,
      });
    } else {
      setEditingChannel(null);
      setChannelForm(emptyChannel());
    }
    setChannelModal(true);
  };

  const submitChannel = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!channelForm.name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: channelForm.name.trim(),
        handle: channelForm.handle.trim(),
        channel_url: channelForm.channel_url.trim(),
        subscribers: Math.max(0, Number(channelForm.subscribers) || 0),
        total_videos: Math.max(0, Number(channelForm.total_videos) || 0),
        total_views: Math.max(0, Number(channelForm.total_views) || 0),
        notes: channelForm.notes,
      };
      if (editingChannel) {
        await channels.update(editingChannel.id, payload);
        toast("Channel updated.");
      } else {
        await channels.create(payload);
        toast("Channel added.");
      }
      setChannelModal(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const syncAllChannels = async () => {
    setSyncingAll(true);
    try {
      const result = await api.post<{ successful_channels: number; failed_channels: number }>("/youtube/channels/sync-all");
      toast(`Synced ${result.successful_channels} channel(s); ${result.failed_channels} failed.`);
      await Promise.all([channels.reload(), videos.reload()]);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSyncingAll(false);
    }
  };

  const syncChannel = async (channel: YouTubeChannel) => {
    setSyncingId(channel.id);
    try {
      const result = await api.post<{ message: string }>(`/youtube/channels/${channel.id}/sync`);
      toast(result.message);
      await Promise.all([channels.reload(), videos.reload()]);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSyncingId(null);
    }
  };

  // ---- videos
  const openVideo = (video?: YouTubeVideo) => {
    if (channels.items.length === 0) {
      toast("Add a channel first so videos can belong to it.", "info");
      openChannel();
      return;
    }
    if (video) {
      setEditingVideo(video);
      setVideoForm({
        channel_id: String(video.channel_id),
        title: video.title,
        url: video.url,
        published_at: video.published_at || "",
        views: String(video.views),
        likes: String(video.likes),
        comments: String(video.comments),
        watch_hours: video.watch_hours !== null ? String(video.watch_hours) : "",
        notes: video.notes,
      });
    } else {
      setEditingVideo(null);
      setVideoForm(emptyVideo(String(typeof selectedChannel === "number" ? selectedChannel : channels.items[0].id)));
    }
    setVideoModal(true);
  };

  const submitVideo = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!videoForm.title.trim()) return;
    setSaving(true);
    try {
      const payload = {
        channel_id: Number(videoForm.channel_id),
        title: videoForm.title.trim(),
        url: videoForm.url.trim(),
        published_at: videoForm.published_at || null,
        views: Math.max(0, Number(videoForm.views) || 0),
        likes: Math.max(0, Number(videoForm.likes) || 0),
        comments: Math.max(0, Number(videoForm.comments) || 0),
        watch_hours: videoForm.watch_hours === "" ? null : Math.max(0, Number(videoForm.watch_hours)),
        notes: videoForm.notes,
      };
      if (editingVideo) {
        await videos.update(editingVideo.id, payload);
        toast("Video updated.");
      } else {
        await videos.create(payload);
        toast("Video added.");
      }
      setVideoModal(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === "channel") {
        await channels.remove(deleteTarget.id);
        await videos.reload();
        if (selectedChannel === deleteTarget.id) setSelectedChannel("all");
      } else {
        await videos.remove(deleteTarget.id);
      }
      toast("Deleted.");
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  if (channels.loading && channels.items.length === 0 && !channels.error) return <PageLoader label="Loading YouTube Studio…" />;
  if (channels.error) return <ErrorState message={channels.error} onRetry={() => void channels.reload()} />;

  return (
    <div>
      <PageHeader
        title="YouTube Studio"
        subtitle="Track multiple channels, compare performance and view private analytics through your connected Google account."
        accent="#fb7185"
        icon={<Youtube size={20} />}
        actions={
          <>
            {configured && channels.items.length > 0 && <Button variant="secondary" size="sm" loading={syncingAll} icon={<RefreshCw size={13} />} onClick={() => void syncAllChannels()}>Sync all</Button>}
            <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={() => openVideo()}>Add video</Button>
            <Button size="sm" icon={<Plus size={15} />} onClick={() => openChannel()}>Add channel</Button>
          </>
        }
      />

      <Card className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-100"><BarChart3 size={16} className="text-rose" /> Private YouTube Analytics</div>
            <p className="mt-1 text-xs text-ink-500">Connect the Google account that owns or manages each channel to view watch time, subscriber changes and private video performance.</p>
            {oauthConnected && <p className="mt-1 text-[11px] text-teal">Connected{oauthEmail ? ` · ${oauthEmail}` : ""}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!oauthConnected ? (
              <Button size="sm" onClick={() => void connectYouTube()}>Connect Google / YouTube</Button>
            ) : (
              <>
                <Select value={String(analyticsDays)} onChange={(e) => setAnalyticsDays(Number(e.target.value))} className="w-auto py-2 text-xs">
                  <option value="7">Last 7 days</option><option value="28">Last 28 days</option><option value="90">Last 90 days</option><option value="365">Last 365 days</option>
                </Select>
                <Button size="sm" variant="secondary" loading={analyticsLoading} icon={<RefreshCw size={12} />} onClick={() => void loadPrivateAnalytics()}>Refresh analytics</Button>
              </>
            )}
          </div>
        </div>
        {oauthConnected && analyticsData && (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label={`${analyticsDays}-day views`} value={formatCompact(analyticsData.totals.views)} hint={`${analyticsData.successful_channels} channels reporting`} icon={<Eye size={15} />} accent="#38bdf8" />
              <StatCard label="Watch hours" value={formatCompact(analyticsData.totals.watch_hours)} hint="Private estimated watch time" icon={<Film size={15} />} accent="#7c6cff" />
              <StatCard label="Net subscribers" value={formatNumber(analyticsData.totals.net_subscribers)} hint={`${formatNumber(analyticsData.totals.subscribers_gained)} gained`} icon={<Users size={15} />} accent="#2dd4bf" />
              <StatCard label="Likes" value={formatCompact(analyticsData.totals.likes)} hint={`${formatCompact(analyticsData.totals.comments)} comments`} icon={<ThumbsUp size={15} />} accent="#fb7185" />
            </div>
            {privateDaily.length > 0 && (
              <div className="mt-4 border-t border-white/[0.06] pt-3">
                <p className="mb-2 text-xs font-semibold text-ink-200">Combined daily views</p>
                <SeriesLine data={privateDaily} xKey="day" series={[{ key: "views", name: "Views", color: "#fb7185" }]} height={190} />
              </div>
            )}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead><tr className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-ink-500"><th className="py-2">Channel comparison</th><th className="py-2 text-right">Views</th><th className="py-2 text-right">Watch hrs</th><th className="py-2 text-right">Net subs</th><th className="py-2 text-right">Top video views</th><th className="py-2 text-right">Details</th></tr></thead>
                <tbody>{analyticsData.channels.map((item) => <tr key={item.channel_id} className="border-b border-white/[0.04]"><td className="py-2.5 font-medium text-ink-200">{item.channel_name}</td><td className="py-2.5 text-right">{formatNumber(item.overview.views)}</td><td className="py-2.5 text-right">{formatNumber(Math.round(item.overview.watch_hours))}</td><td className="py-2.5 text-right">{formatNumber(item.overview.net_subscribers)}</td><td className="py-2.5 text-right">{formatNumber(item.top_videos[0]?.views || 0)}</td><td className="py-2.5 text-right"><Button size="sm" variant="ghost" onClick={() => setSelectedAnalytics(item)}>View</Button></td></tr>)}</tbody>
              </table>
            </div>
            {selectedAnalytics && (
              <div className="mt-4 rounded-xl border border-rose/20 bg-rose/[0.04] p-3.5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div><p className="text-xs font-semibold text-ink-100">{selectedAnalytics.channel_name} · channel analytics</p><p className="mt-0.5 text-[10px] text-ink-500">Selected {analyticsDays}-day reporting window</p></div>
                  <Button size="sm" variant="ghost" onClick={() => setSelectedAnalytics(null)}>Close details</Button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg bg-white/[0.04] p-2"><p className="text-[10px] text-ink-500">Views</p><p className="text-sm font-semibold text-ink-100">{formatNumber(selectedAnalytics.overview.views)}</p></div>
                  <div className="rounded-lg bg-white/[0.04] p-2"><p className="text-[10px] text-ink-500">Watch hours</p><p className="text-sm font-semibold text-ink-100">{formatNumber(Math.round(selectedAnalytics.overview.watch_hours))}</p></div>
                  <div className="rounded-lg bg-white/[0.04] p-2"><p className="text-[10px] text-ink-500">Subscribers gained</p><p className="text-sm font-semibold text-ink-100">{formatNumber(selectedAnalytics.overview.subscribers_gained)}</p></div>
                  <div className="rounded-lg bg-white/[0.04] p-2"><p className="text-[10px] text-ink-500">Net subscribers</p><p className="text-sm font-semibold text-ink-100">{formatNumber(selectedAnalytics.overview.net_subscribers)}</p></div>
                </div>
                <div className="mt-3"><p className="mb-1 text-[11px] font-semibold text-ink-300">Daily views</p><SeriesLine data={selectedAnalytics.daily_performance.map((row) => ({ day: row.day.slice(5), views: row.views }))} xKey="day" series={[{ key: "views", name: "Views", color: "#fb7185" }]} height={150} /></div>
                <div className="mt-3"><p className="mb-2 text-[11px] font-semibold text-ink-300">Top videos</p><div className="space-y-2">{selectedAnalytics.top_videos.map((video) => <div key={video.video} className="flex items-center justify-between gap-3 text-xs"><a href={video.url || `https://www.youtube.com/watch?v=${video.video}`} target="_blank" rel="noreferrer" className="min-w-0 truncate text-ink-200 hover:text-rose">{video.title || video.video}</a><span className="shrink-0 text-ink-400">{formatNumber(video.views)} views</span></div>)}</div></div>
              </div>
            )}
            <div className="mt-4 border-t border-white/[0.06] pt-3">
              <p className="mb-2 text-xs font-semibold text-ink-200">Top-performing videos across tracked channels</p>
              <div className="space-y-2">
                {analyticsData.channels.flatMap((item) => item.top_videos.map((video) => ({ ...video, channel_name: item.channel_name }))).sort((a, b) => b.views - a.views).slice(0, 8).map((video) => (
                  <div key={`${video.channel_name}-${video.video}`} className="flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0"><a href={video.url || `https://www.youtube.com/watch?v=${video.video}`} target="_blank" rel="noreferrer" className="block truncate text-ink-200 hover:text-rose">{video.title || video.video}</a><span className="text-[10px] text-ink-500">{video.channel_name}</span></div>
                    <span className="shrink-0 font-semibold text-ink-100">{formatNumber(video.views)} views</span>
                  </div>
                ))}
                {analyticsData.channels.every((item) => item.top_videos.length === 0) && <p className="text-[11px] text-ink-500">No video-level analytics returned for this period.</p>}
              </div>
            </div>
            {analyticsData.errors.length > 0 && <p className="mt-3 text-[11px] text-amber">{analyticsData.errors.length} channel(s) could not be read. Check that the connected Google account has owner/manager access to those channels.</p>}
          </>
        )}
      </Card>

      <Card className="mb-5">
        <form onSubmit={trackByReference} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <Field label="Track a channel by handle or URL" hint="Examples: @channelname or https://www.youtube.com/@channelname">
              <Input value={channelRef} onChange={(e) => setChannelRef(e.target.value)} placeholder="@channelname or YouTube channel URL" />
            </Field>
          </div>
          <Button type="submit" size="sm" loading={tracking} disabled={!oauthConnected || !channelRef.trim()} icon={<Link2 size={14} />}>Verify & add channel</Button>
        </form>
        {!oauthConnected && <p className="mt-2 text-[11px] text-ink-500">Connect Google above to verify a channel and enable private analytics. Manual channel entry remains available below.</p>}
      </Card>

      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-xs text-ink-400">
        <Badge tone={configured ? "teal" : "amber"}>{configured ? "API sync available" : "Manual mode"}</Badge>
        <span>
          {configured
            ? "YOUTUBE_API_KEY is configured. Press Sync on a channel to import its public statistics and latest 50 videos."
            : setupHint || "Add YOUTUBE_API_KEY to backend/.env to enable official API sync. Manual entry works fully without it."}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Subscribers" value={formatCompact(stats.subs)} hint={`Across ${channels.items.length} ${channels.items.length === 1 ? "channel" : "channels"}`} icon={<Users size={16} />} accent="#fb7185" />
        <StatCard label="Channel views" value={formatCompact(stats.views)} hint="From channel-level statistics" icon={<Eye size={16} />} accent="#38bdf8" />
        <StatCard label="Tracked video views" value={formatCompact(stats.trackedViews)} hint={`${videos.items.length} videos tracked`} icon={<Film size={16} />} accent="#7c6cff" />
        <StatCard label="Average views / video" value={videos.items.length ? formatCompact(Math.round(stats.avgViews)) : "—"} hint={stats.engagement !== null ? `Average like rate ${stats.engagement.toFixed(2)}%` : "Add videos to see averages"} icon={<TrendingUp size={16} />} accent="#2dd4bf" />
      </div>

      <div className="mt-5">
        {channels.items.length === 0 ? (
          <EmptyState
            icon={<Youtube size={22} />}
            title="No channels yet"
            text="Add your YouTube channel manually or enter its handle and press Sync once the API key is configured."
            action={<Button size="sm" icon={<Plus size={14} />} onClick={() => openChannel()}>Add your first channel</Button>}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {channels.items.map((channel) => (
              <Card key={channel.id} hover className={cn("group", selectedChannel === channel.id && "border-rose/40")}>
                <div className="flex items-start justify-between gap-3">
                  <button className="flex min-w-0 items-start gap-3 text-left" onClick={() => setSelectedChannel(channel.id === selectedChannel ? "all" : channel.id)}>
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose/10 text-rose"><Youtube size={19} /></span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink-50">{channel.name}</span>
                      <span className="block truncate text-[11px] text-ink-500">{channel.handle || channel.channel_url || "No handle"}</span>
                    </span>
                  </button>
                  <div className="flex shrink-0 gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                    <button onClick={() => openChannel(channel)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit channel"><Pencil size={14} /></button>
                    <button onClick={() => setDeleteTarget({ type: "channel", id: channel.id, label: channel.name })} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete channel"><Trash2 size={14} /></button>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-white/[0.03] p-2.5">
                    <p className="text-[10px] uppercase tracking-wider text-ink-500">Subscribers</p>
                    <p className="mt-0.5 text-sm font-bold text-ink-100">{formatNumber(channel.subscribers)}</p>
                  </div>
                  <div className="rounded-lg bg-white/[0.03] p-2.5">
                    <p className="text-[10px] uppercase tracking-wider text-ink-500">Videos</p>
                    <p className="mt-0.5 text-sm font-bold text-ink-100">{formatNumber(channel.total_videos)}</p>
                  </div>
                  <div className="rounded-lg bg-white/[0.03] p-2.5">
                    <p className="text-[10px] uppercase tracking-wider text-ink-500">Views</p>
                    <p className="mt-0.5 text-sm font-bold text-ink-100">{formatCompact(channel.total_views)}</p>
                  </div>
                </div>
                {channel.notes && <p className="mt-3 text-xs leading-relaxed text-ink-400">{channel.notes}</p>}
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/[0.05] pt-3">
                  <span className="text-[11px] text-ink-500">{channel.last_sync ? `Synced ${relativeTime(channel.last_sync)}` : "Manual data"}</span>
                  <div className="flex items-center gap-1.5">
                    {channel.channel_url && (
                      <a href={channel.channel_url} target="_blank" rel="noreferrer" className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Open channel on YouTube"><ExternalLink size={14} /></a>
                    )}
                    {configured && (
                      <Button size="sm" variant="secondary" loading={syncingId === channel.id} icon={<RefreshCw size={12} />} onClick={() => void syncChannel(channel)}>Sync</Button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {channels.items.length > 0 && (
        <>
          <div className="mt-5 grid gap-5 lg:grid-cols-[1.3fr_0.7fr]">
            <Card>
              <h2 className="mb-3 text-sm font-semibold text-ink-200">Top videos by views</h2>
              {topVideos.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-12 text-center text-xs text-ink-500">No videos tracked yet. Add one manually or sync a channel.</p>
              ) : (
                <SeriesBar data={topVideos} xKey="label" series={[{ key: "views", name: "Views", color: "#fb7185" }]} height={240} />
              )}
            </Card>
            <Card>
              <h2 className="mb-3 text-sm font-semibold text-ink-200">Likes vs comments (top videos)</h2>
              {topVideos.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-12 text-center text-xs text-ink-500">Engagement appears once videos exist.</p>
              ) : (
                <SeriesBar
                  data={[...visibleVideos].sort((a, b) => b.views - a.views).slice(0, 6).map((v) => ({ label: v.title.length > 12 ? `${v.title.slice(0, 11)}…` : v.title, likes: v.likes, comments: v.comments }))}
                  xKey="label"
                  layout="vertical"
                  series={[
                    { key: "likes", name: "Likes", color: "#fb7185" },
                    { key: "comments", name: "Comments", color: "#38bdf8" },
                  ]}
                  height={240}
                />
              )}
            </Card>
          </div>

          <Card className="mt-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Videos · {visibleVideos.length}</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Public video library and manually entered metrics, alongside private channel analytics above.</p>
              </div>
              <div className="flex items-center gap-2">
                <Select value={String(selectedChannel)} onChange={(e) => setSelectedChannel(e.target.value === "all" ? "all" : Number(e.target.value))} className="w-auto py-2 text-xs">
                  <option value="all">All channels</option>
                  {channels.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
                <Button size="sm" icon={<Plus size={14} />} onClick={() => openVideo()}>Add video</Button>
              </div>
            </div>
            {visibleVideos.length === 0 ? (
              <EmptyState icon={<Film size={20} />} title="No videos tracked" text="Add videos manually with views, likes and comments, or sync a configured channel." action={<Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => openVideo()}>Add a video</Button>} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-ink-500">
                      <th className="px-2 py-2.5 font-semibold">Video</th>
                      <th className="px-2 py-2.5 font-semibold">Channel</th>
                      <th className="px-2 py-2.5 font-semibold">Published</th>
                      <th className="px-2 py-2.5 text-right font-semibold">Views</th>
                      <th className="px-2 py-2.5 text-right font-semibold">Likes</th>
                      <th className="px-2 py-2.5 text-right font-semibold">Comments</th>
                      <th className="px-2 py-2.5 text-right font-semibold">Watch hrs</th>
                      <th className="px-2 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {visibleVideos.map((v) => (
                      <tr key={v.id} className="group border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02]">
                        <td className="px-2 py-3">
                          <p className="max-w-[260px] truncate font-medium text-ink-100">{v.title}</p>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-500">
                            {v.external_id && <span className="text-teal">synced</span>}
                            {v.url && <a href={v.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-rose hover:underline">open <ExternalLink size={10} /></a>}
                          </div>
                        </td>
                        <td className="px-2 py-3 text-xs text-ink-300">{channelById.get(v.channel_id)?.name || "—"}</td>
                        <td className="px-2 py-3 text-xs text-ink-400">{v.published_at ? formatDate(v.published_at) : "—"}</td>
                        <td className="px-2 py-3 text-right text-xs font-semibold text-ink-100">{formatNumber(v.views)}</td>
                        <td className="px-2 py-3 text-right text-xs text-ink-300">{formatNumber(v.likes)}</td>
                        <td className="px-2 py-3 text-right text-xs text-ink-300">{formatNumber(v.comments)}</td>
                        <td className="px-2 py-3 text-right text-xs text-ink-300">{v.watch_hours !== null ? v.watch_hours : "—"}</td>
                        <td className="px-2 py-3">
                          <div className="flex justify-end gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                            <button onClick={() => openVideo(v)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit video"><Pencil size={14} /></button>
                            <button onClick={() => setDeleteTarget({ type: "video", id: v.id, label: v.title })} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete video"><Trash2 size={14} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-500">
              <ThumbsUp size={12} className="mt-0.5 shrink-0" /> Private watch-time analytics are available in the connected-account panel above. Public video sync does not provide private watch time.
            </p>
          </Card>
        </>
      )}

      {/* channel modal */}
      <Modal
        open={channelModal}
        onClose={() => setChannelModal(false)}
        title={editingChannel ? "Edit channel" : "Add YouTube channel"}
        subtitle="Manual statistics work with or without an API key."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setChannelModal(false)}>Cancel</Button>
            <Button type="submit" form="channel-form" loading={saving}>{editingChannel ? "Save changes" : "Add channel"}</Button>
          </>
        }
      >
        <form id="channel-form" onSubmit={submitChannel} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Channel name">
              <Input value={channelForm.name} onChange={(e) => setChannelForm({ ...channelForm, name: e.target.value })} placeholder="e.g. Ada Codes" autoFocus maxLength={200} required />
            </Field>
            <Field label="Handle" hint="Used for API sync, e.g. @adacodes">
              <Input value={channelForm.handle} onChange={(e) => setChannelForm({ ...channelForm, handle: e.target.value })} placeholder="@adacodes" maxLength={120} />
            </Field>
          </div>
          <Field label="Channel URL" hint="A link like https://www.youtube.com/@adacodes or https://www.youtube.com/channel/UC… also works for sync.">
            <Input value={channelForm.channel_url} onChange={(e) => setChannelForm({ ...channelForm, channel_url: e.target.value })} placeholder="https://www.youtube.com/@adacodes" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Subscribers">
              <Input type="number" min={0} value={channelForm.subscribers} onChange={(e) => setChannelForm({ ...channelForm, subscribers: e.target.value })} />
            </Field>
            <Field label="Total videos">
              <Input type="number" min={0} value={channelForm.total_videos} onChange={(e) => setChannelForm({ ...channelForm, total_videos: e.target.value })} />
            </Field>
            <Field label="Total views">
              <Input type="number" min={0} value={channelForm.total_views} onChange={(e) => setChannelForm({ ...channelForm, total_views: e.target.value })} />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea value={channelForm.notes} onChange={(e) => setChannelForm({ ...channelForm, notes: e.target.value })} rows={2} placeholder="Niche, upload schedule, content pillars…" />
          </Field>
        </form>
      </Modal>

      {/* video modal */}
      <Modal
        open={videoModal}
        onClose={() => setVideoModal(false)}
        title={editingVideo ? "Edit video" : "Add video"}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setVideoModal(false)}>Cancel</Button>
            <Button type="submit" form="video-form" loading={saving}>{editingVideo ? "Save changes" : "Add video"}</Button>
          </>
        }
      >
        <form id="video-form" onSubmit={submitVideo} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1.5fr_1fr]">
            <Field label="Title">
              <Input value={videoForm.title} onChange={(e) => setVideoForm({ ...videoForm, title: e.target.value })} placeholder="e.g. I built my life planner in 7 days" autoFocus maxLength={300} required />
            </Field>
            <Field label="Channel">
              <Select value={videoForm.channel_id} onChange={(e) => setVideoForm({ ...videoForm, channel_id: e.target.value })}>
                {channels.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Video URL">
              <Input value={videoForm.url} onChange={(e) => setVideoForm({ ...videoForm, url: e.target.value })} placeholder="https://www.youtube.com/watch?v=…" />
            </Field>
            <Field label="Published date">
              <Input type="date" value={videoForm.published_at} onChange={(e) => setVideoForm({ ...videoForm, published_at: e.target.value })} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Views">
              <Input type="number" min={0} value={videoForm.views} onChange={(e) => setVideoForm({ ...videoForm, views: e.target.value })} />
            </Field>
            <Field label="Likes">
              <Input type="number" min={0} value={videoForm.likes} onChange={(e) => setVideoForm({ ...videoForm, likes: e.target.value })} />
            </Field>
            <Field label="Comments">
              <Input type="number" min={0} value={videoForm.comments} onChange={(e) => setVideoForm({ ...videoForm, comments: e.target.value })} />
            </Field>
            <Field label="Watch hours" hint="Manual only">
              <Input type="number" min={0} step="0.1" value={videoForm.watch_hours} onChange={(e) => setVideoForm({ ...videoForm, watch_hours: e.target.value })} placeholder="Optional" />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea value={videoForm.notes} onChange={(e) => setVideoForm({ ...videoForm, notes: e.target.value })} rows={2} placeholder="What worked, thumbnail ideas, retention notes…" />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this record?"
        message={
          deleteTarget?.type === "channel" ? (
            <>“{deleteTarget.label}” and its tracked videos will be permanently removed.</>
          ) : (
            <>“{deleteTarget?.label}” will be removed from your video list.</>
          )
        }
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
