import assert from "node:assert/strict";
import { describeRecurrence, expandEntries, getOccurrenceDates, normalizeRecurrence } from "./recurrence.js";

function entry(date, recurrence) {
  return { id: "series-1", date, title: "Проверка", type: "task", recurrence };
}

assert.deepEqual(getOccurrenceDates(entry("2027-01-31", { frequency: "monthly", interval: 1 }), "2027-01-01", "2027-05-31"), [
  "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"
]);

assert.deepEqual(getOccurrenceDates(entry("2028-01-31", { frequency: "monthly", interval: 1 }), "2028-01-01", "2028-03-31"), [
  "2028-01-31", "2028-02-29", "2028-03-31"
]);

assert.deepEqual(getOccurrenceDates(entry("2027-01-30", { frequency: "monthly", interval: 1 }), "2027-01-01", "2027-04-30"), [
  "2027-01-30", "2027-02-28", "2027-03-30", "2027-04-30"
]);

assert.deepEqual(getOccurrenceDates(entry("2028-01-29", { frequency: "monthly", interval: 1 }), "2028-01-01", "2028-03-31"), [
  "2028-01-29", "2028-02-29", "2028-03-29"
]);

assert.deepEqual(getOccurrenceDates(entry("2028-02-29", { frequency: "yearly", interval: 1 }), "2028-01-01", "2032-12-31"), [
  "2028-02-29", "2029-02-28", "2030-02-28", "2031-02-28", "2032-02-29"
]);

assert.deepEqual(getOccurrenceDates(entry("2028-02-29", { frequency: "yearly", interval: 2 }), "2028-01-01", "2034-12-31"), [
  "2028-02-29", "2030-02-28", "2032-02-29", "2034-02-28"
]);

assert.deepEqual(getOccurrenceDates(entry("2027-01-10", { frequency: "monthly", interval: 2, monthMode: "lastDay" }), "2027-01-01", "2027-07-31"), [
  "2027-01-10", "2027-03-31", "2027-05-31", "2027-07-31"
]);

assert.deepEqual(getOccurrenceDates(entry("2027-01-04", { frequency: "weekly", interval: 2, weekDays: [1, 3, 5] }), "2027-01-01", "2027-02-01"), [
  "2027-01-04", "2027-01-06", "2027-01-08", "2027-01-18", "2027-01-20", "2027-01-22", "2027-02-01"
]);

assert.deepEqual(getOccurrenceDates(entry("2027-01-01", { frequency: "daily", interval: 3, endMode: "count", endCount: 4 }), "2027-01-01", "2027-02-01"), [
  "2027-01-01", "2027-01-04", "2027-01-07", "2027-01-10"
]);

assert.deepEqual(getOccurrenceDates(entry("2027-01-01", { frequency: "daily", interval: 2, endMode: "date", endDate: "2027-01-07" }), "2027-01-01", "2027-02-01"), [
  "2027-01-01", "2027-01-03", "2027-01-05", "2027-01-07"
]);

assert.deepEqual(getOccurrenceDates(entry("2027-01-08", { frequency: "workdays", interval: 1 }), "2027-01-01", "2027-01-15"), [
  "2027-01-08", "2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15"
]);

assert.deepEqual(getOccurrenceDates(entry("2027-01-08", { frequency: "workdays", interval: 2 }), "2027-01-01", "2027-01-20"), [
  "2027-01-08", "2027-01-12", "2027-01-14", "2027-01-18", "2027-01-20"
]);

assert.deepEqual(getOccurrenceDates(entry("2027-01-10", { frequency: "workdays", interval: 1, endMode: "count", endCount: 3 }), "2027-01-01", "2027-01-20"), [
  "2027-01-11", "2027-01-12", "2027-01-13"
]);

const series = entry("2027-01-01", { frequency: "daily", interval: 1 });
const expanded = expandEntries([series], [
  { id: "deleted", seriesId: "series-1", occurrenceDate: "2027-01-02", action: "delete" },
  { id: "changed", seriesId: "series-1", occurrenceDate: "2027-01-03", action: "modify", data: { ...series, title: "Изменено", date: "2027-01-05" } }
], "2027-01-01", "2027-01-05");
assert.deepEqual(expanded.map((item) => [item.displayDate, item.title]), [
  ["2027-01-01", "Проверка"], ["2027-01-04", "Проверка"], ["2027-01-05", "Изменено"], ["2027-01-05", "Проверка"]
]);

assert.equal(normalizeRecurrence({ frequency: "daily", interval: 0 }).interval, 1);
assert.equal(normalizeRecurrence({ frequency: "workdays" }).frequency, "workdays");
assert.equal(normalizeRecurrence({ frequency: "weekly", weekDays: [1, 1, 8, 3] }).weekDays.join(","), "1,3");
assert.match(describeRecurrence({ frequency: "weekly", interval: 1, weekDays: [1, 5] }), /пн, пт/);
assert.equal(describeRecurrence({ frequency: "workdays", interval: 1 }), "Каждый рабочий день");

const timeOrdered = expandEntries([
  { ...entry("2027-01-15", { frequency: "none" }), id: "late", title: "Поздно", startTime: "18:30", endTime: "19:00" },
  { ...entry("2027-01-15", { frequency: "none" }), id: "all-day", title: "Без времени", startTime: "", endTime: "" },
  { ...entry("2027-01-15", { frequency: "none" }), id: "early", title: "Рано", startTime: "09:05", endTime: "09:45" }
], [], "2027-01-15", "2027-01-15");
assert.deepEqual(timeOrdered.map((item) => item.title), ["Без времени", "Рано", "Поздно"]);

const timedSeries = {
  ...entry("2027-01-15", { frequency: "daily", interval: 1, endMode: "count", endCount: 2 }),
  id: "timed-series",
  startTime: "09:05",
  endTime: "09:45"
};
const timedOccurrences = expandEntries([timedSeries], [], "2027-01-15", "2027-01-16");
assert.deepEqual(timedOccurrences.map((item) => [item.displayDate, item.startTime, item.endTime]), [
  ["2027-01-15", "09:05", "09:45"],
  ["2027-01-16", "09:05", "09:45"]
]);

const bulkEntries = Array.from({ length: 10000 }, (_, index) => ({
  id: `bulk-${index}`,
  type: "task",
  title: `Запись ${index}`,
  date: `2027-01-${String((index % 28) + 1).padStart(2, "0")}`,
  recurrence: { frequency: "none" }
}));
const bulkStarted = performance.now();
const bulkResult = expandEntries(bulkEntries, [], "2027-01-01", "2027-01-31");
const bulkElapsed = Math.round(performance.now() - bulkStarted);
assert.equal(bulkResult.length, 10000);
assert.ok(bulkElapsed < 5000, `10 000 записей обработаны слишком медленно: ${bulkElapsed} мс`);

console.log(`recurrence tests: PASS; 10 000 records: ${bulkElapsed} ms`);
