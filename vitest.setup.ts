import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/dom'
import { mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'

// ★★Every test file gets its own empty HOME. The app's config dir (SYS_DIR in src/main/config/paths.ts)
//  is `homedir()/…`, computed at import time — so without this, any test that reaches the config store
//  (registerIpc does, for one) read the developer's real workspace list and even WROTE into those real
//  workspaces (registerIpc's startup heal migrates each workspace's .forge/sessions.json). It only
//  surfaced when one of those workspaces became unwritable (EPERM in an iCloud folder).
//  Set before the test file's own imports run; tests that need a specific HOME still override it.
const testHome = realpathSync(mkdtempSync(join(process.env.FF_TEST_HOMES || tmpdir(), 'ff-test-home-')))
process.env.HOME = testHome
process.env.USERPROFILE = testHome
// A temp HOME has no ~/.gitconfig: give git an identity so tests that commit still can.
for (const [k, v] of Object.entries({ GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@example.invalid' })) {
  if (!process.env[k]) process.env[k] = v
}
// Set by the desktop app for the agents it spawns; when the suite runs inside the app it leaked into
// tests that assert the hint is absent. Tests that need it set it themselves.
delete process.env.FORGE_CU_OFF_HINT
// Workers can be killed before this runs; vitest.globalSetup.ts removes the whole run's parent dir at the end.
afterAll(() => { try { rmSync(testHome, { recursive: true, force: true }) } catch { /* best effort */ } })

// Testing-library's default waitFor timeout is 1000ms, which is too tight for the heavier renderer
// e2e tests when the full suite runs in parallel under CPU load. Raise the async-util ceiling so
// those condition polls tolerate load spikes (a real never-satisfied condition still fails at the
// vitest testTimeout). Configuring via @testing-library/dom keeps this safe in the node project too.
configure({ asyncUtilTimeout: 5000 })
