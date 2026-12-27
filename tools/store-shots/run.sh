#!/bin/bash
# run.sh lang : retries until win
for a in 1 2 3 4 5 6; do
  AB=${AB:-1.18} timeout ${TMO:-300} node ${CAP:-capture.js} $1 ${OUT:-out}/$1 2>&1 | grep -v "^\s" | tail -2
  [ ${PIPESTATUS[0]} -eq 0 ] && exit 0
done
exit 1
