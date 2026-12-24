#!/bin/bash
# Brings an installed site to the newest version on GitHub, from a phone if need be.
#
#   bash update-site.sh              starts it; it goes on when the connection drops
#   tail -n 15 /opt/mazi/update.log  shows how far it is
#
# Expects /opt/mazi (or $MAZI_DIR) to hold compose.yml with the services `app` and
# `db`, and a clone of the repository in app/. It backs the database up first, builds
# while the old version keeps running, and stops at the first thing that goes wrong.
# It changes no setting and prints none.
set -Eeuo pipefail
DIR=${MAZI_DIR:-/opt/mazi}
FROM=${MAZI_REPO:-https://github.com/tristopic/mazi.git}
cd "$DIR"

if [ "${1:-}" != run ]; then
  if ! flock -n .update.lock true; then echo "Τρέχει ήδη. Δες πώς πάει:  tail -n 15 $DIR/update.log"; exit 0; fi
  nohup bash "$(realpath "$0")" run > /dev/null 2>&1 < /dev/null &
  echo "Ξεκίνησε. Θέλει 10-20 λεπτά και συνεχίζει ακόμα κι αν κλείσεις το iPad."
  echo "Δες πώς πάει με:  tail -n 15 $DIR/update.log"
  exit 0
fi

exec 9> .update.lock
flock -n 9 || exit 0
exec > update.log 2>&1
DETAILS="$DIR/update-details.log"
: > "$DETAILS"
STEP=
say() { STEP=$1; echo "$(date +%H:%M)  $1"; }
stop() { echo "ΣΤΑΜΑΤΗΣΕ ΕΔΩ: $STEP"; echo "$1"; exit 1; }
trap 'echo "ΣΤΑΜΑΤΗΣΕ ΕΔΩ: $STEP"; tail -n 8 "$DETAILS" | cut -c1-220' ERR

say "1/5 Έλεγχος και αντίγραφο της βάσης"
docker compose config -q 2>> "$DETAILS"
DISK=$(df -Pm . | awk 'NR==2 {print $4}')
MEMORY=$(awk '/^MemAvailable|^SwapFree/ {s+=$2} END {print int(s/1024)}' /proc/meminfo)
echo "       ελεύθερα: δίσκος $DISK MB, μνήμη $MEMORY MB"
[ "$DISK" -ge 5000 ] || stop "Ο δίσκος θέλει τουλάχιστον 5000 MB ελεύθερα. Δεν άλλαξε τίποτα."
[ "$MEMORY" -ge 2000 ] || stop "Το χτίσιμο θέλει τουλάχιστον 2000 MB μνήμης. Δεν άλλαξε τίποτα."
mkdir -p backups
chmod 700 backups
BACKUP=backups/db-$(date +%F-%H%M%S).sql.gz
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "${POSTGRES_DB:-$POSTGRES_USER}"' 2>> "$DETAILS" < /dev/null | gzip > "$BACKUP"
zcat "$BACKUP" | tail -n 5 | grep "dump complete" > /dev/null
echo "       $BACKUP ($(du -h "$BACKUP" | cut -f1))"

say "2/5 Νέος κώδικας"
OLD=$(git -C app rev-parse --short HEAD)
git -C app fetch -q "$FROM" main 2>> "$DETAILS"
git -C app merge -q --ff-only FETCH_HEAD >> "$DETAILS" 2>&1
echo "       από $OLD σε $(git -C app rev-parse --short HEAD)"

say "3/5 Χτίσιμο (το μεγάλο βήμα, το site δουλεύει κανονικά)"
docker compose build app >> "$DETAILS" 2>&1

say "4/5 Αλλαγές στη βάση και έλεγχος της κάλπης"
docker compose run --rm -T --no-deps --entrypoint sh app -c 'npx drizzle-kit migrate && npx tsx server/setup-vote-role.ts' >> "$DETAILS" 2>&1 < /dev/null

say "5/5 Εκκίνηση"
docker compose up -d app >> "$DETAILS" 2>&1
for _ in $(seq 60); do
  if docker compose exec -T app node -e "fetch('http://localhost:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" > /dev/null 2>&1 < /dev/null; then
    echo "ΕΤΟΙΜΟ! Η νέα έκδοση τρέχει."
    exit 0
  fi
  sleep 3
done
docker compose logs --tail 8 app >> "$DETAILS" 2>&1
false
