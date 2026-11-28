export PATH="/c/ts-bin:$PATH"; export CI=true
echo "=== MAIN-STATE src/main/services/__tests__/AppUpdaterService.scheduler.test.ts"
git show main:src/main/services/__tests__/AppUpdaterService.scheduler.test.ts > /tmp/x.ts 2>/dev/null
cp src/main/services/__tests__/AppUpdaterService.scheduler.test.ts /tmp/merged.ts
cp /tmp/x.ts src/main/services/__tests__/AppUpdaterService.scheduler.test.ts
node_modules/.bin/vitest.cmd run --project main src/main/services/__tests__/AppUpdaterService.scheduler.test.ts 2>&1 | grep -E "^ *(Test Files|Tests )"
cp /tmp/merged.ts src/main/services/__tests__/AppUpdaterService.scheduler.test.ts
echo "=== MAIN-STATE src/main/services/webSearch/providers/__tests__/ApiProviders.test.ts"
git show main:src/main/services/webSearch/providers/__tests__/ApiProviders.test.ts > /tmp/x.ts 2>/dev/null
cp src/main/services/webSearch/providers/__tests__/ApiProviders.test.ts /tmp/merged.ts
cp /tmp/x.ts src/main/services/webSearch/providers/__tests__/ApiProviders.test.ts
node_modules/.bin/vitest.cmd run --project main src/main/services/webSearch/providers/__tests__/ApiProviders.test.ts 2>&1 | grep -E "^ *(Test Files|Tests )"
cp /tmp/merged.ts src/main/services/webSearch/providers/__tests__/ApiProviders.test.ts
echo "=== MAIN-STATE src/main/ai/runtime/aiSdk/params/__tests__/buildAgentParams.test.ts"
git show main:src/main/ai/runtime/aiSdk/params/__tests__/buildAgentParams.test.ts > /tmp/x.ts 2>/dev/null
cp src/main/ai/runtime/aiSdk/params/__tests__/buildAgentParams.test.ts /tmp/merged.ts
cp /tmp/x.ts src/main/ai/runtime/aiSdk/params/__tests__/buildAgentParams.test.ts
node_modules/.bin/vitest.cmd run --project main src/main/ai/runtime/aiSdk/params/__tests__/buildAgentParams.test.ts 2>&1 | grep -E "^ *(Test Files|Tests )"
cp /tmp/merged.ts src/main/ai/runtime/aiSdk/params/__tests__/buildAgentParams.test.ts
