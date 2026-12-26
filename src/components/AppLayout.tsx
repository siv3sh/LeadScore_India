import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ChartNoAxesColumn, History, IndianRupee, ListChecks, Settings, Store, UserPlus, Users } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import { useAuth } from '@/lib/auth';
import { formatTrialEnd, getPaidPlanState, getTrialState } from '@/lib/trial';

const TABS = [
  { to: '/', label: 'Today', icon: ListChecks },
  { to: '/people', label: 'People', icon: Users },
  { to: '/add', label: 'Add', icon: UserPlus },
  { to: '/results', label: 'Results', icon: ChartNoAxesColumn },
  { to: '/settings', label: 'Settings', icon: Settings },
];

/** Admins run LeadScore, so they get its shops instead of a list of their own. */
const ADMIN_TABS = [
  { to: '/', label: 'Shops', icon: Store },
  { to: '/payments', label: 'Payments', icon: IndianRupee },
  { to: '/history', label: 'History', icon: History },
  { to: '/settings', label: 'Account', icon: Settings },
];

/** Shown only when there is something to do about the plan. */
function PlanReminder() {
  const { account } = useAuth();
  const trial = getTrialState(account);
  const paid = getPaidPlanState(account);
  let message: string | null = null;
  if (trial.expired) message = 'Your free trial has ended. Your list still works, but new people need a plan.';
  else if (trial.active && trial.daysLeft <= 5)
    message = `Your free trial ends in ${trial.daysLeft} day${trial.daysLeft === 1 ? '' : 's'}.`;
  else if (paid.renewSoon && paid.endsAt)
    message = paid.ended ? 'Your plan has ended. Renew it to add new people.' : `Your plan ends on ${formatTrialEnd(paid.endsAt)}.`;
  if (!message) return null;
  return (
    <p className="bg-amber-100 text-amber-950 px-4 py-2.5 text-center text-base">
      {message}{' '}
      <Link to="/settings#plan" className="font-semibold underline underline-offset-4">
        {account?.plan === 'free' ? 'See plans' : 'Renew'}
      </Link>
    </p>
  );
}

export default function AppLayout() {
  const { account } = useAuth();
  const { pathname } = useLocation();
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[13rem_1fr]">
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 bg-white shadow-[0_-4px_20px_rgb(20_33_61/.07)] pb-[env(safe-area-inset-bottom)] md:sticky md:top-0 md:h-dvh md:shadow-none md:border-r md:border-line md:p-4"
      >
        <div className="hidden md:block px-2 pt-1 pb-6">
          <BrandLogo size={32} />
        </div>
        <ul className={`grid md:grid-cols-1 md:gap-1 ${account?.isAdmin ? 'grid-cols-4' : 'grid-cols-5'}`}>
          {(account?.isAdmin ? ADMIN_TABS : TABS).map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink
                to={to}
                end
                className={({ isActive }) =>
                  `flex flex-col items-center gap-0.5 py-2 text-sm font-semibold md:flex-row md:gap-3 md:rounded-xl md:px-3 md:py-2.5 md:text-[17px] ${
                    isActive ? 'text-blue-700 md:bg-blue-50' : 'text-slate-600 hover:text-ink'
                  }`
                }
              >
                <Icon className="w-6 h-6 md:w-5 md:h-5" aria-hidden="true" />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0 pb-24 md:pb-10">
        {!account?.isAdmin && <PlanReminder />}
        {/* Today paints its own picture up to the edges. */}
        <main className={pathname === '/' ? '' : 'max-w-3xl mx-auto px-4 sm:px-6 pt-6 md:pt-10'}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
