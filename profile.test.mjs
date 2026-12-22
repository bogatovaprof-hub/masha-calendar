import test from "node:test";
import assert from "node:assert/strict";
import {
  createPasswordRecord,
  greetingForHour,
  isPasswordRecord,
  normalizeProfileName,
  normalizeProfileTheme,
  profileInitial,
  verifyPasswordRecord
} from "./profile.js";

test("приветствие соответствует локальному часу", () => {
  assert.equal(greetingForHour(4), "Доброй ночи");
  assert.equal(greetingForHour(5), "Доброе утро");
  assert.equal(greetingForHour(11), "Доброе утро");
  assert.equal(greetingForHour(12), "Добрый день");
  assert.equal(greetingForHour(17), "Добрый день");
  assert.equal(greetingForHour(18), "Добрый вечер");
  assert.equal(greetingForHour(22), "Добрый вечер");
  assert.equal(greetingForHour(23), "Доброй ночи");
});

test("имя профиля нормализуется, а буква формируется из первого символа", () => {
  assert.equal(normalizeProfileName("  Анна   Мария  "), "Анна Мария");
  assert.equal(profileInitial("анна"), "А");
  assert.equal(profileInitial(""), "Я");
});

test("неизвестная тема безопасно заменяется сливовой", () => {
  assert.equal(normalizeProfileTheme("olive"), "olive");
  assert.equal(normalizeProfileTheme("unknown"), "plum");
});

test("локальный пароль проверяется по производному ключу и не сохраняется открытым текстом", async () => {
  const password = crypto.randomUUID();
  const differentPassword = crypto.randomUUID();
  const record = await createPasswordRecord(password, { iterations: 1000 });
  assert.equal(isPasswordRecord(record), true);
  assert.equal(JSON.stringify(record).includes(password), false);
  assert.equal(await verifyPasswordRecord(password, record), true);
  assert.equal(await verifyPasswordRecord(differentPassword, record), false);
});

test("поврежденная запись пароля не принимается", async () => {
  assert.equal(isPasswordRecord({}), false);
  assert.equal(await verifyPasswordRecord("любой", { version: 1 }), false);
});
