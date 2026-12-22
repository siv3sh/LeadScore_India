import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/contexts/AuthContext';
import DocumentSeo from '@/components/DocumentSeo';
import { useAuth } from '@/lib/auth';
import AuthPage from '@/pages/AuthPage';
import {
  CallListFromExcelGuidePage,
  RankLeadsGoogleSheetGuidePage,
  WhatsAppLeadListGuidePage,
} from '@/pages/Guides';
import LandingPage from '@/pages/LandingPage';
import ResetPasswordPage from '@/pages/ResetPasswordPage';
import { ContactPage, PrivacyPage, RefundsPage, TermsPage } from '@/pages/Legal';
import { Loader2, TrendingUp } from 'lucide-react';

// Only signed-in users need these, so visitors do not download them.
const AdminPage = lazy(() => import('@/pages/AdminPage'));
const Dashboard = lazy(() => import('@/pages/Dashboard'));

function LoadingScreen() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <div className="text-center">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-blue-700 text-white mb-3">
          <TrendingUp className="w-6 h-6" />
        </div>
        <Loader2 className="w-5 h-5 animate-spin text-slate-400 mx-auto" />
      </div>
    </div>
  );
}

function AppContent() {
  const { user, profile, loading, passwordRecovery } = useAuth();

  if (loading) return <LoadingScreen />;

  // A reset link signs the user in, so this has to come before the dashboard.
  if (user && passwordRecovery) return <ResetPasswordPage />;

  return (
    <Suspense fallback={<LoadingScreen />}>
      <DocumentSeo />
      <Routes>
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/refunds" element={<RefundsPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/guides/whatsapp-lead-list-india" element={<WhatsAppLeadListGuidePage />} />
        <Route path="/guides/rank-leads-google-sheet" element={<RankLeadsGoogleSheetGuidePage />} />
        <Route path="/guides/call-list-from-excel-india" element={<CallListFromExcelGuidePage />} />

        {user ? (
          <>
            <Route
              path="/"
              element={profile?.is_admin ? <Navigate to="/admin" replace /> : <Dashboard />}
            />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/login" element={<Navigate to="/" replace />} />
            <Route path="/signup" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </>
        ) : (
          <>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<AuthPage />} />
            <Route path="/signup" element={<AuthPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </>
        )}
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </AuthProvider>
  );
}
