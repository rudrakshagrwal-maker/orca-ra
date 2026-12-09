export const IDLE_AGENT_SLEEP_MINUTES = [0, 10, 20, 30, 60] as const
export type IdleAgentSleepMinutes = (typeof IDLE_AGENT_SLEEP_MINUTES)[number]
export const DEFAULT_IDLE_AGENT_SLEEP_MINUTES = 30
