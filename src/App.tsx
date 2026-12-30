import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/contexts/AuthContext';
import AppLayout from '@/components/AppLayout';
import DocumentSeo from '@/components/DocumentSeo';
import { Spinner } from '@/components/ui';
import { askEarly } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import LandingPage from '@/pages/LandingPage';
import TodayPage from '@/pages/TodayPage';

const AuthPage = lazy(() => import('@/pages/AuthPage'));
const ResetPasswordPage = lazy(() => import('@/pages/ResetPasswordPage'));
const loadPeople = () => import('@/pages/PeoplePage');
const loadResults = () => import('@/pages/ResultsPage');
const PeoplePage = lazy(loadPeople);
const ImportPage = lazy(() => import('@/pages/ImportPage'));
const ResultsPage = lazy(loadResults);
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));
const StopEmailsPage = lazy(() => import('@/pages/StopEmailsPage'));
const ConfirmEmailPage = lazy(() => import('@/pages/ConfirmEmailPage'));
const NameBusinessPage = lazy(() => import('@/pages/NameBusinessPage'));
const EnquiryPage = lazy(() => import('@/pages/EnquiryPage'));
const admin = (name: 'AdminShopsPage' | 'AdminPaymentsPage' | 'AdminHistoryPage' | 'AdminAccountPage') =>
  lazy(() => import('@/pages/Admin').then((pages) => ({ default: pages[name] })));
const legal = (name: 'TermsPage' | 'PrivacyPage' | 'RefundsPage' | 'ContactPage') =>
  lazy(() => import('@/pages/Legal').then((pages) => ({ default: pages[name] })));
const guide = (
  name: 'WhatsAppLeadListGuidePage' | 'RankLeadsGoogleSheetGuidePage' | 'CallListFromExcelGuidePage'
) => lazy(() => import('@/pages/Guides').then((pages) => ({ default: pages[name] })));

const TermsPage = legal('TermsPage');
const PrivacyPage = legal('PrivacyPage');
const RefundsPage = legal('RefundsPage');
const ContactPage = legal('ContactPage');
const WhatsAppGuide = guide('WhatsAppLeadListGuidePage');
const SheetGuide = guide('RankLeadsGoogleSheetGuidePage');
const ExcelGuide = guide('CallListFromExcelGuidePage');

const AdminShops = admin('AdminShopsPage');
const AdminPayments = admin('AdminPaymentsPage');
const AdminHistory = admin('AdminHistoryPage');
const AdminAccount = admin('AdminAccountPage');

/** What the opening page will ask for first, fetched while the account is still being checked. */
function startOpeningPage() {
  const { pathname, search } = window.location;
  if (pathname === '/') askEarly('/today?extra=0');
  if (pathname === '/people') {
    if (!search) askEarly('/people?filter=all&page=0&q=');
    void loadPeople().catch(() => undefined);
  }
  if (pathname === '/results') {
    askEarly('/results');
    void loadResults().catch(() => undefined);
  }
}

function Screens() {
  const { account, loading, failed, refresh } = useAuth();

  useEffect(() => {
    // Loading from the start means someone was signed in here before.
    if (loading) startOpeningPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the app opens
  }, []);

  if (loading) return <Spinner full />;
  if (failed && !account) {
    return (
      <div className="min-h-screen grid place-content-center justify-items-center gap-4 p-6 text-center">
        <p>LeadScore could not load. Check your internet connection.</p>
        <button onClick={() => void refresh()} className="btn-primary">
          Try again
        </button>
      </div>
    );
  }

  return (
    <Suspense fallback={<Spinner full />}>
      <DocumentSeo />
      <Routes>
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/refunds" element={<RefundsPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/guides/whatsapp-lead-list-india" element={<WhatsAppGuide />} />
        <Route path="/guides/rank-leads-google-sheet" element={<SheetGuide />} />
        <Route path="/guides/call-list-from-excel-india" element={<ExcelGuide />} />
        <Route path="/e/:code" element={<EnquiryPage />} />
        <Route path="/reset" element={<ResetPasswordPage />} />
        <Route path="/confirm-email" element={<ConfirmEmailPage />} />
        <Route path="/stop-emails" element={<StopEmailsPage />} />
        {account && !account.businessName && <Route path="*" element={<NameBusinessPage />} />}

        {account?.isAdmin && account.businessName ? (
          <Route element={<AppLayout />}>
            <Route path="/" element={<AdminShops />} />
            <Route path="/payments" element={<AdminPayments />} />
            <Route path="/history" element={<AdminHistory />} />
            <Route path="/settings" element={<AdminAccount />} />
          </Route>
        ) : account?.businessName ? (
          <Route element={<AppLayout />}>
            <Route path="/" element={<TodayPage />} />
            <Route path="/people" element={<PeoplePage />} />
            <Route path="/add" element={<ImportPage />} />
            <Route path="/results" element={<ResultsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        ) : !account && (
          <>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<AuthPage key="login" mode="login" />} />
            <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />
          </>
        )}
        {!(account && !account.businessName) && <Route path="*" element={<Navigate to="/" replace />} />}
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Screens />
      </BrowserRouter>
    </AuthProvider>
  );
}
