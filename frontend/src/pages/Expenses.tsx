import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  PiggyBank,
  Pencil,
  Plus,
  Target,
  Trash2,
  Wallet,
} from "lucide-react";
import type { Budget, SavingsGoal, Transaction } from "../lib/types";
import { useCollection } from "../lib/hooks";
import { addMonths, cn, errorMessage, formatDate, formatMoney, formatMonth, formatShortMonth, monthKey, todayISO } from "../lib/format";
import { useWorkspace } from "../state/WorkspaceContext";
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
  ProgressBar,
  Select,
  StatCard,
  Textarea,
  useToast,
} from "../components/ui";
import { PageHeader } from "../components/AppLayout";
import { Donut, SeriesBar } from "../components/charts";

const CATEGORY_COLORS = ["#7c6cff", "#2dd4bf", "#ffb86b", "#fb7185", "#38bdf8", "#a3e635", "#fb923c", "#c084fc", "#f472b6", "#34d399"];

const EXPENSE_CATEGORIES = ["Food", "Transport", "Rent", "Utilities", "Education", "Health", "Shopping", "Entertainment", "Subscriptions", "Travel", "Gifts", "Other"];
const INCOME_CATEGORIES = ["Salary", "Freelance", "Scholarship", "Gift", "Investment", "Other"];

interface TransactionForm {
  kind: Transaction["kind"];
  amount: string;
  category: string;
  date: string;
  description: string;
  method: string;
}

interface SavingsForm {
  name: string;
  target_amount: string;
  saved_amount: string;
  deadline: string;
  notes: string;
}

const emptyTx = (): TransactionForm => ({ kind: "expense", amount: "", category: "Food", date: todayISO(), description: "", method: "" });
const emptySavings = (): SavingsForm => ({ name: "", target_amount: "", saved_amount: "0", deadline: "", notes: "" });

export default function Expenses() {
  const transactions = useCollection<Transaction>("transactions");
  const budgets = useCollection<Budget>("budgets");
  const savings = useCollection<SavingsGoal>("savings-goals");
  const { currency } = useWorkspace();
  const { toast } = useToast();

  const [month, setMonth] = useState(monthKey());
  const [txModal, setTxModal] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txForm, setTxForm] = useState<TransactionForm>(emptyTx());
  const [budgetModal, setBudgetModal] = useState(false);
  const [budgetForm, setBudgetForm] = useState({ category: "Food", limit_amount: "" });
  const [savingsModal, setSavingsModal] = useState(false);
  const [editingSavings, setEditingSavings] = useState<SavingsGoal | null>(null);
  const [savingsForm, setSavingsForm] = useState<SavingsForm>(emptySavings());
  const [fundsTarget, setFundsTarget] = useState<SavingsGoal | null>(null);
  const [fundsAmount, setFundsAmount] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ type: "tx" | "budget" | "savings"; id: number; label: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [kindFilter, setKindFilter] = useState("all");

  const monthTx = useMemo(() => transactions.items.filter((t) => t.date.startsWith(month)), [transactions.items, month]);
  const income = monthTx.filter((t) => t.kind === "income").reduce((sum, t) => sum + t.amount, 0);
  const expense = monthTx.filter((t) => t.kind === "expense").reduce((sum, t) => sum + t.amount, 0);
  const net = income - expense;

  const categoryTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of monthTx) if (t.kind === "expense") map.set(t.category, (map.get(t.category) ?? 0) + t.amount);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [monthTx]);

  const trend = useMemo(() => {
    const months: string[] = [];
    let cursor = month;
    for (let i = 0; i < 6; i += 1) {
      months.unshift(cursor);
      cursor = addMonths(cursor, -1);
    }
    return months.map((m) => {
      const rows = transactions.items.filter((t) => t.date.startsWith(m));
      return {
        label: formatShortMonth(m),
        month: m,
        income: Math.round(rows.filter((t) => t.kind === "income").reduce((sum, t) => sum + t.amount, 0) * 100) / 100,
        expense: Math.round(rows.filter((t) => t.kind === "expense").reduce((sum, t) => sum + t.amount, 0) * 100) / 100,
      };
    });
  }, [transactions.items, month]);

  const monthBudgets = useMemo(
    () => budgets.items.filter((b) => b.month === month).map((b) => ({ ...b, spent: categoryTotals.find(([c]) => c === b.category)?.[1] ?? 0 })),
    [budgets.items, month, categoryTotals],
  );

  const filteredTx = useMemo(() => {
    const list = kindFilter === "all" ? monthTx : monthTx.filter((t) => t.kind === kindFilter);
    return [...list].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  }, [monthTx, kindFilter]);

  // ---- transaction actions
  const openTx = (tx?: Transaction) => {
    if (tx) {
      setEditingTx(tx);
      setTxForm({ kind: tx.kind, amount: String(tx.amount), category: tx.category, date: tx.date, description: tx.description, method: tx.method });
    } else {
      setEditingTx(null);
      setTxForm({ ...emptyTx(), date: `${month}-${String(Math.min(Number(todayISO().slice(8, 10)), 28)).padStart(2, "0")}` });
    }
    setTxModal(true);
  };

  const submitTx = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Number(txForm.amount);
    if (!amount || amount <= 0) {
      toast("Enter an amount greater than zero.", "error");
      return;
    }
    setSaving(true);
    try {
      const payload = { ...txForm, amount, description: txForm.description.trim(), method: txForm.method.trim() };
      if (editingTx) {
        await transactions.update(editingTx.id, payload);
        toast("Transaction updated.");
      } else {
        await transactions.create(payload);
        toast("Transaction added.");
        if (!txForm.date.startsWith(month)) setMonth(txForm.date.slice(0, 7));
      }
      setTxModal(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  // ---- budgets
  const submitBudget = async (event: React.FormEvent) => {
    event.preventDefault();
    const limit = Number(budgetForm.limit_amount);
    if (!limit || limit <= 0) {
      toast("Enter a monthly limit greater than zero.", "error");
      return;
    }
    setSaving(true);
    try {
      const existing = budgets.items.find((b) => b.month === month && b.category.toLowerCase() === budgetForm.category.toLowerCase().trim());
      if (existing) {
        await budgets.update(existing.id, { limit_amount: limit });
        toast(`Budget for ${existing.category} updated.`);
      } else {
        await budgets.create({ category: budgetForm.category.trim(), month, limit_amount: limit });
        toast(`Budget for ${budgetForm.category.trim()} added.`);
      }
      setBudgetModal(false);
      setBudgetForm({ category: "Food", limit_amount: "" });
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  // ---- savings
  const openSavings = (goal?: SavingsGoal) => {
    if (goal) {
      setEditingSavings(goal);
      setSavingsForm({ name: goal.name, target_amount: String(goal.target_amount), saved_amount: String(goal.saved_amount), deadline: goal.deadline || "", notes: goal.notes });
    } else {
      setEditingSavings(null);
      setSavingsForm(emptySavings());
    }
    setSavingsModal(true);
  };

  const submitSavings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!savingsForm.name.trim()) return;
    const target = Number(savingsForm.target_amount);
    const saved = Number(savingsForm.saved_amount) || 0;
    if (!target || target <= 0) {
      toast("Enter a target amount greater than zero.", "error");
      return;
    }
    setSaving(true);
    try {
      const payload = { name: savingsForm.name.trim(), target_amount: target, saved_amount: saved, deadline: savingsForm.deadline || null, notes: savingsForm.notes };
      if (editingSavings) {
        await savings.update(editingSavings.id, payload);
        toast("Savings goal updated.");
      } else {
        await savings.create(payload);
        toast("Savings goal created.");
      }
      setSavingsModal(false);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const addFunds = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!fundsTarget) return;
    const amount = Number(fundsAmount);
    if (!amount || amount <= 0) return;
    setSaving(true);
    try {
      const next = Math.max(0, fundsTarget.saved_amount + amount);
      await savings.update(fundsTarget.id, { saved_amount: next });
      toast(amount > 0 ? `Added ${formatMoney(amount, currency)} to ${fundsTarget.name}.` : "Savings updated.");
      setFundsTarget(null);
      setFundsAmount("");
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
      if (deleteTarget.type === "tx") await transactions.remove(deleteTarget.id);
      else if (deleteTarget.type === "budget") await budgets.remove(deleteTarget.id);
      else await savings.remove(deleteTarget.id);
      toast("Deleted.");
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  const savingsTotal = savings.items.reduce((sum, s) => sum + s.saved_amount, 0);
  const savingsTarget = savings.items.reduce((sum, s) => sum + s.target_amount, 0);

  if (transactions.loading && transactions.items.length === 0 && !transactions.error) return <PageLoader label="Loading your finances…" />;
  if (transactions.error) return <ErrorState message={transactions.error} onRetry={() => void transactions.reload()} />;

  return (
    <div>
      <PageHeader
        title="Expenses"
        subtitle="Income, spending, monthly budgets and savings goals — private, precise and always in your own currency."
        accent="#a3e635"
        icon={<Wallet size={20} />}
        actions={
          <>
            <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-ink-900/70 p-1">
              <button className="rounded-lg p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month"><ChevronLeft size={16} /></button>
              <span className="min-w-[124px] text-center text-sm font-semibold text-ink-50">{formatMonth(month)}</span>
              <button className="rounded-lg p-1.5 text-ink-300 hover:bg-white/[0.06]" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month"><ChevronRight size={16} /></button>
            </div>
            <Button size="sm" icon={<Plus size={15} />} onClick={() => openTx()}>Add transaction</Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Income" value={formatMoney(income, currency)} hint={`${monthTx.filter((t) => t.kind === "income").length} income entries`} icon={<ArrowDownLeft size={16} />} accent="#2dd4bf" />
        <StatCard label="Expenses" value={formatMoney(expense, currency)} hint={`${monthTx.filter((t) => t.kind === "expense").length} expense entries`} icon={<ArrowUpRight size={16} />} accent="#fb7185" />
        <StatCard label="Net balance" value={formatMoney(net, currency)} hint={income > 0 ? `Savings rate ${((net / income) * 100).toFixed(1)}%` : "Add income to see your savings rate"} icon={<Wallet size={16} />} accent={net >= 0 ? "#a3e635" : "#fb7185"} />
        <StatCard label="Savings goals" value={formatMoney(savingsTotal, currency)} hint={savingsTarget > 0 ? `of ${formatMoney(savingsTarget, currency)} target (${Math.round((savingsTotal / savingsTarget) * 100)}%)` : "No savings goals yet"} icon={<PiggyBank size={16} />} accent="#ffb86b" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold text-ink-200">Income vs expenses · 6 months</h2>
          {trend.every((m) => m.income === 0 && m.expense === 0) ? (
            <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-14 text-center text-xs text-ink-500">Add your first income or expense to see the trend.</p>
          ) : (
            <SeriesBar
              data={trend}
              xKey="label"
              series={[
                { key: "income", name: "Income", color: "#2dd4bf" },
                { key: "expense", name: "Expenses", color: "#fb7185" },
              ]}
              height={250}
            />
          )}
        </Card>
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-ink-200">Spending by category · {formatMonth(month, { month: "short" })}</h2>
          {categoryTotals.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-14 text-center text-xs text-ink-500">No expenses recorded for this month.</p>
          ) : (
            <>
              <Donut data={categoryTotals.slice(0, 7).map(([name, value]) => ({ name, value: Math.round(value * 100) / 100 }))} height={230} innerRadius={54} outerRadius={80} />
              <div className="mt-2 space-y-1.5">
                {categoryTotals.slice(0, 5).map(([category, value], i) => (
                  <div key={category} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-ink-300"><span className="h-2 w-2 rounded-full" style={{ background: CATEGORY_COLORS[i % CATEGORY_COLORS.length] }} />{category}</span>
                    <span className="text-ink-200">{formatMoney(value, currency)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.45fr_1fr]">
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink-200">Transactions · {filteredTx.length}</h2>
              <p className="mt-0.5 text-[11px] text-ink-500">Every entry is kept in history. Change the month above to browse.</p>
            </div>
            <div className="flex items-center gap-2">
              <Select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} className="w-auto py-2 text-xs">
                <option value="all">All</option>
                <option value="income">Income</option>
                <option value="expense">Expenses</option>
              </Select>
              <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={() => openTx()}>Add</Button>
            </div>
          </div>
          {filteredTx.length === 0 ? (
            <EmptyState icon={<Wallet size={20} />} title="No transactions for this month" text="Add income or expenses to build your history and charts." action={<Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => openTx()}>Add transaction</Button>} />
          ) : (
            <div className="space-y-1.5">
              {filteredTx.map((tx) => (
                <div key={tx.id} className="group flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2.5">
                  <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", tx.kind === "income" ? "bg-teal/10 text-teal" : "bg-rose/10 text-rose")}>
                    {tx.kind === "income" ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink-100">{tx.description || tx.category}</p>
                    <p className="text-[11px] text-ink-500">{tx.category}{tx.method ? ` · ${tx.method}` : ""} · {formatDate(tx.date, { year: undefined })}</p>
                  </div>
                  <span className={cn("shrink-0 text-sm font-semibold", tx.kind === "income" ? "text-teal" : "text-ink-100")}>
                    {tx.kind === "income" ? "+" : "−"}{formatMoney(tx.amount, currency)}
                  </span>
                  <div className="flex shrink-0 gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                    <button onClick={() => openTx(tx)} className="rounded-lg p-1.5 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit transaction"><Pencil size={13} /></button>
                    <button onClick={() => setDeleteTarget({ type: "tx", id: tx.id, label: tx.description || tx.category })} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete transaction"><Trash2 size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-5">
          <Card>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Budgets · {formatMonth(month, { month: "short", year: "numeric" })}</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">Limits are per category and month.</p>
              </div>
              <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={() => { setBudgetForm({ category: categoryTotals[0]?.[0] || "Food", limit_amount: "" }); setBudgetModal(true); }}>Set budget</Button>
            </div>
            {monthBudgets.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-7 text-center text-xs text-ink-500">No budgets for this month yet. Set one per category to keep spending in check.</p>
            ) : (
              <div className="space-y-3.5">
                {monthBudgets.map((b) => {
                  const pct = b.limit_amount > 0 ? (b.spent / b.limit_amount) * 100 : 0;
                  return (
                    <div key={b.id} className="group">
                      <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-1.5 font-medium text-ink-200">{b.category} {pct > 100 && <Badge tone="rose">over</Badge>}</span>
                        <span className="flex items-center gap-2 text-ink-400">
                          {formatMoney(b.spent, currency)} / {formatMoney(b.limit_amount, currency)}
                          <button onClick={() => setDeleteTarget({ type: "budget", id: b.id, label: `${b.category} budget` })} className="rounded p-0.5 text-ink-500 opacity-0 transition hover:text-rose group-hover:opacity-100" aria-label="Delete budget"><Trash2 size={12} /></button>
                        </span>
                      </div>
                      <ProgressBar value={pct} color={pct > 100 ? "#fb7185" : pct > 80 ? "#ffb86b" : "#a3e635"} height="h-2" />
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-200">Savings goals</h2>
                <p className="mt-0.5 text-[11px] text-ink-500">What you are putting money aside for.</p>
              </div>
              <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={() => openSavings()}>New goal</Button>
            </div>
            {savings.items.length === 0 ? (
              <EmptyState icon={<Target size={20} />} title="No savings goals yet" text="Create a goal, add funds as you save and watch the progress grow." action={<Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => openSavings()}>Create a savings goal</Button>} />
            ) : (
              <div className="space-y-3">
                {savings.items.map((goal) => {
                  const pct = goal.target_amount > 0 ? Math.min(100, (goal.saved_amount / goal.target_amount) * 100) : 0;
                  return (
                    <div key={goal.id} className="group rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-ink-100">{goal.name}</p>
                          <p className="mt-0.5 text-[11px] text-ink-500">
                            {formatMoney(goal.saved_amount, currency)} of {formatMoney(goal.target_amount, currency)}
                            {goal.deadline ? ` · by ${formatDate(goal.deadline)}` : ""}
                          </p>
                        </div>
                        <div className="flex shrink-0 gap-0.5 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
                          <button onClick={() => openSavings(goal)} className="rounded-lg p-1 text-ink-400 hover:bg-white/[0.06] hover:text-ink-100" aria-label="Edit savings goal"><Pencil size={13} /></button>
                          <button onClick={() => setDeleteTarget({ type: "savings", id: goal.id, label: goal.name })} className="rounded-lg p-1 text-ink-400 hover:bg-rose/10 hover:text-rose" aria-label="Delete savings goal"><Trash2 size={13} /></button>
                        </div>
                      </div>
                      <ProgressBar value={pct} color={pct >= 100 ? "#2dd4bf" : "#ffb86b"} className="mt-2.5" height="h-2" />
                      <div className="mt-2.5 flex items-center justify-between">
                        <span className="text-[11px] text-ink-400">{pct.toFixed(0)}% {pct >= 100 ? "· goal reached 🎉" : "funded"}</span>
                        <Button size="sm" variant="ghost" icon={<Plus size={12} />} onClick={() => { setFundsTarget(goal); setFundsAmount(""); }}>Add funds</Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Transaction modal */}
      <Modal
        open={txModal}
        onClose={() => setTxModal(false)}
        title={editingTx ? "Edit transaction" : "Add transaction"}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setTxModal(false)}>Cancel</Button>
            <Button type="submit" form="tx-form" loading={saving}>{editingTx ? "Save changes" : "Add transaction"}</Button>
          </>
        }
      >
        <form id="tx-form" onSubmit={submitTx} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {(["expense", "income"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setTxForm({ ...txForm, kind, category: kind === "income" ? "Salary" : "Food" })}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold capitalize transition",
                  txForm.kind === kind
                    ? kind === "income" ? "border-teal/50 bg-teal/10 text-teal" : "border-rose/50 bg-rose/10 text-rose"
                    : "border-white/[0.08] bg-white/[0.02] text-ink-400 hover:text-ink-100",
                )}
              >
                {kind === "income" ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />} {kind}
              </button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount">
              <Input type="number" min="0.01" step="0.01" value={txForm.amount} onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })} placeholder="0.00" autoFocus required />
            </Field>
            <Field label="Date">
              <Input type="date" value={txForm.date} onChange={(e) => setTxForm({ ...txForm, date: e.target.value })} required />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category">
              <Input value={txForm.category} onChange={(e) => setTxForm({ ...txForm, category: e.target.value })} list="tx-categories" maxLength={80} required />
              <datalist id="tx-categories">
                {(txForm.kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => <option key={c} value={c} />)}
              </datalist>
            </Field>
            <Field label="Method">
              <Input value={txForm.method} onChange={(e) => setTxForm({ ...txForm, method: e.target.value })} placeholder="Card, cash, bank transfer…" maxLength={60} />
            </Field>
          </div>
          <Field label="Description">
            <Input value={txForm.description} onChange={(e) => setTxForm({ ...txForm, description: e.target.value })} placeholder="e.g. Weekly groceries" maxLength={255} />
          </Field>
        </form>
      </Modal>

      {/* Budget modal */}
      <Modal
        open={budgetModal}
        onClose={() => setBudgetModal(false)}
        title={`Set budget · ${formatMonth(month)}`}
        subtitle="If a budget already exists for this category and month, its limit will be updated."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setBudgetModal(false)}>Cancel</Button>
            <Button type="submit" form="budget-form" loading={saving}>Save budget</Button>
          </>
        }
      >
        <form id="budget-form" onSubmit={submitBudget} className="space-y-4">
          <Field label="Category">
            <Input value={budgetForm.category} onChange={(e) => setBudgetForm({ ...budgetForm, category: e.target.value })} list="budget-categories" maxLength={80} required autoFocus />
            <datalist id="budget-categories">
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c} />)}
            </datalist>
          </Field>
          <Field label={`Monthly limit (${currency})`}>
            <Input type="number" min="0.01" step="0.01" value={budgetForm.limit_amount} onChange={(e) => setBudgetForm({ ...budgetForm, limit_amount: e.target.value })} placeholder="300" required />
          </Field>
        </form>
      </Modal>

      {/* Savings modal */}
      <Modal
        open={savingsModal}
        onClose={() => setSavingsModal(false)}
        title={editingSavings ? "Edit savings goal" : "New savings goal"}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSavingsModal(false)}>Cancel</Button>
            <Button type="submit" form="savings-form" loading={saving}>{editingSavings ? "Save changes" : "Create goal"}</Button>
          </>
        }
      >
        <form id="savings-form" onSubmit={submitSavings} className="space-y-4">
          <Field label="Goal name">
            <Input value={savingsForm.name} onChange={(e) => setSavingsForm({ ...savingsForm, name: e.target.value })} placeholder="e.g. New laptop" autoFocus maxLength={160} required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Target (${currency})`}>
              <Input type="number" min="0.01" step="0.01" value={savingsForm.target_amount} onChange={(e) => setSavingsForm({ ...savingsForm, target_amount: e.target.value })} placeholder="1200" required />
            </Field>
            <Field label={`Saved so far (${currency})`}>
              <Input type="number" min="0" step="0.01" value={savingsForm.saved_amount} onChange={(e) => setSavingsForm({ ...savingsForm, saved_amount: e.target.value })} />
            </Field>
          </div>
          <Field label="Target date">
            <Input type="date" value={savingsForm.deadline} onChange={(e) => setSavingsForm({ ...savingsForm, deadline: e.target.value })} />
          </Field>
          <Field label="Notes">
            <Textarea value={savingsForm.notes} onChange={(e) => setSavingsForm({ ...savingsForm, notes: e.target.value })} rows={2} placeholder="Optional" />
          </Field>
        </form>
      </Modal>

      {/* Add funds modal */}
      <Modal
        open={Boolean(fundsTarget)}
        onClose={() => setFundsTarget(null)}
        title={`Add funds · ${fundsTarget?.name || ""}`}
        subtitle={fundsTarget ? `${formatMoney(fundsTarget.saved_amount, currency)} saved of ${formatMoney(fundsTarget.target_amount, currency)}` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setFundsTarget(null)}>Cancel</Button>
            <Button type="submit" form="funds-form" loading={saving}>Add to savings</Button>
          </>
        }
      >
        <form id="funds-form" onSubmit={addFunds} className="space-y-4">
          <Field label={`Amount to add (${currency})`} hint="Use a negative number to correct a mistake.">
            <Input type="number" step="0.01" value={fundsAmount} onChange={(e) => setFundsAmount(e.target.value)} placeholder="50" autoFocus required />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this record?"
        message={<><span className="font-semibold text-ink-100">{deleteTarget?.label}</span> will be permanently removed.</>}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
