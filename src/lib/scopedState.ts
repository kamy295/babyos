export type ScopedRecord<T> = {
  scopeKey: string;
} & T;

export function createScopeKey(
  familyId: string | null | undefined,
  babyId: string | null | undefined,
): string {
  return `${familyId ?? ""}:${babyId ?? ""}`;
}

export function isMatchingScope<T extends { scopeKey: string }>(
  record: T | null,
  activeScopeKey: string,
): record is T {
  return record !== null && record.scopeKey === activeScopeKey;
}

export function getScopedArray<T>(
  record: ScopedRecord<{ items: T[] }> | null,
  activeScopeKey: string,
  empty: T[],
): T[] {
  return isMatchingScope(record, activeScopeKey) ? record.items : empty;
}

export function shouldApplyScopedResult(
  requestScopeKey: string,
  currentScopeKey: string,
  isAborted = false,
): boolean {
  return !isAborted && requestScopeKey === currentScopeKey;
}

export function shouldShowProductionUnavailableFeatures(
  isProduction: boolean = import.meta.env.PROD,
): boolean {
  return !isProduction;
}
