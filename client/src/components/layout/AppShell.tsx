import { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import Header from '@/components/layout/header';
import Footer from '@/components/layout/footer';
import PlatformNavigation, { MyCommunityShortcuts } from '@/components/layout/platform-navigation';
import { useAuth } from '@/hooks/use-auth';
import { useTranslation } from '@/hooks/use-translation';
import { useNotificationStream } from '@/hooks/use-notification-stream';
import { ConsentInterstitial } from '@/components/user/consent-interstitial';

export interface BreadcrumbItem { label: string; href?: string; }

interface AppShellProps {
  title?: string;
  breadcrumb?: BreadcrumbItem[];
  actions?: ReactNode;
  /** Optional contextual content. It is disclosed on demand, separate from navigation. */
  leftRail?: ReactNode;
  rightRail?: ReactNode;
  /** Public legal/contact channels stay usable without participation consent. */
  requireConsent?: boolean;
  /**
   * The v4 workspace (the deliberation page): the page's title and code go
   * in the top bar, and the content takes the full width, without the left
   * navigation, so its own columns can.
   */
  workspace?: { title: ReactNode; code?: string; /** Its own tools, in place of the general search. */ tools?: ReactNode };
  children: ReactNode;
}

function RailRegion({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="platform-context-disclosure group rounded-xl border border-line bg-surface">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-ink marker:content-none">
        <span>{label}</span><ChevronDown className="h-4 w-4 shrink-0 text-ink-faint transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="border-t border-line px-4 pb-1 pt-4">{children}</div>
    </details>
  );
}

export default function AppShell({ title, breadcrumb, actions, leftRail, rightRail, requireConsent = true, workspace, children }: AppShellProps) {
  const { user } = useAuth();
  const { t } = useTranslation();
  useNotificationStream(!!user);
  const hasRails = Boolean(leftRail || rightRail);

  return (
    <div className={`platform-shell flex min-h-screen flex-col ${workspace ? 'platform-shell-workspace' : ''}`}>
      <a href="#main-content" className="platform-skip-link">{t('shell.skipContent')}</a>
      <Header compact crumbs={breadcrumb} title={workspace?.title} code={workspace?.code} tools={workspace?.tools} wide={!!workspace} />
      {workspace ? (
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 focus:outline-none">{children}</main>
      ) : (
      <div className={`platform-body ${hasRails ? 'platform-body-with-context' : ''}`}>
        <PlatformNavigation />
        <div className="platform-content-column min-w-0">
          <MyCommunityShortcuts />
          <main id="main-content" tabIndex={-1} className="platform-main min-w-0 focus:outline-none">
            {actions && (
              <div className="mb-6 flex flex-wrap items-center justify-end gap-2">{actions}</div>
            )}
            {title && <h1 className="mb-6 ag-title-section text-ink" data-testid="appshell-title">{title}</h1>}
            {children}
          </main>
        </div>
        {hasRails && (
          <div className="platform-context space-y-4">
            {leftRail && <aside data-testid="appshell-left-rail"><RailRegion label={t('shell.communityContext')}>{leftRail}</RailRegion></aside>}
            {rightRail && <aside data-testid="appshell-right-rail"><RailRegion label={t('shell.yourContext')}>{rightRail}</RailRegion></aside>}
          </div>
        )}
      </div>
      )}
      <Footer />
      {requireConsent && <ConsentInterstitial />}
    </div>
  );
}
