import { z } from 'zod'
import { IDLE_AGENT_SLEEP_MINUTES } from '../agent-session/lifecycle/agent-hibernation-settings'
import type { GlobalSettings } from '../global-settings-types'
import { APP_ICON_OPTIONS, CUSTOM_APP_ICON_ID } from '../app-icon'
import { COMPUTER_AWAKE_MODES } from '../computer-awake-mode'
import { normalizeUiLanguage, type UiLanguage } from '../ui-language'
import { AiVaultSearchSettingsSchema } from '../ai-vault/search/ai-vault-search-settings'
import { AGENT_CHAT_PERMISSION_MODES } from '../agent-launch/permissions/agent-chat-permission-mode'
import { isTuiAgent } from '../agent-launch/catalog/tui-agent-config'
import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
import { TERMINAL_COLOR_KEYS } from '../terminal-themes/terminal-custom-themes'
import { SettingsUpdate } from './client-settings-params'

const bool = z.boolean()
const text = z.string()
const nonnegative = z.number().nonnegative()
const positive = z.number().positive()
const unit = z.number().min(0).max(1)
const autoOnOff = z.enum(['auto', 'on', 'off'])
const strings = z.array(text)
const clientSchemas = SettingsUpdate.removeDefault().shape
const terminalPalette = z.partialRecord(z.enum(TERMINAL_COLOR_KEYS), text)
const visibility = z.enum(['show', 'hide'])
const tuiAgent = z.custom<TuiAgent>(isTuiAgent)

// Only public preferences belong here. Account data, migration flags and privileged actions have their own endpoints.
export const desktopSettingSchemas = {
  agentStatusHooksEnabled: bool,
  resumeAgentsAfterUsageLimits: bool,
  autoHandoffOnUsageLimit: bool,
  sleepIdleAgentsAfter: z.literal(IDLE_AGENT_SLEEP_MINUTES),
  agentWorkspaceTrustEnabled: bool,
  aiVaultSearch: AiVaultSearchSettingsSchema,
  appFontFamily: text,
  sidebarTextSize: z.literal([13, 14, 15]),
  workspaceTabsLayout: z.enum(['left', 'above']),
  workspaceTabsFill: bool,
  appIcon: z.enum([...APP_ICON_OPTIONS.map(({ id }) => id), CUSTOM_APP_ICON_ID]),
  autoRenameBranchFromWork: bool,
  branchPrefix: z.enum(['git-username', 'custom', 'none']),
  branchPrefixCustom: text,
  browserClientHostedRemoteEnabled: bool,
  browserExtensionsEnabled: bool,
  browserPasswordsOfferToSave: bool,
  browserProfileScope: z.enum(['shared', 'repo', 'worktree']),
  browserSshWorkspaceRoutingDisabledTargetIds: strings,
  browserSshWorkspaceRoutingEnabled: bool,
  claudeCodeThemeSync: bool,
  codeFontSmoothing: z.enum(['grayscale', 'native']),
  codexShareHistoryAcrossAccounts: bool,
  codexTerminalServerIsolation: bool,
  combinedDiffFileTreeVisibleByDefault: bool,
  compactWorktreeCards: bool,
  computerAwakeMode: z.enum(COMPUTER_AWAKE_MODES),
  confirmClosePinnedTab: bool,
  ctrlTabOrderMode: z.enum(['mru', 'sequential']),
  defaultLinearTeamSelection: strings.nullable(),
  defaultRepoSelection: strings.nullable(),
  defaultTuiAgent: z.union([z.literal('blank'), tuiAgent]).nullable(),
  defaultTaskSource: clientSchemas.defaultTaskSource.unwrap(),
  defaultTaskViewPreset: clientSchemas.defaultTaskViewPreset.unwrap(),
  diffCollapseUnchangedRegions: bool,
  diffDefaultView: z.enum(['inline', 'side-by-side']),
  diffShowWhitespace: bool,
  diffWordWrap: bool,
  disabledTuiAgents: z.array(tuiAgent),
  editorAutoSave: bool,
  editorAutoSaveDelayMs: nonnegative,
  editorFontFamily: text,
  editorFontSize: positive,
  editorFontWeight: positive,
  editorFormatOnSave: bool,
  editorInsertFinalNewline: bool,
  editorLigatures: autoOnOff,
  editorLineHeight: positive,
  editorMinimapEnabled: bool,
  editorPreviewTabsEnabled: bool,
  editorThemeDark: z.enum(['light', 'dark']).nullable(),
  editorThemeLight: z.enum(['light', 'dark']).nullable(),
  editorWordWrap: bool,
  electronHttp1CompatibilityMode: bool,
  experimentalWslHosts: bool,
  floatingTerminalCwd: text,
  floatingTerminalEnabled: bool,
  floatingTerminalTriggerLocation: z.enum(['floating-button', 'status-bar']),
  followSymlinkedDirectories: bool,
  freshStartOnLaunch: bool,
  httpProxyUrl: text,
  httpProxyBypassRules: text,
  jiraIssueKeyCasing: z.enum(['lowercase', 'preserve']),
  keepComputerAwakeWhileAgentsRun: bool,
  leftSidebarAppearanceMode: z.enum(['default', 'match-terminal', 'tinted']),
  leftSidebarTintColor: text,
  leftSidebarTintOpacity: unit,
  localAccountRuntime: z.enum(['auto', 'host', 'wsl']),
  localAccountWslDistro: text.nullable(),
  localAgentRuntime: z.enum(['host', 'wsl']),
  localAgentWslDistro: text.nullable(),
  localWindowsRuntimeDefault: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('windows-host') }),
    z.strictObject({ kind: z.literal('wsl'), distro: text.nullable() })
  ]),
  localhostWorktreeLabelsEnabled: bool,
  machineName: clientSchemas.machineName.unwrap(),
  markdownDefaultViewMode: z.enum(['source', 'rich']),
  markdownReviewToolsEnabled: bool,
  minimizeToTrayOnClose: bool,
  nativeChatAutoContinueAfterUsageLimit: bool,
  nativeChatAutoName: bool,
  nativeChatCiResultLines: bool,
  nativeChatInheritShellEnvironment: bool,
  nativeChatInlineVisuals: bool,
  nativeChatLinkPreviews: bool,
  nativeChatMarkNewMessages: bool,
  nativeChatOpenedPullRequests: bool,
  nativeChatPermissionMode: z.enum(AGENT_CHAT_PERMISSION_MODES),
  nativeChatQueueFollowUps: bool,
  nativeChatResumeWorkOnRestart: bool,
  nativeChatScrollToLatestOnSend: bool,
  nativeChatShellEnvironmentVariables: strings,
  nativeChatTurnDiffSummary: bool,
  nestedWorkerMaxDepth: nonnegative.int(),
  nestWorkspaces: bool,
  nodeDistMirrorUrl: text,
  openLinksInApp: bool,
  openLinksInAppInBackground: bool,
  openLinksInAppModifierInverts: bool,
  openInApplications: z.array(z.strictObject({ id: text, label: text, command: text })),
  orchestrationWorkerAutoReleaseEnabled: bool,
  paintedBackground: bool,
  pluginAppThemeDark: z.literal('match-terminal').nullable(),
  pluginAppThemeLight: z.literal('match-terminal').nullable(),
  primarySelectionMiddleClickPaste: bool,
  promptCacheTimerEnabled: bool,
  promptCacheTtlMs: positive,
  reduceVisualEffects: bool,
  refreshLocalBaseRefOnWorktreeCreate: bool,
  richMarkdownSpellcheckEnabled: bool,
  rightSidebarOpenByDefault: bool,
  showArtifactsButton: bool,
  showAutomationsButton: bool,
  showGitIgnoredFiles: bool,
  showMenuBarIcon: bool,
  showMobileButton: bool,
  showSkillsButton: bool,
  showTasksButton: bool,
  showTitlebarAppName: bool,
  skipCloseTerminalWithRunningProcessConfirm: bool,
  skipDeleteArtifactConfirm: bool,
  skipDeleteAutomationConfirm: bool,
  skipDeleteWorktreeConfirm: bool,
  sourceControlCompareAgainstUpstream: bool,
  sourceControlGroupOrder: z.enum(['changes-first', 'staged-first', 'untracked-first']),
  sourceControlViewMode: z.enum(['list', 'tree']),
  tabAutoGenerateTitle: bool,
  terminalActivePaneOpacity: unit,
  terminalAllowOsc52Clipboard: bool,
  terminalBackgroundOpacity: unit,
  terminalClipboardOnSelect: bool,
  terminalColorOverrides: terminalPalette,
  terminalColorOverridesLight: terminalPalette,
  terminalCopyTrimsGutter: bool,
  terminalCursorBlink: bool,
  terminalCursorOpacity: unit,
  terminalCursorStyle: z.enum(['bar', 'block', 'underline']),
  terminalCustomThemes: z.array(
    z.strictObject({
      id: text,
      name: text,
      source: z.enum(['warp', 'ghostty', 'manual']),
      mode: z.enum(['dark', 'light', 'unknown']),
      terminal: terminalPalette,
      importedAt: text,
      sourceLabel: text.optional(),
      unsupportedFeatures: strings.optional()
    })
  ),
  terminalDefaultShell: text,
  terminalDefaultShellArgs: strings,
  terminalDividerColorDark: text,
  terminalDividerColorLight: text,
  terminalDividerThicknessPx: nonnegative,
  terminalFastScrollSensitivity: positive,
  terminalFocusFollowsMouse: bool,
  terminalFontFamily: text,
  terminalFontSize: positive,
  terminalFontWeight: positive,
  terminalFontWeightBold: positive,
  terminalGpuAcceleration: autoOnOff,
  terminalInactivePaneOpacity: unit,
  terminalInlineImages: bool,
  terminalJISYenToBackslash: bool,
  terminalLigatures: autoOnOff,
  terminalLineHeight: positive,
  terminalLinkClickBehavior: z.enum(['actions', 'open', 'none']),
  terminalMacOptionAsAlt: z.enum(['auto', 'true', 'false', 'left', 'right']),
  terminalMinimumContrastRatio: positive,
  terminalMouseHideWhileTyping: bool,
  terminalPaddingX: nonnegative,
  terminalPaddingY: nonnegative,
  terminalPaneOpacityTransitionMs: nonnegative,
  terminalRightClickToPaste: bool,
  terminalScrollOnUserInput: bool,
  terminalScrollSensitivity: positive,
  terminalScrollbackRows: nonnegative.int(),
  terminalShortcutPolicy: z.enum(['orca-first', 'terminal-first']),
  terminalThemeDark: text,
  terminalThemeLight: text,
  terminalTuiScrollSensitivity: positive,
  terminalUrlMiddleClickBehavior: z.enum(['open', 'actions', 'none']),
  terminalUseSeparateLightTheme: bool,
  terminalWindowsPowerShellImplementation: z.enum(['auto', 'powershell.exe', 'pwsh.exe']),
  terminalWindowsShell: text,
  terminalWindowsWslDistro: text.nullable(),
  terminalWordSeparator: text,
  theme: z.enum(['system', 'dark', 'light']),
  uiLanguage: z.custom<UiLanguage>((value) => normalizeUiLanguage(value) === value),
  updateDelayDays: nonnegative.int(),
  visibleTaskProviders: clientSchemas.visibleTaskProviders.unwrap(),
  windowMaterial: z.enum(['off', 'translucent', 'blur']),
  workerTabsShown: bool,
  workspaceDir: text,
  worktreeVisibilityDefaults: z.strictObject({
    external: visibility.optional(),
    customSources: z.array(z.strictObject({ id: text, rootPath: text })).optional(),
    sourcePreferences: z
      .strictObject({
        builtIn: z.partialRecord(z.enum(['claude', 'gsd']), visibility).optional(),
        custom: z.record(z.string(), visibility).optional()
      })
      .optional()
  })
} satisfies { [K in keyof GlobalSettings]?: z.ZodType<GlobalSettings[K]> }

const DesktopSettingKey = z.enum(
  Object.keys(desktopSettingSchemas) as (keyof typeof desktopSettingSchemas)[]
)

export const DesktopSettingsGet = z.strictObject({ key: DesktopSettingKey.optional() }).default({})
export const DesktopSettingsSet = z
  .strictObject({ key: DesktopSettingKey, value: z.unknown() })
  .superRefine(({ key, value }, context) => {
    if (value === undefined || !desktopSettingSchemas[key].safeParse(value).success) {
      context.addIssue({ code: 'custom', path: ['value'], message: `Invalid value for ${key}` })
    }
  })

export type DesktopSettingKey = z.infer<typeof DesktopSettingKey>
export const desktopSettingKeys = DesktopSettingKey.options
