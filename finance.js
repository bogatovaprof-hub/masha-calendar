const DEBT_ACCOUNT_KINDS = new Set(["creditCard", "loan"]);

export function uniqueOccurrences(occurrences) {
  const seen = new Set();
  return occurrences.filter((item) => {
    if (!item.occurrenceKey) return true;
    if (seen.has(item.occurrenceKey)) return false;
    seen.add(item.occurrenceKey);
    return true;
  });
}

export function summarizeFinance(occurrences) {
  const cents = { income: 0, expense: 0, payment: 0 };
  uniqueOccurrences(occurrences).forEach((item) => {
    if (!(item.type in cents)) return;
    const amount = Number(item.amount);
    if (Number.isFinite(amount)) cents[item.type] += toCents(amount);
  });
  return {
    income: fromCents(cents.income),
    expense: fromCents(cents.expense),
    payment: fromCents(cents.payment),
    free: fromCents(cents.income - cents.expense - cents.payment)
  };
}

export function filterOccurrencesByAccount(occurrences, accountId) {
  if (!accountId) return [...occurrences];
  return occurrences.filter((item) => item.accountId === accountId);
}

export function groupExpensesByCategory(occurrences, resolveName = () => "") {
  const totals = new Map();
  uniqueOccurrences(occurrences)
    .filter((item) => item.type === "expense")
    .forEach((item) => {
      const amount = Number(item.amount);
      if (!Number.isFinite(amount)) return;
      totals.set(item.categoryId, (totals.get(item.categoryId) || 0) + toCents(amount));
    });
  return [...totals.entries()]
    .map(([categoryId, value]) => ({ categoryId, name: resolveName(categoryId) || "Без статьи", value: fromCents(value) }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "ru"));
}

export function accountValueMode(kind) {
  return DEBT_ACCOUNT_KINDS.has(kind) ? "debt" : "balance";
}

export function isReferenceUsed(snapshot, field, id) {
  if (!id) return false;
  if (snapshot.entries.some((item) => item[field] === id)) return true;
  return snapshot.seriesExceptions.some((item) => item.action === "modify" && item.data?.[field] === id);
}

export function parseMoney(value) {
  const number = Number(String(value).replace(",", "."));
  return Number.isFinite(number) ? fromCents(toCents(number)) : null;
}

function toCents(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100);
}

function fromCents(value) {
  return value / 100;
}
