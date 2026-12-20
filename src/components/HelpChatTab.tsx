import React from 'react';
import type { User } from 'firebase/auth';
import { ArrowLeft } from 'lucide-react';
import { ServiceBrandBadge, SERVICE_THEMES } from './ServiceBrandBadge';
import { SupportChatView } from './SupportChatView';

interface HelpChatTabProps {
  user: User;
  onBack?: () => void;
}

export const HelpChatTab: React.FC<HelpChatTabProps> = ({ user, onBack }) => {
  const displayName = user.displayName || user.email?.split('@')[0] || 'TSP User';
  const email = user.email || 'user@tsp.local';

  const theme = SERVICE_THEMES.caawimo;

  return (
    <section className={`tsp-card p-5 space-y-4 ${theme.cardBorderClass}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <ServiceBrandBadge service="caawimo" size="md" />
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold tracking-tight">Caawimaad &amp; Cabasho</h1>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--tsp-text-muted)]">
              Halkaan toos ugala hadal Maamulka. Waxaad soo diri kartaa qoraal, sawir, video (ilaa 8 MB), ama cod (Microphone).
            </p>
          </div>
        </div>

        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3 text-xs font-bold text-[var(--tsp-text)] hover:bg-[var(--tsp-surface-subtle)] active:scale-95 transition whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Ku noqo</span>
          </button>
        )}
      </div>

      <SupportChatView
        threadUid={user.uid}
        threadUserName={displayName}
        threadUserEmail={email}
        currentUserUid={user.uid}
        currentUserName={displayName}
        senderRole="user"
        emptyTitle="La xidhiidh Maamulka TSP"
        emptyBody="Soo dir fariin qoraal ah, sawir, video, ama ku duub cod si Maamulku si degdeg ah kaaga caawiyo."
      />
    </section>
  );
};
