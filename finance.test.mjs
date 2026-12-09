import assert from "node:assert/strict";
import test from "node:test";
import {
  accountValueMode,
  filterOccurrencesByAccount,
  groupExpensesByCategory,
  isReferenceUsed,
  parseMoney,
  summarizeFinance
} from "./finance.js";

test("финансовые операции фильтруются по выбранному счёту", () => {
  const occurrences = [
    { occurrenceKey: "1", type: "income", accountId: "sber", amount: 100 },
    { occurrenceKey: "2", type: "expense", accountId: "tbank", amount: 40 },
    { occurrenceKey: "3", type: "payment", accountId: "sber", amount: 20 },
    { occurrenceKey: "4", type: "task", accountId: null }
  ];
  assert.deepEqual(filterOccurrencesByAccount(occurrences, "sber").map((item) => item.occurrenceKey), ["1", "3"]);
  assert.deepEqual(filterOccurrencesByAccount(occurrences, null), occurrences);
});

test("финансовая сводка считает суммы с копейками, нулём и крупным значением", () => {
  const result = summarizeFinance([
    { occurrenceKey: "income-1", type: "income", amount: 1000000000.55 },
    { occurrenceKey: "expense-1", type: "expense", amount: 0 },
    { occurrenceKey: "expense-2", type: "expense", amount: 200.25 },
    { occurrenceKey: "payment-1", type: "payment", amount: 300.1 }
  ]);
  assert.deepEqual(result, { income: 1000000000.55, expense: 200.25, payment: 300.1, free: 999999500.2 });
});

test("один повтор не учитывается дважды при совпадающем occurrenceKey", () => {
  const result = summarizeFinance([
    { occurrenceKey: "series|2026-12-10", type: "expense", amount: 500 },
    { occurrenceKey: "series|2026-12-10", type: "expense", amount: 500 }
  ]);
  assert.equal(result.expense, 500);
});

test("расходы группируются по статьям и сортируются по сумме", () => {
  const rows = groupExpensesByCategory([
    { occurrenceKey: "1", type: "expense", categoryId: "food", amount: 120.5 },
    { occurrenceKey: "2", type: "expense", categoryId: "taxi", amount: 400 },
    { occurrenceKey: "3", type: "expense", categoryId: "food", amount: 79.5 },
    { occurrenceKey: "4", type: "payment", categoryId: "loan", amount: 999 }
  ], (id) => ({ food: "Еда", taxi: "Такси" })[id]);
  assert.deepEqual(rows, [
    { categoryId: "taxi", name: "Такси", value: 400 },
    { categoryId: "food", name: "Еда", value: 200 }
  ]);
});

test("тип счёта определяет остаток или задолженность", () => {
  assert.equal(accountValueMode("bankCard"), "balance");
  assert.equal(accountValueMode("cash"), "balance");
  assert.equal(accountValueMode("other"), "balance");
  assert.equal(accountValueMode("creditCard"), "debt");
  assert.equal(accountValueMode("loan"), "debt");
});

test("использование счёта и статьи учитывает записи и исключения серии", () => {
  const snapshot = {
    entries: [{ accountId: "account-a", categoryId: "category-a" }],
    seriesExceptions: [{ action: "modify", data: { accountId: "account-b", categoryId: "category-b" } }]
  };
  assert.equal(isReferenceUsed(snapshot, "accountId", "account-a"), true);
  assert.equal(isReferenceUsed(snapshot, "accountId", "account-b"), true);
  assert.equal(isReferenceUsed(snapshot, "categoryId", "category-a"), true);
  assert.equal(isReferenceUsed(snapshot, "categoryId", "category-b"), true);
  assert.equal(isReferenceUsed(snapshot, "accountId", "account-free"), false);
});

test("денежный ввод принимает точку и запятую, но отклоняет нечисловое значение", () => {
  assert.equal(parseMoney("12.34"), 12.34);
  assert.equal(parseMoney("12,34"), 12.34);
  assert.equal(parseMoney("0"), 0);
  assert.equal(parseMoney("не число"), null);
});
