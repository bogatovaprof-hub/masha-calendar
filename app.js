import {
  APP_VERSION,
  DB_VERSION,
  STORES,
  deleteEntrySeries,
  deleteOne,
  getFoundationSnapshot,
  initializeDatabase,
  putOne
} from "./db.js";
import {
  describeRecurrence,
  expandEntries,
  formatLongDate,
  isDateString,
  normalizeRecurrence
} from "./recurrence.js";

const TYPE_LABELS = Object.freeze({ task: "Задача", income: "Поступление", expense: "Расход", payment: "Обязательный платёж" });
const TYPE_GROUP_LABELS = Object.freeze({ task: "Задачи", income: "Поступления", expense: "Расходы", payment: "Обязательные платежи" });

const elements = {};
const dialogOpeners = new WeakMap();
let activeMonth = startOfMonth(new Date());
let selectedDate = toDateString(new Date());
let snapshot = null;
let currentOccurrence = null;
let currentEntryOpener = null;
let formContext = null;
let pendingScopeAction = null;
let updateRegistration = null;
let updateRequested = false;
let showFirstTip = false;

document.addEventListener("DOMContentLoaded", init);

async function init() {
  cacheElements();
  bindEvents();
  elements.appVersion.textContent = APP_VERSION;
  elements.schemaVersion.textContent = String(DB_VERSION);
  try {
    snapshot = await initializeDatabase();
    showFirstTip = !snapshot.settings.find((item) => item.key === "onboardingDismissed")?.value;
    renderAll();
    await prepareOfflineMode();
    elements.appShell.setAttribute("aria-busy", "false");
  } catch (error) {
    console.error("Calendar initialization failed", error);
    showFatalError(error);
  }
}

function cacheElements() {
  [
    "appShell", "updateBanner", "applyUpdateButton", "previousMonth", "nextMonth", "calendarHeading",
    "calendarGrid", "selectedDayHeading", "addForDayButton", "dayEntryList", "dayEmpty", "firstTip",
    "closeFirstTip", "globalAddButton", "schemaVersion", "accountCount", "categoryCount", "entryCount",
    "accountList", "categoryGroups", "appVersion", "fatalError", "fatalErrorMessage", "retryButton",
    "detailDialog", "detailType", "detailTitle", "detailContent", "editEntryButton", "copyEntryButton",
    "deleteEntryButton", "entryDialog", "entryDialogEyebrow", "entryDialogTitle", "entryForm", "entryType",
    "entryTitle", "entryDate", "entryCategory", "financialFields", "entryAccount", "entryAmount", "entryNote",
    "extraFieldGrid", "openNoteButton", "noteSummary", "openRepeatButton", "repeatSummary", "noteDialog",
    "noteDoneButton", "repeatDialog", "repeatDoneButton", "recurrenceError",
    "repeatBox", "repeatFrequency", "repeatIntervalField", "repeatInterval", "repeatIntervalUnit", "weekDaysField",
    "monthModeField", "repeatEndModeField", "repeatEndMode", "repeatEndDateField", "repeatEndDate",
    "repeatEndCountField", "repeatEndCount", "formError", "saveEntryButton", "scopeDialog", "scopeTitle",
    "scopeCopy", "scopeOnlyButton", "scopeSeriesButton"
  ].forEach((id) => { elements[id] = document.getElementById(id); });
}

function bindEvents() {
  elements.previousMonth.addEventListener("click", () => shiftMonth(-1));
  elements.nextMonth.addEventListener("click", () => shiftMonth(1));
  elements.calendarHeading.addEventListener("click", returnToToday);
  elements.calendarGrid.addEventListener("click", handleCalendarClick);
  elements.dayEntryList.addEventListener("click", handleEntryCardClick);
  elements.addForDayButton.addEventListener("click", () => openCreateForm(selectedDate, elements.addForDayButton));
  elements.globalAddButton.addEventListener("click", () => openCreateForm(toDateString(new Date()), elements.globalAddButton));
  elements.retryButton.addEventListener("click", () => window.location.reload());
  elements.applyUpdateButton.addEventListener("click", applyWaitingUpdate);
  elements.closeFirstTip.addEventListener("click", () => dismissFirstTip());
  elements.entryType.addEventListener("change", () => updateTypeFields());
  elements.repeatFrequency.addEventListener("change", syncRecurrenceFields);
  elements.repeatEndMode.addEventListener("change", syncRecurrenceFields);
  elements.repeatBox.addEventListener("change", updateExtraSummaries);
  elements.openNoteButton.addEventListener("click", openNoteSettings);
  elements.openRepeatButton.addEventListener("click", openRecurrenceSettings);
  elements.noteDoneButton.addEventListener("click", () => closeDialog(elements.noteDialog));
  elements.repeatDoneButton.addEventListener("click", finishRecurrenceSettings);
  elements.noteDialog.addEventListener("close", updateExtraSummaries);
  elements.repeatDialog.addEventListener("close", updateExtraSummaries);
  elements.entryForm.addEventListener("submit", saveEntryFromForm);
  elements.editEntryButton.addEventListener("click", () => requestScope("edit"));
  elements.copyEntryButton.addEventListener("click", copyCurrentOccurrence);
  elements.deleteEntryButton.addEventListener("click", () => requestScope("delete"));
  elements.scopeOnlyButton.addEventListener("click", () => resolveScope("occurrence"));
  elements.scopeSeriesButton.addEventListener("click", () => resolveScope("series"));

  document.querySelectorAll(".nav-item[data-view]").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.view));
  });
  document.querySelectorAll("[data-close-dialog]").forEach((button) => {
    button.addEventListener("click", () => closeDialog(document.getElementById(button.dataset.closeDialog)));
  });
  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("close", () => {
      if (!document.querySelector("dialog[open]")) {
        document.documentElement.classList.remove("modal-open");
        document.body.classList.remove("modal-open");
      }
      const opener = dialogOpeners.get(dialog);
      if (opener?.isConnected) opener.focus();
    });
  });
}

function renderAll() {
  renderFoundation();
  renderCalendar();
  renderSelectedDay();
  elements.firstTip.classList.toggle("is-hidden", !showFirstTip || snapshot.entries.length > 0);
}

function renderFoundation() {
  elements.accountCount.textContent = String(snapshot.accounts.length);
  elements.categoryCount.textContent = String(snapshot.categories.length);
  elements.entryCount.textContent = String(snapshot.entries.length);
  const accounts = [...snapshot.accounts].sort((a, b) => a.name.localeCompare(b.name, "ru"));
  elements.accountList.innerHTML = accounts.map((account) => `
    <article class="account-row">
      <div><strong>${escapeHtml(account.name)}</strong><br><span>${account.valueMode === "debt" ? "Задолженность" : "Остаток"}</span></div>
      <strong>${formatMoney(account.value)}</strong>
    </article>`).join("");
  elements.categoryGroups.innerHTML = Object.entries(TYPE_GROUP_LABELS).map(([type, label]) => {
    const categories = snapshot.categories.filter((category) => category.type === type);
    return `<section class="category-group"><h3>${label}</h3><div class="category-chips">${categories.map((category) => `<span class="category-chip">${escapeHtml(category.name)}</span>`).join("")}</div></section>`;
  }).join("");
}

function renderCalendar() {
  elements.calendarHeading.textContent = capitalize(new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" }).format(activeMonth));
  const range = visibleCalendarRange();
  const occurrences = expandEntries(snapshot.entries, snapshot.seriesExceptions, range.start, range.end);
  const occurrencesByDate = new Map();
  occurrences.forEach((item) => {
    const list = occurrencesByDate.get(item.displayDate) || [];
    list.push(item);
    occurrencesByDate.set(item.displayDate, list);
  });

  const year = activeMonth.getFullYear();
  const month = activeMonth.getMonth();
  const gridStart = parseLocalDate(range.start);
  const today = toDateString(new Date());
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    const dateString = toDateString(date);
    const dayOccurrences = occurrencesByDate.get(dateString) || [];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "calendar-day";
    button.dataset.date = dateString;
    button.setAttribute("aria-label", calendarDayLabel(date, dayOccurrences.length));
    if (date.getMonth() !== month || date.getFullYear() !== year) button.classList.add("is-outside");
    if (dateString === today) button.classList.add("is-today");
    if (dateString === selectedDate) button.classList.add("is-selected");
    const dayNumber = document.createElement("span");
    dayNumber.textContent = String(date.getDate());
    button.appendChild(dayNumber);
    if (dayOccurrences.length) {
      const markers = document.createElement("span");
      markers.className = "day-markers";
      [...new Set(dayOccurrences.map((item) => item.type))].slice(0, 4).forEach((type) => {
        const marker = document.createElement("span");
        marker.className = `day-marker type-${type}`;
        markers.appendChild(marker);
      });
      button.appendChild(markers);
    }
    fragment.appendChild(button);
  }
  elements.calendarGrid.replaceChildren(fragment);
}

function renderSelectedDay() {
  elements.selectedDayHeading.textContent = formatLongDate(selectedDate);
  const occurrences = expandEntries(snapshot.entries, snapshot.seriesExceptions, selectedDate, selectedDate);
  elements.dayEmpty.classList.toggle("is-hidden", occurrences.length > 0);
  elements.dayEntryList.innerHTML = occurrences.map((occurrence) => {
    const category = categoryName(occurrence.categoryId);
    const meta = [category, occurrence.isRecurring ? describeRecurrence(occurrence.recurrence) : ""].filter(Boolean).join(" · ");
    const amount = occurrence.type === "task" ? "" : formatMoney(occurrence.amount);
    return `<button class="entry-card" type="button" data-occurrence-key="${escapeHtml(occurrence.occurrenceKey)}">
      <span class="entry-type-bar type-${escapeHtml(occurrence.type)}" aria-hidden="true"></span>
      <span><strong>${escapeHtml(occurrence.title)}</strong><span class="entry-card-meta">${escapeHtml(meta || TYPE_LABELS[occurrence.type])}</span></span>
      <span class="entry-card-amount">${escapeHtml(amount)}</span>
    </button>`;
  }).join("");
}

function handleCalendarClick(event) {
  const button = event.target.closest(".calendar-day[data-date]");
  if (!button) return;
  selectedDate = button.dataset.date;
  const date = parseLocalDate(selectedDate);
  if (date.getMonth() !== activeMonth.getMonth() || date.getFullYear() !== activeMonth.getFullYear()) activeMonth = startOfMonth(date);
  renderCalendar();
  renderSelectedDay();
  elements.addForDayButton.focus();
}

function handleEntryCardClick(event) {
  const button = event.target.closest("[data-occurrence-key]");
  if (!button) return;
  const occurrence = findOccurrence(button.dataset.occurrenceKey);
  if (occurrence) openDetail(occurrence, button);
}

function findOccurrence(key) {
  const range = visibleCalendarRange();
  const start = range.start < selectedDate ? range.start : selectedDate;
  const end = range.end > selectedDate ? range.end : selectedDate;
  return expandEntries(snapshot.entries, snapshot.seriesExceptions, start, end).find((item) => item.occurrenceKey === key) || null;
}

function openDetail(occurrence, opener) {
  currentOccurrence = occurrence;
  currentEntryOpener = opener;
  elements.detailType.textContent = TYPE_LABELS[occurrence.type] || "Запись";
  elements.detailTitle.textContent = occurrence.title;
  const details = [
    ["Дата", formatLongDate(occurrence.displayDate)],
    ["Статья", categoryName(occurrence.categoryId) || "Не указана"],
    ...(occurrence.type === "task" ? [] : [["Счёт", accountName(occurrence.accountId) || "Не указан"], ["Сумма", formatMoney(occurrence.amount)]]),
    ["Повтор", describeRecurrence(occurrence.recurrence)],
    ...(occurrence.note ? [["Заметка", occurrence.note]] : [])
  ];
  elements.detailContent.innerHTML = `<dl class="detail-grid">${details.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>`;
  openDialog(elements.detailDialog, opener);
}

function openCreateForm(date, opener) {
  const initial = { type: "task", title: "", date, categoryId: firstCategoryId("task"), accountId: "", amount: "", note: "", recurrence: normalizeRecurrence() };
  formContext = { mode: "create", scope: "single", original: null };
  populateForm(initial, "Новая запись", "Добавить в календарь", true);
  openDialog(elements.entryDialog, opener);
  requestAnimationFrame(() => elements.entryTitle.focus());
}

function openEditForm(scope, opener) {
  const master = snapshot.entries.find((item) => item.id === currentOccurrence.id);
  if (!master) return;
  const source = scope === "series" ? master : { ...currentOccurrence, date: currentOccurrence.displayDate };
  formContext = { mode: "edit", scope, original: currentOccurrence };
  const formTitle = currentOccurrence.isRecurring && scope === "series" ? "Изменить последовательность" : "Изменить запись";
  populateForm(source, "Редактирование", formTitle, scope !== "occurrence");
  openDialog(elements.entryDialog, opener);
  requestAnimationFrame(() => elements.entryTitle.focus());
}

function copyCurrentOccurrence() {
  if (!currentOccurrence) return;
  const copy = { ...currentOccurrence, date: currentOccurrence.displayDate, recurrence: normalizeRecurrence() };
  closeDialog(elements.detailDialog, false);
  formContext = { mode: "copy", scope: "single", original: currentOccurrence };
  populateForm(copy, "Копия записи", "Создать копию", true);
  openDialog(elements.entryDialog, currentEntryOpener);
  requestAnimationFrame(() => elements.entryTitle.focus());
}

function populateForm(entry, eyebrow, title, allowRecurrence) {
  elements.entryForm.reset();
  elements.formError.classList.add("is-hidden");
  elements.formError.textContent = "";
  elements.entryDialogEyebrow.textContent = eyebrow;
  elements.entryDialogTitle.textContent = title;
  elements.saveEntryButton.textContent = formContext.mode === "copy" ? "Создать копию" : "Сохранить";
  elements.entryType.value = entry.type || "task";
  elements.entryTitle.value = entry.title || "";
  elements.entryDate.value = entry.date || selectedDate;
  elements.entryNote.value = entry.note || "";
  elements.entryAmount.value = entry.type === "task" ? "" : (entry.amount ?? "");
  elements.repeatBox.classList.toggle("is-hidden", !allowRecurrence);
  elements.openRepeatButton.classList.toggle("is-hidden", !allowRecurrence);
  elements.extraFieldGrid.classList.toggle("is-single", !allowRecurrence);
  updateTypeFields(entry.categoryId, entry.accountId);
  const recurrence = allowRecurrence ? normalizeRecurrence(entry.recurrence) : normalizeRecurrence();
  elements.repeatFrequency.value = recurrence.frequency;
  elements.repeatInterval.value = String(recurrence.interval);
  document.querySelectorAll('input[name="weekDay"]').forEach((input) => { input.checked = recurrence.weekDays.includes(Number(input.value)); });
  const monthMode = document.querySelector(`input[name="monthMode"][value="${recurrence.monthMode}"]`);
  if (monthMode) monthMode.checked = true;
  elements.repeatEndMode.value = recurrence.endMode;
  elements.repeatEndDate.value = recurrence.endDate || "";
  elements.repeatEndCount.value = String(recurrence.endCount || 1);
  syncRecurrenceFields();
  updateExtraSummaries();
}

function updateTypeFields(preferredCategory = elements.entryCategory.value, preferredAccount = elements.entryAccount.value) {
  const type = elements.entryType.value;
  const categories = snapshot.categories.filter((category) => category.type === type).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  elements.entryCategory.innerHTML = categories.map((category) => `<option value="${escapeHtml(category.id)}">${escapeHtml(category.name)}</option>`).join("");
  if (categories.some((item) => item.id === preferredCategory)) elements.entryCategory.value = preferredCategory;
  const accounts = [...snapshot.accounts].sort((a, b) => a.name.localeCompare(b.name, "ru"));
  elements.entryAccount.innerHTML = accounts.map((account) => `<option value="${escapeHtml(account.id)}">${escapeHtml(account.name)}</option>`).join("");
  if (accounts.some((item) => item.id === preferredAccount)) elements.entryAccount.value = preferredAccount;
  elements.financialFields.classList.toggle("is-hidden", type === "task");
}

function syncRecurrenceFields() {
  const frequency = elements.repeatFrequency.value;
  const repeated = frequency !== "none";
  elements.repeatIntervalField.classList.toggle("is-hidden", !repeated);
  elements.repeatEndModeField.classList.toggle("is-hidden", !repeated);
  elements.weekDaysField.classList.toggle("is-hidden", frequency !== "weekly");
  elements.monthModeField.classList.toggle("is-hidden", frequency !== "monthly");
  elements.repeatEndDateField.classList.toggle("is-hidden", !repeated || elements.repeatEndMode.value !== "date");
  elements.repeatEndCountField.classList.toggle("is-hidden", !repeated || elements.repeatEndMode.value !== "count");
  elements.repeatIntervalUnit.textContent = ({ daily: "дн.", weekly: "нед.", monthly: "мес.", yearly: "г." })[frequency] || "";
  updateExtraSummaries();
}

function openNoteSettings() {
  openDialog(elements.noteDialog, elements.openNoteButton);
  requestAnimationFrame(() => elements.entryNote.focus());
}

function openRecurrenceSettings() {
  elements.recurrenceError.classList.add("is-hidden");
  elements.recurrenceError.textContent = "";
  openDialog(elements.repeatDialog, elements.openRepeatButton);
  requestAnimationFrame(() => elements.repeatFrequency.focus());
}

function finishRecurrenceSettings() {
  const validation = validateRecurrenceSettings();
  if (!validation.ok) {
    elements.recurrenceError.textContent = validation.message;
    elements.recurrenceError.classList.remove("is-hidden");
    validation.field?.focus();
    return;
  }
  elements.recurrenceError.classList.add("is-hidden");
  elements.recurrenceError.textContent = "";
  updateExtraSummaries();
  closeDialog(elements.repeatDialog);
}

function validateRecurrenceSettings() {
  if (elements.repeatBox.classList.contains("is-hidden") || elements.repeatFrequency.value === "none") return { ok: true };
  const interval = Number(elements.repeatInterval.value);
  if (!Number.isInteger(interval) || interval < 1 || interval > 999) return invalid("Интервал должен быть целым числом от 1 до 999.", elements.repeatInterval);
  if (elements.repeatEndMode.value === "date" && (!isDateString(elements.repeatEndDate.value) || elements.repeatEndDate.value < elements.entryDate.value)) return invalid("Дата окончания не может быть раньше даты записи.", elements.repeatEndDate);
  if (elements.repeatEndMode.value === "count") {
    const count = Number(elements.repeatEndCount.value);
    if (!Number.isInteger(count) || count < 1 || count > 9999) return invalid("Количество должно быть целым числом от 1 до 9999.", elements.repeatEndCount);
  }
  return { ok: true };
}

function collectRecurrence() {
  if (elements.repeatBox.classList.contains("is-hidden")) return normalizeRecurrence();
  return normalizeRecurrence({
    frequency: elements.repeatFrequency.value,
    interval: Number(elements.repeatInterval.value),
    weekDays: [...document.querySelectorAll('input[name="weekDay"]:checked')].map((input) => Number(input.value)),
    monthMode: document.querySelector('input[name="monthMode"]:checked')?.value,
    endMode: elements.repeatEndMode.value,
    endDate: elements.repeatEndDate.value,
    endCount: Number(elements.repeatEndCount.value)
  });
}

function updateExtraSummaries() {
  if (!elements.noteSummary || !elements.repeatSummary) return;
  elements.noteSummary.textContent = elements.entryNote.value.trim() ? "Добавлена" : "Не добавлена";
  elements.repeatSummary.textContent = describeRecurrence(collectRecurrence());
}

async function saveEntryFromForm(event) {
  event.preventDefault();
  const validation = validateForm();
  if (!validation.ok) {
    if (validation.dialog === elements.repeatDialog) {
      elements.recurrenceError.textContent = validation.message;
      elements.recurrenceError.classList.remove("is-hidden");
      openDialog(elements.repeatDialog, elements.openRepeatButton);
    } else {
      showFormError(validation.message);
    }
    validation.field?.focus();
    return;
  }
  elements.saveEntryButton.disabled = true;
  try {
    const now = new Date().toISOString();
    const fields = collectFormFields();
    if (formContext.mode === "edit" && formContext.scope === "occurrence") {
      const master = snapshot.entries.find((item) => item.id === formContext.original.id);
      const exception = {
        id: `${master.id}|${formContext.original.sourceDate}`,
        seriesId: master.id,
        occurrenceDate: formContext.original.sourceDate,
        action: "modify",
        data: { ...master, ...fields, id: master.id, seriesId: master.id, recurrence: master.recurrence, createdAt: master.createdAt, updatedAt: now },
        createdAt: now,
        updatedAt: now
      };
      await putOne(STORES.seriesExceptions, exception);
    } else {
      const existing = formContext.mode === "edit" ? snapshot.entries.find((item) => item.id === formContext.original.id) : null;
      const id = existing?.id || createId();
      const recurrence = fields.recurrence;
      await putOne(STORES.entries, { ...fields, id, seriesId: recurrence.frequency === "none" ? null : id, createdAt: existing?.createdAt || now, updatedAt: now });
    }
    selectedDate = fields.date;
    activeMonth = startOfMonth(parseLocalDate(fields.date));
    await dismissFirstTip(true);
    await refreshSnapshot();
    closeDialog(elements.entryDialog);
    renderAll();
  } catch (error) {
    console.error("Entry save failed", error);
    showFormError(error instanceof Error ? error.message : "Не удалось сохранить запись");
  } finally {
    elements.saveEntryButton.disabled = false;
  }
}

function validateForm() {
  const title = elements.entryTitle.value.trim();
  if (!title) return invalid("Введите название записи.", elements.entryTitle);
  if (title.length > 100) return invalid("Название должно быть не длиннее 100 символов.", elements.entryTitle);
  if (!isDateString(elements.entryDate.value)) return invalid("Выберите дату.", elements.entryDate);
  if (!elements.entryCategory.value) return invalid("Выберите статью.", elements.entryCategory);
  if (elements.entryType.value !== "task") {
    if (!elements.entryAccount.value) return invalid("Выберите счёт.", elements.entryAccount);
    const amountText = elements.entryAmount.value.trim().replace(",", ".");
    const amount = Number(amountText);
    if (!/^\d+(?:\.\d{1,2})?$/.test(amountText) || !Number.isFinite(amount) || amount <= 0) return invalid("Введите сумму больше нуля, не более двух знаков после запятой.", elements.entryAmount);
  }
  if (elements.entryNote.value.length > 1000) return invalid("Заметка должна быть не длиннее 1000 символов.", elements.entryNote);
  const recurrenceValidation = validateRecurrenceSettings();
  if (!recurrenceValidation.ok) return { ...recurrenceValidation, dialog: elements.repeatDialog };
  return { ok: true };
}

function collectFormFields() {
  const type = elements.entryType.value;
  const recurrence = collectRecurrence();
  return {
    type,
    title: elements.entryTitle.value.trim(),
    date: elements.entryDate.value,
    categoryId: elements.entryCategory.value,
    accountId: type === "task" ? null : elements.entryAccount.value,
    amount: type === "task" ? null : Number(elements.entryAmount.value.replace(",", ".")),
    note: elements.entryNote.value.trim(),
    recurrence
  };
}

function requestScope(action) {
  if (!currentOccurrence) return;
  closeDialog(elements.detailDialog, false);
  if (!currentOccurrence.isRecurring) {
    if (action === "edit") openEditForm("series", currentEntryOpener);
    else deleteCurrent("series");
    return;
  }
  pendingScopeAction = action;
  elements.scopeTitle.textContent = action === "edit" ? "Что изменить?" : "Что удалить?";
  elements.scopeCopy.textContent = action === "edit" ? "Можно изменить только выбранную дату или всю последовательность." : "Можно удалить только выбранную дату или всю последовательность.";
  openDialog(elements.scopeDialog, currentEntryOpener);
}

function resolveScope(scope) {
  const action = pendingScopeAction;
  pendingScopeAction = null;
  closeDialog(elements.scopeDialog, false);
  if (action === "edit") openEditForm(scope, currentEntryOpener);
  if (action === "delete") deleteCurrent(scope);
}

async function deleteCurrent(scope) {
  if (!currentOccurrence) return;
  const message = scope === "occurrence"
    ? "Удалить только эту запись? Отменить удаление будет нельзя."
    : currentOccurrence.isRecurring
      ? "Удалить всю последовательность? Отменить удаление будет нельзя."
      : "Удалить запись? Отменить удаление будет нельзя.";
  if (!window.confirm(message)) return;
  try {
    if (scope === "occurrence" && currentOccurrence.isRecurring) {
      const now = new Date().toISOString();
      await putOne(STORES.seriesExceptions, { id: `${currentOccurrence.id}|${currentOccurrence.sourceDate}`, seriesId: currentOccurrence.id, occurrenceDate: currentOccurrence.sourceDate, action: "delete", data: null, createdAt: now, updatedAt: now });
    } else if (currentOccurrence.isRecurring) {
      await deleteEntrySeries(currentOccurrence.id);
    } else {
      await deleteOne(STORES.entries, currentOccurrence.id);
    }
    await refreshSnapshot();
    renderAll();
  } catch (error) {
    console.error("Entry delete failed", error);
    window.alert("Не удалось удалить запись. Данные не изменены.");
  }
}

async function refreshSnapshot() {
  snapshot = await getFoundationSnapshot();
}

async function dismissFirstTip(silent = false) {
  if (!showFirstTip) return;
  showFirstTip = false;
  elements.firstTip.classList.add("is-hidden");
  try {
    await putOne(STORES.settings, { key: "onboardingDismissed", value: true });
  } catch (error) {
    if (!silent) console.error("Tip setting save failed", error);
  }
}

function shiftMonth(delta) {
  activeMonth = new Date(activeMonth.getFullYear(), activeMonth.getMonth() + delta, 1);
  selectedDate = toDateString(activeMonth);
  renderCalendar();
  renderSelectedDay();
}

function returnToToday() {
  const today = new Date();
  activeMonth = startOfMonth(today);
  selectedDate = toDateString(today);
  renderCalendar();
  renderSelectedDay();
}

function switchView(viewName) {
  document.querySelectorAll(".view").forEach((view) => view.classList.remove("is-active"));
  document.getElementById(`${viewName}View`).classList.add("is-active");
  document.querySelectorAll(".nav-item[data-view]").forEach((button) => button.classList.toggle("is-active", button.dataset.view === viewName));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function prepareOfflineMode() {
  if (!("serviceWorker" in navigator) || !location.protocol.startsWith("http")) return;
  const registration = await navigator.serviceWorker.register("./service-worker.js");
  updateRegistration = registration;
  monitorRegistration(registration);
  await navigator.serviceWorker.ready;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (updateRequested) window.location.reload(); });
}

function monitorRegistration(registration) {
  if (registration.waiting && navigator.serviceWorker.controller) showUpdate(registration);
  registration.addEventListener("updatefound", () => {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener("statechange", () => { if (worker.state === "installed" && navigator.serviceWorker.controller) showUpdate(registration); });
  });
}

function showUpdate(registration) {
  updateRegistration = registration;
  elements.updateBanner.classList.remove("is-hidden");
}

function applyWaitingUpdate() {
  if (!updateRegistration?.waiting) return;
  updateRequested = true;
  elements.applyUpdateButton.disabled = true;
  updateRegistration.waiting.postMessage({ type: "SKIP_WAITING" });
}

function showFatalError(error) {
  document.querySelectorAll(".view").forEach((view) => view.classList.remove("is-active"));
  elements.fatalError.classList.remove("is-hidden");
  elements.fatalErrorMessage.textContent = error instanceof Error ? error.message : "Неизвестная ошибка локального хранилища";
  elements.appShell.setAttribute("aria-busy", "false");
}

function openDialog(dialog, opener = document.activeElement) {
  dialogOpeners.set(dialog, opener);
  document.documentElement.classList.add("modal-open");
  document.body.classList.add("modal-open");
  if (!dialog.open) dialog.showModal();
}

function closeDialog(dialog, restoreFocus = true) {
  if (!dialog.open) return;
  if (!restoreFocus) dialogOpeners.delete(dialog);
  dialog.close();
}

function visibleCalendarRange() {
  const firstDay = new Date(activeMonth.getFullYear(), activeMonth.getMonth(), 1);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const start = new Date(firstDay.getFullYear(), firstDay.getMonth(), 1 - mondayOffset);
  const end = new Date(start);
  end.setDate(start.getDate() + 41);
  return { start: toDateString(start), end: toDateString(end) };
}

function calendarDayLabel(date, count) {
  const label = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(date);
  return count ? `${label}, записей: ${count}` : label;
}

function categoryName(id) { return snapshot.categories.find((item) => item.id === id)?.name || ""; }
function accountName(id) { return snapshot.accounts.find((item) => item.id === id)?.name || ""; }
function firstCategoryId(type) { return snapshot.categories.find((item) => item.type === type)?.id || ""; }
function invalid(message, field) { return { ok: false, message, field }; }

function showFormError(message) {
  elements.formError.textContent = message;
  elements.formError.classList.remove("is-hidden");
}

function createId() { return globalThis.crypto?.randomUUID?.() || `entry-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function startOfMonth(date) { return new Date(date.getFullYear(), date.getMonth(), 1); }

function parseLocalDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function toDateString(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function formatMoney(value) { return new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 2 }).format(Number(value || 0)); }
function capitalize(value) { return value ? value[0].toLocaleUpperCase("ru") + value.slice(1) : ""; }
function escapeHtml(value) { return String(value ?? "").replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]); }
