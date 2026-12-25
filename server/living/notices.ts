/**
 * What members hear about a living-text deliberation, in words.
 *
 * Sent after the act has been committed. A notice that cannot be sent is
 * logged and nothing else: the act has happened either way.
 */
import type { Deliberation } from '@shared/schema';
import { communityRepo, deliberationRepo, proposalRepo } from '../storage';
import { createNotifications, type NotificationType } from '../utils/notifications';

export type LivingNotice =
  & { to: number[] | 'members'; itemId?: number; code?: string; on?: string; at?: Date; version?: string; inWindow?: boolean; final?: boolean; count?: number; outcome?: string }
  & { kind:
    | 'published' | 'windowStarted' | 'diverted' | 'merged' | 'needsRebase' | 'expired' | 'missed' | 'voteOpened' | 'changesCounted' | 'newRound' | 'closed' | 'drawn'
    | 'objection' | 'question' | 'answer' | 'reply' | 'solutionProposed' | 'confirmSupport' | 'withdrawn' | 'sourceChallenged' };

/** What those who follow an item hear about, next to the people it concerns. */
const FOLLOWED = new Set<LivingNotice['kind']>(['windowStarted', 'diverted', 'merged', 'missed', 'withdrawn', 'answer', 'needsRebase']);

const when = (d: Date | undefined) => (d ? new Intl.DateTimeFormat('el-GR', { timeZone: 'Europe/Athens', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d) : '');

export function noticeWords(n: LivingNotice, title: string): { type: NotificationType; title: string; message: string } {
  const c = n.code ?? '';
  const personal = (t: string, message: string) => ({ type: 'proposal_advanced' as const, title: t, message });
  switch (n.kind) {
    case 'published': return { type: 'new_proposal', title: 'Νέο σχέδιο για διαβούλευση', message: `«${title}»: διάβασε, πρότεινε βελτιώσεις ή φέρε ένσταση ως ${when(n.at)}.` };
    case 'windowStarted': return personal(`Η ${c} μπήκε στις 3 μέρες`, `Μπαίνει στο κείμενο ${when(n.at)}, εκτός αν γίνει ένσταση.`);
    case 'diverted': return personal(`Η ${c} συνεχίζει προς την ψηφοφορία`, 'Έγινε ένσταση μέσα στις 3 μέρες. Μπαίνει στο ψηφοδέλτιο αν φτάσει το όριο στηρίξεων.');
    case 'merged': return personal(`Η ${c} μπήκε στο κείμενο`, `Το κείμενο «${title}» είναι τώρα στην έκδοση ${n.version}.`);
    case 'needsRebase': return personal(`Η ${c} χρειάζεται προσαρμογή`, `Άλλαξαν οι ίδιες λέξεις στην ενότητα. Προσάρμοσέ τη ως ${when(n.at)}, αλλιώς αποσύρεται.`);
    case 'expired': return personal(`Η ${c} αποσύρθηκε`, 'Δεν προσαρμόστηκε στο νέο κείμενο εγκαίρως. Για 7 ημέρες μπορεί να την αναλάβει άλλο μέλος.');
    case 'missed': return personal(`Η ${c} δεν μπήκε στο ψηφοδέλτιο`, 'Δεν έφτασε τις στηρίξεις που χρειάζονται ως το κλείδωμα.');
    case 'voteOpened': return {
      type: 'vote_started', title: n.final ? 'Τελική ψηφοφορία' : 'Ψηφοφορία για τις αλλαγές',
      message: `«${title}»: ${n.final ? 'διάλεξε ποιο κείμενο θα ισχύσει' : 'βάλε σε σειρά τις επιλογές κάθε ενότητας'} ως ${when(n.at)}.`,
    };
    case 'changesCounted': return personal('Μετρήθηκαν οι αλλαγές', n.count ? `«${title}»: ${n.count === 1 ? 'μπήκε 1 αλλαγή' : `μπήκαν ${n.count} αλλαγές`}. Δες το νέο κείμενο.` : `«${title}»: το κείμενο μένει όπως είναι.`);
    case 'newRound': return personal('Νέος γύρος διαβούλευσης', `«${title}»: τα μέλη ζήτησαν έναν ακόμα γύρο.`);
    case 'closed': return personal('Η διαβούλευση ολοκληρώθηκε', n.outcome === 'reject' ? `«${title}»: δεν εγκρίθηκε κείμενο.` : `«${title}»: το τελικό κείμενο επικυρώθηκε.`);
    case 'drawn': return personal('Κληρώθηκες για έλεγχο', `«${title}»: έλεγξε το αποτέλεσμα ως ${when(n.at)}. Αν δεν μπορείς, θα κληρωθεί άλλο μέλος.`);
    case 'objection': return personal(`Ένσταση στη ${n.on}`, n.inWindow ? `Η ${c} έγινε μέσα στις 3 μέρες. Αν δεν αποσυρθεί, η ${n.on} συνεχίζει προς την ψηφοφορία.` : `Δες την ${c} και αν χρειάζεται, διόρθωσε τη ${n.on}.`);
    case 'question': return personal(`Ερώτηση για τη ${n.on}`, `Η ${c} περιμένει απάντηση.`);
    case 'answer': return personal(`Απαντήθηκε η ${c}`, 'Αν σε καλύπτει η απάντηση, σημείωσέ το.');
    case 'reply': return personal('Απάντηση στη συζήτηση', `Νέο σχόλιο στο «${title}».`);
    case 'solutionProposed': return personal(`Πρόταση λύσης για την ${c}`, 'Μια βελτίωση δηλώνει ότι λύνει ζήτημα της ένστασής σου.');
    case 'confirmSupport': return personal(`Άλλαξε το κείμενο της ${c}`, 'Τη στήριζες στην προηγούμενη μορφή της. Δες τη νέα και, αν συμφωνείς, στήριξέ την ξανά.');
    case 'withdrawn': return personal(`Αποσύρθηκε η ${c}`, `Αν θέλεις να συνεχίσει, ανάλαβέ την ως ${when(n.at)}.`);
    case 'sourceChallenged': return personal(`Αμφισβητήθηκε η ${c}`, 'Ένα μέλος λέει γιατί η πηγή σου δεν στέκει.');
  }
}

export async function deliver(d: Deliberation, notices: LivingNotice[]): Promise<void> {
  if (notices.length === 0) return;
  try {
    const proposal = await proposalRepo.getProposal(d.proposalId);
    if (!proposal) return;
    const title = proposal.question.length > 80 ? `${proposal.question.slice(0, 77)}…` : proposal.question;
    const members = notices.some((n) => n.to === 'members') ? await communityRepo.memberUserIds(d.communityId) : [];
    for (const n of notices) {
      // Whoever has left, or was taken out, hears no more of the community's texts.
      const to = n.to === 'members' ? members.filter((id) => n.kind !== 'published' || id !== proposal.authorId) : await deliberationRepo.membersAmong(d.communityId, n.to);
      if (n.itemId && n.to !== 'members' && FOLLOWED.has(n.kind)) {
        const told = new Set(n.to);
        const followers = await deliberationRepo.membersAmong(d.communityId, (await deliberationRepo.followers(d.proposalId, n.itemId)).filter((id) => !told.has(id)));
        if (followers.length) await createNotifications(followers, {
          type: 'proposal_advanced', title: noticeWords(n, title).title, message: `«${title}»: το παρακολουθείς.`,
          proposalId: d.proposalId, communityId: d.communityId, actionUrl: `/proposals/${d.proposalId}?item=${n.itemId}`,
        });
      }
      await createNotifications(to, {
        ...noticeWords(n, title), proposalId: d.proposalId, communityId: d.communityId,
        actionUrl: `/proposals/${d.proposalId}${n.itemId ? `?item=${n.itemId}` : ''}`,
      });
    }
  } catch (error) {
    console.error(`[living] notices for ${d.proposalId} failed:`, error);
  }
}
