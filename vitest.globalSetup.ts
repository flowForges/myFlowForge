import { mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * One parent dir per test run; vitest.setup.ts makes each test file's private HOME inside it.
 * Removed here when the run ends — workers can be killed without running their own cleanup.
 */
export default function setup(): () => void {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ff-test-homes-')))
  process.env.FF_TEST_HOMES = root
  return () => { try { rmSync(root, { recursive: true, force: true }) } catch { /* best effort */ } }
}
