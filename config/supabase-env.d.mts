export function readSupabaseConfig(env: Record<string, string | undefined>): {
  url: string
  publishableKey: string
}
