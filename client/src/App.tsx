import { Suspense, useEffect } from "react";
import { Switch, Route, Redirect, Router, useParams } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import NotFound from "@/pages/not-found";
import Header from "@/components/layout/header";
import AppShell from "@/components/layout/AppShell";
import Footer from "@/components/layout/footer";
import { LocaleSync } from "@/components/auth/LocaleSync";
import { ThemeSync } from "@/components/auth/ThemeSync";
import LegalUpdateNotice from "@/components/legal-update-notice";
import { AuthProvider, useAuth } from "./hooks/use-auth";
import { useMobileAuthDeepLink } from "./hooks/use-mobile-auth";
import { FeedbackWidget } from "@/components/FeedbackWidget";
import { I18nProvider } from "./hooks/use-translation";
import { ProtectedRoute } from "./lib/protected-route";
import BottomNav from "@/components/layout/bottom-nav";
import { page } from "./lib/lazy-page";

// Each page is loaded when it is opened: a phone that follows a link to a
// vote does not wait for the administrators' tables.
const HomePage = page(() => import("@/pages/home-page"));
const LandingPage = page(() => import("@/pages/landing-page"));
const AuthPage = page(() => import("@/pages/auth-page"));
const ProfilePage = page(() => import("@/pages/profile-page"));
const HowItWorksPage = page(() => import("@/pages/how-it-works"));
const FAQPage = page(() => import("@/pages/faq"));
const TermsPage = page(() => import("@/pages/terms"));
const PrivacyPage = page(() => import("@/pages/privacy"));
const AnalyticsDashboard = page(() => import("@/pages/analytics-dashboard"));
const AdminAccountsPage = page(() => import("@/pages/admin-accounts"));
const AdminContentNoticesPage = page(() => import("@/pages/admin-content-notices"));
const ReportContentPage = page(() => import("@/pages/report-content"));
const CommunityDashboardPage = page(() => import("@/pages/community-dashboard"));
const CommunitiesPage = page(() => import("@/pages/communities"));
const MediaLibraryPage = page(() => import("@/pages/media-library"));
const BookmarksPage = page(() => import("@/pages/bookmarks"));
const AppearancePage = page(() => import("@/pages/appearance"));
const SupportPage = page(() => import("@/pages/support"));
const NewsletterConfirmPage = page(() => import("@/pages/newsletter-confirm"));
const ConferenceRoomPage = page(() => import("@/pages/conference-room"));
const ResetPasswordPage = page(() => import("@/pages/reset-password"));
const ForgotPasswordPage = page(() => import("@/pages/forgot-password"));
const VerifyEmailPage = page(() => import("@/pages/verify-email"));
const UnsubscribePage = page(() => import("@/pages/unsubscribe"));
const VerifyBallotPage = page(() => import("@/pages/verify-ballot"));
const InviteAcceptPage = page(() => import("@/pages/invite-accept"));
const CommunitySettingsPage = page(() => import("@/pages/community-settings"));
const NotificationsPage = page(() => import("@/pages/notifications"));
const NotificationSettingsPage = page(() => import("@/pages/notification-settings"));
const ProposalDetailPage = page(() => import("@/pages/proposal-detail"));
const ProposalsPage = page(() => import("@/pages/proposals-page"));
const FeedPage = page(() => import("@/pages/feed-page"));
const SortitionScoringPage = page(() => import("@/pages/sortition-scoring"));
const SortitionSynthesisPage = page(() => import("@/pages/sortition-synthesis"));
const SortitionDashboardPage = page(() => import("@/pages/sortition-dashboard"));
const SortitionBodyDetailPage = page(() => import("@/pages/sortition-body-detail"));
const SortitionCeremonyPage = page(() => import("@/pages/sortition-ceremony"));
const AmendmentAuthorReview = page(() => import("@/pages/amendment-author-review"));
const AmendmentCommunitySignal = page(() => import("@/pages/amendment-community-signal"));
const DeliberationWalkthrough = page(() => import("@/pages/deliberation-walkthrough"));
const DemocracyPointsPage = page(() => import("@/pages/democracy-points"));
const SurveysPage = page(() => import("@/pages/surveys-page"));
const SurveyCreatePage = page(() => import("@/pages/survey-create"));
const SurveyDetailPage = page(() => import("@/pages/survey-detail"));
const SurveyTakePage = page(() => import("@/pages/survey-take"));
const PanelOnboardingPage = page(() => import("@/pages/panel-onboarding"));
const SurveyTrendsPage = page(() => import("@/pages/survey-trends"));
const PlatformSettingsPage = page(() => import("@/pages/platform-settings").then((m) => ({ default: m.PlatformSettingsPage })));
const CommunityForm = page(() => import("@/components/community/community-form").then((m) => ({ default: m.CommunityForm })));
const ProposalForm = page(() => import("@/components/proposal/proposal-form").then((m) => ({ default: m.ProposalForm })));

function EditProposalFormPage() {
  const params = useParams();
  const editId = params.id && /^\d+$/.test(params.id) ? parseInt(params.id, 10) : undefined;
  return <ProposalFormPage editId={editId} />;
}

function ProposalFormPage({ editId }: { editId?: number }) {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('community');
  const communityId = raw && /^\d+$/.test(raw) ? parseInt(raw, 10) : undefined;
  // A community forum topic being turned into a proposal arrives prefilled.
  const fromPostRaw = params.get('fromPost');
  const fromPostId = fromPostRaw && /^\d+$/.test(fromPostRaw) ? parseInt(fromPostRaw, 10) : undefined;
  // The articles of a statute that did not pass, to be co-drafted again.
  const fromArticlesRaw = params.get('fromArticles');
  const fromArticlesOf = fromArticlesRaw && /^\d+$/.test(fromArticlesRaw) ? parseInt(fromArticlesRaw, 10) : undefined;
  return (
    <AppShell>
      <div className="mx-auto max-w-3xl">
        <ProposalForm communityId={communityId} editProposalId={editId} fromPostId={fromPostId} fromArticlesOf={fromArticlesOf} />
      </div>
    </AppShell>
  );
}

function CommunityFormPage() {
  return (
    <AppShell>
      <div className="mx-auto max-w-3xl"><CommunityForm /></div>
    </AppShell>
  );
}

// Complete any anonymous ballots whose privacy delay elapsed while the app
// was closed — opening Mazi anywhere finishes the vote.
function usePendingBallotSweep() {
  useEffect(() => {
    const sweep = () => {
      import('@/lib/anonymous-vote')
        .then(m => m.castMaturedPendingBallots())
        .catch(() => { /* best-effort */ });
    };
    // At startup, then every 30 seconds while the app is open, and whenever
    // the tab comes back into view: a ballot that matures while the voter is
    // on any page should land without them returning to the proposal.
    sweep();
    const id = setInterval(sweep, 30_000);
    const onVisible = () => { if (document.visibilityState === 'visible') sweep(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
}

function AppRouter() {
  const { user } = useAuth();
  useMobileAuthDeepLink();
  usePendingBallotSweep();

  return (
    <Router>
      <Suspense fallback={<div className="min-h-dvh bg-paper" aria-busy="true" />}>
      <Switch>
        <Route path="/" component={LandingPage} />
        <Route path="/auth" component={AuthPage} />
        <Route path="/reset-password" component={ResetPasswordPage} />
        <Route path="/forgot-password" component={ForgotPasswordPage} />
        {/* Reached from a link in an email, so they must work signed out. */}
        <Route path="/unsubscribe" component={UnsubscribePage} />
        <Route path="/verify-email" component={VerifyEmailPage} />
        <ProtectedRoute path="/home" component={HomePage} />
        <Route path="/my-polls">
          <Redirect to="/home" />
        </Route>
        <Route path="/submit">
          <Redirect to="/proposals/new" />
        </Route>
        <Route path="/polls/create">
          <Redirect to="/proposals/new" />
        </Route>
        <Route path="/polls/:id">
          <Redirect to="/home" />
        </Route>
        <Route path="/polls/:id/edit">
          <Redirect to="/home" />
        </Route>
        <Route path="/polls/:id/extend">
          <Redirect to="/home" />
        </Route>
        {/* Polling module — registered BEFORE the legacy redirects below. */}
        <Route path="/surveys" component={SurveysPage} />
        <ProtectedRoute path="/surveys/new" component={SurveyCreatePage} />
        <ProtectedRoute path="/surveys/trends" component={SurveyTrendsPage} />
        <ProtectedRoute path="/panel" component={PanelOnboardingPage} />
        <Route path="/surveys/:id/take" component={SurveyTakePage} />
        <Route path="/surveys/create">
          <Redirect to="/proposals/new" />
        </Route>
        <ProtectedRoute path="/surveys/:id/edit" component={SurveyCreatePage} />
        <Route path="/surveys/:id" component={SurveyDetailPage} />
        <ProtectedRoute path="/analytics" component={AnalyticsDashboard} />
        <ProtectedRoute path="/admin/accounts" component={AdminAccountsPage} />
        <ProtectedRoute path="/admin/content-notices" component={AdminContentNoticesPage} />
        <ProtectedRoute path="/profile" component={ProfilePage} />
        <Route path="/groups">
          <Redirect to="/communities" />
        </Route>
        {/* Public shelves: a signed-out visitor may browse the media and the
            support page; only the saved list needs an account. */}
        <Route path="/podcasts">{() => <MediaLibraryPage kind="podcast" />}</Route>
        <Route path="/videos">{() => <MediaLibraryPage kind="video" />}</Route>
        <Route path="/support" component={SupportPage} />
        <Route path="/newsletter/confirm" component={NewsletterConfirmPage} />
        <ProtectedRoute path="/bookmarks" component={BookmarksPage} />
        <ProtectedRoute path="/communities" component={CommunitiesPage} />
        <ProtectedRoute path="/communities/new" component={CommunityFormPage} />
        <ProtectedRoute path="/communities/:id/settings" component={CommunitySettingsPage} />
        <ProtectedRoute path="/communities/:id" component={CommunityDashboardPage} />
        <Route path="/proposals" component={ProposalsPage} />
        <ProtectedRoute path="/proposals/new" component={ProposalFormPage} />
        <ProtectedRoute path="/proposals/:id/edit" component={EditProposalFormPage} />
        <ProtectedRoute path="/proposals/:id" component={ProposalDetailPage} />
        <ProtectedRoute path="/feed" component={FeedPage} />
        <ProtectedRoute path="/conference/:roomId" component={ConferenceRoomPage} />
        <ProtectedRoute path="/sortition" component={SortitionDashboardPage} />
        <ProtectedRoute path="/sortition/body/:bodyId" component={SortitionBodyDetailPage} />
        <ProtectedRoute path="/sortition/:bodyId/ceremony" component={SortitionCeremonyPage} />
        <ProtectedRoute path="/sortition/:id" component={SortitionScoringPage} />
        <ProtectedRoute path="/proposals/:id/sortition" component={SortitionSynthesisPage} />
        <ProtectedRoute path="/proposals/:id/amendments/review" component={AmendmentAuthorReview} />
        <ProtectedRoute path="/proposals/:id/amendments/signals" component={AmendmentCommunitySignal} />
        <ProtectedRoute path="/points" component={DemocracyPointsPage} />
        <ProtectedRoute path="/settings" component={PlatformSettingsPage} />
        <Route path="/appearance" component={AppearancePage} />
        <ProtectedRoute path="/notifications/settings" component={NotificationSettingsPage} />
        <ProtectedRoute path="/notifications" component={NotificationsPage} />
        <Route path="/walkthrough" component={DeliberationWalkthrough} />
        {/* Reachable only by the link printed on a ballot receipt
            (client/src/components/ceremony/BallotReceipt.tsx), which carries
            ?proposal=&hash= and verifies on load. Deliberately absent from
            every menu: it is a check you run against a certificate you were
            handed, not a page to browse to. The route stays because every
            receipt already issued points at it. */}
        <Route path="/verify" component={VerifyBallotPage} />
        {/* Public: an invitee must be able to read the invite before signing up. */}
        <Route path="/invite/:token" component={InviteAcceptPage} />
        <Route path="/how-it-works" component={HowItWorksPage} />
        <Route path="/faq" component={FAQPage} />
        <Route path="/terms" component={TermsPage} />
        <Route path="/report-content" component={ReportContentPage} />
        <Route path="/privacy" component={PrivacyPage} />
        <Route component={NotFound} />
      </Switch>
      </Suspense>
      {user && <BottomNav user={user} />}
    </Router>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <AuthProvider>
          <LocaleSync />
          <ThemeSync />
          <LegalUpdateNotice />
          <AppRouter />
          <FeedbackWidget />
          <Toaster />
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

export default App;
