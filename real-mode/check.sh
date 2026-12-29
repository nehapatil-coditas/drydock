#!/bin/bash
# Prints what is still missing and exits 0 only when the workshop goal is met.
export PATH=/usr/local/bin:/usr/bin:/bin
cd /home/learner || exit 1
no() { echo "Not yet: $1"; exit 1; }

case "${1:-}" in
  bash-backup)
    [ -f backup.sh ] || no "create backup.sh in your home directory"
    shellcheck -S warning backup.sh > /tmp/sc.txt 2>&1 || no "shellcheck still reports problems. Run: shellcheck backup.sh"
    t=$(mktemp -d); mkdir "$t/src" "$t/dst"; echo a > "$t/src/with space.csv"; echo b > "$t/src/b.csv"
    bash backup.sh "$t/src" "$t/dst" > /dev/null 2>&1 || no "backup.sh SOURCE DEST should exit 0 when it works"
    [ "$(find "$t/dst" -type f -name '*with space*' | wc -l)" -ge 1 ] || no "a file with a space in its name was not copied"
    [ "$(find "$t/dst" -type f | wc -l)" -ge 2 ] || no "every file in SOURCE should be copied to DEST"
    bash backup.sh /does/not/exist "$t/dst" > /dev/null 2>&1 && no "it should exit with an error when SOURCE does not exist"
    echo "Passed: handles spaces, reports failure and is shellcheck clean."
    ;;
  git-bisect)
    [ -f answer.txt ] || no "write the full commit ID to ~/answer.txt"
    [ "$(tr -d '[:space:]' < answer.txt | { read -r x; echo "$x"; } | sha256sum | cut -d' ' -f1)" = "$(cat /tmp/.expect)" ] || no "that is not the commit that broke the calculator. Use the full 40 character ID"
    echo "Passed: you found the faulty commit among 60."
    ;;
  json-logs)
    [ -f slow.txt ] || no "write the slowest route, by number of requests over 1000 ms, to ~/slow.txt"
    [ "$(tr -d '[:space:]"' < slow.txt)" = "/search" ] || no "slow.txt does not hold the right route"
    want=$(jq -s '[.[] | select(.status == 500)] | length' app.jsonl)
    [ "$(tr -d '[:space:]' < errors.txt 2>/dev/null)" = "$want" ] || no "write the number of requests with status 500 to ~/errors.txt"
    echo "Passed: both answers are right."
    ;;
  runaway)
    pgrep -f payments-worker > /dev/null || no "payments-worker is no longer running. Start it again with: bin/payments-worker &"
    sleep 2
    pgrep -f report-job > /dev/null && no "report-job is still running, or something keeps restarting it"
    echo "Passed: the runaway job is gone and payments kept running."
    ;;
  *) no "unknown workshop" ;;
esac
