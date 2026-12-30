import { useState } from "react";
import type { FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, LockKeyhole, Mail, ShieldCheck } from "lucide-react";
import { useAuth } from "../state/AuthContext";

export default function Login() {
  const { ready, required, configured, session, signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState<"signin" | "signup">(searchParams.get("mode") === "signup" ? "signup" : "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  if (!ready) return <div className="flex min-h-screen items-center justify-center text-sm text-ink-400">Checking your session…</div>;
  if (!required) return <Navigate to="/" replace />;
  if (session) return <Navigate to="/app" replace />;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      if (mode === "signin") {
        await signIn(email, password);
        navigate("/app", { replace: true });
      } else {
        const confirmation = await signUp(email, password);
        if (confirmation) {
          setNotice("Account created. Check your inbox for the confirmation link, then return here to sign in.");
          setMode("signin");
        } else {
          navigate("/app", { replace: true });
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#090a0d] px-5 py-12 text-white">
      <div className="pointer-events-none absolute -left-40 -top-40 h-[520px] w-[520px] rounded-full bg-violet-500/10 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-48 -right-32 h-[520px] w-[520px] rounded-full bg-amber-400/[0.08] blur-[130px]" />
      <div className="relative grid w-full max-w-5xl overflow-hidden rounded-[28px] border border-white/10 bg-[#111318] shadow-2xl md:grid-cols-[1.05fr_0.95fr]">
        <section className="hidden flex-col justify-between border-r border-white/[0.07] bg-[radial-gradient(ellipse_at_top_left,rgba(124,108,255,.18),transparent_55%),linear-gradient(145deg,#171923,#101116)] p-10 md:flex">
          <Link to="/" className="text-sm font-bold tracking-tight text-white">Lifetime Planner</Link>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.25em] text-violet-300">Your space. Your pace.</p>
            <h1 className="mt-4 max-w-sm text-4xl font-semibold leading-tight tracking-tight">Pick up where your life left off.</h1>
            <p className="mt-4 max-w-sm text-sm leading-7 text-white/55">Your plans, projects, progress and memories — synced to your account across devices.</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-white/45"><ShieldCheck size={15} /> Private account access</div>
        </section>
        <section className="p-7 sm:p-10">
          <Link to="/" className="text-sm font-bold tracking-tight text-white md:hidden">Lifetime Planner</Link>
          <div className="mt-8 md:mt-10">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-violet-400/20 bg-violet-400/10 text-violet-200"><LockKeyhole size={19} /></div>
            <h2 className="mt-6 text-2xl font-semibold tracking-tight">{mode === "signin" ? "Welcome back" : "Create your account"}</h2>
            <p className="mt-2 text-sm leading-6 text-white/50">{mode === "signin" ? "Sign in with your email and password to open your planner." : "Use an email address and password. No Google sign-in required."}</p>
          </div>
          {!configured ? (
            <div className="mt-7 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-4 text-sm leading-6 text-amber-100/80">
              Cloud authentication is enabled but not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the frontend deployment, then rebuild.
            </div>
          ) : (
            <form onSubmit={(event) => void submit(event)} className="mt-7 space-y-4">
              <label className="block text-xs font-medium text-white/70">Email address
                <span className="mt-2 flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3.5 focus-within:border-violet-300/50">
                  <Mail size={16} className="text-white/35" />
                  <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="h-12 w-full bg-transparent text-sm text-white outline-none placeholder:text-white/25" />
                </span>
              </label>
              <label className="block text-xs font-medium text-white/70">Password
                <span className="mt-2 flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3.5 focus-within:border-violet-300/50">
                  <LockKeyhole size={16} className="text-white/35" />
                  <input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" className="h-12 w-full bg-transparent text-sm text-white outline-none placeholder:text-white/25" />
                </span>
              </label>
              {error && <p role="alert" className="rounded-lg border border-rose-400/20 bg-rose-400/[0.07] px-3 py-2.5 text-xs leading-5 text-rose-200">{error}</p>}
              {notice && <p role="status" className="rounded-lg border border-emerald-400/20 bg-emerald-400/[0.07] px-3 py-2.5 text-xs leading-5 text-emerald-200">{notice}</p>}
              <button disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-white font-semibold text-[#101116] transition hover:bg-violet-100 disabled:cursor-wait disabled:opacity-60">
                {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"} {!busy && <ArrowRight size={16} />}
              </button>
            </form>
          )}
          <p className="mt-6 text-center text-xs text-white/45">
            {mode === "signin" ? "New to Lifetime Planner? " : "Already have an account? "}
            <button type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(""); setNotice(""); }} className="font-semibold text-violet-200 hover:text-white">
              {mode === "signin" ? "Create an account" : "Sign in"}
            </button>
          </p>
          <p className="mt-8 text-center text-[10px] leading-5 text-white/30">Email and password authentication · Sessions are refreshed automatically.</p>
        </section>
      </div>
    </main>
  );
}
