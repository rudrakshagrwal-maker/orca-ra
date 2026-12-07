import { useMemo } from 'react'
import { useAppStore } from '@/store/index'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host'
import {
  readDroppedHostPath,
  type DroppedHostPath
} from '../host-selection/add-repo-wsl-host-folder-picker'

/** Paths the store modal was opened with; hosted mode never carries them. */
export function useAddRepoDialogModalPaths(hosted: boolean): {
  droppedLocalPath: string
  droppedHostPath: DroppedHostPath | null
  preferredHostId: ExecutionHostId | null
  sessionName: string
} {
  const droppedLocalPath = useAppStore((s) =>
    !hosted && typeof s.modalData.droppedLocalPath === 'string' ? s.modalData.droppedLocalPath : ''
  )
  // A Windows drive folder refused by a WSL host, reopened here for this computer.
  const addOnThisComputerPath = useAppStore((s) =>
    !hosted && typeof s.modalData.addOnThisComputerPath === 'string'
      ? s.modalData.addOnThisComputerPath
      : ''
  )
  const droppedHostPathData = useAppStore((s) => (hosted ? undefined : s.modalData.droppedHostPath))
  const sessionHostId = useAppStore((s) => (hosted ? undefined : s.modalData.sessionHostId))
  const sessionName = useAppStore((s) => s.modalData.sessionName)
  const droppedHostPath = useMemo(
    () => readDroppedHostPath({ droppedHostPath: droppedHostPathData }),
    [droppedHostPathData]
  )
  return {
    droppedLocalPath: droppedLocalPath || addOnThisComputerPath,
    droppedHostPath,
    sessionName: !hosted && typeof sessionName === 'string' ? sessionName : '',
    preferredHostId:
      droppedHostPath?.hostId ??
      (addOnThisComputerPath ? LOCAL_EXECUTION_HOST_ID : null) ??
      (typeof sessionHostId === 'string' ? parseExecutionHostId(sessionHostId)?.id : null) ??
      null
  }
}
