export const PAGE_SIZE = 50;

export function pageRange(total, requestedPage) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(requestedPage, pages)) : 1;
  const start = (page - 1) * PAGE_SIZE;
  return { page, pages, start, end: Math.min(total, start + PAGE_SIZE), total };
}
