/**
 * Why an act is not allowed, in words. The server answers a refused act with
 * these and the page shows them on a button that is off, so a member reads
 * the same reason in both places.
 */
export type Lang = 'el' | 'en';

const REASONS: Record<string, Record<Lang, string>> = {
  notMember: { el: 'Χρειάζεται να είσαι μέλος της κοινότητας.', en: 'You need to be a member of the community.' },
  notOpenYet: { el: 'Το σχέδιο δεν έχει ανοίξει ακόμα για αλλαγές.', en: 'The draft is not open for changes yet.' },
  locked: { el: 'Το κείμενο κλείδωσε. Αλλάζει μόνο με την ψηφοφορία.', en: 'The text is locked. Only the vote changes it now.' },
  frozen: { el: 'Οι στηρίξεις και οι νέες βελτιώσεις σταμάτησαν: το κείμενο κλειδώνει σε λίγο.', en: 'Supports and new improvements have stopped: the text locks soon.' },
  byVote: { el: 'Από εδώ και πέρα αποφασίζει η ψηφοφορία. Η συζήτηση μένει ανοιχτή.', en: 'From here on the vote decides. The discussion stays open.' },
  over: { el: 'Η διαβούλευση έχει ολοκληρωθεί.', en: 'The deliberation is over.' },
  notNewText: { el: 'Ασυνέπεια δηλώνεις όταν βγει το νέο κείμενο.', en: 'You can point out an inconsistency once the new text is out.' },
  notCertify: { el: 'Το αποτέλεσμα αμφισβητείται στην επικύρωση.', en: 'A result can be disputed during certification.' },
  own: { el: 'Αυτό είναι δικό σου.', en: 'This one is yours.' },
  notOwn: { el: 'Αυτό το κάνει μόνο όποιος το έγραψε ή το ανέλαβε.', en: 'Only the member who wrote it or took it over can do this.' },
  gone: { el: 'Έχει αποσυρθεί.', en: 'It has been withdrawn.' },
  inText: { el: 'Έχει ήδη μπει στο κείμενο.', en: 'It is already in the text.' },
  settled: { el: 'Έχει κλείσει.', en: 'It is settled.' },
  mustRebase: { el: 'Η ενότητα άλλαξε. Πρώτα πρέπει να προσαρμοστεί στο νέο κείμενο.', en: 'The section has changed. It has to be adapted to the new text first.' },
  nothingToAdapt: { el: 'Δεν χρειάζεται προσαρμογή.', en: 'There is nothing to adapt.' },
  supporting: { el: 'Τη στηρίζεις. Πάρε πρώτα πίσω τη στήριξή σου.', en: 'You support it. Take your support back first.' },
  objecting: { el: 'Έχεις κάνει ένσταση σε αυτή. Απόσυρέ την πρώτα.', en: 'You have objected to it. Withdraw your objection first.' },
  objectedAlready: { el: 'Έχεις ήδη ανοιχτή ένσταση εδώ.', en: 'You already have an open objection here.' },
  objectionCap: { el: 'Έχεις ήδη 5 ανοιχτές ενστάσεις, το όριο κάθε μέλους. Απόσυρε μία ή περίμενε να κλείσει.', en: 'You already have 5 open objections, the limit for each member. Withdraw one or wait for one to close.' },
  improvementCap: { el: 'Έχεις ήδη 10 ανοιχτές βελτιώσεις, το όριο κάθε μέλους. Απόσυρε μία ή περίμενε να κλείσει.', en: 'You already have 10 open improvements, the limit for each member. Withdraw one or wait until one is settled.' },
  questionCap: { el: 'Έχεις ήδη 10 ερωτήσεις χωρίς απάντηση. Περίμενε να απαντηθεί κάποια ή απόσυρε μία.', en: 'You already have 10 unanswered questions. Wait for an answer or withdraw one.' },
  adoptWindow: { el: 'Πέρασαν οι 7 ημέρες που μπορούσε να την αναλάβει άλλο μέλος.', en: 'The 7 days in which another member could take it over have passed.' },
  answered: { el: 'Η ερώτηση έχει κλείσει.', en: 'The question is closed.' },
  notFound: { el: 'Δεν βρέθηκε.', en: 'Not found.' },
  notDraft: { el: 'Το σχέδιο έχει ήδη δημοσιευτεί.', en: 'The draft has already been published.' },
  noText: { el: 'Γράψε πρώτα το κείμενο του σχεδίου.', en: 'Write the text of the draft first.' },
  textTooLong: { el: 'Το κείμενο είναι πολύ μεγάλο.', en: 'The text is too long.' },
  tooManyParagraphs: { el: 'Το κείμενο έχει πάρα πολλές ενότητες. Χώρισέ το σε δύο σχέδια.', en: 'The text has too many sections. Split it into two drafts.' },
  noChange: { el: 'Δεν άλλαξες κάτι ακόμα. Γράψε πώς θέλεις να γράφει η ενότητα.', en: 'You have not changed anything yet. Write how the section should read.' },
  sameAsOther: { el: 'Υπάρχει ήδη βελτίωση με το ίδιο ακριβώς κείμενο. Στήριξε εκείνη.', en: 'An improvement with exactly this text already exists. Support that one.' },
  wordsTaken: { el: 'Όσο έγραφες, άλλαξαν οι ίδιες λέξεις. Δες το νέο κείμενο και ξαναγράψε την αλλαγή σου.', en: 'While you were writing, the same words changed. Look at the new text and write your change again.' },
  packageSections: { el: 'Ένα πακέτο πιάνει ως 3 ενότητες.', en: 'A package covers up to 3 sections.' },
  packageBroken: { el: 'Ένα πακέτο ενώνει ζωντανές βελτιώσεις σε διαφορετικές ενότητες.', en: 'A package joins live improvements on different sections.' },
  badTarget: { el: 'Αυτό δεν γίνεται εδώ.', en: 'This cannot be done here.' },
  noIssues: { el: 'Γράψε τουλάχιστον ένα ζήτημα.', en: 'Write at least one issue.' },
  noParagraph: { el: 'Διάλεξε ενότητα του κειμένου.', en: 'Choose a section of the text.' },
  notDrawn: { el: 'Αυτό το κάνουν τα μέλη που κληρώθηκαν.', en: 'This is for the members who were drawn.' },
  notChanged: { el: 'Καμία από τις δύο ενότητες δεν άλλαξε με την ψηφοφορία.', en: 'The vote changed neither of these two sections.' },
  samePackage: { el: 'Οι δύο αλλαγές είναι ένα πακέτο: μένουν ή φεύγουν μαζί.', en: 'The two changes are one package: they stay or go together.' },
  reasonNeeded: { el: 'Γράψε τι δεν στέκει, για να το δουν όλοι.', en: 'Write what is wrong, so that everyone can see it.' },
  opinionFirst: { el: 'Πες πρώτα τη δική σου γνώμη.', en: 'Say what you think first.' },
  badVersion: { el: 'Η σελίδα είναι παλιά. Ανανέωσέ την.', en: 'This page is out of date. Refresh it.' },
  notVoting: { el: 'Η ψηφοφορία δεν είναι ανοιχτή.', en: 'Voting is not open.' },
  joinedLate: { el: 'Ψηφίζουν όσα μέλη ήταν στην κοινότητα όταν κλείδωσε το κείμενο.', en: 'Members who had joined when the text was locked may vote.' },
  badBallot: { el: 'Το ψηφοδέλτιο δεν ταιριάζει με αυτή την ψηφοφορία. Ανανέωσε τη σελίδα.', en: 'The ballot does not match this vote. Refresh the page.' },
  livingOnly: { el: 'Αυτό το κείμενο αλλάζει μόνο μέσα από τη διαβούλευσή του.', en: 'This text changes only through its own deliberation.' },
  votingBegun: { el: 'Η ψηφοφορία έχει ήδη αρχίσει. Το κείμενο ανήκει πια στην κοινότητα.', en: 'Voting has already begun. The text now belongs to the community.' },
  engaged: { el: 'Έχουν ήδη συμμετάσχει άλλα μέλη. Το κείμενο ανήκει πια στην κοινότητα.', en: 'Other members have already taken part. The text now belongs to the community.' },
};

export const reasonWords = (code: string, lang: Lang = 'el'): string => (REASONS[code] ?? REASONS.badTarget)[lang];
export const isReason = (code: string): boolean => code in REASONS;
