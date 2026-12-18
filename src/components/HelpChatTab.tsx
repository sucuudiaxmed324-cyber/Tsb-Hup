import React from 'react';
import type { User } from 'firebase/auth';
import { Headphones } from 'lucide-react';
import { SupportChatView } from './SupportChatView';

interface HelpChatTabProps {
  user: User;
}

export const HelpChatTab: React.FC<HelpChatTabProps> = ({ user }) => {
  const displayName = user.displayName || user.email?.split('@')[0] || 'TSP User';
  const email = user.email || 'user@tsp.local';

  return (
    <section className="tsp-card p-5 space-y-4">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#063CA4]/10 text-[#063CA4] dark:bg-[#12C9F3]/15 dark:text-[#12C9F3]">
          <Headphones className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">Caawimaad &amp; Cabasho</h1>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--tsp-text-muted)]">
            Halkaan toos ugala hadal Maamulka. Waad soo qori kartaa cabashadaada ama su&apos;aashaada, ama waxaad ku duubi kartaa cod (Microphone).
          </p>
        </div>
      </div>

      <SupportChatView
        threadUid={user.uid}
        threadUserName={displayName}
        threadUserEmail={email}
        currentUserUid={user.uid}
        currentUserName={displayName}
        senderRole="user"
        emptyTitle="La xidhiidh Maamulka TSP"
        emptyBody="Soo dir fariin qoraal ah ama ku duub cod si Maamulku si degdeg ah kaaga caawiyo."
      />
    </section>
  );
};
