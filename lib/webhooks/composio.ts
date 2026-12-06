/** Where Composio puts the connected account id depends on the webhook version, so look in each. */
export function connectedAccountIdFrom(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null) return null
  const record = raw as Record<string, unknown>
  const candidates = [
    pick(record.data, "connected_account_id"),
    pick(record.data, "id"),
    pick(pick(record.data, "connected_account"), "id"),
    pick(record.metadata, "connected_account_id"),
  ]
  return candidates.find((value): value is string => typeof value === "string" && value.length > 0) ?? null
}

function pick(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined
}

export function eventType(raw: unknown): string | null {
  const type = pick(raw, "type")
  return typeof type === "string" ? type : null
}
