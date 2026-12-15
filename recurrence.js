const DAY_MS = 86400000;
const WEEKDAY_SHORT = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];

export function normalizeRecurrence(value = {}) {
  const frequency = ["daily", "workdays", "weekly", "monthly", "yearly"].includes(value.frequency)
    ? value.frequency
    : "none";
  const interval = clampInteger(value.interval, 1, 999, 1);
  const weekDays = [...new Set((value.weekDays || [])
    .map(Number)
    .filter((day) => Number.isInteger(day) && day >= 1 && day <= 7))].sort((a, b) => a - b);
  const monthMode = value.monthMode === "lastDay" ? "lastDay" : "dayOfMonth";
  const endMode = ["date", "count"].includes(value.endMode) ? value.endMode : "never";
  const endDate = endMode === "date" && isDateString(value.endDate) ? value.endDate : "";
  const endCount = endMode === "count" ? clampInteger(value.endCount, 1, 9999, 1) : null;

  return { frequency, interval, weekDays, monthMode, endMode, endDate, endCount };
}

export function getOccurrenceDates(entry, rangeStart, rangeEnd) {
  if (!isDateString(entry?.date) || !isDateString(rangeStart) || !isDateString(rangeEnd) || rangeStart > rangeEnd) return [];
  const recurrence = normalizeRecurrence(entry.recurrence);
  if (recurrence.frequency === "none") {
    return entry.date >= rangeStart && entry.date <= rangeEnd ? [entry.date] : [];
  }

  const result = [];
  let position = 0;
  for (const date of recurrenceCandidates(entry.date, recurrence)) {
    position += 1;
    if (recurrence.endMode === "count" && position > recurrence.endCount) break;
    if (recurrence.endMode === "date" && date > recurrence.endDate) break;
    if (date > rangeEnd) break;
    if (date >= rangeStart) result.push(date);
    if (position >= 200000) break;
  }
  return result;
}

export function expandEntries(entries, exceptions, rangeStart, rangeEnd) {
  const exceptionMap = new Map((exceptions || []).map((item) => [`${item.seriesId}|${item.occurrenceDate}`, item]));
  const result = [];

  for (const entry of entries || []) {
    const recurrence = normalizeRecurrence(entry.recurrence);
    if (recurrence.frequency === "none") {
      if (isDateString(entry.date) && entry.date >= rangeStart && entry.date <= rangeEnd) {
        result.push(toOccurrence(entry, entry.date, entry.date, false, false));
      }
      continue;
    }
    const dates = getOccurrenceDates(entry, rangeStart, rangeEnd);
    for (const date of dates) {
      const exception = exceptionMap.get(`${entry.id}|${date}`);
      if (exception) continue;
      result.push(toOccurrence(entry, date, date, false, true));
    }
  }

  for (const exception of exceptions || []) {
    if (exception.action !== "modify" || !exception.data || !isDateString(exception.data.date)) continue;
    if (exception.data.date < rangeStart || exception.data.date > rangeEnd) continue;
    result.push(toOccurrence(
      { ...exception.data, id: exception.seriesId, seriesId: exception.seriesId },
      exception.occurrenceDate,
      exception.data.date,
      true,
      true
    ));
  }

  return result.sort((a, b) => (
    a.displayDate.localeCompare(b.displayDate)
    || String(a.startTime || "").localeCompare(String(b.startTime || ""))
    || String(a.createdAt || "").localeCompare(String(b.createdAt || ""))
    || compareText(String(a.title || ""), String(b.title || ""))
  ));
}

export function describeRecurrence(value) {
  const recurrence = normalizeRecurrence(value);
  if (recurrence.frequency === "none") return "Не повторяется";

  let text = "";
  if (recurrence.frequency === "daily") {
    text = recurrence.interval === 1 ? "Каждый календарный день" : `Каждые ${recurrence.interval} кал. дн.`;
  } else if (recurrence.frequency === "workdays") {
    text = recurrence.interval === 1 ? "Каждый рабочий день" : `Каждые ${recurrence.interval} раб. дн.`;
  } else if (recurrence.frequency === "weekly") {
    const days = recurrence.weekDays.length ? `: ${recurrence.weekDays.map((day) => WEEKDAY_SHORT[day - 1]).join(", ")}` : "";
    text = recurrence.interval === 1 ? `Каждую неделю${days}` : `Каждые ${recurrence.interval} нед.${days}`;
  } else if (recurrence.frequency === "monthly") {
    const mode = recurrence.monthMode === "lastDay" ? ", в последний день" : "";
    text = recurrence.interval === 1 ? `Каждый месяц${mode}` : `Каждые ${recurrence.interval} мес.${mode}`;
  } else {
    text = recurrence.interval === 1 ? "Каждый год" : `Каждые ${recurrence.interval} г.`;
  }

  if (recurrence.endMode === "date") text += `, до ${formatShortDate(recurrence.endDate)}`;
  if (recurrence.endMode === "count") text += `, ${recurrence.endCount} повтор.`;
  return text;
}

export function formatShortDate(value) {
  if (!isDateString(value)) return "";
  const [year, month, day] = value.split("-");
  return `${day}.${month}.${year}`;
}

export function formatLongDate(value) {
  if (!isDateString(value)) return "";
  return capitalize(new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(parseDate(value)));
}

export function addDays(value, amount) {
  const date = parseDate(value);
  date.setUTCDate(date.getUTCDate() + amount);
  return formatDate(date);
}

export function isDateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
  const date = parseDate(value);
  return formatDate(date) === value;
}

function* recurrenceCandidates(startDate, recurrence) {
  if (recurrence.frequency === "workdays") {
    let candidate = isWorkDay(startDate) ? startDate : nextWorkDay(startDate);
    while (true) {
      yield candidate;
      for (let step = 0; step < recurrence.interval; step += 1) candidate = nextWorkDay(candidate);
    }
  }

  yield startDate;
  if (recurrence.frequency === "daily") {
    for (let index = 1; ; index += 1) yield addDays(startDate, index * recurrence.interval);
    return;
  }

  if (recurrence.frequency === "weekly") {
    const startWeekDay = mondayWeekDay(startDate);
    const selected = recurrence.weekDays.length ? recurrence.weekDays : [startWeekDay];
    const weekStart = addDays(startDate, -(startWeekDay - 1));
    for (let block = 0; ; block += recurrence.interval) {
      for (const weekDay of selected) {
        const candidate = addDays(weekStart, block * 7 + weekDay - 1);
        if (candidate > startDate) yield candidate;
      }
    }
  }

  if (recurrence.frequency === "monthly") {
    const start = parseDate(startDate);
    const sourceDay = start.getUTCDate();
    for (let index = 1; ; index += 1) {
      const monthIndex = start.getUTCMonth() + index * recurrence.interval;
      const year = start.getUTCFullYear() + Math.floor(monthIndex / 12);
      const month = ((monthIndex % 12) + 12) % 12;
      const day = recurrence.monthMode === "lastDay" ? daysInMonth(year, month) : Math.min(sourceDay, daysInMonth(year, month));
      yield formatDate(new Date(Date.UTC(year, month, day)));
    }
  }

  if (recurrence.frequency === "yearly") {
    const start = parseDate(startDate);
    const month = start.getUTCMonth();
    const sourceDay = start.getUTCDate();
    for (let index = 1; ; index += 1) {
      const year = start.getUTCFullYear() + index * recurrence.interval;
      const day = Math.min(sourceDay, daysInMonth(year, month));
      yield formatDate(new Date(Date.UTC(year, month, day)));
    }
  }
}

function isWorkDay(value) {
  const day = parseDate(value).getUTCDay();
  return day >= 1 && day <= 5;
}

function nextWorkDay(value) {
  let candidate = addDays(value, 1);
  while (!isWorkDay(candidate)) candidate = addDays(candidate, 1);
  return candidate;
}

function toOccurrence(entry, sourceDate, displayDate, isException, isRecurring) {
  return {
    ...entry,
    sourceDate,
    displayDate,
    occurrenceDate: sourceDate,
    occurrenceKey: `${entry.id}@${sourceDate}`,
    isRecurring,
    isException
  };
}

function parseDate(value) {
  const [year, month, day] = String(value).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDate(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function mondayWeekDay(value) {
  const day = parseDate(value).getUTCDay();
  return day === 0 ? 7 : day;
}

function daysInMonth(year, zeroBasedMonth) {
  return new Date(Date.UTC(year, zeroBasedMonth + 1, 0)).getUTCDate();
}

function clampInteger(value, minimum, maximum, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number >= minimum && number <= maximum ? number : fallback;
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function capitalize(value) {
  return value ? value[0].toLocaleUpperCase("ru") + value.slice(1) : "";
}
