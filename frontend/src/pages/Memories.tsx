import { useMemo, useRef, useState } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { Map as WorldMap, MapControls, MapMarker, MarkerContent } from "../components/ui/map";
import {
  Camera,
  Globe2,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { MediaItem, Memory } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { cn, errorMessage, formatDate, todayISO } from "../lib/format";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  ImageUpload,
  Input,
  Lightbox,
  Modal,
  PageLoader,
  Textarea,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";

interface MemoryForm {
  title: string;
  description: string;
  date: string;
  place_name: string;
  country: string;
  lat: string;
  lng: string;
  media_ids: number[];
}

const emptyForm = (): MemoryForm => ({
  title: "",
  description: "",
  date: todayISO(),
  place_name: "",
  country: "",
  lat: "",
  lng: "",
  media_ids: [],
});

export default function Memories() {
  const memories = useCollection<Memory>("memories");
  const mediaList = useCollection<MediaItem>("media");
  const { toast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Memory | null>(null);
  const [form, setForm] = useState<MemoryForm>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Memory | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; caption: string } | null>(null);
  const [countryFilter, setCountryFilter] = useState("all");

  const mediaById = useMemo(() => new Map(mediaList.items.map((m) => [m.id, m])), [mediaList.items]);
  const located = useMemo(() => memories.items.filter((m) => m.lat !== null && m.lng !== null), [memories.items]);
  const countries = useMemo(() => [...new Set(memories.items.map((m) => m.country).filter(Boolean))].sort(), [memories.items]);
  const visible = useMemo(
    () => (countryFilter === "all" ? memories.items : memories.items.filter((m) => m.country === countryFilter)),
    [memories.items, countryFilter],
  );
  const selected = selectedId !== null ? memories.items.find((m) => m.id === selectedId) ?? null : null;

  // ---- mapcn / MapLibre world map --------------------------------------
  const mapRef = useRef<MapLibreMap | null>(null);
  const clickHandler = (longitude: number, latitude: number) => {
    setEditing(null);
    setForm({ ...emptyForm(), lat: latitude.toFixed(5), lng: longitude.toFixed(5) });
    setModalOpen(true);
    toast("Location picked from the map. Add a title and story.", "info");
  };

  const focusMap = (memory: Memory) => {
    setSelectedId(memory.id);
    if (memory.lat !== null && memory.lng !== null && mapRef.current) {
      mapRef.current.flyTo({ center: [memory.lng, memory.lat], zoom: 5, duration: 1100 });
    }
  };

  // ---- actions ---------------------------------------------------------
  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setModalOpen(true);
  };

  const openEdit = (memory: Memory) => {
    setEditing(memory);
    setForm({
      title: memory.title,
      description: memory.description,
      date: memory.date || "",
      place_name: memory.place_name,
      country: memory.country,
      lat: memory.lat !== null ? String(memory.lat) : "",
      lng: memory.lng !== null ? String(memory.lng) : "",
      media_ids: memory.media_ids,
    });
    setModalOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.title.trim()) return;
    const lat = form.lat === "" ? null : Number(form.lat);
    const lng = form.lng === "" ? null : Number(form.lng);
    if ((lat !== null && Number.isNaN(lat)) || (lng !== null && Number.isNaN(lng))) {
      toast("Latitude and longitude must be numbers.", "error");
      return;
    }
    if ((lat === null) !== (lng === null)) {
      toast("Enter both latitude and longitude, or leave both empty.", "error");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description,
        date: form.date || null,
        place_name: form.place_name.trim(),
        country: form.country.trim(),
        lat,
        lng,
        media_ids: form.media_ids,
      };
      if (editing) {
        await memories.update(editing.id, payload);
        toast("Memory updated.");
      } else {
        await memories.create(payload);
        toast("Memory saved to your map.");
      }
      setModalOpen(false);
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
      await memories.remove(deleteTarget.id);
      if (selectedId === deleteTarget.id) setSelectedId(null);
      toast("Memory deleted.");
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  if (memories.loading && memories.items.length === 0 && !memories.error) return <PageLoader label="Loading your memories…" />;
  if (memories.error) return <ErrorState message={memories.error} onRetry={() => void memories.reload()} />;

  return (
    <div>
      <PageHeader
        title="World Memories"
        subtitle="A personal map of the places that shaped you. Pin a location, keep the photographs and write down the story."
        accent="#38bdf8"
        icon={<Globe2 size={20} />}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={openCreate} icon={<Plus size={14} />}>Add without map</Button>
            <Button size="sm" onClick={openCreate} icon={<MapPin size={15} />}>Add memory</Button>
          </>
        }
      />

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.45fr_0.55fr]">
        <Card padded={false} className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-ink-200">Your world map</p>
              <p className="text-[11px] text-ink-500">Click anywhere on the map to pin a new memory. Scroll to zoom.</p>
            </div>
            <span className="chip"><Globe2 size={11} /> MapLibre · mapcn</span>
          </div>
          <div className="relative">
            <WorldMap
              ref={mapRef}
              className="z-0 h-[480px] w-full"
              center={[0, 20]}
              zoom={1.45}
              theme="dark"
              projection={{ type: "globe" }}
              onClick={({ longitude, latitude }) => clickHandler(longitude, latitude)}
            >
              {located.map((memory) => memory.lat !== null && memory.lng !== null ? (
                <MapMarker
                  key={memory.id}
                  longitude={memory.lng}
                  latitude={memory.lat}
                  onClick={() => setSelectedId(memory.id)}
                >
                  <MarkerContent>
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-full border-[2.5px] border-[#080c13] text-[13px] shadow-[0_5px_20px_rgba(56,189,248,.45)] transition ${selectedId === memory.id ? "scale-125 bg-white text-slate-950" : "bg-sky-400 text-slate-950 hover:scale-110"}`}
                      title={memory.title}
                      aria-label={`Open memory: ${memory.title}`}
                    >
                      📍
                    </span>
                  </MarkerContent>
                </MapMarker>
              ) : null)}
              <MapControls position="bottom-right" showZoom showCompass showFullscreen />
            </WorldMap>
            {located.length === 0 && (
              <div className="pointer-events-none absolute inset-x-0 bottom-6 z-[500] flex justify-center px-4">
                <div className="pointer-events-auto rounded-xl border border-white/[0.1] bg-ink-900/90 px-4 py-2.5 text-center text-xs text-ink-300 shadow-xl backdrop-blur">
                  No pins yet. Click the map where a memory happened, or press <span className="font-semibold text-ink-100">Add memory</span>.
                </div>
              </div>
            )}
          </div>
          {selected && (
            <div className="border-t border-white/[0.06] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-ink-50">{selected.title}</p>
                  <p className="mt-0.5 text-[11px] text-ink-500">
                    {[selected.place_name, selected.country].filter(Boolean).join(", ") || "Pinned location"}
                    {selected.date ? ` · ${formatDate(selected.date)}` : ""}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => openEdit(selected)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit selected memory"><Pencil size={14} /></button>
                  <button onClick={() => setSelectedId(null)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Close selected memory"><X size={14} /></button>
                </div>
              </div>
              {selected.description && <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-ink-300">{selected.description}</p>}
              {selected.media_ids.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {selected.media_ids.map((id) => {
                    const media = mediaById.get(id);
                    if (!media) return null;
                    return (
                      <button key={id} onClick={() => setLightbox({ src: media.url, caption: selected.title })} className="h-20 w-28 overflow-hidden rounded-lg border border-white/[0.08]">
                        <img src={media.url} alt={selected.title} className="h-full w-full object-cover transition hover:scale-105" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </Card>

        <Card className="flex max-h-[620px] flex-col">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink-200">Memories · {visible.length}</h2>
            {countries.length > 0 && (
              <select value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)} className="rounded-lg border border-white/[0.08] bg-ink-900 px-2 py-1 text-[11px] text-ink-300">
                <option value="all">All countries</option>
                {countries.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
          </div>
          {visible.length === 0 ? (
            <EmptyState icon={<Globe2 size={20} />} title={memories.items.length === 0 ? "No memories yet" : "No memories in this country"} text={memories.items.length === 0 ? "Pin your first place on the map or add a memory directly." : "Choose another country filter."} />
          ) : (
            <div className="space-y-2 overflow-y-auto pr-1">
              {[...visible].sort((a, b) => (b.date || "").localeCompare(a.date || "")).map((memory) => (
                <button
                  key={memory.id}
                  onClick={() => focusMap(memory)}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-xl border p-2.5 text-left transition",
                    selectedId === memory.id ? "border-sky/50 bg-sky/[0.07]" : "border-white/[0.05] bg-white/[0.02] hover:border-white/[0.12] hover:bg-white/[0.04]",
                  )}
                >
                  {memory.media_ids[0] && mediaById.get(memory.media_ids[0]) ? (
                    <img src={mediaById.get(memory.media_ids[0])!.url} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-sky/10 text-sky"><MapPin size={17} /></span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-ink-100">{memory.title}</span>
                    <span className="block truncate text-[11px] text-ink-500">{[memory.place_name, memory.country].filter(Boolean).join(", ") || "No place name"}</span>
                    <span className="block text-[11px] text-ink-500">{memory.date ? formatDate(memory.date) : "No date"}{memory.lat === null ? " · not pinned" : ""}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={openCreate} className="mt-3 w-full">Add memory</Button>
        </Card>
      </div>

      {memories.items.length > 0 && (
        <div className="mt-5">
          <h2 className="mb-3 text-sm font-semibold text-ink-200">Memory journal</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[...memories.items].sort((a, b) => (b.date || "").localeCompare(a.date || "")).map((memory) => (
              <Card key={memory.id} hover className="group flex flex-col">
                {memory.media_ids.length > 0 && mediaById.get(memory.media_ids[0]) ? (
                  <button onClick={() => setLightbox({ src: mediaById.get(memory.media_ids[0])!.url, caption: memory.title })} className="-mx-5 -mt-5 mb-4 h-44 overflow-hidden rounded-t-2xl">
                    <img src={mediaById.get(memory.media_ids[0])!.url} alt={memory.title} className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" />
                  </button>
                ) : (
                  <div className="-mx-5 -mt-5 mb-4 flex h-24 items-center justify-center rounded-t-2xl bg-gradient-to-br from-sky/15 via-accent/10 to-transparent">
                    <MapPin size={26} className="text-sky" />
                  </div>
                )}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-ink-50">{memory.title}</h3>
                    <p className="mt-0.5 text-[11px] text-ink-400">
                      {[memory.place_name, memory.country].filter(Boolean).join(", ") || "No place name"}
                      {memory.date ? ` · ${formatDate(memory.date)}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                    <button onClick={() => openEdit(memory)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit memory"><Pencil size={14} /></button>
                    <button onClick={() => setDeleteTarget(memory)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete memory"><Trash2 size={14} /></button>
                  </div>
                </div>
                {memory.description && <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-xs leading-relaxed text-ink-400">{memory.description}</p>}
                <div className="mt-3 flex items-center gap-2">
                  {memory.lat !== null && memory.lng !== null && (
                    <button onClick={() => { focusMap(memory); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="chip transition hover:border-sky/40 hover:text-sky">
                      <MapPin size={11} /> {memory.lat.toFixed(2)}, {memory.lng.toFixed(2)}
                    </button>
                  )}
                  {memory.media_ids.length > 1 && <span className="chip"><Camera size={11} /> {memory.media_ids.length} photos</span>}
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit memory" : "Add memory"}
        subtitle="Tip: close this dialog and click the map to pick exact coordinates, then add your story."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" form="memory-form" loading={saving}>{editing ? "Save changes" : "Save memory"}</Button>
          </>
        }
      >
        <form id="memory-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title">
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Sunrise over Kyoto" autoFocus maxLength={200} required />
            </Field>
            <Field label="Date">
              <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Place name">
              <Input value={form.place_name} onChange={(e) => setForm({ ...form, place_name: e.target.value })} placeholder="e.g. Kyoto" maxLength={160} />
            </Field>
            <Field label="Country">
              <Input value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} placeholder="e.g. Japan" maxLength={100} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Latitude" hint="Between -90 and 90. Click the map to fill this automatically.">
              <Input value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} placeholder="35.0116" inputMode="decimal" />
            </Field>
            <Field label="Longitude" hint="Between -180 and 180.">
              <Input value={form.lng} onChange={(e) => setForm({ ...form, lng: e.target.value })} placeholder="135.7681" inputMode="decimal" />
            </Field>
          </div>
          <Field label="Story / description">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What happened here? Who were you with? What did it feel like?" rows={4} />
          </Field>
          <div>
            <span className="label">Photographs</span>
            <div className="flex flex-wrap gap-2">
              {form.media_ids.map((id) => {
                const media = mediaById.get(id);
                if (!media) return null;
                return (
                  <div key={id} className="group relative h-20 w-28 overflow-hidden rounded-lg border border-white/[0.08]">
                    <img src={media.url} alt="" className="h-full w-full object-cover" />
                    <button type="button" onClick={() => setForm({ ...form, media_ids: form.media_ids.filter((x) => x !== id) })} className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white opacity-0 transition group-hover:opacity-100" aria-label="Remove photo">
                      <X size={11} />
                    </button>
                  </div>
                );
              })}
              <ImageUpload
                compact
                label="Add photo"
                onUploaded={async (media) => {
                  await mediaList.reload();
                  setForm((prev) => ({ ...prev, media_ids: [...prev.media_ids, media.id] }));
                }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-ink-500">Original images are stored in your workspace and included in backups.</p>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this memory?"
        message={
          <>
            “{deleteTarget?.title}” will be removed from your map and journal. Its uploaded image files stay in your media library, so you can reuse or delete them later.
          </>
        }
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />

      <Lightbox src={lightbox?.src ?? null} caption={lightbox?.caption} onClose={() => setLightbox(null)} />
    </div>
  );
}
