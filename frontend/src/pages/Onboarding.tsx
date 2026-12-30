import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { api, serverMode } from "../lib/api";
import { readData } from "../lib/local";
import type { BrowserData } from "../lib/local";
import { errorMessage } from "../lib/format";
import { useWorkspace } from "../state/WorkspaceContext";
import { Input } from "../components/ui";
import { ThemeToggle } from "../components/effects";
import { RestoreInput } from "../components/DataCard";
import { SectionPicker } from "../components/SectionPicker";
import { saveSections } from "../lib/sections";

export default function Onboarding() {
  const navigate = useNavigate();
  const { workspace, refreshWorkspace } = useWorkspace();
  const [step, setStep] = useState(0);
  const [back, setBack] = useState(false);
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [sections, setSections] = useState(["Plan"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<BrowserData | null>(null);

  // Offer to copy a planner made before the server was connected.
  useEffect(() => {
    if (serverMode()) readData().then((d) => { if (d.profile?.name) setSaved(d); }).catch(() => {});
  }, [workspace]);

  if (workspace?.profile_exists && !busy) return <Navigate to="/app" replace />;

  const copySaved = async () => {
    if (!saved) return;
    setBusy(true);
    setError(null);
    try {
      await api.importBrowserData(saved);
      window.location.assign("/app");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const today = new Date().toLocaleDateString("en-CA");
  const titles = ["What should we call you?", "When were you born?", "What do you want to use?", `All set, ${name.trim()}.`];
  const hints = [
    "This name appears on your dashboard.",
    "Optional. You can add it later in Settings.",
    "Pick your sections. Overview and System are always included.",
    "Your planner stays on this computer. You can change these choices in Settings.",
  ];
  const last = step === titles.length - 1;
  const go = (next: number) => { setError(null); setBack(next < step); setStep(next); };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (step === 0 && !name.trim()) return setError("Please enter your name.");
    if (step === 1 && dob > today) return setError("That date is in the future.");
    if (step === 2 && sections.length === 0) return setError("Pick at least one section.");
    if (!last) return go(step + 1);
    setBusy(true);
    setError(null);
    try {
      let timezone = "UTC";
      try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { /* keep UTC */ }
      await api.createProfile({ name: name.trim(), date_of_birth: dob || null, country: "", timezone, bio: "", photo_media_id: null });
      saveSections(sections);
      await refreshWorkspace();
      navigate("/app", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden px-5 py-5 sm:px-10">
      <header className="flex items-center justify-between">
        <p className="font-bold text-ink-50">Lifetime Planner</p>
        <ThemeToggle />
      </header>
      <form onSubmit={submit} noValidate className="m-auto w-full max-w-xl py-10">
        <div className="mb-10 flex gap-2" role="progressbar" aria-label="Setup progress" aria-valuemin={1} aria-valuemax={titles.length} aria-valuenow={step + 1}>
          {titles.map((_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${i <= step ? "bg-accent" : "bg-ink-700"}`} />)}
        </div>
        <div key={step} className={back ? "lp-step is-back" : "lp-step"}>
          <h1 className="text-4xl font-bold tracking-tight text-ink-50 sm:text-5xl">{titles[step]}</h1>
          <p className="mb-8 mt-3 text-ink-400">{hints[step]}</p>
          {step === 0 && <Input autoFocus aria-label="Your name" placeholder="Your name" maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
          {step === 1 && <Input autoFocus type="date" aria-label="Date of birth" max={today} value={dob} onChange={(e) => setDob(e.target.value)} />}
          {step === 2 && <SectionPicker chosen={sections} onChange={setSections} />}
          {step === 2 && !serverMode() && <p className="mt-4 text-xs text-ink-500">Only Plan works in the browser-only version so far.</p>}
          {last && <p className="text-ink-200">Sections: {["Overview", ...sections, "System"].join(", ")}</p>}
        </div>
        {step === 0 && saved && (
          <button type="button" className="btn-secondary mt-8" disabled={busy} onClick={copySaved}>
            Copy the planner saved in this browser ({saved.profile?.name})
          </button>
        )}
        {step === 0 && <div className="mt-8"><RestoreInput /></div>}
        {error && <p role="alert" className="mt-4 text-sm text-rose">{error}</p>}
        <div className="mt-10 flex justify-between">
          <button type="button" className={`btn-ghost ${step === 0 ? "invisible" : ""}`} disabled={busy} onClick={() => go(step - 1)}>Back</button>
          <button type="submit" className="btn-primary px-8" disabled={busy}>{last ? (busy ? "Setting up…" : "Open my planner") : "Continue"}</button>
        </div>
      </form>
    </div>
  );
}
