import type { HttpLinkActionDestinations } from '@/lib/browser/navigation/http-link-destinations'
import { useAppStore } from '@/store/index'

export function isHtmlFilePath(filePath: string): boolean {
  return /\.html?$/i.test(filePath)
}

export function localHtmlFileDestinations(): HttpLinkActionDestinations {
  return useAppStore.getState().settings?.openLinksInApp === true
    ? { primary: 'orca', alternate: 'system' }
    : { primary: 'system', alternate: 'orca' }
}
