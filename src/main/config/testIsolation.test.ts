import { describe, it, expect } from 'vitest'
import { userInfo } from 'node:os'
import { SYS_DIR } from './paths'

// vitest.setup.ts gives every test file a private temp HOME. If that breaks, tests read — and some write —
// the developer's real config and workspaces again.
describe('test isolation', () => {
  it("the app config dir is not under the real user's home", () => {
    expect(SYS_DIR.startsWith(userInfo().homedir + '/')).toBe(false)
    expect(process.env.FORGE_CU_OFF_HINT).toBeUndefined()
  })
})
