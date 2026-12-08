export type GitCheckpoint = {
  number: number
  oid: string
  time: number
  changedFiles: number
  reason: 'turn' | 'rewind'
}
