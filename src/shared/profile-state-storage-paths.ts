import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ProfileStateRecoveryCommandError } from './profile-state-recovery-command'

export const PROFILE_STATE_DATABASE_FILE_NAME = 'profile-state.db'

export function profileStateDatabaseFile(profileDirectory: string): string {
  return join(profileDirectory, PROFILE_STATE_DATABASE_FILE_NAME)
}

export function getOrcaProfileDataFile(profileId: string, userDataPath: string): string {
  return join(userDataPath, 'profiles', profileId, 'orca-data.json')
}

export function getOrcaProfileStateDatabaseFile(profileId: string, userDataPath: string): string {
  return profileStateDatabaseFile(join(userDataPath, 'profiles', profileId))
}

export type ProfileStateOfflineLocation = {
  dataFile: string
  databaseFile: string
  profileId: string
}

export function getActiveProfileStateLocation(
  userDataPath: string,
  selectedProfileId?: string
): ProfileStateOfflineLocation | undefined {
  const indexPath = join(userDataPath, 'orca-profile-index.json')
  const candidates = [indexPath, `${indexPath}.bak`].filter(existsSync)
  if (candidates.length === 0) {
    return undefined
  }
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(candidate, 'utf-8'))
      if (!isRecord(parsed) || !Array.isArray(parsed.profiles)) {
        continue
      }
      const profileId = selectedProfileId ?? parsed.activeProfileId
      if (
        typeof profileId === 'string' &&
        /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(profileId) &&
        parsed.profiles.some((profile) => isRecord(profile) && profile.id === profileId)
      ) {
        return {
          dataFile: getOrcaProfileDataFile(profileId, userDataPath),
          databaseFile: getOrcaProfileStateDatabaseFile(profileId, userDataPath),
          profileId
        }
      }
    } catch {
      // Try the index backup before failing closed.
    }
  }
  throw new ProfileStateRecoveryCommandError(
    'runtime_error',
    `Could not resolve ${selectedProfileId ?? 'active'} profile from index ${indexPath}`
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
