import { useEffect, useMemo, useState } from "react";
import { BookOpen, Save } from "lucide-react";
import type { Reflection } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { errorMessage, relativeTime } from "../lib/format";
import { Button, Card, Field, Textarea, useToast } from "./ui";

interface Draft {
  content: string;
  wins: string;
  challenges: string;
  lessons: string;
}

const emptyDraft: Draft = { content: "", wins: "", challenges: "", lessons: "" };

export default function ReflectionEditor({
  kind,
  period,
  accent,
  title,
  description,
}: {
  kind: "monthly" | "yearly";
  period: string;
  accent: string;
  title: string;
  description: string;
}) {
  const reflections = useCollection<Reflection>("reflections");
  const { toast } = useToast();
  const existing = useMemo(
    () => reflections.items.find((r) => r.kind === kind && r.period === period),
    [reflections.items, kind, period],
  );
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setDraft(
      existing
        ? { content: existing.content, wins: existing.wins, challenges: existing.challenges, lessons: existing.lessons }
        : emptyDraft,
    );
    setDirty(false);
    setSavedAt(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing?.id, kind, period]);

  const change = (patch: Partial<Draft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const payload = { kind, period, ...draft };
      if (existing) await reflections.update(existing.id, payload);
      else await reflections.create(payload);
      setDirty(false);
      setSavedAt(new Date().toISOString());
      toast("Reflection saved.");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-200">
            <BookOpen size={15} style={{ color: accent }} /> {title}
          </h2>
          <p className="mt-0.5 text-[11px] text-ink-500">{description}</p>
        </div>
        <div className="flex items-center gap-3">
          {!dirty && existing && (
            <span className="text-[11px] text-ink-500">
              {savedAt ? "Saved just now" : `Last saved ${relativeTime(existing.updated_at)}`}
            </span>
          )}
          {dirty && <span className="text-[11px] text-amber">Unsaved changes</span>}
          <Button size="sm" loading={saving} icon={<Save size={14} />} onClick={() => void save()} style={{ background: accent }}>
            Save reflection
          </Button>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Wins">
          <Textarea value={draft.wins} onChange={(e) => change({ wins: e.target.value })} placeholder="What went well? What are you proud of?" rows={3} />
        </Field>
        <Field label="Challenges">
          <Textarea value={draft.challenges} onChange={(e) => change({ challenges: e.target.value })} placeholder="What was hard? Where did you get stuck?" rows={3} />
        </Field>
        <Field label="Lessons">
          <Textarea value={draft.lessons} onChange={(e) => change({ lessons: e.target.value })} placeholder="What will you do differently next time?" rows={3} />
        </Field>
        <Field label="Overall reflection">
          <Textarea value={draft.content} onChange={(e) => change({ content: e.target.value })} placeholder="Anything else you want to remember about this period…" rows={3} />
        </Field>
      </div>
    </Card>
  );
}
