/**
 * What members hear about a living-text deliberation, in words.
 *
 * Sent after the act has been committed. A notice that cannot be sent is
 * logged and nothing else: the act has happened either way.
 */
import type { Deliberation } from '@shared/schema';
import { communityRepo, deliberationRepo, proposalRepo } from '../storage';
import { enqueueJurorEmail } from '../utils/email-service';
import { createNotifications, type NotificationType } from '../utils/notifications';

export type LivingNotice =
  & { to: number[] | 'members'; itemId?: number; code?: string; on?: string; at?: Date; version?: string; inWindow?: boolean; needsBacker?: boolean; final?: boolean; count?: number; outcome?: string; except?: number; reason?: 'supports' | 'rebase' | 'package' | 'room' }
  & { kind:
    | 'published' | 'windowStarted' | 'diverted' | 'seated' | 'repeated' | 'merged' | 'needsRebase' | 'expired' | 'missed' | 'voteOpened' | 'changesCounted' | 'newRound' | 'closed' | 'stopped' | 'drawn' | 'won' | 'lost'
    | 'objection' | 'question' | 'answer' | 'reply' | 'solutionProposed' | 'confirmSupport' | 'withdrawn' | 'sourceChallenged' | 'objectedStarted' | 'objectedChanged' };

/** What those who follow an item hear about, next to the people it concerns. */
const FOLLOWED = new Set<LivingNotice['kind']>(['windowStarted', 'diverted', 'seated', 'merged', 'missed', 'won', 'lost', 'withdrawn', 'answer', 'needsRebase']);

const when = (d: Date | undefined) => (d ? new Intl.DateTimeFormat('el-GR', { timeZone: 'Europe/Athens', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d) : '');

export function noticeWords(n: LivingNotice, title: string): { type: NotificationType; title: string; message: string } {
  const c = n.code ?? '';
  const personal = (t: string, message: string) => ({ type: 'proposal_advanced' as const, title: t, message });
  switch (n.kind) {
    case 'published': return { type: 'new_proposal', title: 'Νέο σχέδιο για διαβούλευση', message: `«${title}»: διάβασε, πρότεινε βελτιώσεις ή φέρε ένσταση ως ${when(n.at)}.` };
    case 'windowStarted': return personal(`Η ${c} μπήκε στις 3 μέρες`, n.inWindow
      ? n.needsBacker ? `Υπάρχει ένσταση που ισχύει ακόμα. Αν τη στηρίξει κι άλλο μέλος ως ${when(n.at)}, η ${c} συνεχίζει προς την ψηφοφορία.` : `Υπάρχει ένσταση που ισχύει ακόμα. Αν δεν αποσυρθεί ως ${when(n.at)}, η ${c} συνεχίζει προς την ψηφοφορία.`
      : `Μπαίνει στο κείμενο ${when(n.at)}, εκτός αν γίνει ένσταση.`);
    case 'objectedStarted': return personal(`Η ${n.on} μπήκε στις 3 μέρες`, n.inWindow
      ? n.needsBacker ? `Η ένστασή σου ${c} ισχύει ακόμα. Για να μετρήσει χρειάζεται να τη στηρίξει ένα ακόμα μέλος ως ${when(n.at)}.` : `Η ένστασή σου ${c} ισχύει ακόμα. Αν δεν την αποσύρεις ως ${when(n.at)}, η ${n.on} συνεχίζει προς την ψηφοφορία.`
      : `Έκανες την ένσταση ${c} νωρίτερα ή σε άλλη μορφή της. Πες ως ${when(n.at)} ότι ισχύει ακόμα, αλλιώς δεν θα μετρήσει.`);
    case 'objectedChanged': return personal(`Άλλαξε το κείμενο της ${n.on}`, `Η ένστασή σου ${c} έγινε στην προηγούμενη μορφή της. Δες τη νέα. Αν μπει ξανά στις 3 μέρες, πες τότε αν η ένσταση ισχύει ακόμα.`);
    case 'diverted': return personal(`Η ${c} συνεχίζει προς την ψηφοφορία`, 'Έγινε ένσταση μέσα στις 3 μέρες. Μπαίνει στο ψηφοδέλτιο αν φτάσει το όριο στηρίξεων.');
    case 'seated': return personal(`Η ${c} πάει στην ψηφοφορία`, 'Πέρασε τις 3 μέρες, αλλά μια άλλη βελτίωση αλλάζει τις ίδιες λέξεις και έχει κι αυτή πολλές στηρίξεις. Θα διαλέξουν τα μέλη με ψήφο.');
    case 'repeated': return { type: 'vote_started', title: 'Η τελική ψηφοφορία γίνεται ξανά', message: `«${title}»: ο έλεγχος της κάλπης βρήκε πρόβλημα στην καταμέτρηση. Χρειάζεται να ψηφίσεις ξανά.` };
    case 'merged': return personal(`Η ${c} μπήκε στο κείμενο`, `Το κείμενο «${title}» είναι τώρα στην έκδοση ${n.version}.`);
    case 'needsRebase': return personal(`Η ${c} χρειάζεται προσαρμογή`, `Άλλαξαν οι ίδιες λέξεις στην ενότητα. Προσάρμοσέ τη ως ${when(n.at)}, αλλιώς δεν θα συνεχίσει.`);
    case 'expired': return personal(`Η ${c} αποσύρθηκε`, `Δεν προσαρμόστηκε στο νέο κείμενο εγκαίρως.${n.at ? ` Ως ${when(n.at)} μπορεί να την αναλάβει άλλο μέλος.` : ''}`);
    case 'missed': return personal(`Η ${c} δεν μπήκε στο ψηφοδέλτιο`, {
      supports: 'Δεν έφτασε τις στηρίξεις που χρειάζονται ως το κλείδωμα.',
      rebase: 'Η ενότητα άλλαξε και η βελτίωση δεν πρόλαβε να προσαρμοστεί στο νέο κείμενο ως το κλείδωμα.',
      package: 'Έχει τις στηρίξεις, αλλά στο πακέτο της λείπει μια βελτίωση που χρειάζεται.',
      room: 'Έχει τις στηρίξεις, αλλά άλλες βελτιώσεις στην ίδια ενότητα είχαν περισσότερες και δεν χώρεσε.',
    }[n.reason ?? 'supports']);
    case 'won': return personal(`Η ${c} κέρδισε στην ψηφοφορία`, `Μπήκε στο νέο κείμενο «${title}».`);
    case 'lost': return personal(`Η ${c} δεν κέρδισε στην ψηφοφορία`, 'Τα μέλη προτίμησαν άλλη επιλογή για αυτή την ενότητα.');
    case 'voteOpened': return {
      type: 'vote_started', title: n.final ? 'Τελική ψηφοφορία' : 'Ψηφοφορία για τις αλλαγές',
      message: `«${title}»: ${n.final ? 'διάλεξε ποιο κείμενο θα ισχύσει' : 'βάλε σε σειρά τις επιλογές κάθε ενότητας'} ως ${when(n.at)}.`,
    };
    case 'changesCounted': return personal('Μετρήθηκαν οι αλλαγές', n.count ? `«${title}»: ${n.count === 1 ? 'μπήκε 1 αλλαγή' : `μπήκαν ${n.count} αλλαγές`}. Δες το νέο κείμενο.` : `«${title}»: το κείμενο μένει όπως είναι.`);
    case 'newRound': return personal('Νέος γύρος διαβούλευσης', `«${title}»: τα μέλη ζήτησαν έναν ακόμα γύρο.`);
    case 'closed': return personal('Η διαβούλευση ολοκληρώθηκε', n.outcome === 'reject' ? `«${title}»: δεν εγκρίθηκε κείμενο.` : n.outcome === 'kept' ? `«${title}»: δεν εγκρίθηκε νέο κείμενο και ισχύει αυτό που είχε εγκριθεί.` : `«${title}»: το τελικό κείμενο επικυρώθηκε.`);
    case 'stopped': return personal('Η διαβούλευση σταμάτησε', `«${title}»: αποσύρθηκε χωρίς απόφαση.`);
    // A kind of its own: nobody should miss it by switching off the ordinary news of proposals.
    case 'drawn': return { type: 'sortition_assigned', title: 'Κληρώθηκες για έλεγχο', message: `«${title}»: έλεγξε το αποτέλεσμα ως ${when(n.at)}. Αν δεν μπορείς, θα κληρωθεί άλλο μέλος.` };
    case 'objection': return personal(`Ένσταση στη ${n.on}`, n.inWindow ? n.needsBacker ? `Η ${c} έγινε μέσα στις 3 μέρες. Αν τη στηρίξει ένα ακόμα μέλος, η ${n.on} συνεχίζει προς την ψηφοφορία.` : `Η ${c} έγινε μέσα στις 3 μέρες. Αν δεν αποσυρθεί, η ${n.on} συνεχίζει προς την ψηφοφορία.` : `Δες την ${c} και αν χρειάζεται, διόρθωσε τη ${n.on}.`);
    case 'question': return personal(`Ερώτηση για τη ${n.on}`, `Η ${c} περιμένει απάντηση.`);
    case 'answer': return personal(`Απαντήθηκε η ${c}`, 'Αν σε καλύπτει η απάντηση, σημείωσέ το.');
    case 'reply': return personal('Απάντηση στη συζήτηση', `Νέο σχόλιο στο «${title}».`);
    case 'solutionProposed': return personal(`Πρόταση λύσης για την ${c}`, 'Μια βελτίωση δηλώνει ότι λύνει ζήτημα της ένστασής σου.');
    case 'confirmSupport': return personal(`Άλλαξε το κείμενο της ${c}`, 'Τη στήριζες στην προηγούμενη μορφή της. Δες τη νέα και, αν συμφωνείς, στήριξέ την ξανά.');
    case 'withdrawn': return personal(`Αποσύρθηκε η ${c}`, n.at ? `Αν θέλεις να συνεχίσει, ανάλαβέ την ως ${when(n.at)}.` : 'Το κείμενο κλειδώνει σε λίγο και δεν μπορεί πια να την αναλάβει άλλο μέλος.');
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
      const to = n.to === 'members' ? members.filter((id) => id !== n.except && (n.kind !== 'published' || id !== proposal.authorId)) : await deliberationRepo.membersAmong(d.communityId, n.to);
      if (n.itemId && n.to !== 'members' && FOLLOWED.has(n.kind)) {
        const told = new Set(n.to);
        const followers = await deliberationRepo.membersAmong(d.communityId, (await deliberationRepo.followers(d.proposalId, n.itemId)).filter((id) => !told.has(id)));
        if (followers.length) await createNotifications(followers, {
          type: 'proposal_advanced', title: noticeWords(n, title).title, message: `«${title}»: το παρακολουθείς.`,
          proposalId: d.proposalId, communityId: d.communityId, actionUrl: `/proposals/${d.proposalId}?item=${n.itemId}`,
        });
      }
      if (n.kind === 'drawn') await mailDrawn(d, to, n.at!, title);
      await createNotifications(to, {
        ...noticeWords(n, title), proposalId: d.proposalId, communityId: d.communityId,
        actionUrl: `/proposals/${d.proposalId}${n.itemId ? `?item=${n.itemId}` : ''}`,
      });
    }
  } catch (error) {
    console.error(`[living] notices for ${d.proposalId} failed:`, error);
  }
}

/** Being drawn has a deadline and is for a few people only: the email goes out whatever their preferences, like every other draw. */
async function mailDrawn(d: Deliberation, userIds: number[], dueAt: Date, title: string): Promise<void> {
  const responseHours = Math.max(1, Math.round((dueAt.getTime() - Date.now()) / 3_600_000));
  for (const userId of userIds) {
    try {
      await enqueueJurorEmail({
        userId, writesText: false, responseHours, subjectLine: title, actionPath: `/proposals/${d.proposalId}`,
        idempotencyKey: `living_drawn:${d.proposalId}:${dueAt.getTime()}:${userId}`,
        communityName: (await communityRepo.getCommunity(d.communityId))?.name ?? undefined,
      });
    } catch (error) {
      console.error(`[living] email for a drawn member of ${d.proposalId} failed:`, error);
    }
  }
}
