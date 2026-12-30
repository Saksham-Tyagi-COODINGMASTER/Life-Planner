import { useState } from "react";
import { api, serverMode } from "../lib/api";
import { downloadData, eraseData, restoreData } from "../lib/local";

/** With a server, backups go into its database; without one, into this browser. */
async function restore(file: File) {
  if (!serverMode()) return restoreData(file);
  if (file.name.toLowerCase().endsWith(".zip")) return void (await api.backupImport(file, "merge", false));
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error("That file couldn’t be read as a planner backup.");
  }
  await api.importBrowserData(data);
}

export function RestoreInput({ replace }: { replace?: boolean }) {
  const [error, setError] = useState("");
  return (
    <label className="block text-sm text-ink-300">
      Restore from a backup file (.json or .zip)
      <input type="file" accept=".json,.zip" className="mt-2 block text-xs" onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file || (replace && !window.confirm("Replace everything here with this file?"))) return;
        try { await restore(file); window.location.assign("/app"); } catch (err) { setError((err as Error).message); }
      }} />
      {error && <span role="alert" className="mt-2 block text-rose">{error}</span>}
    </label>
  );
}

export default function DataCard() {
  const signOut = async () => {
    if (!window.confirm("Sign out? This erases your data from this browser. Download it first if you want to keep it.")) return;
    await eraseData();
    localStorage.removeItem("lp-sections");
    window.location.assign("/");
  };
  return (
    <div className="card mx-auto max-w-xl space-y-5 p-6">
      <h1 className="text-xl font-bold text-ink-50">Your data</h1>
      <p className="text-sm text-ink-400">It is saved only in this browser. Clearing site data deletes it, so download a copy now and then.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn-primary" onClick={downloadData}>Download my data</button>
        <button type="button" className="btn-danger" onClick={signOut}>Sign out</button>
      </div>
      <RestoreInput replace />
    </div>
  );
}
