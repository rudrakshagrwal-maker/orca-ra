import { eraseRpcMethods, type RpcAnyMethodDeclaration } from '../core'

let methods: Promise<readonly RpcAnyMethodDeclaration[]> | undefined
let activateSearch: (() => Promise<void>) | undefined

export function setSessionSearchRpcActivation(activate: () => Promise<void>): void {
  activateSearch = activate
}

export function loadSessionSearchMethods(
  name: string
): Promise<readonly RpcAnyMethodDeclaration[]> {
  if (!name.startsWith('aiVault.')) {
    return Promise.resolve([])
  }
  methods ??= load().catch((error) => {
    methods = undefined
    throw error
  })
  return methods
}

async function load(): Promise<readonly RpcAnyMethodDeclaration[]> {
  const { AI_VAULT_METHODS } = await import('./history/ai-vault')
  return eraseRpcMethods(AI_VAULT_METHODS).map((method) => ({
    ...method,
    handler: async (params, context) => {
      // Admission and permission checks run before a request can activate desktop indexing.
      if (method.name === 'aiVault.searchSessions') {
        await activateSearch?.()
      }
      return method.handler(params, context)
    }
  }))
}
