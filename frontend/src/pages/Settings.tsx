import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  BadgeCheck,
  Coins,
  Database,
  Lock,
  Save,
  Settings as SettingsIcon,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { PalettePicker } from "../components/PalettePicker";
import { SectionPicker } from "../components/SectionPicker";
import { saveSections, useSections } from "../lib/sections";
import { api } from "../lib/api";
import { errorMessage, formatDate } from "../lib/format";
import { useWorkspace } from "../state/WorkspaceContext";
import {
  Badge,
  Button,
  Card,
  Field,
  ImageUpload,
  Input,
  Select,
  Textarea,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";
import type { MediaItem } from "../lib/types";

const CURRENCIES = [
  ["USD", "US Dollar"],
  ["EUR", "Euro"],
  ["GBP", "British Pound"],
  ["INR", "Indian Rupee"],
  ["BDT", "Bangladeshi Taka"],
  ["PKR", "Pakistani Rupee"],
  ["JPY", "Japanese Yen"],
  ["CNY", "Chinese Yuan"],
  ["AUD", "Australian Dollar"],
  ["CAD", "Canadian Dollar"],
  ["SGD", "Singapore Dollar"],
  ["AED", "UAE Dirham"],
  ["BRL", "Brazilian Real"],
  ["ZAR", "South African Rand"],
  ["NGN", "Nigerian Naira"],
  ["KES", "Kenyan Shilling"],
];

function timezoneList(): string[] {
  try {
    const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    const zones = intl.supportedValuesOf?.("timeZone");
    if (zones && zones.length) return zones;
  } catch {
    /* ignore */
  }
  return ["UTC", "Europe/London", "Europe/Paris", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "America/New_York", "America/Los_Angeles"];
}

export default function Settings() {
  const { chosen } = useSections();
  const { profile, workspace, currency, refreshProfile, saveSetting } = useWorkspace();
  const { toast } = useToast();

  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [country, setCountry] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [bio, setBio] = useState("");
  const [photoId, setPhotoId] = useState<number | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingCurrency, setSavingCurrency] = useState(false);
  const [currencyDraft, setCurrencyDraft] = useState(currency);

  const zones = useMemo(() => {
    const list = timezoneList();
    if (profile?.timezone && !list.includes(profile.timezone)) return [profile.timezone, ...list];
    return list;
  }, [profile?.timezone]);

  useEffect(() => {
    if (!profile) return;
    setName(profile.name);
    setDob(profile.date_of_birth || "");
    setCountry(profile.country);
    setTimezone(profile.timezone || "UTC");
    setBio(profile.bio);
    setPhotoId(profile.photo_media_id);
    setPhotoUrl(profile.photo_media_id ? `/api/media/${profile.photo_media_id}/file` : null);
  }, [profile]);

  useEffect(() => setCurrencyDraft(currency), [currency]);

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      toast("Name cannot be empty.", "error");
      return;
    }
    setSavingProfile(true);
    try {
      await api.updateProfile({
        name: name.trim(),
        date_of_birth: dob || null,
        country: country.trim(),
        timezone: timezone || "UTC",
        bio: bio.trim(),
        photo_media_id: photoId,
      });
      await refreshProfile();
      toast("Profile saved.");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSavingProfile(false);
    }
  };

  const saveCurrency = async () => {
    setSavingCurrency(true);
    try {
      await saveSetting("currency", currencyDraft);
      toast(`Currency set to ${currencyDraft}. All money summaries update immediately.`);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSavingCurrency(false);
    }
  };

  const applyPhoto = async (media: MediaItem) => {
    setPhotoId(media.id);
    setPhotoUrl(media.url);
    try {
      await api.updateProfile({ photo_media_id: media.id });
      await refreshProfile();
      toast("Profile photograph updated.");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Your profile, preferences and workspace details. Everything here is stored locally and included in backups."
        accent="#98a2b6"
        icon={<SettingsIcon size={20} />}
      />

      <div className="grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
        <div className="space-y-5">
          <PalettePicker />

          <Card>
            <h2 className="mb-4 text-sm font-semibold text-ink-200">Sections in the top bar</h2>
            <SectionPicker chosen={chosen} onChange={saveSections} />
          </Card>

          <Card>
            <div className="mb-5 flex items-center gap-2">
              <UserRound size={16} className="text-accent-bright" />
              <h2 className="text-sm font-semibold text-ink-200">Your profile</h2>
              {profile && <span className="ml-auto text-[11px] text-ink-500">Workspace created {formatDate(profile.created_at)}</span>}
            </div>
            <form onSubmit={saveProfile} className="space-y-4">
              <div className="flex flex-col gap-5 sm:flex-row">
                <div className="w-full sm:w-44">
                  <span className="label">Profile photograph</span>
                  <ImageUpload currentUrl={photoUrl} label="Upload photo" onUploaded={(media) => void applyPhoto(media)} />
                </div>
                <div className="flex-1 space-y-4">
                  <Field label="Name">
                    <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
                  </Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Date of birth">
                      <Input type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
                    </Field>
                    <Field label="Country">
                      <Input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="e.g. India" maxLength={100} />
                    </Field>
                  </div>
                </div>
              </div>
              <Field label="Timezone" hint="Used for local dates and for placing imported Google Calendar events on your clock.">
                <select className="input appearance-none" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                  {zones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
                </select>
              </Field>
              <Field label="Personal biography">
                <Textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} placeholder="A short line about who you are…" />
              </Field>
              <div className="flex justify-end">
                <Button type="submit" loading={savingProfile} icon={<Save size={15} />}>Save profile</Button>
              </div>
            </form>
          </Card>

          <Card>
            <div className="mb-4 flex items-center gap-2">
              <Coins size={16} className="text-lime" />
              <h2 className="text-sm font-semibold text-ink-200">Preferences</h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
              <Field label="Display currency" hint="Only changes how amounts are formatted. Your stored numbers never change.">
                <Select value={currencyDraft} onChange={(e) => setCurrencyDraft(e.target.value)}>
                  {CURRENCIES.map(([code, label]) => <option key={code} value={code}>{code} — {label}</option>)}
                </Select>
              </Field>
              <Button loading={savingCurrency} disabled={currencyDraft === currency} onClick={() => void saveCurrency()}>Save currency</Button>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-ink-500">
              Focus Studio settings, calendar preferences and other app preferences are stored as workspace settings and travel with your backups.
            </p>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <div className="mb-4 flex items-center gap-2">
              <Database size={16} className="text-teal" />
              <h2 className="text-sm font-semibold text-ink-200">Workspace</h2>
            </div>
            {workspace && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="teal"><BadgeCheck size={11} /> Lifetime Planner v{workspace.app_version}</Badge>
                  <Badge>Database schema v{workspace.schema_version}</Badge>
                  <Badge>Backup format v{workspace.backup_version}</Badge>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  {Object.entries(workspace.counts)
                    .filter(([, count]) => count > 0)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 12)
                    .map(([table, count]) => (
                      <div key={table} className="flex items-center justify-between rounded-lg border border-white/[0.05] bg-white/[0.02] px-2.5 py-2 text-[11px]">
                        <span className="capitalize text-ink-400">{table.replace(/_/g, " ")}</span>
                        <span className="font-semibold text-ink-100">{count}</span>
                      </div>
                    ))}
                </div>
                <Link to="/app/backup" className="btn-secondary mt-4 w-full text-xs">
                  <ShieldCheck size={14} className="text-teal" /> Open Backup & Recovery
                </Link>
              </>
            )}
          </Card>

          <Card>
            <div className="mb-3 flex items-center gap-2">
              <Lock size={16} className="text-amber" />
              <h2 className="text-sm font-semibold text-ink-200">How your data is stored</h2>
            </div>
            <ul className="space-y-3 text-xs leading-relaxed text-ink-400">
              <li><span className="font-semibold text-ink-200">One source of truth.</span> All planner records live in a SQLite database on the computer running the LocalBackend. The browser never keeps a second copy of your records.</li>
              <li><span className="font-semibold text-ink-200">Images.</span> Uploaded photographs are stored as files next to the database and are included in every backup archive.</li>
              <li><span className="font-semibold text-ink-200">Browser drafts.</span> Only small convenience drafts (a running focus timer) sit in IndexedDB so a refresh does not interrupt you.</li>
              <li><span className="font-semibold text-ink-200">No login by design.</span> This is a private local installation. Anyone with access to this computer and browser can open it. Do not expose the backend to the public internet.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
