import { useCallback } from 'react'
import { bulkWorkerImpact, hasNewBulkWorkers } from './terminal/terminal-tab-bulk-actions'
import { useConfirmationDialog } from './confirmation-dialog-context'
import { translate } from '@/i18n/i18n'
import {
  BULK_TAB_CLOSE_COPY as COPY,
  closeTabsAfterConfirmation,
  type BulkTabCloseScope
} from '../../../shared/bulk-tab-close-confirmation'

export function useBulkTabCloseConfirmation(worktreeId: string | null) {
  const confirm = useConfirmationDialog()
  return useCallback(
    (
      scope: BulkTabCloseScope,
      selectTabIds: () => string[],
      closeTabs: (tabIds: string[]) => void
    ): void => {
      const impact = (ids: string[]) =>
        scope === 'editors' || !worktreeId ? null : bulkWorkerImpact(worktreeId, ids)
      const request = (select: () => string[]) => {
        const initial = impact(select())
        void closeTabsAfterConfirmation(
          select,
          () => {
            const titles = {
              others: translate('components.tab.bar.bulkClose.others', COPY.title.others),
              right: translate('components.tab.bar.bulkClose.right', COPY.title.right),
              left: translate('components.tab.bar.bulkClose.left', COPY.title.left),
              editors: translate('components.tab.bar.bulkClose.editors', COPY.title.editors)
            }
            return confirm({
              title: titles[scope],
              description: !initial?.workers.size
                ? translate('components.tab.bar.bulkClose.description', COPY.description)
                : `Closing these tabs stops ${initial.label ?? 'their running agents'}. Pinned tabs stay open.`,
              confirmLabel: translate('components.tab.bar.bulkClose.confirm', COPY.confirm),
              cancelVariant: 'ghost',
              confirmVariant: 'destructive'
            })
          },
          (ids) => {
            const latest = impact(ids)
            if (initial && latest && hasNewBulkWorkers(initial.workers, latest.workers)) {
              request(() => selectTabIds().filter((id) => ids.includes(id)))
              return
            }
            closeTabs(ids)
          }
        )
      }
      request(selectTabIds)
    },
    [confirm, worktreeId]
  )
}
