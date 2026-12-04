// RA: optional background collection stays off; retained agents still need their status hooks.
export function backgroundJobsDisabled(): boolean {
  return true
}

export function preserveGlobalAgentConfiguration(): boolean {
  // The managed hook registry limits configuration writes to supported agents.
  return false
}
