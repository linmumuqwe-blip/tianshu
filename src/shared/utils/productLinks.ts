/**
 * Public links for this 天枢 fork.
 *
 * The fork is published at linmumuqwe-blip/tianshu, so every in-app entry point
 * (feedback, releases, setup guides) must point there instead of upstream
 * CherryHQ repositories — otherwise the UI sends users to a project this build
 * is not. Keep this file the single source of truth; scripts/lint/brand-check.mjs
 * fails on a hard-coded upstream repository URL under src/.
 */
export const TIANSHU_REPO_URL = 'https://github.com/linmumuqwe-blip/tianshu'

/** Issue list, used where a topic has no dedicated entry point. */
export const TIANSHU_ISSUES_URL = `${TIANSHU_REPO_URL}/issues`

/** New-issue chooser, used by every in-app feedback button. */
export const TIANSHU_NEW_ISSUE_URL = `${TIANSHU_REPO_URL}/issues/new/choose`

/** Release page, used by the updater and the About menu. */
export const TIANSHU_RELEASES_URL = `${TIANSHU_REPO_URL}/releases`
