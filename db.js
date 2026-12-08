export const DB_NAME = "masha-calendar";
export const DB_VERSION = 1;
export const APP_VERSION = "2.4.0-separated-plans-money";

export const STORES = Object.freeze({
  accounts: "accounts",
  categories: "categories",
  entries: "entries",
  seriesExceptions: "seriesExceptions",
  settings: "settings",
  metadata: "metadata"
});

const DEFAULT_ACCOUNTS = Object.freeze([
  { id: "account-sber", name: "Сбербанк", kind: "bankCard", valueMode: "balance", value: 1, createdAt: null, updatedAt: null },
  { id: "account-tbank", name: "Т‑Банк", kind: "bankCard", valueMode: "balance", value: 1, createdAt: null, updatedAt: null },
  { id: "account-credit-card", name: "Кредитная карта", kind: "creditCard", valueMode: "debt", value: 1, createdAt: null, updatedAt: null },
  { id: "account-loan-1", name: "Кредит № 1", kind: "loan", valueMode: "debt", value: 1, createdAt: null, updatedAt: null },
  { id: "account-loan-2", name: "Кредит № 2", kind: "loan", valueMode: "debt", value: 1, createdAt: null, updatedAt: null }
]);

const DEFAULT_CATEGORIES = Object.freeze([
  { id: "category-task-personal", name: "Личное", type: "task", system: true },
  { id: "category-task-birthday", name: "День рождения", type: "task", system: true },
  { id: "category-income-advance", name: "Аванс", type: "income", system: true },
  { id: "category-income-salary", name: "Зарплата", type: "income", system: true },
  { id: "category-income-bonus", name: "Премия", type: "income", system: true },
  { id: "category-income-other", name: "Прочие поступления", type: "income", system: true },
  { id: "category-expense-food", name: "Еда", type: "expense", system: true },
  { id: "category-expense-transit", name: "Проезд", type: "expense", system: true },
  { id: "category-expense-taxi", name: "Такси", type: "expense", system: true },
  { id: "category-expense-gym", name: "Спортзал", type: "expense", system: true },
  { id: "category-expense-clothes", name: "Одежда", type: "expense", system: true },
  { id: "category-expense-cosmetics", name: "Косметика", type: "expense", system: true },
  { id: "category-payment-loan", name: "Кредит", type: "payment", system: true },
  { id: "category-payment-card", name: "Кредитная карта", type: "payment", system: true },
  { id: "category-payment-other", name: "Прочие обязательные платежи", type: "payment", system: true }
]);

let databasePromise = null;

export function openDatabase() {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      const transaction = request.transaction;

      const accounts = ensureStore(database, transaction, STORES.accounts, { keyPath: "id" });
      ensureIndex(accounts, "kind", "kind");

      const categories = ensureStore(database, transaction, STORES.categories, { keyPath: "id" });
      ensureIndex(categories, "type", "type");

      const entries = ensureStore(database, transaction, STORES.entries, { keyPath: "id" });
      ensureIndex(entries, "date", "date");
      ensureIndex(entries, "type", "type");
      ensureIndex(entries, "seriesId", "seriesId");

      const exceptions = ensureStore(database, transaction, STORES.seriesExceptions, { keyPath: "id" });
      ensureIndex(exceptions, "seriesId", "seriesId");
      ensureIndex(exceptions, "occurrenceDate", "occurrenceDate");

      ensureStore(database, transaction, STORES.settings, { keyPath: "key" });
      ensureStore(database, transaction, STORES.metadata, { keyPath: "key" });

      transaction.onerror = () => reject(transaction.error || new Error("Не удалось обновить структуру локальной базы"));
    };

    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error || new Error("Не удалось открыть локальную базу"));
    request.onblocked = () => reject(new Error("Обновление локальной базы заблокировано другой вкладкой"));
  });
  return databasePromise;
}

export async function initializeDatabase() {
  const initialized = await getOne(STORES.metadata, "initialized");
  if (!initialized) {
    const now = new Date().toISOString();
    const accounts = DEFAULT_ACCOUNTS.map((item) => ({ ...item, createdAt: now, updatedAt: now }));
    const categories = DEFAULT_CATEGORIES.map((item) => ({ ...item, createdAt: now, updatedAt: now }));
    const database = await openDatabase();
    const transaction = database.transaction(
      [STORES.accounts, STORES.categories, STORES.settings, STORES.metadata],
      "readwrite"
    );

    accounts.forEach((item) => transaction.objectStore(STORES.accounts).put(item));
    categories.forEach((item) => transaction.objectStore(STORES.categories).put(item));
    transaction.objectStore(STORES.settings).put({ key: "onboardingDismissed", value: false });
    transaction.objectStore(STORES.metadata).put({ key: "schemaVersion", value: DB_VERSION });
    transaction.objectStore(STORES.metadata).put({ key: "appVersion", value: APP_VERSION });
    transaction.objectStore(STORES.metadata).put({ key: "initializedAt", value: now });
    transaction.objectStore(STORES.metadata).put({ key: "initialized", value: true });
    await transactionDone(transaction);
  } else {
    const birthdayCategory = DEFAULT_CATEGORIES.find((item) => item.id === "category-task-birthday");
    const existingBirthdayCategory = await getOne(STORES.categories, birthdayCategory.id);
    if (!existingBirthdayCategory) {
      const now = new Date().toISOString();
      await putOne(STORES.categories, { ...birthdayCategory, createdAt: now, updatedAt: now });
    }
    await putOne(STORES.metadata, { key: "appVersion", value: APP_VERSION });
  }
  return getFoundationSnapshot();
}

export async function getFoundationSnapshot() {
  const [accounts, categories, entries, seriesExceptions, settings, metadata] = await Promise.all([
    getAll(STORES.accounts),
    getAll(STORES.categories),
    getAll(STORES.entries),
    getAll(STORES.seriesExceptions),
    getAll(STORES.settings),
    getAll(STORES.metadata)
  ]);
  return { accounts, categories, entries, seriesExceptions, settings, metadata };
}

export async function getAll(storeName) {
  const database = await openDatabase();
  const transaction = database.transaction(storeName, "readonly");
  const request = transaction.objectStore(storeName).getAll();
  const result = await requestDone(request);
  await transactionDone(transaction);
  return result;
}

export async function getOne(storeName, key) {
  const database = await openDatabase();
  const transaction = database.transaction(storeName, "readonly");
  const request = transaction.objectStore(storeName).get(key);
  const result = await requestDone(request);
  await transactionDone(transaction);
  return result;
}

export async function putOne(storeName, value) {
  const database = await openDatabase();
  const transaction = database.transaction(storeName, "readwrite");
  transaction.objectStore(storeName).put(value);
  await transactionDone(transaction);
  return value;
}

export async function deleteOne(storeName, key) {
  const database = await openDatabase();
  const transaction = database.transaction(storeName, "readwrite");
  transaction.objectStore(storeName).delete(key);
  await transactionDone(transaction);
}

export async function deleteEntrySeries(entryId) {
  const database = await openDatabase();
  const transaction = database.transaction([STORES.entries, STORES.seriesExceptions], "readwrite");
  transaction.objectStore(STORES.entries).delete(entryId);
  const index = transaction.objectStore(STORES.seriesExceptions).index("seriesId");
  const request = index.openKeyCursor(IDBKeyRange.only(entryId));
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    transaction.objectStore(STORES.seriesExceptions).delete(cursor.primaryKey);
    cursor.continue();
  };
  await transactionDone(transaction);
}

function ensureStore(database, transaction, name, options) {
  if (database.objectStoreNames.contains(name)) return transaction.objectStore(name);
  return database.createObjectStore(name, options);
}

function ensureIndex(store, name, keyPath) {
  if (!store.indexNames.contains(name)) store.createIndex(name, keyPath, { unique: false });
}

function requestDone(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Ошибка чтения локальных данных"));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error("Операция с локальной базой отменена"));
    transaction.onerror = () => reject(transaction.error || new Error("Ошибка записи локальных данных"));
  });
}
