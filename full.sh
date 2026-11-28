export PATH="/c/ts-bin:$PATH"; export CI=true
node_modules/.bin/vitest.cmd run --project main > /tmp/full2.log 2>&1
echo EXIT=$?
grep -E "^ *(Test Files|Tests )" /tmp/full2.log