#!/bin/bash
set -eu
cd /home/learner
git config --global user.name Learner
git config --global user.email learner@drydock.local
git config --global init.defaultBranch main
git config --global advice.detachedHead false

case "${1:-shell}" in
  bash-backup)
    mkdir -p data backups
    for n in 1 2 3; do echo "customer record $n" > "data/customers $n.csv"; done
    echo "order 1" > data/orders.csv
    ;;
  git-bisect)
    mkdir calc && cd calc && git init -q
    echo 'echo $(( $1 + $2 ))' > add.sh
    printf '#!/bin/bash\n[ "$(bash add.sh 2 3)" = 5 ]\n' > test.sh
    git add . && git commit -qm "Add calculator"
    for i in $(seq 2 60); do
      if [ "$i" -eq 37 ]; then echo 'echo $(( $1 - -$2 - 1 ))' > add.sh; else echo "note $i" >> CHANGELOG; fi
      git add . && git commit -qm "Change number $i"
    done
    git tag v1.0 "$(git rev-list --max-parents=0 HEAD)"
    git log --format='%H %s' | awk '$NF == 37 {print $1}' | sha256sum | cut -d' ' -f1 > /tmp/.expect
    ;;
  json-logs)
    python3 - <<'PY'
import json, random
random.seed(7)
with open("app.jsonl", "w") as f:
    for i in range(4000):
        route = random.choice(["/", "/cart", "/search", "/checkout"])
        slow = route == "/search" and random.random() < 0.2
        status = 500 if route == "/checkout" and random.random() < 0.15 else 200
        f.write(json.dumps({"id": i, "route": route, "status": status, "ms": random.randint(1200, 4000) if slow else random.randint(5, 220)}) + "\n")
PY
    ;;
  runaway)
    mkdir -p bin
    printf '#!/bin/bash\n# The service that must keep running.\nwhile true; do sleep 5; done\n' > bin/payments-worker
    printf '#!/bin/bash\n# Restarts the report job whenever it dies.\nwhile true; do bin/report-job; sleep 1; done\n' > bin/report-supervisor
    printf '#!/bin/bash\n# Stuck in a loop since midnight.\nwhile true; do :; done\n' > bin/report-job
    chmod +x bin/*
    printf 'bin/payments-worker >/dev/null 2>&1 &\nbin/report-supervisor >/dev/null 2>&1 &\ndisown -a\n' > .work
    ;;
esac
