// RA: Remove unused surfaces and their startup dependencies from the lean fork.

import { RotateCcw } from 'lucide-react'
import { useState } from 'react'
import type { Repo } from '../../../../../../shared/repo-types'
import type { RepoIcon } from '../../../../../../shared/repo-icon'
import {
  DEFAULT_REPO_BADGE_COLOR,
  normalizeRepoBadgeColor
} from '../../../../../../shared/repo-badge-color'
import { Button } from '../../../ui/button'
import { Label } from '../../../ui/label'
import { RepoIconGlyph, getRepoLucideIconOptions } from '../../../repo/repo-icon'

import { RepositoryIconColorSection } from './RepositoryIconColorSection'
import { RepositoryIconTabs } from './RepositoryIconTabs'

import { useTranslate, type Translate } from '@/i18n/use-translate'

function getRepositoryIconLabel(repoIcon: RepoIcon | null | undefined, t: Translate): string {
  if (repoIcon?.type === 'image') {
    if (repoIcon.source === 'github') {
      return t('auto.components.settings.RepositoryIconPicker.githubAvatar', 'GitHub avatar')
    }
    return (
      repoIcon.label ??
      t('auto.components.settings.RepositoryIconPicker.customImage', 'Custom image')
    )
  }
  if (repoIcon?.type === 'emoji') {
    return t('auto.components.settings.RepositoryIconPicker.emojiDescription', '{{emoji}} emoji', {
      emoji: repoIcon.emoji
    })
  }
  if (repoIcon?.type === 'lucide') {
    const label =
      getRepoLucideIconOptions().find((option) => option.name === repoIcon.name)?.label ??
      t('auto.components.repo.repo.icon.bed2674f9d', 'Folder')
    return t(
      'auto.components.settings.RepositoryIconPicker.lucideDescription',
      '{{label}} icon with repo color',
      { label }
    )
  }
  return t('auto.components.settings.RepositoryIconPicker.folderIcon', 'Folder icon')
}

export function RepositoryIconPicker({
  repo,
  updateRepo
}: {
  repo: Repo
  updateRepo: (repoId: string, updates: Partial<Repo>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null)

  const selectedLucideName = repo.repoIcon?.type === 'lucide' ? repo.repoIcon.name : null
  const selectedEmoji = repo.repoIcon?.type === 'emoji' ? repo.repoIcon.emoji : ''
  const selectedBadgeColor = normalizeRepoBadgeColor(repo.badgeColor) ?? DEFAULT_REPO_BADGE_COLOR
  const initialTab =
    repo.repoIcon?.type === 'emoji' ? 'emoji' : repo.repoIcon?.type === 'lucide' ? 'icon' : 'avatar'

  const imageSrc = repo.repoIcon?.type === 'image' ? repo.repoIcon.src : null
  const currentIconLabel = getRepositoryIconLabel(
    imageSrc && imageSrc === failedImageSrc ? null : repo.repoIcon,
    t
  )

  const setIcon = (repoIcon: RepoIcon | null) => updateRepo(repo.id, { repoIcon })
  const setBadgeColor = (badgeColor: string) => updateRepo(repo.id, { badgeColor })

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <Label className="text-sm font-semibold">
            {t('auto.components.settings.RepositoryIconPicker.43bf3709dd', 'Repo icon')}
          </Label>
          <div className="mt-1 truncate text-xs text-muted-foreground">{currentIconLabel}</div>
        </div>
        <div
          className="flex shrink-0"
          onErrorCapture={() => setFailedImageSrc(imageSrc)}
          onLoadCapture={() => setFailedImageSrc(null)}
        >
          <RepoIconGlyph
            key={imageSrc}
            repoIcon={repo.repoIcon}
            color={selectedBadgeColor}
            className="size-10 rounded-md border border-border/70 bg-muted/30"
            iconClassName={imageSrc && imageSrc !== failedImageSrc ? undefined : 'size-5'}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-2"
          onClick={() => setIcon(null)}
        >
          <RotateCcw className="size-3.5" />
          {t('auto.components.settings.RepositoryIconPicker.549d126081', 'Reset')}
        </Button>
      </div>

      <RepositoryIconTabs
        initialTab={initialTab}
        selectedLucideName={selectedLucideName}
        selectedEmoji={selectedEmoji}
        onSetIcon={setIcon}
      />

      <RepositoryIconColorSection badgeColor={repo.badgeColor} onBadgeColorChange={setBadgeColor} />
    </div>
  )
}
