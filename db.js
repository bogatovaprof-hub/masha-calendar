export const DB_NAME = "masha-calendar";
export const DB_VERSION = 2;
export const APP_VERSION = "2.10.0-payment-time-directories";

export const STORES = Object.freeze({
  accounts: "accounts",
  categories: "categories",
  taskTags: "taskTags",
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

const DEFAULT_TASK_TAGS = Object.freeze([
  { id: "task-tag-important-date", name: "Важная дата", marker: "★", system: true }
]);

const LEGACY_BIRTHDAY_CATEGORY_ID = "category-task-birthday";
const PERSONAL_CATEGORY_ID = "category-task-personal";
const IMPORTANT_DATE_TAG_ID = "task-tag-important-date";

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

      ensureStore(database, transaction, STORES.taskTags, { keyPath: "id" });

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
    const initialData = createInitialData();
    const database = await openDatabase();
    const transaction = database.transaction(
      [STORES.accounts, STORES.categories, STORES.taskTags, STORES.settings, STORES.metadata],
      "readwrite"
    );

    putCollection(transaction.objectStore(STORES.accounts), initialData.accounts);
    putCollection(transaction.objectStore(STORES.categories), initialData.categories);
    putCollection(transaction.objectStore(STORES.taskTags), initialData.taskTags);
    putCollection(transaction.objectStore(STORES.settings), initialData.settings);
    putCollection(transaction.objectStore(STORES.metadata), initialData.metadata);
    await transactionDone(transaction);
  } else {
    await migrateLegacyBirthdayData();
    await putOne(STORES.metadata, { key: "schemaVersion", value: DB_VERSION });
    await putOne(STORES.metadata, { key: "appVersion", value: APP_VERSION });
  }
  return getFoundationSnapshot();
}

export async function getFoundationSnapshot() {
  const [accounts, categories, taskTags, entries, seriesExceptions, settings, metadata] = await Promise.all([
    getAll(STORES.accounts),
    getAll(STORES.categories),
    getAll(STORES.taskTags),
    getAll(STORES.entries),
    getAll(STORES.seriesExceptions),
    getAll(STORES.settings),
    getAll(STORES.metadata)
  ]);
  return { accounts, categories, taskTags, entries, seriesExceptions, settings, metadata };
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

export async function replaceDatabaseData(data) {
  const database = await openDatabase();
  const storeNames = Object.values(STORES);
  const transaction = database.transaction(storeNames, "readwrite");
  try {
    storeNames.forEach((storeName) => transaction.objectStore(storeName).clear());
    putCollection(transaction.objectStore(STORES.accounts), data.accounts);
    putCollection(transaction.objectStore(STORES.categories), data.categories);
    putCollection(transaction.objectStore(STORES.taskTags), data.taskTags);
    putCollection(transaction.objectStore(STORES.entries), data.entries);
    putCollection(transaction.objectStore(STORES.seriesExceptions), data.seriesExceptions);
    putCollection(transaction.objectStore(STORES.settings), data.settings);
    const now = new Date().toISOString();
    putCollection(transaction.objectStore(STORES.metadata), [
      { key: "schemaVersion", value: DB_VERSION },
      { key: "appVersion", value: APP_VERSION },
      { key: "initializedAt", value: now },
      { key: "initialized", value: true },
      { key: "restoredAt", value: now }
    ]);
  } catch (error) {
    transaction.abort();
    throw error;
  }
  await transactionDone(transaction);
  return getFoundationSnapshot();
}

export async function resetDatabaseData() {
  const database = await openDatabase();
  const storeNames = Object.values(STORES);
  const transaction = database.transaction(storeNames, "readwrite");
  const initialData = createInitialData();
  try {
    storeNames.forEach((storeName) => transaction.objectStore(storeName).clear());
    putCollection(transaction.objectStore(STORES.accounts), initialData.accounts);
    putCollection(transaction.objectStore(STORES.categories), initialData.categories);
    putCollection(transaction.objectStore(STORES.taskTags), initialData.taskTags);
    putCollection(transaction.objectStore(STORES.settings), initialData.settings);
    putCollection(transaction.objectStore(STORES.metadata), initialData.metadata);
  } catch (error) {
    transaction.abort();
    throw error;
  }
  await transactionDone(transaction);
  return getFoundationSnapshot();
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

async function migrateLegacyBirthdayData() {
  const database = await openDatabase();
  const transaction = database.transaction(
    [STORES.categories, STORES.taskTags, STORES.entries, STORES.seriesExceptions],
    "readwrite"
  );
  const now = new Date().toISOString();
  const taskTagStore = transaction.objectStore(STORES.taskTags);
  const taskTagRequest = taskTagStore.get(IMPORTANT_DATE_TAG_ID);
  taskTagRequest.onsuccess = () => {
    if (!taskTagRequest.result) taskTagStore.put({ ...DEFAULT_TASK_TAGS[0], createdAt: now, updatedAt: now });
  };
  transaction.objectStore(STORES.categories).delete(LEGACY_BIRTHDAY_CATEGORY_ID);

  const entries = transaction.objectStore(STORES.entries).openCursor();
  entries.onsuccess = () => {
    const cursor = entries.result;
    if (!cursor) return;
    if (cursor.value.type === "task" && cursor.value.categoryId === LEGACY_BIRTHDAY_CATEGORY_ID) {
      cursor.update({ ...cursor.value, categoryId: PERSONAL_CATEGORY_ID, taskTagId: IMPORTANT_DATE_TAG_ID, updatedAt: now });
    }
    cursor.continue();
  };

  const exceptions = transaction.objectStore(STORES.seriesExceptions).openCursor();
  exceptions.onsuccess = () => {
    const cursor = exceptions.result;
    if (!cursor) return;
    const item = cursor.value;
    if (item.action === "modify" && item.data?.type === "task" && item.data.categoryId === LEGACY_BIRTHDAY_CATEGORY_ID) {
      cursor.update({
        ...item,
        data: { ...item.data, categoryId: PERSONAL_CATEGORY_ID, taskTagId: IMPORTANT_DATE_TAG_ID },
        updatedAt: now
      });
    }
    cursor.continue();
  };
  await transactionDone(transaction);
}

function ensureStore(database, transaction, name, options) {
  if (database.objectStoreNames.contains(name)) return transaction.objectStore(name);
  return database.createObjectStore(name, options);
}

function createInitialData() {
  const now = new Date().toISOString();
  return {
    accounts: DEFAULT_ACCOUNTS.map((item) => ({ ...item, createdAt: now, updatedAt: now })),
    categories: DEFAULT_CATEGORIES.map((item) => ({ ...item, createdAt: now, updatedAt: now })),
    taskTags: DEFAULT_TASK_TAGS.map((item) => ({ ...item, createdAt: now, updatedAt: now })),
    settings: [{ key: "onboardingDismissed", value: false }],
    metadata: [
      { key: "schemaVersion", value: DB_VERSION },
      { key: "appVersion", value: APP_VERSION },
      { key: "initializedAt", value: now },
      { key: "initialized", value: true }
    ]
  };
}

function putCollection(store, items) {
  items.forEach((item) => store.put(item));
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
