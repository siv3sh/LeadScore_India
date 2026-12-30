import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { Morning } from '@/components/Shop';
import { ShopSheet } from '@/components/ShopSheet';
import { Avatar, Notice, Spinner } from '@/components/ui';
import { admin, findShops, inGroup, QUIET_DAYS, type AdminShop, type ShopGroup } from '@/lib/adminApi';
import { errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatINR, relativeDay } from '@/lib/display';
import { formatTrialEnd } from '@/lib/trial';
import { Password } from '@/pages/SettingsPage';
import { getPlan } from '@/types';

/** Loads once, and again whenever asked. */
function useLoaded<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(
    () => load().then((next) => { setData(next); setError(null); }, (err) => setError(errorText(err))),
    [load]
  );
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, reload };
}

const GROUPS: { id: ShopGroup; label: string; empty: string }[] = [
  { id: 'all', label: 'All', empty: 'No shops yet.' },
  { id: 'ending', label: 'Ending this week', empty: 'No trial or plan ends in the next 7 days.' },
  { id: 'ended', label: 'Ended', empty: 'No trial or plan has ended.' },
  { id: 'quiet', label: 'Gone quiet', empty: `Everyone has opened LeadScore in the last ${QUIET_DAYS} days.` },
  { id: 'paying', label: 'Paying', empty: 'Nobody has paid yet.' },
  { id: 'paused', label: 'Paused', empty: 'No account is paused.' },
];

function PlanLine({ shop }: { shop: AdminShop }) {
  if (shop.paused) return <span className="font-semibold text-red-700">Paused</span>;
  const colour = inGroup(shop, 'ended') ? 'font-semibold text-red-700' : inGroup(shop, 'ending') ? 'font-semibold text-amber-800' : 'text-slate-700';
  return (
    <span className={colour}>
      {getPlan(shop.plan).name}{shop.endsAt && `, ${inGroup(shop, 'ended') ? 'ended' : 'ends'} ${relativeDay(shop.endsAt)}`}
    </span>
  );
}

export function AdminShopsPage() {
  const { data: shops, error, reload } = useLoaded(admin.shops);
  const [group, setGroup] = useState<ShopGroup>('all');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const all = shops ?? [];
  const paying = all.filter((shop) => inGroup(shop, 'paying')).length;
  const shown = findShops(all, group, search);
  const open = all.find((shop) => shop.userId === openId);

  return (
    <>
      {/* LeadScore's own shop: its customers outside, and those who pay in colour. */}
      <Morning name="LeadScore" done={paying} goal={all.length} className="h-60 sm:h-72" shopClass="inset-x-3 h-[140px] sm:h-[190px] lg:right-8">
        <div className="mx-auto max-w-4xl px-4 pt-6 sm:px-6 sm:pt-10">
          <h1 className="page-title">{shops ? `${all.length} ${all.length === 1 ? 'shop' : 'shops'}, ${paying} paying` : 'Shops'}</h1>
        </div>
      </Morning>
      <div className="relative -mt-5 mx-auto max-w-4xl px-4 sm:px-6">
        <div className="card p-4 sm:p-5">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email" aria-label="Search shops" className="input-field !pl-11" />
          </div>
          <div role="group" aria-label="Show" className="mt-3 flex flex-wrap gap-2">
            {GROUPS.map(({ id, label }) => {
              const count = all.filter((shop) => inGroup(shop, id)).length;
              // Pausing is rare, so it takes no room until it happens.
              if (id === 'paused' && count === 0 && group !== id) return null;
              return (
                <button
                  key={id} onClick={() => setGroup(id)} aria-pressed={group === id}
                  className={`min-h-11 rounded-full px-4 text-base font-semibold ${group === id ? 'bg-ink text-white' : 'bg-soft hover:bg-soft-dark'}`}
                >
                  {label} {shops && <span className="font-normal">{count}</span>}
                </button>
              );
            })}
          </div>
        </div>

        {message && <div className="mt-4"><Notice tone="success">{message}</Notice></div>}
        {error && (
          <div className="mt-4 space-y-3">
            <Notice tone="error">{error}</Notice>
            <button onClick={() => void reload()} className="btn-secondary">Try again</button>
          </div>
        )}
        {!shops && !error && <Spinner />}
        {shops && shown.length === 0 && (
          <p className="px-2 py-10 text-center text-slate-700">{search.trim() ? 'No shop matches that search here.' : GROUPS.find(({ id }) => id === group)!.empty}</p>
        )}
        {shown.length > 0 && (
          <ul className="card mt-4 divide-y divide-line overflow-hidden">
            {shown.map((shop) => (
              <li key={shop.userId}>
                <button
                  onClick={() => { setMessage(null); setOpenId(shop.userId); }}
                  className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left hover:bg-page focus-visible:-outline-offset-2 sm:px-5"
                >
                  <Avatar name={shop.businessName || shop.email} />
                  <span className="min-w-0 flex-1 sm:grid sm:grid-cols-[1fr_15rem] sm:items-center sm:gap-4">
                    <span className="block min-w-0">
                      <span className="block truncate text-lg font-semibold">{shop.businessName || 'No name yet'}</span>
                      <span className="block truncate text-base text-slate-700">{shop.email}</span>
                    </span>
                    <span className="block text-base">
                      <PlanLine shop={shop} />
                      <span className="block text-slate-700">{shop.lastOpenedOn ? `Opened ${relativeDay(`${shop.lastOpenedOn}T00:00`)}` : `Joined ${relativeDay(shop.joinedAt)}`}</span>
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {open && (
        <ShopSheet
          shop={open} onClose={() => setOpenId(null)}
          onChanged={(text) => { setOpenId(null); setMessage(text); void reload(); }}
        />
      )}
    </>
  );
}

export function AdminPaymentsPage() {
  const { data, error } = useLoaded(admin.payments);
  return (
    <>
      <h1 className="page-title">Payments</h1>
      {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
      {!data && !error && <Spinner />}
      {data && (
        <>
          <p className="mt-1 text-lg">{formatINR(data.thisMonth)} received this month</p>
          {data.payments.length === 0 ? <p className="card mt-5 p-5 text-slate-700">When a shop pays, it shows here.</p> : (
            <ul className="card mt-5 divide-y divide-line">
              {data.payments.map((payment) => (
                <li key={payment.id} className="flex items-start justify-between gap-4 px-5 py-4">
                  <div className="min-w-0">
                    <p className="font-semibold break-words">{payment.shop}</p>
                    {payment.email && <p className="text-base text-slate-700 break-all">{payment.email}</p>}
                    <p className="text-base text-slate-700 break-all">Payment ID <span className="code">{payment.id}</span></p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xl font-bold">{formatINR(payment.amount)}</p>
                    <p className="text-base text-slate-700">{payment.plan}</p>
                    <p className="text-base text-slate-700">{formatTrialEnd(new Date(payment.paidAt))}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-base text-slate-700">
            The latest 100. To refund one, find its payment ID in your <a className="link" href="https://dashboard.razorpay.com/app/payments" target="_blank" rel="noreferrer">Razorpay dashboard</a>.
          </p>
        </>
      )}
    </>
  );
}

export function AdminHistoryPage() {
  const { data, error } = useLoaded(admin.actions);
  return (
    <>
      <h1 className="page-title">History</h1>
      <p className="mt-1 text-slate-700">What admins have changed. Nobody can edit this.</p>
      {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
      {!data && !error && <Spinner />}
      {data?.length === 0 && <p className="card mt-5 p-5 text-slate-700">Nothing has been changed yet.</p>}
      {data && data.length > 0 && (
        <ul className="card mt-5 divide-y divide-line">
          {data.map((entry) => (
            <li key={entry.id} className="px-5 py-4">
              <p className="font-semibold break-words">{entry.businessName}</p>
              <p>{entry.what}</p>
              {entry.note && <p className="text-slate-700 break-words">“{entry.note}”</p>}
              <p className="text-base text-slate-700 break-words">{entry.adminEmail}, {formatTrialEnd(new Date(entry.createdAt))}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function AdminAccountPage() {
  const { account, signOut } = useAuth();
  const [error, setError] = useState<string | null>(null);
  if (!account) return null;
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h1 className="page-title">Account</h1>
        <button onClick={() => signOut().catch((err) => setError(errorText(err)))} className="btn-secondary">Sign out</button>
      </div>
      <p className="mt-1 text-slate-700 break-words">{account.email}, admin</p>
      {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
      <section className="card mt-5 p-5">
        <h2 className="mb-4 text-xl font-bold">Change password</h2>
        {account.hasPassword ? <Password /> : <p>You sign in with Google. To use a password as well, sign out and choose “Forgot your password?”.</p>}
      </section>
    </>
  );
}
