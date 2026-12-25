/** The author takes a published text back, for as long as nobody else has taken part in it. After that it belongs to the community, and there is nothing to offer. */
import { useState } from 'react';
import { useLocation } from 'wouter';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';
import { reasonWords } from '@shared/living';
import { othersTookPart } from './told';
import { useL, useWords } from './parts';

/** An administrator may remove any text of their own, as before. */
export function AuthorDelete({ admin }: { admin?: boolean }) {
  const { l } = useL();
  const { t, lang } = useWords();
  const { toast } = useToast();
  const [, go] = useLocation();
  // The server also counts comments and sources, which the page does not hold: once it says no, the button goes too.
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  if (refused || l.closedAt || l.me === null || (!admin && othersTookPart(l, l.me))) return null;
  const remove = async () => {
    if (busy || !window.confirm(t('living.confirm.delete'))) return;
    setBusy(true);
    try {
      await api.delete(`/api/proposals/${l.id}`);
      go('/home');
    } catch (e) {
      const engaged = e instanceof ApiError && e.status === 409;
      if (engaged) setRefused(true);
      toast({ variant: 'destructive', title: t('living.notDone'), description: engaged ? reasonWords('engaged', lang) : e instanceof ApiError ? e.message : t('living.offline') });
    } finally { setBusy(false); }
  };
  return <Button size="sm" variant="ghost" className="text-kata hover:bg-kata-wash" disabled={busy} data-testid="proposal-delete" onClick={remove}><Trash2 aria-hidden />{t('proposal.delete')}</Button>;
}
