# Agora Design System

Η προεπιλεγμένη εμφάνιση του client. **Πηγή αλήθειας είναι το Figma**
(«Agora Design System - Native»). Μια τιμή αλλάζει πρώτα στο Figma και μετά
εδώ. Κανένα component δεν γράφει hex.

| Αρχείο | Τι κρατά |
|---|---|
| `client/src/styles/agora-tokens.css` | όλα τα tokens (light στο `:root`, dark στο `.dark`), Sofia Sans, οι κλάσεις κειμένου `ag-*` |
| `client/src/styles/agora-colors.ts` | η λίστα με τα ονόματα χρωμάτων για το Tailwind |
| `client/src/index.css` | το θέμα `agora`: τα tokens του Mazi και του shadcn δείχνουν στα Agora |
| `tailwind.config.ts` | `ag-*` χρώματα, `rounded-ag-*`, `font-body/semi/cond/xcond` |
| `shared/theme.ts` | `agora` πρώτο και προεπιλογή· light / dark / system |
| `client/src/styles/agora-tokens.figma.json` | η εξαγωγή του Figma (1/12/2026): 64 χρώματα light/dark, διαστάσεις, 32 στυλ κειμένου |
| `client/src/components/agora/` | τα v4 components (βλ. παρακάτω) |
| `tests/integration/agora-design-tokens.test.ts` | κάθε τιμή = Figma, κανόνες 1 και 6, HSL = hex, μία κλάση ανά στυλ |

## Οι έξι κανόνες

1. **Ομοιόμορφο γκρι:** κάθε ουδέτερο χρώμα έχει R = G = B.
2. **Ένα χρώμα, ένα νόημα:** Βελτίωση μπλε, Ένσταση κόκκινο, Ερώτηση
   βιολετί, Πηγή πετρόλ, Συζήτηση ζεστό καφέ, Πρόταση/Ψηφοφορία navy, AI
   ματζέντα, επιτυχία πράσινο, εκκρεμότητα πορτοκαλί.
3. **Sofia Sans σε τέσσερα πλάτη:** Sofia Sans για ανάγνωση, Semi Condensed
   για τίτλους και κουμπιά, Condensed για ετικέτες και chips, Extra
   Condensed για αριθμούς και κωδικούς.
4. **Πλέγμα 4 pt** για τις αποστάσεις.
5. **Στόχοι αφής ≥ 44px** σε οθόνες αφής. Ορατό focus σε κάθε στοιχείο που
   δέχεται αλληλεπίδραση: δαχτυλίδι 2px στο navy της πρότασης, με κενό 2px.
6. **Αντίθεση κειμένου ≥ 4.5:1** σε light και σε dark.

## Ονόματα tokens

`--ag-` + όνομα Figma, με το `/` να γίνεται `-`:
`surface/canvas` → `--ag-surface-canvas`,
`kind/improvement` fg → `--ag-kind-improvement-foreground`,
`zone/talk` border → `--ag-zone-talk-border`.

| Ομάδα | Tokens |
|---|---|
| surface | `canvas` `raised` `subtle` `hover` `inverse` `inverse-raised` |
| border | `default` `strong` `inverse` |
| text / icon | `text-primary` `text-secondary` `text-tertiary` `text-inverse` `text-inverse-muted` `icon-inverse` |
| action / state | `action-default` `state-selected-background` `state-lock-foreground` `state-lock-background` `overlay-scrim` |
| status | `information` `error` `pending` `success` `warning` × `-foreground` / `-background` |
| tag | `phase` `kind` `governance` `relationship` `success` `warning` `error` `privacy` × `-bg` / `-fg` (όπως στο Figma) |
| zone | `talk`, `proposal` × `-foreground` / `-background` / `-border` |
| vote | `vote-solid` `vote-on-solid` |
| kind | `improvement` `objection` `question` `source` × `-foreground` / `-background` |
| ai | `ai-foreground` `ai-background` |
| μη χρωματικά | `--ag-space-{2,4,6,8,12,16,20,24,32,40,48,64}`, `--ag-radius-{2,4,6,8,12,16,full}`, `--ag-font-{body,semi,cond,xcond}`, `--ag-weight-*`, `--ag-icon-{sm,md,lg,stroke}` |

### Στο Tailwind

- Χρώματα: `bg-ag-surface-raised`, `text-ag-kind-improvement-foreground`,
  `border-ag-zone-talk-border`, `ring-ag-zone-proposal-border` κ.λπ. Είναι
  `var()`, άρα αλλάζουν μόνα τους σε dark. Ο τελεστής διαφάνειας
  (`bg-ag-…/50`) **δεν** δουλεύει στο Tailwind 3 με `var()`· προτίμησε
  τα ζεύγη foreground/background.
- Ακτίνες: `rounded-ag-2` … `rounded-ag-16`, `rounded-ag-full`. Στο θέμα
  Agora το `--radius` είναι 8px, άρα και τα `rounded-sm/md/lg/xl` πέφτουν
  πάνω στην κλίμακα (4/6/8/12).
- Γραμματοσειρές: `font-body`, `font-semi`, `font-cond`, `font-xcond`.
- Αποστάσεις: η κλίμακα του Tailwind είναι ήδη 4 pt: `0.5`=2, `1`=4, `1.5`=6,
  `2`=8, `3`=12, `4`=16, `5`=20, `6`=24, `8`=32, `10`=40, `12`=48, `16`=64.
- Εικονίδια: `lucide-react` σε 16/20/24 (`h-4 w-4`, `h-5 w-5`, `h-6 w-6`), stroke 2
  (η προεπιλογή του lucide).

## Στυλ κειμένου

Μία κλάση ανά στυλ του Figma, `ag-<ομάδα>-<όνομα>`, στο `@layer components`.
Βάρη: Regular 400, Medium 500, SemiBold 600, Bold 700, ExtraBold 800.

| Ομάδα (γραμματοσειρά) | Κλάσεις |
|---|---|
| reading (Sofia Sans) | `ag-reading-paragraph` 18/28 · `-comment` 15/22 · `-definition` 15/22 · `-notice` 14/20 Medium · `-help` 13/18 |
| title (Semi Condensed) | `ag-title-page` 19/23 · `-section` 23/28 · `-panel` 18/23 · `-card` 16/20 · `-zone-tab` 15/20 · `-author` 14/18 · `-term` 17/22 · `-button` 14/20 |
| label (Condensed) | `ag-label-default` · `-meta` · `-chip` · `-caption` · `-face` · `-tab` · `-tab-small` · `-console` · `-link` · `-crumb` · `-group` |
| number (Extra Condensed) | `ag-number-code` · `-paragraph-code` · `-count` · `-gauge` · `-kbd` · `-stage` · `-deadline` |
| brand (Extra Condensed) | `ag-brand-wordmark` 21/21 |

Το Tailwind βγάζει στο CSS μόνο όσες κλάσεις βρίσκει στον κώδικα· γράψε
ολόκληρο το όνομα (`"ag-title-card"`), όχι κομμάτια που ενώνονται στο runtime.

## Θέμα και dark mode

- Το `agora` είναι το πρώτο και προεπιλεγμένο θέμα (`DEFAULT_THEME`): το
  `<html>` **χωρίς** `data-accent`. Τα άλλα οκτώ θέματα μένουν επιλέξιμα από
  το μενού και τη σελίδα `/appearance`.
- Για το `agora`, το `index.css` αντιστοιχίζει τα tokens του Mazi:
  `--paper`→`surface/canvas`, `--surface`→`surface/raised`,
  `--sunken`→`surface/subtle`, `--line`→`border/default`,
  `--line-strong`→`border/strong`, `--ink*`→`text/primary·secondary·tertiary`,
  `--kyanos`/`--kyanos-deep`→`action/default`,
  `--kyanos-wash`→`state/selected-background`, `--yper*`→`status/success`,
  `--kata*`→`status/error`, `--warn*`→`status/pending`,
  `--antip*`→`zone/proposal`, `--apochi*`→γκρι. Τα tokens του shadcn
  (`--background`, `--primary`, `--ring`…) έχουν τις ίδιες τιμές σε HSL,
  light και dark. Bronze (τελετή) και broadcast μένουν ως έχουν.
- **Dark:** η κλάση `.dark` στο `<html>` (Tailwind `darkMode: "class"`).
  Μπαίνει **μόνο** όταν φαίνεται το Agora, από την επιλογή «Φωτεινό / Σκούρο /
  Όπως η συσκευή» στο μενού θέματος και στο `/appearance` (αποθηκεύεται στη
  συσκευή, `localStorage['mazi-scheme']`, προεπιλογή φωτεινό). Το script στο
  `client/index.html` την εφαρμόζει πριν την πρώτη ζωγραφική.
- Κείμενο πάνω σε συμπαγές χρώμα: `text-accent-foreground` πάνω σε
  `bg-kyanos`, `text-ag-vote-on-solid` πάνω σε `bg-yper`/`bg-kata`. Ποτέ
  `text-white`: σε dark το συμπαγές γίνεται ανοιχτό.

## Αλλαγή ενός token

1. Άλλαξε την τιμή στο Figma.
2. Άλλαξε την ίδια τιμή στο `agora-tokens.css` (light και dark).
3. Αν το token έχει αντίγραφο HSL στο θέμα `agora` του `index.css`
   (π.χ. `--background`), άλλαξέ το κι εκεί.
4. `npx vitest run tests/integration/agora-design-tokens.test.ts`: ελέγχει
   γκρι, αντιθέσεις και ότι HSL και hex συμφωνούν.

## v4 components στον κώδικα

Από τα specs της εξαγωγής (`specs/components.json`). Οι ουδέτερες επιφάνειες
παίρνουν τα tokens του θέματος (`--surface`, `--line`, `--ink`…), τα χρώματα
νοήματος τα `--ag-*`. Οι γραμματοσειρές περνούν από `--font-ui`,
`--font-heading`, `--font-label`, `--font-number` (Agora: τα τέσσερα πλάτη της
Sofia Sans), οπότε τα άλλα θέματα κρατούν τις δικές τους.

| Figma | Κώδικας |
|---|---|
| Κουμπί (Κύριο / Δευτερεύον / Ghost / Ψηφοφορία · 34 / 28 / 44) | `ui/button.tsx`: `default`, `outline`, `ghost`, `vote` · `default`, `sm`, `lg` |
| Κουμπί εικονιδίου | `Button size="icon"` |
| Τσιπ τύπου, Μετρητής, Ειδοποίηση, Χάπι προθεσμίας, Μπάρα στήριξης, Βήμα πορείας, Τσιπ προσοχής, Κενή κατάσταση, Πλήκτρο | `agora/primitives.tsx` |
| Κάρτα, Καρτέλα ζώνης | `agora/cards.tsx` |
| Πορεία, στήλες, Γραμμή Χάρτη, Κονσόλα, Μπάρα κατάστασης, Εναλλαγή στηλών | `agora/deliberation.tsx` |
| Μπάρα κορυφής | `layout/header.tsx` (κλάση `.ag-top-bar`) |
| Επιλογέας | `ui/tabs.tsx` |
| Πεδίο κειμένου | `ui/input.tsx`, `ui/textarea.tsx` |
| Συμβουλή, Ενημέρωση | `ui/tooltip.tsx`, `ui/toast.tsx` |
| Παράγραφος | `proposal/ReadableText.tsx` (κωδικοί §) |
| Σχόλιο | `debate/DebatePanel.tsx` |
| Επιλογή ψηφοδελτίου | `voting/VotePanel.tsx` |

Τα είδη και τα χρώματά τους είναι σε έναν πίνακα: `agora/kinds.ts`. Το
«ισχυρό» κουμπί (`bg-strong`) είναι το `surface/inverse` στο Agora και το
accent στα άλλα θέματα.

## Η σελίδα διαβούλευσης

Η σελίδα πρότασης ακολουθεί τις οθόνες της σελίδας 09: μπάρα κορυφής με
κωδικό και τίτλο, Πορεία, τρεις στήλες (Δομή · Κείμενο · Λεπτομέρειες με τις
ζώνες Πρόταση / Συζήτηση), Κονσόλα ανά ζώνη και μπάρα κατάστασης. Στο κινητό
μία στήλη τη φορά. Δείχνει μόνο ό,τι κάνει ήδη το mazi: κανένας κανόνας δεν
άλλαξε.

Σχεδιασμένα στο Figma αλλά **όχι ακόμα** στον κώδικα, γιατί το mazi δεν έχει
τα αντίστοιχα (επόμενα ορόσημα): Ένσταση και Ερώτηση ως είδη, στηρίξεις με
όριο, μετρητές ανά παράγραφο, Γνώμες (πρόσωπα), Λεξικό, Απλή / Πλήρης,
εκδόσεις κειμένου (v1.3), «Δικά μου», «μπαίνει σε 2 ημ.».

Οι οθόνες feed, κοινότητας, αποτελεσμάτων και σύνδεσης δεν σχεδιάστηκαν· είναι
χτισμένες από τα ίδια components και κανόνες.
