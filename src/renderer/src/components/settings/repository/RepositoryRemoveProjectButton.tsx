import { useState } from 'react'
import type { Repo } from '../../../../../shared/repo-types'
import type { SettingsProjectRemovalScope } from '../navigation/settings-project-list'
import { Button } from '../../ui/button'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { useTranslate, type Translate } from '@/i18n/use-translate'

function getRemoveProjectDescription(scope: SettingsProjectRemovalScope, t: Translate): string {
  if (scope === 'checkout') {
    return t(
      'settings.project.removeCheckoutScope',
      'Other checkouts of this project stay in Orca.'
    )
  }
  if (scope === 'split-project') {
    return t(
      'settings.project.removeSplitProjectScope',
      'Checkouts with their own settings stay in Orca.'
    )
  }
  return t('settings.project.removeAllHostsScope', 'Applies to all configured hosts.')
}

export function RepositoryRemoveProjectButton({
  repo,
  removalScope,
  forceVisible,
  removeProject
}: {
  repo: Repo
  removalScope: SettingsProjectRemovalScope
  forceVisible: boolean
  removeProject: (repoId: string) => void
}) {
  const t = useTranslate()
  const [confirmingRemove, setConfirmingRemove] = useState<string | null>(null)
  const title =
    removalScope === 'checkout'
      ? t('settings.project.removeCheckout', 'Remove checkout from Orca')
      : t('settings.project.removeFromOrca', 'Remove project from Orca')
  const filesDescription = t(
    'settings.project.removalFiles',
    'Files outside temporary VMs stay on disk.'
  )
  const description = `${getRemoveProjectDescription(removalScope, t)} ${filesDescription}`

  const handleRemoveProject = (repoId: string) => {
    if (confirmingRemove === repoId) {
      removeProject(repoId)
      setConfirmingRemove(null)
      return
    }

    setConfirmingRemove(repoId)
  }

  return (
    <SearchableSetting
      title={title}
      description={description}
      keywords={[
        repo.displayName,
        t('settings.project.removeFromOrca', 'Remove project from Orca'),
        'delete',
        'project',
        'repository'
      ]}
      className="border-t border-border"
      forceVisible={forceVisible}
    >
      <SettingsRow
        label={title}
        description={description}
        control={
          <Button
            type="button"
            variant={confirmingRemove === repo.id ? 'destructive' : 'outline'}
            size="sm"
            onClick={() => handleRemoveProject(repo.id)}
            onBlur={() => setConfirmingRemove(null)}
          >
            {confirmingRemove === repo.id
              ? t('settings.project.confirmRemoval', 'Confirm removal')
              : t('settings.project.remove', 'Remove')}
          </Button>
        }
      />
    </SearchableSetting>
  )
}
