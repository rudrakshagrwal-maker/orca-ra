import { defineConfig } from '@stablyai/playwright-test'
import { resolveBuildSourceCommit } from '../config/scripts/build-identity/build-source-commit.mjs'

// RA: omit specs for upstream desktop bridges, pages, and panels removed in the lean fork.
const forkRemovedSurfaceSpecs = [
  'agent-send-picker-reveal.spec.ts',
  'completed-worker-retirement-resume.spec.ts',
  'diff-word-wrap.spec.ts',
  'editor-lean-highlighting.spec.ts',
  'editor-zig-highlighting.spec.ts',
  'github-url-smart-input-transition.spec.ts',
  'golden-quit-relaunch-session.spec.ts',
  'golden-source-control-commit.spec.ts',
  'golden-source-control-open-diff.spec.ts',
  'golden-worktree-create-switch.spec.ts',
  'layout-compat-old-desktop-on-new-server.spec.ts',
  'linear-url-workspace-entry.spec.ts',
  'local-worktree-visibility-runtime-active.spec.ts',
  'manual-worktree-order-persistence.spec.ts',
  'modal-scene-blur.spec.ts',
  'new-workspace-create-more.spec.ts',
  'new-workspace-cross-project-dialog.spec.ts',
  'omp-*.spec.ts',
  'onboarding*.spec.ts',
  'paired-mobile-desktop-mirror-workspace-visibility.spec.ts',
  'paired-remote-terminal-truncated-tail-first-paint.spec.ts',
  'paired-usage-owner-placeholders.spec.ts',
  'pi-ui-prompt-status.spec.ts',
  'plugin-*.spec.ts',
  'quit-and-stop-all-sessions.spec.ts',
  'recipe-orca-server-file-save.spec.ts',
  'rich-markdown-link-bubble-stacking.spec.ts',
  'settled-worker-tab-survives-restart.spec.ts',
  'sidebar-creation-registry.spec.ts',
  'sidebar-desktop-reads-main.spec.ts',
  'sidebar-folder-keyboard-navigation.spec.ts',
  'sidebar-host-unread.spec.ts',
  'sidebar-sort-stamps-order.spec.ts',
  'source-control-*.spec.ts',
  'ssh-orcad-sleep-disconnected.spec.ts',
  'ssh-orcad-vm-provisioned-root.spec.ts',
  'terminal-parked-memory.spec.ts',
  'workspace-board-*.spec.ts',
  'workspace-sleep-in-main.spec.ts',
  'worktree-active-delete-scroll-position.spec.ts',
  'worktree-card-downward-drag.spec.ts',
  'worktree-jump-palette-folder-workspaces.spec.ts',
  'worktree-lineage*.spec.ts',
  'worktree-parent-reorder.spec.ts',
  'worktree-reveal-host-sections.spec.ts',
  'worktree-scroll-to-current.spec.ts',
  'worktree-switch-responsiveness.spec.ts',
  'worktree.spec.ts',
  'wsl-bridge-no-background-boot.spec.ts',
  'wsl-host-no-background-boot.spec.ts'
]

// Run ORCA_BACKGROUND_LAUNCH=1 pnpm run test:e2e to build/run; SKIP_BUILD=1 reuses the current E2E build.
// Headful pointer-capture runs require an isolated display. Global setup/teardown own the seeded repo; fixtures launch Electron.
export default defineConfig({
  testDir: './e2e',
  testIgnore: forkRemovedSurfaceSpecs,
  // Keep checkout provenance without fetching the PR base during test setup.
  captureGitInfo: { commit: false, diff: false },
  metadata: { sourceCommit: resolveBuildSourceCommit() },
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  // Budget startup plus assertions: fresh app/profile launches can exceed 60s late in CI.
  timeout: 120_000,
  expect: { timeout: 10_000 },
  // Isolated hidden apps can fan out; visible-window pointer specs serialize themselves.
  fullyParallel: true,
  // CI scales by shards: two real Electron trees per VM contended on Xvfb/git and caused false failures.
  workers: process.env.CI ? 1 : undefined,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: {
    // Disable retries so CI retains the first failure’s reliable trace.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  projects: [
    {
      name: 'electron-headless',
      testMatch: '**/*.spec.ts',
      grepInvert: /@headful/,
      metadata: {
        orcaHeadful: false
      }
    },
    {
      name: 'electron-headful',
      testMatch: '**/*.spec.ts',
      grep: /@headful/,
      metadata: {
        orcaHeadful: true
      }
    }
  ]
})
