import { useMemo, useState } from "react";
import { Pencil, Plus, Star, Trash2 } from "lucide-react";
import type { MediaItem, Photo } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { cn, errorMessage, formatMonth, monthKey, todayISO } from "../lib/format";
import {
  AuthenticatedImage,
  Button,
  ConfirmDialog,
  ErrorState,
  Field,
  ImageUpload,
  Input,
  Modal,
  PageLoader,
  Select,
  Textarea,
  Toggle,
  useToast,
} from "../components/ui";
import { EndlessWall, MonthActivity } from "../components/MonthGallery";
import ReflectionEditor from "../components/ReflectionEditor";

interface PhotoForm {
  title: string;
  caption: string;
  month: string;
  date: string;
  media_id: number | null;
  featured: boolean;
}

const emptyForm = (month = monthKey()): PhotoForm => ({
  title: "",
  caption: "",
  month,
  date: month === monthKey() ? todayISO() : `${month}-01`,
  media_id: null,
  featured: true,
});

function lastMonths(count: number): string[] {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
}

const FIRST_YEAR = 1950;
const MONTH_NUMBERS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));

/** A month cannot be in the future. */
const clampMonth = (month: string) => (month > monthKey() ? monthKey() : month);

export default function Photos() {
  const photos = useCollection<Photo>("photos");
  const mediaList = useCollection<MediaItem>("media");
  const { toast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Photo | null>(null);
  const [form, setForm] = useState<PhotoForm>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Photo | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [openMonth, setOpenMonth] = useState<string | null>(null);
  const [year, setYear] = useState("");

  const mediaById = useMemo(() => new Map(mediaList.items.map((m) => [m.id, m])), [mediaList.items]);

  const byMonth = useMemo(() => {
    const map = new Map<string, Photo[]>();
    for (const photo of photos.items) {
      const list = map.get(photo.month) ?? [];
      list.push(photo);
      map.set(photo.month, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => Number(b.featured) - Number(a.featured) || b.id - a.id);
    }
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [photos.items]);

  const thisYear = Number(monthKey().slice(0, 4));
  const oldest = Math.min(FIRST_YEAR, ...photos.items.map((p) => Number(p.month.slice(0, 4))));
  const years = Array.from({ length: thisYear - oldest + 1 }, (_, i) => String(thisYear - i));

  // One year shows January to December; "All years" keeps the recent months plus every month with photos.
  const wallMonths = year
    ? MONTH_NUMBERS.map((m) => `${year}-${m}`).filter((m) => m <= monthKey() || byMonth.some(([key]) => key === m))
    : [...new Set([...lastMonths(12), ...byMonth.map(([m]) => m)])];

  const setFormMonth = (month: string) =>
    setForm((prev) => ({ ...prev, month, date: prev.date.startsWith(month) ? prev.date : `${month}-01` }));

  const openCreate = (month?: string) => {
    setEditing(null);
    // With a year selected, start in that year.
    setForm(emptyForm(month || (year ? clampMonth(`${year}-${monthKey().slice(5)}`) : monthKey())));
    setModalOpen(true);
  };

  const openEdit = (photo: Photo) => {
    setEditing(photo);
    setForm({ title: photo.title, caption: photo.caption, month: photo.month, date: photo.date || "", media_id: photo.media_id, featured: photo.featured });
    setModalOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.title.trim()) return;
    if (!form.media_id) {
      toast("Upload a photograph first.", "error");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        caption: form.caption,
        month: form.month,
        date: form.date || null,
        media_id: form.media_id,
        featured: form.featured,
      };
      if (editing) {
        await photos.update(editing.id, payload);
        toast("Photo updated.");
      } else {
        await photos.create(payload);
        toast(form.featured ? "Saved as the featured photo for that month." : "Photo added to the archive.");
      }
      setModalOpen(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const setFeatured = async (photo: Photo) => {
    try {
      await photos.update(photo.id, { featured: true });
      toast(`${formatMonth(photo.month)} now features “${photo.title}”.`);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await photos.remove(deleteTarget.id);
      toast("Photo entry removed. The original image file stays in your media library.");
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  // The wall needs both records and media metadata. Don't mount it half-loaded:
  // that can briefly produce an empty/broken gallery on direct navigation.
  if ((photos.loading && photos.items.length === 0) || (mediaList.loading && mediaList.items.length === 0)) {
    return <PageLoader label="Loading your gallery…" />;
  }
  const loadError = photos.error || mediaList.error;
  if (loadError) {
    return <ErrorState
      message={loadError}
      onRetry={() => { void photos.reload(); void mediaList.reload(); }}
    />;
  }


  return (
    <div>
        <EndlessWall
          key={year}
          tiles={wallMonths.sort().reverse().map((month) => {
            const list = byMonth.find(([m]) => m === month)?.[1] ?? [];
            return { month, src: list[0] && mediaById.get(list[0].media_id)?.url, title: list[0]?.title, count: list.length };
          })}
          onPick={setOpenMonth}
        />

      <div className="fixed bottom-24 left-5 z-30 w-36 sm:bottom-6 sm:left-6">
        <Select aria-label="Year shown in the gallery" value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="">All years</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </Select>
      </div>

      <div className="fixed bottom-24 right-5 z-30 flex flex-col items-end gap-2 sm:bottom-6 sm:right-6">
        {fabOpen && (
          <div className="flex flex-col gap-1 rounded-2xl border border-white/[0.12] bg-ink-850 p-2 shadow-2xl">
            <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => { setFabOpen(false); openCreate(); }}>Add photo</Button>
            <Button size="sm" variant="ghost" icon={<Pencil size={14} />} onClick={() => { setFabOpen(false); setPicking(true); }}>Edit photo</Button>
          </div>
        )}
        <button type="button" onClick={() => setFabOpen((v) => !v)} aria-expanded={fabOpen} aria-label="Add or edit photos" className="flex h-14 w-14 items-center justify-center rounded-full bg-accent text-[#fff] shadow-2xl transition hover:scale-105">
          <Plus size={24} className={cn("transition-transform", fabOpen && "rotate-45")} />
        </button>
      </div>

      <Modal open={picking} onClose={() => setPicking(false)} title="Choose a photo to edit">
        <div className="space-y-2">
          {photos.items.length === 0 && <p className="text-sm text-ink-400">No photos yet. Add one first.</p>}
          {photos.items.map((photo) => (
            <button key={photo.id} type="button" onClick={() => { setPicking(false); openEdit(photo); }} className="flex w-full items-center gap-3 rounded-xl border border-white/[0.08] p-2 text-left hover:bg-white/[0.05]">
              {mediaById.get(photo.media_id) && <AuthenticatedImage src={mediaById.get(photo.media_id)!.url} alt="" className="h-12 w-12 rounded-lg object-cover" />}
              <span className="min-w-0 flex-1 truncate text-sm text-ink-100">{photo.title}</span>
              <span className="text-xs text-ink-400">{formatMonth(photo.month)}</span>
            </button>
          ))}
        </div>
      </Modal>

      <Modal open={Boolean(openMonth)} onClose={() => setOpenMonth(null)} title={openMonth ? formatMonth(openMonth) : ""} size="lg">
        {openMonth && (
          <div className="space-y-5">
            {photos.items.filter((p) => p.month === openMonth).map((photo) => {
              const media = mediaById.get(photo.media_id);
              return (
                <div key={photo.id}>
                  {media && <AuthenticatedImage src={media.url} alt={photo.title} className="max-h-72 w-full rounded-xl object-contain" />}
                  <p className="mt-2 text-sm font-semibold text-ink-100">{photo.title}{photo.featured ? " (featured)" : ""}</p>
                  {photo.caption && <p className="whitespace-pre-wrap text-sm text-ink-300">{photo.caption}</p>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {!photo.featured && <Button size="sm" variant="ghost" icon={<Star size={12} />} onClick={() => void setFeatured(photo)}>Feature</Button>}
                    <Button size="sm" variant="secondary" icon={<Pencil size={13} />} onClick={() => { setOpenMonth(null); openEdit(photo); }}>Edit</Button>
                    <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => { setOpenMonth(null); setDeleteTarget(photo); }}>Delete</Button>
                  </div>
                </div>
              );
            })}
            <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={() => { openCreate(openMonth); setOpenMonth(null); }}>Add photo to this month</Button>
            <ReflectionEditor key={openMonth} kind="monthly" period={openMonth} accent="#e5242a" title="What happened this month" description="Saved with your monthly reflection." />
            <MonthActivity month={openMonth} />
          </div>
        )}
      </Modal>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit photo of the month" : "Add photo of the month"}
        subtitle="The original image is kept untouched. One photo per month is featured; others stay in the archive."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" form="photo-form" loading={saving}>{editing ? "Save changes" : "Save photo"}</Button>
          </>
        }
      >
        <form id="photo-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[220px_1fr]">
            <div>
              <span className="label">Photograph</span>
              <ImageUpload
                currentUrl={form.media_id ? mediaById.get(form.media_id)?.url : null}
                label="Upload photograph"
                onUploaded={(media) => {
                  // Keep the just-uploaded file in the local media index immediately.
                  // The gallery resolves each photo's media_id through this collection;
                  // waiting for a second GET can leave the preview/tile without a URL.
                  mediaList.setItems((prev) => [
                    media,
                    ...prev.filter((item) => item.id !== media.id),
                  ]);
                  setForm((prev) => ({ ...prev, media_id: media.id }));
                }}
              />
              {form.media_id && mediaById.get(form.media_id) && (
                <p className="mt-1.5 text-[11px] text-ink-500">{mediaById.get(form.media_id)!.original_name} · {(mediaById.get(form.media_id)!.size / 1024).toFixed(0)} KB</p>
              )}
            </div>
            <div className="space-y-4">
              <Field label="Title">
                <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Golden hour on the terrace" autoFocus maxLength={200} required />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Month">
                  <Select value={form.month.slice(5)} onChange={(e) => setFormMonth(`${form.month.slice(0, 4)}-${e.target.value}`)}>
                    {MONTH_NUMBERS.filter((m) => `${form.month.slice(0, 4)}-${m}` <= monthKey() || m === form.month.slice(5)).map((m) => (
                      <option key={m} value={m}>{formatMonth(`2000-${m}`, { month: "long" })}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Year">
                  <Select value={form.month.slice(0, 4)} onChange={(e) => setFormMonth(clampMonth(`${e.target.value}-${form.month.slice(5)}`))}>
                    {years.map((y) => <option key={y} value={y}>{y}</option>)}
                  </Select>
                </Field>
              </div>
              <div>
                <Field label="Date taken">
                  <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
                </Field>
              </div>
            </div>
          </div>
          <Field label="Caption">
            <Textarea value={form.caption} onChange={(e) => setForm({ ...form, caption: e.target.value })} placeholder="Why did you choose this photo? What does it remind you of?" rows={3} />
          </Field>
          <Toggle checked={form.featured} onChange={(value) => setForm({ ...form, featured: value })} label="Feature this as the main photo for this month" />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this photo entry?"
        message={<>“{deleteTarget?.title}” will be removed from the gallery. The uploaded image file stays in your media library and in backups.</>}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />

    </div>
  );
}
