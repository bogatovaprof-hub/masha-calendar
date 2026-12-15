import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

test("HTML не содержит повторных id", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test("офлайн-оболочка содержит все исполняемые модули", () => {
  const worker = readFileSync(new URL("./service-worker.js", import.meta.url), "utf8");
  for (const file of ["app.js", "db.js", "backup.js", "finance.js", "recurrence.js"]) {
    assert.equal(existsSync(new URL(`./${file}`, import.meta.url)), true, `Отсутствует ${file}`);
    assert.match(worker, new RegExp(`\\./${file.replace(".", "\\.")}`), `${file} отсутствует в APP_SHELL`);
  }
});

test("справочники сгруппированы в четыре закрытых блока", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const accordions = [...html.matchAll(/<details\b[^>]*\bdata-directory-accordion\b[^>]*>/g)].map((match) => match[0]);
  assert.equal(accordions.length, 4);
  assert.equal(accordions.every((tag) => !/\bopen\b/.test(tag)), true);
});
