import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

test("HTML не содержит повторных id", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test("личное название и изображение предпросмотра заданы во всех метаданных", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const manifest = JSON.parse(readFileSync(new URL("./manifest.webmanifest", import.meta.url), "utf8"));
  assert.match(html, /<title>Мой личный календарь<\/title>/);
  assert.match(html, /name="apple-mobile-web-app-title" content="Мой календарь"/);
  assert.match(html, /property="og:title" content="Мой личный календарь"/);
  assert.match(html, /property="og:image" content="https:\/\/bogatova-cfo\.ru\/mini-calendar\/calendar-preview\.png"/);
  assert.equal(existsSync(new URL("./calendar-preview.png", import.meta.url)), true);
  assert.equal(manifest.name, "Мой личный календарь");
  assert.equal(manifest.short_name, "Мой календарь");
  const worker = readFileSync(new URL("./service-worker.js", import.meta.url), "utf8");
  assert.doesNotMatch(worker, /calendar-preview\.png/);
});

test("иконки iPhone и PWA имеют нужные размеры и безопасный цельный фон", () => {
  const sizes = [
    ["apple-touch-icon.png", 180],
    ["icon-192.png", 192],
    ["icon-512.png", 512]
  ];
  for (const [file, expected] of sizes) {
    const png = readFileSync(new URL(`./${file}`, import.meta.url));
    assert.equal(png.toString("ascii", 1, 4), "PNG", `${file}: неверный формат`);
    assert.equal(png.readUInt32BE(16), expected, `${file}: неверная ширина`);
    assert.equal(png.readUInt32BE(20), expected, `${file}: неверная высота`);
  }
  const svg = readFileSync(new URL("./icon.svg", import.meta.url), "utf8");
  assert.match(svg, /<rect width="512" height="512" fill="#76556f"\/>/);
  assert.doesNotMatch(svg, /<rect width="512" height="512" rx=/);
});

test("мобильные поля не вызывают автоматическое увеличение iOS", () => {
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  assert.match(css, /-webkit-text-size-adjust:\s*100%/);
  assert.match(css, /\.field input, \.field select, \.field textarea\s*\{[^}]*font-size:\s*1rem/s);
  assert.match(css, /\.reference-field input, \.reference-field select\s*\{[^}]*font-size:\s*1rem/s);
  assert.match(css, /\.entry-screen\s*\{[^}]*width:\s*100%[^}]*max-width:\s*520px/s);
});

test("офлайн-оболочка содержит все исполняемые модули", () => {
  const worker = readFileSync(new URL("./service-worker.js", import.meta.url), "utf8");
  for (const file of ["app.js", "db.js", "backup.js", "finance.js", "profile.js", "recurrence.js"]) {
    assert.equal(existsSync(new URL(`./${file}`, import.meta.url)), true, `Отсутствует ${file}`);
    assert.match(worker, new RegExp(`\\./${file.replace(".", "\\.")}`), `${file} отсутствует в APP_SHELL`);
  }
});

test("профиль, темы и локальная защита доступны в настройках", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  for (const id of ["profileNameInput", "profilePhotoInput", "themeOptions", "configurePasswordButton", "firstProfileDialog", "unlockDialog"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /value="plum"/);
  assert.match(html, /value="masculine"/);
  assert.match(html, /value="olive"/);
});

test("справочники сгруппированы в четыре закрытых блока", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const accordions = [...html.matchAll(/<details\b[^>]*\bdata-directory-accordion\b[^>]*>/g)].map((match) => match[0]);
  assert.equal(accordions.length, 4);
  assert.equal(accordions.every((tag) => !/\bopen\b/.test(tag)), true);
});
