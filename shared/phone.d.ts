export function normalizeIndianPhone(input: unknown): string | null;
export function indianMobileDigits(input: unknown): string | null;
export function matchesMemberSearch(
  member: { name?: string; phone?: unknown } | null | undefined,
  input: unknown,
  options?: { partialPhone?: boolean },
): boolean;
export function toChatId(input: unknown): string | null;
