export type RaRoutine = {
  name: string
  at: string
  days: string[]
  state: string
  next: string
}

export type RaRoutinesApi = {
  list: () => Promise<RaRoutine[]>
  setEnabled: (name: string, enabled: boolean) => Promise<void>
}
