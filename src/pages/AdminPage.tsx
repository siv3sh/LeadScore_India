import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { Select } from '@/components/Select';
import { Morning } from '@/components/Shop';
import { Avatar, Notice } from '@/components/ui';
import BrandLogo from '@/components/BrandLogo';
import {
  buildAdminStats,
  fetchAdminActions,
  fetchAdminUsers,
  filterAdminUsers,
  type AdminUserRow,
} from '@/lib/adminApi';
import PlanOverrideModal from '@/components/PlanOverrideModal';
import { formatTrialEnd } from '@/lib/trial';
import { getPlan, PLANS, type AdminAction, type PlanType } from '@/types';

function formatDate(value: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  return isNaN(parsed.getTime()) ? '—' : formatTrialEnd(parsed);
}

export default function AdminPage() {
  const [rows, setRows] = useState<AdminUserRow[]>([]);
  const [actions, setActions] = useState<AdminAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState('all');
  const [editing, setEditing] = useState<AdminUserRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // The audit trail is secondary: a failure there must not hide the user
      // list, so it is settled separately from the accounts themselves.
      const [users, trail] = await Promise.all([
        fetchAdminUsers(),
        fetchAdminActions().catch(() => [] as AdminAction[]),
      ]);
      setRows(users);
      setActions(trail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the admin data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = filterAdminUsers(rows, { search, plan: planFilter });
  const stats = buildAdminStats(rows);
  const customerCount = stats.totalAccounts;

  const summary = [
    { label: 'Accounts', value: stats.totalAccounts },
    { label: 'Plans given by hand', value: stats.manualGrants },
    { label: 'Expired trials', value: stats.expiredTrials },
    { label: 'Leads this month', value: stats.leadsThisMonth },
  ];

  return (
    <div className="min-h-dvh pb-10">
      <header>
        {/* LeadScore's own shop: every account is outside, and those on a paid plan are in colour. */}
        <Morning
          name="LeadScore" done={stats.paidAccounts} goal={stats.totalAccounts} className="h-[17.5rem] sm:h-72"
          shopClass="inset-x-3 h-[140px] sm:h-[190px] lg:right-[max(1.25rem,calc(50vw-36rem))]"
        >
          <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-5">
            <div className="flex items-center justify-between gap-3 [&_:focus-visible]:outline-white">
              <BrandLogo size={32} variant="onDark" />
              <div className="flex items-center gap-2 font-semibold">
                <button onClick={() => void load()} disabled={loading} aria-label="Refresh" className="grid h-11 w-11 place-items-center rounded-full bg-white/15 hover:bg-white/25">
                  <RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                </button>
                <Link to="/" className="inline-flex min-h-11 items-center rounded-full bg-white/15 px-4 hover:bg-white/25">Back to app</Link>
              </div>
            </div>
            <h1 className="page-title mt-4 max-w-[13ch] sm:max-w-[16ch]">
              {loading && rows.length === 0 ? 'Accounts' : `${stats.paidAccounts} of ${stats.totalAccounts} accounts on a paid plan`}
            </h1>
          </div>
        </Morning>
      </header>

      <div className="relative -mt-5 mx-auto max-w-6xl px-3 sm:px-5">
        {error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}

        <dl className="card mb-5 grid grid-cols-2 gap-x-4 gap-y-5 p-5 sm:p-6 lg:grid-cols-4">
          {summary.map(({ label, value }) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-slate-700">{label}</dt>
              <dd className="text-3xl font-bold tracking-tight">{value.toLocaleString('en-IN')}</dd>
            </div>
          ))}
          <div className="col-span-full flex flex-wrap gap-2 border-t border-line pt-4">
            {stats.byPlan.map((entry) => (
              <span key={entry.plan} className="rounded-full bg-page px-3 py-1 text-base">
                {entry.label} <span className="font-bold">{entry.count}</span>
              </span>
            ))}
          </div>
        </dl>

        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <div className="relative flex-1">
            <Search className="w-5 h-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by email"
              aria-label="Search accounts by email"
              className="input-field pl-11"
            />
          </div>
          <Select
            id="plan-filter" label="Filter by plan" value={planFilter} onChange={setPlanFilter} className="input-field sm:w-48"
            options={[{ value: 'all', label: 'All plans' }, ...PLANS.map((plan) => ({ value: plan.id, label: plan.name }))]}
          />
        </div>

        <div className="card overflow-hidden">
          {loading ? (
            <div className="p-10 text-center">
              <Loader2 className="w-5 h-5 animate-spin text-slate-400 mx-auto" />
            </div>
          ) : visible.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-slate-700">
                {customerCount === 0
                  ? 'No customer accounts yet.'
                  : 'No accounts match this search or plan.'}
              </p>
            </div>
          ) : (
            <>
            <ul className="lg:hidden divide-y divide-line">
              {visible.map((row) => (
                <li key={row.userId} className="p-4 flex items-start justify-between gap-3">
                  <Avatar name={row.businessName || row.email} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold break-words">{row.businessName || 'No name yet'}</p>
                    <p className="text-base text-slate-700 break-all">{row.email}</p>
                    <p className="text-base text-slate-700">
                      {getPlan(row.plan as PlanType).name}, {row.status}, ends {formatDate(row.plan === 'free' ? row.trialEndsAt : row.periodEndsAt)}
                    </p>
                    <p className="text-base text-slate-700">
                      {row.leadsThisMonth.toLocaleString('en-IN')} of {row.leadLimit.toLocaleString('en-IN')} leads this month
                    </p>
                  </div>
                  {row.isAdmin ? <span className="text-base text-slate-700">Admin</span> : (
                    <button onClick={() => setEditing(row)} className="btn-secondary shrink-0">Plan</button>
                  )}
                </li>
              ))}
            </ul>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-base">
                <thead className="bg-page text-slate-700">
                  <tr>
                    <th className="text-left font-semibold px-4 py-3">Email</th>
                    <th className="text-left font-semibold px-4 py-3">Business</th>
                    <th className="text-left font-semibold px-4 py-3">Plan</th>
                    <th className="text-left font-semibold px-4 py-3">Status</th>
                    <th className="text-left font-semibold px-4 py-3">How</th>
                    <th className="text-left font-semibold px-4 py-3">Expires</th>
                    <th className="text-left font-semibold px-4 py-3">Signed up</th>
                    <th className="text-right font-semibold px-4 py-3">Leads this month</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visible.map((row) => {
                    const overLimit = row.leadsThisMonth > row.leadLimit;
                    const expiry = row.plan === 'free' ? row.trialEndsAt : row.periodEndsAt;
                    return (
                      <tr key={row.userId} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold">{row.email || '—'}</span>
                            {row.isAdmin && (
                              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-semibold text-blue-700">
                                Admin
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{row.businessName}</td>
                        <td className="px-4 py-3 text-slate-700">{getPlan(row.plan as PlanType).name}</td>
                        <td className="px-4 py-3 text-slate-700">{row.status}</td>
                        <td className="px-4 py-3">
                          {row.planSource === 'manual' ? (
                            <span className="whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-900">
                              By hand
                            </span>
                          ) : (
                            <span className="text-slate-700">
                              {row.planSource === 'razorpay' ? 'Paid' : 'Signed up'}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-700">{formatDate(expiry)}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-700">{formatDate(row.signedUpAt)}</td>
                        <td
                          className={`px-4 py-3 text-right tabular-nums ${
                            overLimit ? 'text-amber-700 font-medium' : 'text-slate-700'
                          }`}
                        >
                          {row.leadsThisMonth.toLocaleString('en-IN')} /{' '}
                          {row.leadLimit.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {!row.isAdmin && (
                            <button onClick={() => setEditing(row)} className="btn-secondary">
                              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                              Plan
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>

        <div className="card mt-6">
          <div className="px-5 py-4 border-b border-line">
            <h2 className="text-xl font-bold">Recent admin actions</h2>
            <p className="text-slate-700 mt-0.5">
              Every manual plan change, with who made it and why. Cannot be edited or deleted.
            </p>
          </div>
          {actions.length === 0 ? (
            <p className="text-slate-700 px-5 py-6">No changes recorded yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {actions.map((entry) => (
                <li key={entry.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-700">
                    <span className="font-semibold text-ink">
                      {entry.adminEmail}
                    </span>
                    <span>changed</span>
                    <span className="font-semibold text-ink">
                      {entry.businessName}
                    </span>
                    <span className="text-slate-700">{formatDate(entry.createdAt)}</span>
                  </div>
                  <p className="text-slate-700">
                    {getPlan(entry.oldPlan as PlanType).name} to {getPlan(entry.newPlan as PlanType).name}:{' '}
                    {entry.note}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {editing && (
        <PlanOverrideModal
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
