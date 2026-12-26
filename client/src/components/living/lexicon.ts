/**
 * The words of the deliberation, once: chips, buttons, tooltips and the
 * Lexicon panel all read them from here, so a word means the same thing
 * wherever it is written.
 */
import {
  ArrowBigUp, BadgeCheck, Bookmark, BookOpen, Circle, CircleAlert, CircleCheck, CircleDot, CircleHelp, CircleMinus, CircleSlash, ClockAlert, Columns2, Eye, FastForward,
  FileCheck2, FilePenLine, FileText, Flag, FlagTriangleRight, Gauge, GitBranch, Hand, HeartHandshake, History, Hourglass, Keyboard, Layers, Link2, ListChecks, ListOrdered, Map as MapIcon,
  MessageSquare, MessagesSquare, Moon, Package, Pencil, PencilLine, Pilcrow, Pin, Reply, Route, Scale, ShieldCheck, Smile, ThumbsUp, TriangleAlert, Undo2, UserRound, Vote,
  type LucideIcon,
} from 'lucide-react';

export interface Term { icon: LucideIcon; code?: string; el: [word: string, meaning: string, plural?: string]; en: [word: string, meaning: string, plural?: string] }
export type TermGroup = 'things' | 'acts' | 'states' | 'paths' | 'spaces';

const things = {
  draftText: { icon: FileText, el: ['Σχέδιο', 'Το κείμενο που συζητάμε, π.χ. ένα καταστατικό ή ένας κανονισμός.', 'Σχέδια'], en: ['Draft', 'The text under discussion, for example a statute or a set of rules.', 'Drafts'] },
  section: { icon: Pilcrow, code: '§3.2', el: ['Ενότητα', 'Ένα κομμάτι του σχεδίου. Έχει δικό της κωδικό και δικές της εκδόσεις.', 'Ενότητες'], en: ['Section', 'One piece of the draft. It has its own code and its own versions.', 'Sections'] },
  improvement: { icon: PencilLine, code: 'Β-024', el: ['Βελτίωση', 'Πρόταση να γράφει αλλιώς μια ενότητα. Δείχνει το νέο κείμενο και γιατί. Πηγαίνει από τον γρήγορο δρόμο ή από τον δρόμο της ψηφοφορίας.', 'Βελτιώσεις'], en: ['Improvement', 'A proposal to word a section differently. It shows the new text and why. It takes the fast path or the voting path.', 'Improvements'] },
  variant: { icon: GitBranch, code: 'Β-024.1', el: ['Παραλλαγή', 'Βελτίωση πάνω σε άλλη βελτίωση: κρατά την ιδέα της και αλλάζει ένα κομμάτι. Κρίνεται στο ίδιο ερώτημα.', 'Παραλλαγές'], en: ['Variant', 'An improvement on another improvement: it keeps the idea and changes a part. Both are judged in the same question.', 'Variants'] },
  objection: { icon: TriangleAlert, code: 'Ε-008', el: ['Ένσταση', 'Λέω ότι διαφωνώ και εξηγώ γιατί. Περιγράφει πρόβλημα, όχι λύση. Αν γίνει σε βελτίωση που μπαίνει σύντομα και τη στηρίξει ένα ακόμα μέλος, η βελτίωση πάει στην ψηφοφορία. Δεν είναι βέτο.', 'Ενστάσεις'], en: ['Objection', 'I disagree and I say why. It describes a problem, not a solution. Made on an improvement that is about to enter, and supported by one more member, it sends it to the vote. It is not a veto.', 'Objections'] },
  issue: { icon: ListChecks, el: ['Ζήτημα', 'Ένα κομμάτι μιας ένστασης. Λύνεται χωριστά, οπότε μια βελτίωση μπορεί να λύσει μέρος της ένστασης.', 'Ζητήματα'], en: ['Issue', 'One part of an objection. Each is solved separately, so an improvement can solve part of an objection.', 'Issues'] },
  question: { icon: CircleHelp, code: 'Ερ-012', el: ['Ερώτηση', 'Ζητώ εξήγηση ή στοιχείο. Δεν παίρνει θέση υπέρ ή κατά.', 'Ερωτήσεις'], en: ['Question', 'I ask for an explanation or a fact. It takes no side.', 'Questions'] },
  answer: { icon: Reply, el: ['Απάντηση', 'Απάντηση σε ερώτηση. Οποιοδήποτε μέλος μπορεί να απαντήσει. Όποιος ρώτησε δηλώνει αν λύθηκε.', 'Απαντήσεις'], en: ['Answer', 'An answer to a question. Any member may answer. The one who asked says whether it is solved.', 'Answers'] },
  comment: { icon: MessageSquare, code: 'Σ-128', el: ['Σχόλιο', 'Μια σκέψη στη συζήτηση. Δεν αλλάζει το κείμενο, αλλά μπορεί να γίνει βελτίωση ή ένσταση.', 'Σχόλια'], en: ['Comment', 'A thought in the discussion. It does not change the text, but it can become an improvement or an objection.', 'Comments'] },
  argument: { icon: Scale, el: ['Επιχείρημα', 'Ένας λόγος υπέρ ή κατά μιας βελτίωσης. Φαίνεται δίπλα της, χωρισμένος σε «Υπέρ» και «Κατά».', 'Επιχειρήματα'], en: ['Argument', 'One reason for or against an improvement. It stands next to it, under “For” or “Against”.', 'Arguments'] },
  source: { icon: BookOpen, code: 'Πη-009', el: ['Πηγή', 'Στοιχείο που στηρίζει κάτι: μελέτη, αριθμοί, νόμος, σύνδεσμος. Μπορεί να αμφισβητηθεί.', 'Πηγές'], en: ['Source', 'Evidence for something: a study, figures, a law, a link. It can be challenged.', 'Sources'] },
  package: { icon: Package, code: 'Β-041 + Β-050', el: ['Πακέτο', 'Βελτιώσεις σε διαφορετικές ενότητες που στέκουν μόνο μαζί. Μπαίνουν στο ψηφοδέλτιο ως μία επιλογή, για να μη βγει ασυνεπές κείμενο.', 'Πακέτα'], en: ['Package', 'Improvements on different sections that only make sense together. They are one option on the ballot, so the text stays consistent.', 'Packages'] },
  version: { icon: Layers, code: 'v1.3', el: ['Έκδοση', 'Πώς έγραφε το κείμενο σε μια στιγμή. Κάθε αλλαγή που μπαίνει δίνει νέα έκδοση. Οι παλιές μένουν για ανάγνωση.', 'Εκδόσεις'], en: ['Version', 'How the text read at one moment. Every change that enters makes a new version. The old ones stay readable.', 'Versions'] },
  newText: { icon: FileCheck2, code: 'v2.0', el: ['Νέο κείμενο', 'Το κείμενο που βγαίνει όταν μπουν όλα όσα κέρδισαν. Ελέγχεται για συνέπεια και μετά κρίνεται στην τελική ψηφοφορία.'], en: ['New text', 'The text with everything that won. It is checked for consistency and then judged in the final vote.'] },
  decision: { icon: ShieldCheck, el: ['Απόφαση', 'Το αποτέλεσμα που επικυρώθηκε. Δείχνει πώς προέκυψε.', 'Αποφάσεις'], en: ['Decision', 'The certified result. It shows how it came about.', 'Decisions'] },
} satisfies Record<string, Term>;

const acts = {
  support: { icon: ArrowBigUp, el: ['Στηρίζω', 'Μετράει για το όριο. Μια βελτίωση με αρκετές στηρίξεις ξεκινά το τριήμερο ή μπαίνει στο ψηφοδέλτιο. Μια ένσταση γίνεται ισχυρή. Δεν είναι ψήφος και την παίρνεις πίσω όποτε θέλεις, ως 48 ώρες πριν το κλείδωμα.'], en: ['Support', 'Counts towards the limit. An improvement with enough supports starts its 3 days or goes on the ballot. An objection becomes strong. It is not a vote, and you can take it back until 48 hours before the text locks.'] },
  improve: { icon: PencilLine, el: ['Προτείνω αλλαγή', 'Γράφεις πώς θέλεις να γράφει η ενότητα. Βλέπεις αμέσως τι αλλάζει.'], en: ['Propose a change', 'You write how the section should read, and see at once what changes.'] },
  vary: { icon: GitBranch, el: ['Παραλλαγή', 'Ξεκινάς από μια βελτίωση και αλλάζεις ένα κομμάτι της. Κρίνεται στο ίδιο ερώτημα.'], en: ['Variant', 'You start from an improvement and change a part of it. Both are judged in the same question.'] },
  object: { icon: TriangleAlert, el: ['Κάνω ένσταση', 'Γράφεις τι σε ενοχλεί και γιατί. Σε βελτίωση που μπαίνει σύντομα, η ένσταση μετράει όταν τη στηρίξει ένα ακόμα μέλος: τότε δεν μπαίνει μόνη της. Ο λόγος και το όνομά σου φαίνονται σε όλους. Έχεις ως 5 ανοιχτές ενστάσεις κάθε φορά.'], en: ['Object', 'You write what is wrong and why. On an improvement that is about to enter, the objection counts once one more member supports it: then it does not enter on its own. Your reason and your name are shown to everyone. You can have up to 5 open objections.'] },
  ask: { icon: CircleHelp, el: ['Κάνω ερώτηση', 'Ζητάς εξήγηση ή στοιχείο. Μια καλή ερώτηση μετρά ως συμμετοχή.'], en: ['Ask', 'You ask for an explanation or a fact. A good question is a contribution.'] },
  write: { icon: MessageSquare, el: ['Γράφω σχόλιο', 'Γράφεις στη συζήτηση. Το σχόλιο δεν αλλάζει το κείμενο.'], en: ['Comment', 'You write in the discussion. A comment does not change the text.'] },
  opinion: { icon: Smile, el: ['Γνώμη', 'Δεν μετράει για κανένα όριο και δεν είναι ψήφος. Τι είπαν οι άλλοι φαίνεται αφού πεις τη δική σου, ως λόγοι και όχι ως αριθμοί.'], en: ['Opinion', 'It counts towards no limit and is not a vote. What others said is shown after you say yours, as reasons and not as numbers.'] },
  argue: { icon: Scale, el: ['Υπέρ ή κατά', 'Προσθέτεις έναν λόγο υπέρ ή κατά. Μπαίνει στη σωστή στήλη, δίπλα στη βελτίωση.'], en: ['For or against', 'You add one reason for or against. It goes in its column, next to the improvement.'] },
  addSource: { icon: BookOpen, el: ['Προσθέτω πηγή', 'Δίνεις στοιχείο ή σύνδεσμο.'], en: ['Add a source', 'You give evidence or a link.'] },
  metoo: { icon: Hand, el: ['Κι εγώ', 'Δείχνεις ότι θέλεις κι εσύ απάντηση. Μια ερώτηση με αρκετά «κι εγώ» πρέπει να απαντηθεί πριν κλειδώσει το κείμενο. Αλλιώς σημειώνεται πάνω στο ψηφοδέλτιο.'], en: ['Me too', 'You want an answer as well. A question with enough “me too” must be answered before the text locks. Otherwise it is noted on the ballot.'] },
  useful: { icon: ThumbsUp, el: ['Χρήσιμο', 'Λες ότι σε βοήθησε. Δεν μετράει για κανένα όριο.'], en: ['Useful', 'You say it helped you. It counts towards no limit.'] },
  follow: { icon: Eye, el: ['Παρακολουθώ', 'Παίρνεις ειδοποίηση όταν αλλάζει κάτι σε αυτό. Δεν είναι στήριξη.'], en: ['Follow', 'You are told when something changes in it. It is not a support.'] },
  save: { icon: Bookmark, el: ['Κρατώ για μετά', 'Το βάζει στα «Δικά μου». Το βλέπεις μόνο εσύ.'], en: ['Keep for later', 'It goes into “Mine”. Only you see it.'] },
  compare: { icon: Columns2, el: ['Σύγκριση', 'Βάζει δίπλα δίπλα το ισχύον κείμενο και τις βελτιώσεις, με τις αλλαγές σημαδεμένες.'], en: ['Compare', 'Shows the current text and the improvements side by side, with the changes marked.'] },
  history: { icon: History, el: ['Ιστορικό', 'Όλες οι εκδόσεις και από πού ήρθε κάθε αλλαγή.'], en: ['History', 'Every version and where each change came from.'] },
  edit: { icon: Pencil, el: ['Διορθώνω', 'Νέα διατύπωση στη δική σου. Αν αλλάζει το νόημα, όσοι τη στήριξαν ερωτώνται ξανά: καμία στήριξη δεν μεταφέρεται σιωπηλά.'], en: ['Edit', 'A new wording of your own. If the meaning changes, its supporters are asked again: no support is carried over silently.'] },
  withdraw: { icon: Undo2, el: ['Αποσύρω', 'Μένει στο ιστορικό ως αποσυρμένη. Για 7 ημέρες άλλο μέλος μπορεί να την αναλάβει.'], en: ['Withdraw', 'It stays in the history as withdrawn. For 7 days another member can take it over.'] },
  adopt: { icon: HeartHandshake, el: ['Την αναλαμβάνω', 'Αναλαμβάνεις μια βελτίωση που απέσυρε ο δημιουργός της. Αφού το κείμενο δεν αλλάζει, οι στηρίξεις μένουν.'], en: ['Take it over', 'You take over an improvement its author withdrew. The text does not change, so its supports stay.'] },
  toImprovement: { icon: PencilLine, el: ['Το κάνω βελτίωση', 'Ένα σχόλιο γίνεται αφετηρία για βελτίωση. Το σχόλιο μένει όπως ήταν.'], en: ['Turn into an improvement', 'A comment becomes the start of an improvement. The comment stays as it was.'] },
  toObjection: { icon: TriangleAlert, el: ['Το κάνω ένσταση', 'Ένα σχόλιο γίνεται αφετηρία για ένσταση. Το σχόλιο μένει όπως ήταν.'], en: ['Turn into an objection', 'A comment becomes the start of an objection. The comment stays as it was.'] },
  solveIt: { icon: PencilLine, el: ['Προτείνω λύση', 'Ξεκινάς βελτίωση που λύνει ένα ζήτημα. Η σύνδεση φαίνεται και στα δύο.'], en: ['Propose a solution', 'You start an improvement that solves an issue. The link is shown on both.'] },
  vote: { icon: Vote, el: ['Ψηφίζω', 'Κατατάσσεις τις επιλογές κάθε ερωτήματος. Μπορείς και να μην πάρεις θέση. Η ψήφος είναι μυστική και αλλάζει ως τη λήξη.'], en: ['Vote', 'You rank the options of each question. You may also take no position. The vote is secret and can be changed until it closes.'] },
  abstain: { icon: CircleMinus, el: ['Δεν παίρνω θέση', 'Δεν κατατάσσεις τίποτα σε αυτό το ερώτημα. Μετράς στη συμμετοχή, όχι υπέρ κάποιας επιλογής.'], en: ['No position', 'You rank nothing in this question. You count as taking part, not for any option.'] },
  conflict: { icon: FlagTriangleRight, el: ['Βλέπω ασυνέπεια', 'Δείχνεις δύο ενότητες του νέου κειμένου που δεν ταιριάζουν. Αν το πουν αρκετά μέλη, μπαίνει ερώτημα στην τελική ψηφοφορία.'], en: ['Point out an inconsistency', 'You show two sections of the new text that do not fit together. If enough members say so, it becomes a question in the final vote.'] },
  check: { icon: BadgeCheck, el: ['Ελέγχω', 'Μετά την καταμέτρηση ελέγχεται αυτόματα ότι οι ψήφοι δεν είναι περισσότερες από τα ψηφοδέλτια, ότι καμία δεν άλλαξε και ότι ο αριθμός βγαίνει ξανά. Τον ίδιο έλεγχο μπορεί να κάνει οποιοσδήποτε.'], en: ['Check', 'After the count it is checked automatically that there are no more votes than ballots, that none was changed and that counting again gives the same. Anyone can repeat the check.'] },
  dispute: { icon: Flag, el: ['Αμφισβητώ', 'Λες δημόσια γιατί ένα αποτέλεσμα ή μια πηγή δεν στέκει. Ο λόγος σου φαίνεται σε όλους.'], en: ['Dispute', 'You say in public why a result or a source does not hold. Your reason is shown to everyone.'] },
  report: { icon: Flag, el: ['Αναφέρω', 'Για προσβολή, προσωπικά δεδομένα ή παράνομο περιεχόμενο. Τίποτα δεν αφαιρείται επειδή κάποιος διαφωνεί.'], en: ['Report', 'For insults, personal data or unlawful content. Nothing is removed because someone disagrees with it.'] },
} satisfies Record<string, Term>;

const states = {
  collect: { icon: ArrowBigUp, el: ['Χρειάζεται στηρίξεις', 'Δεν έφτασε ακόμα το όριο στηρίξεων του δρόμου της.'], en: ['Needs supports', 'It has not yet reached the limit of its path.'] },
  queued: { icon: Hourglass, el: ['Στη σειρά', 'Έφτασε το όριο. Οι 3 μέρες της ξεκινούν μόλις τελειώσουν όσα μετρούν ήδη στην ίδια ενότητα.'], en: ['Next in line', 'It reached the limit. Its 3 days start once those already running on the same section end.'] },
  '3d': { icon: Hourglass, el: ['Μπαίνει σύντομα', 'Έφτασε το όριο και μετρούν 3 μέρες για ενστάσεις. Αν καμία δεν μετρήσει, μπαίνει στο κείμενο.'], en: ['Entering soon', 'It reached the limit and 3 days for objections are running. If there are none, it enters the text.'] },
  tovote: { icon: Vote, el: ['Πάει σε ψηφοφορία', 'Έγινε ένσταση που μέτρησε μέσα στις 3 μέρες, ή δύο βελτιώσεις αλλάζουν τις ίδιες λέξεις. Συνεχίζει με τις στηρίξεις της και μπαίνει στο ψηφοδέλτιο αν φτάσει το όριο.'], en: ['Going to the vote', 'An objection counted within the 3 days, or two improvements change the same words. It goes on with its supports and gets on the ballot if it reaches the limit.'] },
  onballot: { icon: Vote, el: ['Στο ψηφοδέλτιο', 'Έφτασε το όριο και θα είναι επιλογή στο ερώτημα της ενότητας.'], en: ['On the ballot', 'It reached the limit and will be an option in the section’s question.'] },
  missed: { icon: Circle, el: ['Δεν μπήκε στο ψηφοδέλτιο', 'Δεν μάζεψε τις στηρίξεις ως το κλείδωμα, ή έλειπε κάτι από το πακέτο της. Μένει ορατή στο αρχείο.'], en: ['Not on the ballot', 'It did not gather enough supports before the lock, or its package was not complete. It stays visible in the record.'] },
  merged: { icon: CircleCheck, el: ['Μπήκε στο κείμενο', 'Η αλλαγή είναι πια μέρος του κειμένου, με νέα έκδοση.'], en: ['In the text', 'The change is now part of the text, with a new version.'] },
  won: { icon: CircleCheck, el: ['Κέρδισε', 'Βγήκε πρώτη στην ψηφοφορία της ενότητας. Μπαίνει στο νέο κείμενο.'], en: ['Won', 'It came first in the section’s vote. It enters the new text.'] },
  lost: { icon: Circle, el: ['Δεν πέρασε', 'Δεν κέρδισε. Μένει ορατή στο αρχείο.'], en: ['Did not pass', 'It did not win. It stays visible in the record.'] },
  withdrawn: { icon: Undo2, el: ['Αποσύρθηκε', 'Μένει στο ιστορικό. Μια βελτίωση μπορεί να την αναλάβει άλλο μέλος για 7 ημέρες.'], en: ['Withdrawn', 'It stays in the history. For 7 days another member can take over an improvement.'] },
  needsRebase: { icon: ClockAlert, el: ['Θέλει προσαρμογή', 'Η ενότητα άλλαξε αφού γράφτηκε η βελτίωση. Όποιος την έγραψε ή την ανέλαβε έχει 5 ημέρες να την προσαρμόσει.'], en: ['Needs adapting', 'The section changed after it was written. Its owner has 5 days to adapt it.'] },
  oOpen: { icon: CircleAlert, el: ['Ανοιχτή', 'Κανένα ζήτημά της δεν έχει λυθεί ακόμα.'], en: ['Open', 'None of its issues has been solved yet.'] },
  oPart: { icon: CircleDot, el: ['Έχει προτάσεις λύσης', 'Για κάποια ζητήματα υπάρχουν βελτιώσεις που λένε ότι τα λύνουν. Λύνονται μόνο όταν αυτές μπουν στο κείμενο.'], en: ['Solutions proposed', 'Some improvements say they solve its issues. Those are solved only when the improvements enter the text.'] },
  oDone: { icon: CircleCheck, el: ['Λύθηκε', 'Όλα τα ζητήματα λύθηκαν με βελτιώσεις που μπήκαν στο κείμενο.'], en: ['Solved', 'All its issues were solved by improvements that entered the text.'] },
  oMoot: { icon: CircleSlash, el: ['Δεν χρειάζεται πια', 'Η βελτίωση που αφορούσε αποσύρθηκε ή δεν πέρασε. Η ένσταση μένει στο αρχείο.'], en: ['No longer needed', 'The improvement it was about was withdrawn or did not pass. The objection stays in the record.'] },
  strong: { icon: ShieldCheck, el: ['Ισχυρή', 'Ένσταση που έφτασε το όριο στηρίξεων. Εμφανίζεται δίπλα στο ερώτημα της ψηφοφορίας και δεν μπορεί να αγνοηθεί.'], en: ['Strong', 'An objection that reached the limit of supports. It is shown next to the question in the vote and cannot be ignored.'] },
  qWait: { icon: CircleHelp, el: ['Περιμένει απάντηση', 'Κανείς δεν απάντησε ακόμα.'], en: ['Waiting for an answer', 'Nobody has answered yet.'] },
  qAns: { icon: Reply, el: ['Απαντήθηκε', 'Υπάρχουν απαντήσεις. Όποιος ρώτησε δεν έχει δηλώσει ακόμα αν λύθηκε.'], en: ['Answered', 'There are answers. The one who asked has not said yet whether it is solved.'] },
  qDone: { icon: CircleCheck, el: ['Λύθηκε', 'Όποιος ρώτησε δήλωσε ότι πήρε απάντηση.'], en: ['Solved', 'The one who asked says they got their answer.'] },
  changed: { icon: History, el: ['Άλλαξε', 'Μπήκε αλλαγή από την τελευταία φορά που τη διάβασες. Δεν αλλάζει κάτω από τα μάτια σου: τη βλέπεις όταν πατήσεις.'], en: ['Changed', 'A change entered since you last read it. It does not change under your eyes: you see it when you press.'] },
  locked: { icon: Pin, el: ['Κλειδωμένο', 'Μετά το κλείδωμα το κείμενο αλλάζει μόνο με την ψηφοφορία.'], en: ['Locked', 'After the lock only the vote changes the text.'] },
} satisfies Record<string, Term>;

const paths = {
  fast: { icon: FastForward, el: ['Γρήγορος δρόμος', 'Η βελτίωση ζητά να μπει τώρα. Με αρκετές στηρίξεις μετρούν 3 μέρες για ενστάσεις. Αν δεν γίνει καμία, μπαίνει στο κείμενο.'], en: ['Fast path', 'The improvement asks to enter now. With enough supports, 3 days for objections start. If there are none, it enters the text.'] },
  slow: { icon: Vote, el: ['Δρόμος ψηφοφορίας', 'Η βελτίωση περιμένει την ψηφοφορία της ενότητας. Με αρκετές στηρίξεις μπαίνει στο ψηφοδέλτιο.'], en: ['Voting path', 'The improvement waits for the section’s vote. With enough supports it goes on the ballot.'] },
  threeDays: { icon: Hourglass, el: ['3 μέρες για ενστάσεις', 'Οι 3 μέρες που περιμένει μια βελτίωση του γρήγορου δρόμου. Μία ένσταση που τη στηρίζει ένα ακόμα μέλος τη στέλνει στον δρόμο ψηφοφορίας. Αν η ένσταση γίνει την τελευταία μέρα, οι 3 μέρες κρατούν μία ακόμα.'], en: ['3 days for objections', 'The 3 days an improvement on the fast path waits. One objection that one more member supports sends it to the voting path. If the objection comes on the last day, the 3 days last one more.'] },
  limit: { icon: Gauge, el: ['Όριο', 'Πόσες στηρίξεις χρειάζονται, ως ποσοστό των μελών. Τα όρια κλειδώνουν όταν ανοίγει η διαβούλευση.', 'Όρια'], en: ['Limit', 'How many supports are needed, as a share of the members. Limits are fixed when the deliberation opens.', 'Limits'] },
  ballotQuestion: { icon: Vote, el: ['Ερώτημα', 'Το ένα ερώτημα κάθε ενότητας στην ψηφοφορία: «Πώς να γράφει η §3.2;». Επιλογές είναι το ισχύον κείμενο και οι βελτιώσεις που έφτασαν εκεί. Δεν είναι «ναι ή όχι».', 'Ερωτήματα'], en: ['Ballot question', 'The one question for each section: “How should §3.2 read?”. The options are the current text and the improvements that got there. It is not “yes or no”.', 'Ballot questions'] },
  rank: { icon: ListOrdered, el: ['Κατάταξη', 'Βάζεις σειρά προτίμησης και κερδίζει όποια επιλογή προτιμάται απέναντι σε κάθε άλλη (μέθοδος Schulze). Σε ισοπαλία μένει το ισχύον.'], en: ['Ranking', 'You put the options in order of preference. The one preferred to each of the others wins (Schulze method). On a tie the current text stays.'] },
  needs: { icon: Link2, el: ['Χρειάζεται', 'Μια βελτίωση δηλώνει ότι στέκει μόνο μαζί με άλλη, σε άλλη ενότητα. Τότε μπαίνουν στο ψηφοδέλτιο ως πακέτο.'], en: ['Needs', 'An improvement says it only makes sense together with one on another section. They go on the ballot as a package.'] },
  quiet: { icon: Moon, el: ['Περίοδος ησυχίας', 'Οι τελευταίες 72 ώρες πριν το κλείδωμα. Δεν ξεκινά νέο τριήμερο. Στις τελευταίες 48 ώρες οι στηρίξεις παγώνουν.'], en: ['Quiet period', 'The last 72 hours before the lock. No new 3 days start. In the last 48 hours supports are frozen.'] },
  current: { icon: FileText, el: ['Ισχύον κείμενο', 'Πώς γράφει τώρα η ενότητα. Είναι πάντα επιλογή. Σε ισοπαλία μένει αυτό.'], en: ['Current text', 'How the section reads now. It is always an option. On a tie it stays.'] },
} satisfies Record<string, Term>;

const spaces = {
  course: { icon: Route, el: ['Πορεία', 'Η πάνω γραμμή: σε ποιο στάδιο είμαστε, ποιο βήμα τρέχει και πόσος χρόνος μένει.'], en: ['Course', 'The top line: which stage we are in, which step is running and how much time is left.'] },
  map: { icon: MapIcon, el: ['Χάρτης', 'Η αριστερή στήλη: η δομή του κειμένου, τα δικά μου, τι άλλαξε.'], en: ['Map', 'The left column: the structure of the text, my own things, what changed.'] },
  textColumn: { icon: FileText, el: ['Κείμενο', 'Η μεσαία στήλη: το ζωντανό κείμενο. Εδώ διαβάζεις και εδώ γράφεις μια βελτίωση, πάνω στο ίδιο το κείμενο.'], en: ['Text', 'The middle column: the living text. You read it here and write an improvement here, on the text itself.'] },
  details: { icon: Layers, el: ['Λεπτομέρειες', 'Η δεξιά στήλη: τι λένε οι άλλοι για ό,τι διάλεξες. Ανοίγει σε βάθος.'], en: ['Details', 'The right column: what others say about what you chose. It opens in depth.'] },
  zoneTalk: { icon: MessagesSquare, el: ['Συζήτηση', 'Ό,τι λέμε: γνώμες, σχόλια, ερωτήσεις, επιχειρήματα, πηγές. Τίποτα εδώ δεν αλλάζει το κείμενο.'], en: ['Discussion', 'What we say: opinions, comments, questions, arguments, sources. Nothing here changes the text.'] },
  zoneProposal: { icon: FilePenLine, el: ['Πρόταση', 'Ό,τι αλλάζει ή κρίνει το κείμενο: βελτιώσεις, παραλλαγές, ενστάσεις, στηρίξεις, ψήφοι.'], en: ['Proposal', 'What changes or judges the text: improvements, variants, objections, supports, votes.'] },
  console: { icon: Keyboard, el: ['Ενέργειες', 'Η κάτω ζώνη: όλες οι ενέργειές σου για ό,τι διάλεξες. Όσες δεν γίνονται τώρα είναι αχνές και λένε γιατί.'], en: ['Actions', 'The bottom area: everything you can do with what you chose. What cannot be done now is faint and says why.'] },
  zoneMe: { icon: UserRound, el: ['Για μένα', 'Εργαλεία μόνο για σένα: παρακολουθώ, κρατώ, σύγκριση, ιστορικό. Δεν τα βλέπουν οι άλλοι και δεν μετράνε πουθενά.'], en: ['For me', 'Tools only for you: follow, keep, compare, history. Others do not see them and they count nowhere.'] },
} satisfies Record<string, Term>;

export const LEXICON = { things, acts, states, paths, spaces } as const;
export type TermKey = keyof typeof things | keyof typeof acts | keyof typeof states | keyof typeof paths | keyof typeof spaces;
const ALL: Record<string, Term> = { ...things, ...acts, ...states, ...paths, ...spaces };

export const term = (key: TermKey, locale: string) => {
  const x = ALL[key];
  const [word, meaning, plural] = locale === 'en' ? x.en : x.el;
  return { icon: x.icon, code: x.code, word, meaning, plural: plural ?? word };
};

export { STEPS, STAGES } from '@/lib/living-steps';
