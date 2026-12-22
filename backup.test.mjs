import test from "node:test";
import assert from "node:assert/strict";
import {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  backupCounts,
  backupFileName,
  buildBackup,
  parseAndValidateBackup,
  serializeBackup
} from "./backup.js";

const now = "2026-12-12T10:00:00.000Z";

function validSnapshot() {
  return {
    accounts: [{ id: "account-1", name: "Сбербанк", kind: "bankCard", valueMode: "balance", value: 1, createdAt: now, updatedAt: now }],
    categories: [
      { id: "category-task", name: "Личное", type: "task", system: true, createdAt: now, updatedAt: now },
      { id: "category-payment", name: "Кредит", type: "payment", system: true, createdAt: now, updatedAt: now }
    ],
    taskTags: [{ id: "tag-important", name: "Важная дата", marker: "★", system: true, createdAt: now, updatedAt: now }],
    entries: [
      {
        id: "entry-task", seriesId: null, type: "task", title: "День рождения Анны", date: "2026-12-12",
        startTime: "10:05", endTime: "11:40",
        categoryId: "category-task", taskTagId: "tag-important", accountId: null, amount: null, note: "Позвонить маме",
        recurrence: { frequency: "none", interval: 1, weekDays: [], monthMode: "dayOfMonth", endMode: "never", endDate: "", endCount: null },
        createdAt: now, updatedAt: now
      },
      {
        id: "entry-payment", seriesId: "entry-payment", type: "payment", title: "Кредит № 1", date: "2026-12-15",
        startTime: "", endTime: "",
        categoryId: "category-payment", taskTagId: null, accountId: "account-1", amount: 12300, note: "",
        recurrence: { frequency: "monthly", interval: 1, weekDays: [], monthMode: "dayOfMonth", endMode: "never", endDate: "", endCount: null },
        createdAt: now, updatedAt: now
      }
    ],
    seriesExceptions: [{
      id: "entry-payment|2027-01-15", seriesId: "entry-payment", occurrenceDate: "2027-01-15", action: "delete", data: null,
      createdAt: now, updatedAt: now
    }],
    settings: [
      { key: "onboardingDismissed", value: true },
      { key: "profileName", value: "Анна" },
      { key: "profileTheme", value: "olive" },
      { key: "profileAvatar", value: "data:image/jpeg;base64,dGVzdA==" }
    ],
    metadata: [{ key: "ignored", value: true }]
  };
}

function validBackup() {
  return buildBackup(validSnapshot(), "2.8.0-entry-time-selected-date", 2, now);
}

test("полный экспорт и импорт сохраняет значимые данные и правила повторов", () => {
  const source = validSnapshot();
  const backup = validBackup();
  const parsed = parseAndValidateBackup(serializeBackup(backup), 2);
  for (const key of ["accounts", "categories", "taskTags", "entries", "seriesExceptions", "settings"]) {
    assert.deepEqual(parsed.data[key], source[key]);
  }
  assert.equal(parsed.backup.format, BACKUP_FORMAT);
  assert.equal(parsed.backup.formatVersion, BACKUP_FORMAT_VERSION);
  assert.equal("metadata" in parsed.data, false);
});

test("JSON сохраняет русские символы и формирует понятное имя файла", () => {
  const text = serializeBackup(validBackup());
  assert.match(text, /День рождения Анны/);
  assert.match(text, /Позвонить маме/);
  assert.equal(backupFileName(new Date(2026, 11, 12)), "masha-calendar-backup-2026-12-12.json");
});

test("экспорт и импорт нормализуют старую задачу без метки и времени", () => {
  const source = validSnapshot();
  delete source.entries[0].taskTagId;
  delete source.entries[0].startTime;
  delete source.entries[0].endTime;
  const backup = buildBackup(source, "2.8.0-entry-time-selected-date", 2, now);
  assert.equal(backup.data.entries[0].taskTagId, null);
  assert.equal(backup.data.entries[0].startTime, "");
  assert.equal(backup.data.entries[0].endTime, "");
  assert.doesNotThrow(() => parseAndValidateBackup(serializeBackup(backup), 2));

  const oldBackup = validBackup();
  delete oldBackup.data.entries[0].startTime;
  delete oldBackup.data.entries[0].endTime;
  const parsed = parseAndValidateBackup(JSON.stringify(oldBackup), 2);
  assert.equal(parsed.data.entries[0].startTime, "");
  assert.equal(parsed.data.entries[0].endTime, "");
});

test("счётчики описывают состав резервной копии", () => {
  assert.deepEqual(backupCounts(validBackup().data), {
    accounts: 1, categories: 2, taskTags: 1, entries: 2, seriesExceptions: 1, settings: 4
  });
});

test("повреждённый JSON отклоняется", () => {
  assert.throws(() => parseAndValidateBackup("{", 2), /корректной резервной копией JSON/);
});

test("чужой формат и неподдерживаемые версии отклоняются", () => {
  const foreign = validBackup();
  foreign.format = "foreign";
  assert.throws(() => parseAndValidateBackup(JSON.stringify(foreign), 2), /другого приложения/);

  const formatVersion = validBackup();
  formatVersion.formatVersion = 99;
  assert.throws(() => parseAndValidateBackup(JSON.stringify(formatVersion), 2), /Версия формата/);

  const schemaVersion = validBackup();
  schemaVersion.schemaVersion = 99;
  assert.throws(() => parseAndValidateBackup(JSON.stringify(schemaVersion), 2), /Версия данных/);
});

test("отсутствующий раздел и неверные типы отклоняются", () => {
  const missing = validBackup();
  delete missing.data.entries;
  assert.throws(() => parseAndValidateBackup(JSON.stringify(missing), 2), /entries/);

  const wrongType = validBackup();
  wrongType.data.accounts[0].value = "1";
  assert.throws(() => parseAndValidateBackup(JSON.stringify(wrongType), 2), /должно содержать число/);
});

test("неполный или обратный интервал времени отклоняется", () => {
  const missingEnd = validBackup();
  missingEnd.data.entries[0].endTime = "";
  assert.throws(() => parseAndValidateBackup(JSON.stringify(missingEnd), 2), /и начало, и окончание/);

  const reversed = validBackup();
  reversed.data.entries[0].startTime = "12:00";
  reversed.data.entries[0].endTime = "11:59";
  assert.throws(() => parseAndValidateBackup(JSON.stringify(reversed), 2), /окончание должно быть позже/);
});

test("повторы идентификаторов и повреждённые ссылки отклоняются", () => {
  const duplicate = validBackup();
  duplicate.data.accounts.push({ ...duplicate.data.accounts[0] });
  assert.throws(() => parseAndValidateBackup(JSON.stringify(duplicate), 2), /повторяется значение/);

  const brokenAccount = validBackup();
  brokenAccount.data.entries[1].accountId = "missing-account";
  assert.throws(() => parseAndValidateBackup(JSON.stringify(brokenAccount), 2), /не найден счёт/);

  const brokenSeries = validBackup();
  brokenSeries.data.seriesExceptions[0].seriesId = "missing-series";
  assert.throws(() => parseAndValidateBackup(JSON.stringify(brokenSeries), 2), /не найдена исходная последовательность/);
});
