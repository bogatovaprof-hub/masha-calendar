export const BACKUP_FORMAT = "masha-calendar-backup";
export const BACKUP_FORMAT_VERSION = 1;

const DATA_KEYS = Object.freeze([
  "accounts",
  "categories",
  "taskTags",
  "entries",
  "seriesExceptions",
  "settings"
]);
const ENTRY_TYPES = new Set(["task", "income", "expense", "payment"]);
const ACCOUNT_KINDS = new Set(["bankCard", "creditCard", "loan", "cash", "other"]);
const VALUE_MODES = new Set(["balance", "debt"]);
const RECURRENCE_FREQUENCIES = new Set(["none", "daily", "workdays", "weekly", "monthly", "yearly"]);
const RECURRENCE_END_MODES = new Set(["never", "date", "count"]);

export function buildBackup(snapshot, appVersion, schemaVersion, exportedAt = new Date().toISOString()) {
  const data = normalizeBackupData(Object.fromEntries(DATA_KEYS.map((key) => [key, cloneJson(snapshot[key] || [])])));
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion,
    appVersion,
    exportedAt,
    data
  };
}

export function serializeBackup(backup) {
  return `${JSON.stringify(backup, null, 2)}\n`;
}

export function backupFileName(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `masha-calendar-backup-${year}-${month}-${day}.json`;
}

export function parseAndValidateBackup(text, supportedSchemaVersion) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error("Файл не является корректной резервной копией JSON.");
  }
  assertPlainObject(backup, "резервная копия");
  if (backup.format !== BACKUP_FORMAT) throw new Error("Выбран файл другого приложения или неизвестного формата.");
  if (backup.formatVersion !== BACKUP_FORMAT_VERSION) throw new Error("Версия формата резервной копии не поддерживается.");
  if (backup.schemaVersion !== supportedSchemaVersion) throw new Error("Версия данных резервной копии не поддерживается этой версией программы.");
  assertString(backup.appVersion, "версия программы");
  assertIsoDate(backup.exportedAt, "дата создания резервной копии");
  assertPlainObject(backup.data, "данные резервной копии");
  for (const key of DATA_KEYS) {
    if (!Array.isArray(backup.data[key])) throw new Error(`Раздел «${key}» отсутствует или имеет неверный тип.`);
  }
  const data = normalizeBackupData(backup.data);

  validateAccounts(data.accounts);
  validateCategories(data.categories);
  validateTaskTags(data.taskTags);
  validateEntries(data.entries, "запись");
  validateExceptions(data.seriesExceptions);
  validateSettings(data.settings);
  validateReferences(data);

  return {
    backup: { ...cloneJson(backup), data: cloneJson(data) },
    data: cloneJson(data)
  };
}

export function backupCounts(data) {
  return {
    accounts: data.accounts.length,
    categories: data.categories.length,
    taskTags: data.taskTags.length,
    entries: data.entries.length,
    seriesExceptions: data.seriesExceptions.length,
    settings: data.settings.length
  };
}

function validateAccounts(items) {
  assertUnique(items, "id", "счетов");
  items.forEach((item, index) => {
    assertPlainObject(item, `счёт ${index + 1}`);
    assertId(item.id, `идентификатор счёта ${index + 1}`);
    assertString(item.name, `название счёта ${index + 1}`);
    if (!ACCOUNT_KINDS.has(item.kind)) throw new Error(`У счёта «${item.name}» указан неизвестный тип.`);
    if (!VALUE_MODES.has(item.valueMode)) throw new Error(`У счёта «${item.name}» указан неизвестный режим суммы.`);
    assertFiniteNumber(item.value, `сумма счёта «${item.name}»`);
    assertTimestamps(item);
  });
}

function validateCategories(items) {
  assertUnique(items, "id", "статей");
  items.forEach((item, index) => {
    assertPlainObject(item, `статья ${index + 1}`);
    assertId(item.id, `идентификатор статьи ${index + 1}`);
    assertString(item.name, `название статьи ${index + 1}`);
    if (!ENTRY_TYPES.has(item.type)) throw new Error(`У статьи «${item.name}» указан неизвестный раздел.`);
    if (typeof item.system !== "boolean") throw new Error(`У статьи «${item.name}» неверно указан системный признак.`);
    assertTimestamps(item);
  });
}

function validateTaskTags(items) {
  assertUnique(items, "id", "меток задач");
  items.forEach((item, index) => {
    assertPlainObject(item, `метка ${index + 1}`);
    assertId(item.id, `идентификатор метки ${index + 1}`);
    assertString(item.name, `название метки ${index + 1}`);
    assertString(item.marker, `символ метки ${index + 1}`);
    if (typeof item.system !== "boolean") throw new Error(`У метки «${item.name}» неверно указан системный признак.`);
    assertTimestamps(item);
  });
}

function validateEntries(items, label) {
  assertUnique(items, "id", `${label === "запись" ? "записей" : "изменённых записей"}`);
  items.forEach((item, index) => validateEntry(item, `${label} ${index + 1}`));
}

function validateEntry(item, label) {
  assertPlainObject(item, label);
  assertId(item.id, `идентификатор: ${label}`);
  if (!ENTRY_TYPES.has(item.type)) throw new Error(`У ${label} указан неизвестный тип.`);
  assertString(item.title, `название: ${label}`);
  assertDateString(item.date, `дата: ${label}`);
  validateTimeRange(item.startTime, item.endTime, label);
  assertId(item.categoryId, `статья: ${label}`);
  assertNullableId(item.taskTagId, `метка: ${label}`);
  assertNullableId(item.accountId, `счёт: ${label}`);
  if (item.type === "task") {
    if (item.amount !== null) throw new Error(`У задачи «${item.title}» сумма должна быть пустой.`);
  } else {
    assertFiniteNumber(item.amount, `сумма: ${label}`);
    if (item.amount <= 0) throw new Error(`Сумма у записи «${item.title}» должна быть больше нуля.`);
  }
  if (typeof item.note !== "string") throw new Error(`У ${label} неверный тип заметки.`);
  assertNullableId(item.seriesId, `последовательность: ${label}`);
  validateRecurrence(item.recurrence, label);
  assertTimestamps(item);
}

function validateRecurrence(value, label) {
  assertPlainObject(value, `правило повтора: ${label}`);
  if (!RECURRENCE_FREQUENCIES.has(value.frequency)) throw new Error(`У ${label} неизвестная периодичность.`);
  if (!Number.isInteger(value.interval) || value.interval < 1 || value.interval > 999) throw new Error(`У ${label} неверный интервал повтора.`);
  if (!Array.isArray(value.weekDays) || value.weekDays.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) throw new Error(`У ${label} неверно указаны дни недели.`);
  if (new Set(value.weekDays).size !== value.weekDays.length) throw new Error(`У ${label} повторяются дни недели.`);
  if (!["dayOfMonth", "lastDay"].includes(value.monthMode)) throw new Error(`У ${label} неверный режим месяца.`);
  if (!RECURRENCE_END_MODES.has(value.endMode)) throw new Error(`У ${label} неверно указано окончание повтора.`);
  if (value.endMode === "date") assertDateString(value.endDate, `дата окончания: ${label}`);
  if (value.endMode !== "date" && value.endDate !== "") throw new Error(`У ${label} лишняя дата окончания.`);
  if (value.endMode === "count" && (!Number.isInteger(value.endCount) || value.endCount < 1 || value.endCount > 9999)) throw new Error(`У ${label} неверное количество повторов.`);
  if (value.endMode !== "count" && value.endCount !== null) throw new Error(`У ${label} лишнее количество повторов.`);
}

function validateExceptions(items) {
  assertUnique(items, "id", "исключений повторов");
  items.forEach((item, index) => {
    const label = `исключение ${index + 1}`;
    assertPlainObject(item, label);
    assertId(item.id, `идентификатор: ${label}`);
    assertId(item.seriesId, `последовательность: ${label}`);
    assertDateString(item.occurrenceDate, `дата: ${label}`);
    if (!["delete", "modify"].includes(item.action)) throw new Error(`У ${label} неизвестное действие.`);
    if (item.action === "delete" && item.data !== null) throw new Error(`У удалённого ${label} не должно быть данных.`);
    if (item.action === "modify") validateEntry(item.data, `изменённая запись в ${label}`);
    assertTimestamps(item);
  });
}

function validateSettings(items) {
  assertUnique(items, "key", "настроек");
  items.forEach((item, index) => {
    assertPlainObject(item, `настройка ${index + 1}`);
    assertString(item.key, `ключ настройки ${index + 1}`);
    if (!("value" in item)) throw new Error(`У настройки «${item.key}» отсутствует значение.`);
  });
}

function validateReferences(data) {
  const accounts = new Set(data.accounts.map((item) => item.id));
  const categoryTypes = new Map(data.categories.map((item) => [item.id, item.type]));
  const taskTags = new Set(data.taskTags.map((item) => item.id));
  const entries = new Map(data.entries.map((item) => [item.id, item]));

  const checkEntry = (item, label) => {
    if (!categoryTypes.has(item.categoryId)) throw new Error(`У ${label} не найдена статья «${item.categoryId}».`);
    if (categoryTypes.get(item.categoryId) !== item.type) throw new Error(`Статья у ${label} относится к другому разделу.`);
    if (item.type === "task") {
      if (item.accountId !== null) throw new Error(`У задачи «${item.title}» не должно быть счёта.`);
      if (item.taskTagId !== null && !taskTags.has(item.taskTagId)) throw new Error(`У задачи «${item.title}» не найдена метка.`);
    } else {
      if (!accounts.has(item.accountId)) throw new Error(`У записи «${item.title}» не найден счёт.`);
      if (item.taskTagId !== null) throw new Error(`У финансовой записи «${item.title}» не должно быть метки задачи.`);
    }
  };
  data.entries.forEach((item) => checkEntry(item, `записи «${item.title}»`));
  data.seriesExceptions.forEach((item) => {
    const series = entries.get(item.seriesId);
    if (!series) throw new Error(`У исключения «${item.id}» не найдена исходная последовательность.`);
    if (series.recurrence.frequency === "none") throw new Error(`Исключение «${item.id}» относится к неповторяющейся записи.`);
    if (item.action === "modify") checkEntry(item.data, `изменённой записи «${item.data.title}»`);
  });
}

function assertUnique(items, key, label) {
  const values = new Set();
  for (const item of items) {
    const value = item?.[key];
    if (values.has(value)) throw new Error(`В разделе ${label} повторяется значение «${String(value)}».`);
    values.add(value);
  }
}

function assertPlainObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Поле «${label}» имеет неверный тип.`);
}

function assertId(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`Поле «${label}» должно содержать идентификатор.`);
}

function assertNullableId(value, label) {
  if (value !== null) assertId(value, label);
}

function assertString(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`Поле «${label}» должно содержать текст.`);
}

function assertFiniteNumber(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Поле «${label}» должно содержать число.`);
}

function assertDateString(value, label) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) throw new Error(`Поле «${label}» должно содержать дату в формате ГГГГ-ММ-ДД.`);
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}` !== value) throw new Error(`Поле «${label}» содержит несуществующую дату.`);
}

function assertIsoDate(value, label) {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw new Error(`Поле «${label}» содержит неверную дату.`);
}

function validateTimeRange(startTime, endTime, label) {
  if (typeof startTime !== "string" || typeof endTime !== "string") throw new Error(`У ${label} неверный тип времени.`);
  if (Boolean(startTime) !== Boolean(endTime)) throw new Error(`У ${label} должны быть указаны и начало, и окончание.`);
  if (!startTime) return;
  if (!isTimeString(startTime) || !isTimeString(endTime)) throw new Error(`У ${label} время должно быть указано в формате ЧЧ:ММ.`);
  if (endTime <= startTime) throw new Error(`У ${label} окончание должно быть позже начала.`);
}

function isTimeString(value) {
  if (!/^\d{2}:\d{2}$/.test(value)) return false;
  const [hours, minutes] = value.split(":").map(Number);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

function assertTimestamps(item) {
  assertIsoDate(item.createdAt, "дата создания");
  assertIsoDate(item.updatedAt, "дата изменения");
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeBackupData(value) {
  const data = Object.fromEntries(DATA_KEYS.map((key) => [key, cloneJson(value[key] || [])]));
  data.entries = data.entries.map(normalizeExportedEntry);
  data.seriesExceptions = data.seriesExceptions.map((item) => (
    item.action === "modify" && item.data ? { ...item, data: normalizeExportedEntry(item.data) } : item
  ));
  return data;
}

function normalizeExportedEntry(item) {
  return {
    ...item,
    seriesId: item.seriesId ?? null,
    startTime: item.startTime ?? "",
    endTime: item.endTime ?? "",
    taskTagId: item.taskTagId ?? null,
    accountId: item.accountId ?? null,
    amount: item.amount ?? null,
    note: item.note ?? ""
  };
}
