import { useLocalSearchParams } from 'expo-router'
import { PageRouteUnavailableScreen } from '../../../src/mobile-web-shell/PageRouteUnavailableScreen'
import { firstParam } from '../../../src/navigation/route-param-reader'

export default function MobileAutomationsRoute() {
  const params = useLocalSearchParams<{ hostId?: string | string[] }>()
  return <PageRouteUnavailableScreen hostId={firstParam(params.hostId)} />
}
