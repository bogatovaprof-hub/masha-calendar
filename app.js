import {
  APP_VERSION,
  DB_VERSION,
  STORES,
  deleteEntrySeries,
  deleteOne,
  getFoundationSnapshot,
  initializeDatabase,
  putOne,
  replaceDatabaseData,
  resetDatabaseData
} from "./db.js";
import {
  backupCounts,
  backupFileName,
  buildBackup,
  parseAndValidateBackup,
  serializeBackup
} from "./backup.js";
import {
  addDays,
  describeRecurrence,
  expandEntries,
  formatLongDate,
  isDateString,
  normalizeRecurrence
} from "./recurrence.js";
import {
  accountValueMode,
  filterOccurrencesByAccount,
  groupExpensesByCategory,
  isReferenceUsed,
  parseMoney,
  summarizeFinance
} from "./finance.js";
import {
  PROFILE_THEME_COLORS,
  createPasswordRecord,
  greetingForHour,
  isPasswordRecord,
  normalizeProfileName,
  normalizeProfileTheme,
  profileInitial,
  verifyPasswordRecord
} from "./profile.js";

const TYPE_LABELS = Object.freeze({ task: "Задача", income: "Поступление", expense: "Расход", payment: "Обязательный платёж" });
const TYPE_GROUP_LABELS = Object.freeze({ task: "Задачи", income: "Поступления", expense: "Расходы", payment: "Обязательные платежи" });
const ACCOUNT_KIND_LABELS = Object.freeze({ bankCard: "Банковская карта", creditCard: "Кредитная карта", loan: "Кредит", cash: "Наличные", other: "Другое" });
const ACCOUNT_ORDER = Object.freeze(["account-sber", "account-tbank", "account-credit-card", "account-loan-1", "account-loan-2"]);
const IMPORTANT_DATE_TAG_ID = "task-tag-important-date";
const UPCOMING_PREVIEW_LIMIT = 3;
const MAX_BACKUP_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PROFILE_IMAGE_BYTES = 8 * 1024 * 1024;
const PROFILE_NAME_KEY = "profileName";
const PROFILE_AVATAR_KEY = "profileAvatar";
const PROFILE_THEME_KEY = "profileTheme";
const PASSWORD_STORAGE_KEY = "masha-calendar-password-lock-v1";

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
let showAllUpcoming = false;
let entryMode = "task";
let editingAccountId = null;
let editingCategoryId = null;
let categoryFormScope = "finance";
let selectedFinanceAccountId = null;
let pendingRestore = null;
let clearDataStage = 1;
let startupUnlocked = false;

document.addEventListener("DOMContentLoaded", init);

async function init() {
  cacheElements();
  bindEvents();
  elements.appVersion.textContent = APP_VERSION;
  elements.schemaVersion.textContent = String(DB_VERSION);
  try {
    snapshot = await initializeDatabase();
    showFirstTip = !snapshot.settings.find((item) => item.key === "onboardingDismissed")?.value;
    applyProfileAppearance();
    renderAll();
    await prepareOfflineMode();
    elements.appShell.setAttribute("aria-busy", "false");
    continueStartupGate();
    startGreetingRefresh();
  } catch (error) {
    console.error("Calendar initialization failed", error);
    showFatalError(error);
  }
}

function cacheElements() {
  [
    "appShell", "appHeaderTitle", "appHeaderSubtitle", "profileAvatarButton", "profileAvatarImage", "profileAvatarInitial", "updateBanner", "applyUpdateButton", "previousMonth", "nextMonth", "calendarHeading",
    "calendarGrid", "selectedDayHeading", "addForDayButton", "showAllEntriesButton", "dayEntryList", "taskEntryList", "taskEmpty", "upcomingPaymentList", "upcomingPaymentEmpty", "firstTip",
    "monthFreeLabel", "monthFreeAmount", "monthIncomeAmount", "monthPaymentAmount", "monthExpenseAmount",
    "financeMonthLabel", "financeAccountStrip", "financeAccountFilter", "financeAccountFilterName", "resetFinanceAccountFilter", "expenseChart", "expenseChartTotal", "expenseChartEmpty",
    "paymentCalendarMonth", "paymentCalendarList", "paymentCalendarEmpty",
    "closeFirstTip", "globalAddButton", "schemaVersion", "addAccountButton", "addFinanceCategoryButton", "addTaskCategoryButton",
    "accountList", "financialCategoryGroups", "taskCategoryGroups", "taskTagList", "appVersion", "offlineStatus", "fatalError", "fatalErrorMessage", "retryButton",
    "detailDialog", "detailType", "detailTitle", "detailContent", "editEntryButton", "copyEntryButton",
    "deleteEntryButton", "entryDialog", "entryDialogEyebrow", "entryDialogTitle", "entryForm", "entryType",
    "entryTypeSegments", "entryTitle", "entryDate", "entryDateLabel", "entryTimeFields", "entryStartTime", "entryEndTime", "entryCategoryLabel", "entryCategory", "taskTagField", "entryTaskTag", "financialFields", "accountField", "entryAccountLabel", "entryAccount", "entryAmount", "entryNote",
    "extraFieldGrid", "openNoteButton", "noteSummary", "openRepeatButton", "repeatSummary", "noteDialog",
    "noteDoneButton", "repeatDialog", "repeatDoneButton", "recurrenceError",
    "repeatBox", "repeatFrequency", "repeatIntervalField", "repeatInterval", "repeatIntervalUnit", "weekDaysField",
    "monthModeField", "repeatEndModeField", "repeatEndMode", "repeatEndDateField", "repeatEndDate",
    "repeatEndCountField", "repeatEndCount", "formError", "saveEntryButton", "scopeDialog", "scopeTitle",
    "scopeCopy", "scopeOnlyButton", "scopeSeriesButton",
    "accountDialog", "accountDialogTitle", "accountForm", "accountName", "accountKind", "accountValueLabel", "accountValue", "accountFormError",
    "categoryDialog", "categoryDialogEyebrow", "categoryDialogTitle", "categoryForm", "categoryTypeField", "categoryType", "categoryName", "categoryFormError",
    "exportBackupButton", "importBackupButton", "openClearDataButton", "backupFileInput", "dataActionStatus",
    "restoreDialog", "backupPreviewMeta", "backupPreviewCounts", "restoreError", "confirmRestoreButton",
    "clearDataDialog", "clearDataDialogTitle", "clearDataCopy", "clearDataError", "confirmClearDataButton",
    "profilePhotoButton", "profilePhotoImage", "profilePhotoInitial", "profileNameInput", "saveProfileNameButton", "removeProfilePhotoButton", "profilePhotoInput", "profileStatus", "themeOptions", "passwordStatus", "configurePasswordButton",
    "firstProfileDialog", "firstProfileForm", "firstProfileName", "firstProfileError", "unlockDialog", "unlockForm", "unlockPassword", "unlockError", "unlockButton",
    "passwordDialog", "passwordDialogTitle", "passwordForm", "currentPasswordField", "currentPassword", "newPassword", "confirmPassword", "passwordError", "removePasswordButton", "savePasswordButton"
  ].forEach((id) => { elements[id] = document.getElementById(id); });
}

function bindEvents() {
  elements.previousMonth.addEventListener("click", () => shiftMonth(-1));
  elements.nextMonth.addEventListener("click", () => shiftMonth(1));
  elements.calendarHeading.addEventListener("click", returnToToday);
  elements.calendarGrid.addEventListener("click", handleCalendarClick);
  elements.dayEntryList.addEventListener("click", handleEntryCardClick);
  elements.paymentCalendarList.addEventListener("click", handleEntryCardClick);
  elements.financeAccountStrip.addEventListener("click", handleFinanceAccountFilter);
  elements.resetFinanceAccountFilter.addEventListener("click", resetFinanceAccountFilter);
  elements.addForDayButton.addEventListener("click", () => openCreateForm(selectedDate, elements.addForDayButton));
  elements.showAllEntriesButton.addEventListener("click", () => { showAllUpcoming = !showAllUpcoming; renderSelectedDay(); });
  elements.globalAddButton.addEventListener("click", openCreateFromActiveView);
  elements.retryButton.addEventListener("click", () => window.location.reload());
  elements.applyUpdateButton.addEventListener("click", applyWaitingUpdate);
  elements.closeFirstTip.addEventListener("click", () => dismissFirstTip());
  elements.entryType.addEventListener("change", () => updateTypeFields());
  elements.entryTypeSegments.addEventListener("click", handleEntryModeClick);
  elements.entryCategory.addEventListener("change", syncOutgoingTypeFromCategory);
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
  elements.addAccountButton.addEventListener("click", () => openAccountForm());
  elements.accountList.addEventListener("click", handleAccountListClick);
  elements.accountKind.addEventListener("change", updateAccountValueLabel);
  elements.accountForm.addEventListener("submit", saveAccountFromForm);
  elements.addFinanceCategoryButton.addEventListener("click", () => openCategoryForm(null, elements.addFinanceCategoryButton, "finance"));
  elements.addTaskCategoryButton.addEventListener("click", () => openCategoryForm(null, elements.addTaskCategoryButton, "task"));
  elements.financialCategoryGroups.addEventListener("click", handleCategoryListClick);
  elements.taskCategoryGroups.addEventListener("click", handleCategoryListClick);
  elements.categoryForm.addEventListener("submit", saveCategoryFromForm);
  elements.exportBackupButton.addEventListener("click", exportBackup);
  elements.importBackupButton.addEventListener("click", () => elements.backupFileInput.click());
  elements.backupFileInput.addEventListener("change", handleBackupFile);
  elements.confirmRestoreButton.addEventListener("click", restoreBackup);
  elements.openClearDataButton.addEventListener("click", openClearDataDialog);
  elements.confirmClearDataButton.addEventListener("click", advanceClearData);
  elements.restoreDialog.addEventListener("close", () => {
    pendingRestore = null;
    elements.restoreError.classList.add("is-hidden");
  });
  elements.clearDataDialog.addEventListener("close", resetClearDataDialog);
  elements.profileAvatarButton.addEventListener("click", () => switchView("settings"));
  elements.saveProfileNameButton.addEventListener("click", saveProfileNameFromSettings);
  elements.profilePhotoButton.addEventListener("click", () => elements.profilePhotoInput.click());
  elements.profilePhotoInput.addEventListener("change", saveProfilePhoto);
  elements.removeProfilePhotoButton.addEventListener("click", removeProfilePhoto);
  elements.themeOptions.addEventListener("change", saveProfileTheme);
  elements.configurePasswordButton.addEventListener("click", openPasswordSettings);
  elements.firstProfileForm.addEventListener("submit", saveFirstProfile);
  elements.unlockForm.addEventListener("submit", unlockApplication);
  elements.passwordForm.addEventListener("submit", savePasswordSettings);
  elements.removePasswordButton.addEventListener("click", removePasswordSettings);
  elements.firstProfileDialog.addEventListener("cancel", (event) => event.preventDefault());
  elements.unlockDialog.addEventListener("cancel", (event) => event.preventDefault());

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
  renderMonthSummary();
  renderSelectedDay();
  renderFinance();
  renderProfileSettings();
  elements.firstTip.classList.toggle("is-hidden", !showFirstTip || snapshot.entries.length > 0);
}

function renderMonthSummary() {
  const occurrences = monthOccurrences();
  const totals = summarizeFinance(occurrences);
  const paymentWindowEnd = addDays(selectedDate, 13);
  const upcomingPayments = sumOccurrences(
    expandEntries(snapshot.entries, snapshot.seriesExceptions, selectedDate, paymentWindowEnd),
    "payment"
  );
  elements.monthIncomeAmount.textContent = signedMoney(totals.income, "+");
  elements.monthPaymentAmount.textContent = signedMoney(upcomingPayments, "−");
  elements.monthExpenseAmount.textContent = signedMoney(totals.expense, "−");
  elements.monthFreeAmount.textContent = formatMoney(totals.free);
  const monthEnd = new Date(activeMonth.getFullYear(), activeMonth.getMonth() + 1, 0);
  const monthEndLabel = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(monthEnd).replace(/\s*г\.$/, "");
  elements.monthFreeLabel.textContent = `Свободно до ${monthEndLabel}`;
}

function renderFinance() {
  const monthLabel = capitalize(new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" }).format(activeMonth));
  elements.financeMonthLabel.textContent = monthLabel;
  elements.paymentCalendarMonth.textContent = capitalize(new Intl.DateTimeFormat("ru-RU", { month: "long" }).format(activeMonth));

  if (selectedFinanceAccountId && !snapshot.accounts.some((account) => account.id === selectedFinanceAccountId)) selectedFinanceAccountId = null;
  const accountGradients = ["account-plum", "account-mint", "account-rose", "account-gold", "account-blue"];
  elements.financeAccountStrip.innerHTML = [...snapshot.accounts]
    .sort(compareAccounts)
    .map((account, index) => `<button class="finance-account ${accountGradients[index % accountGradients.length]}${account.id === selectedFinanceAccountId ? " is-selected" : ""}" type="button" data-finance-account-id="${escapeHtml(account.id)}" aria-pressed="${String(account.id === selectedFinanceAccountId)}">
      <span>${escapeHtml(account.name)}</span><strong>${escapeHtml(formatMoney(account.value))}</strong>
    </button>`).join("");

  const selectedAccount = snapshot.accounts.find((account) => account.id === selectedFinanceAccountId);
  elements.financeAccountFilter.classList.toggle("is-hidden", !selectedAccount);
  elements.financeAccountFilterName.textContent = selectedAccount ? `Показаны операции: ${selectedAccount.name}` : "";

  const occurrences = filterOccurrencesByAccount(monthOccurrences(), selectedFinanceAccountId);
  const rows = groupExpensesByCategory(occurrences, categoryName);
  const total = rows.reduce((sum, item) => sum + item.value, 0);
  const max = Math.max(...rows.map((item) => item.value), 1);
  elements.expenseChartTotal.textContent = formatMoney(total);
  elements.expenseChartEmpty.classList.toggle("is-hidden", rows.length > 0);
  elements.expenseChart.innerHTML = rows.slice(0, 6).map((item, index) => `<div class="expense-row">
    <span>${escapeHtml(item.name)}</span><span class="expense-track"><i style="--bar-width:${Math.max(7, Math.round(item.value / max * 100))}%;--bar-color:var(--chart-${(index % 4) + 1})"></i></span><strong>${escapeHtml(formatMoney(item.value))}</strong>
  </div>`).join("");

  const moneyItems = occurrences.filter((item) => item.type !== "task").sort(compareOccurrences);
  elements.paymentCalendarEmpty.classList.toggle("is-hidden", moneyItems.length > 0);
  elements.paymentCalendarList.innerHTML = moneyItems.map((item) => {
    const date = parseLocalDate(item.displayDate);
    const typeClass = `is-${item.type}`;
    const icon = ({ income: "+", expense: "−", payment: "▣" })[item.type] || "₽";
    const sign = item.type === "income" ? "+" : "−";
    const meta = [
      `${date.getDate()} ${new Intl.DateTimeFormat("ru-RU", { month: "short" }).format(date)}`,
      formatTimeRange(item),
      categoryName(item.categoryId),
      item.isRecurring ? describeRecurrence(item.recurrence) : ""
    ].filter(Boolean).join(" · ");
    return `<button class="payment-row" type="button" data-occurrence-key="${escapeHtml(item.occurrenceKey)}">
      <span class="payment-icon ${typeClass}" aria-hidden="true">${escapeHtml(icon)}</span>
      <span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(meta)}</small></span>
      <b class="${typeClass}">${escapeHtml(`${sign}${formatMoney(item.amount)}`)}</b>
    </button>`;
  }).join("");
}

function handleFinanceAccountFilter(event) {
  const button = event.target.closest("[data-finance-account-id]");
  if (!button) return;
  selectedFinanceAccountId = button.dataset.financeAccountId;
  renderFinance();
}

function resetFinanceAccountFilter() {
  selectedFinanceAccountId = null;
  renderFinance();
}

function renderFoundation() {
  const accounts = [...snapshot.accounts].sort(compareAccounts);
  elements.accountList.innerHTML = accounts.map((account) => `
    <article class="account-row">
      <button class="account-main" type="button" data-account-action="edit" data-account-id="${escapeHtml(account.id)}">
        <span><strong>${escapeHtml(account.name)}</strong><small>${escapeHtml(ACCOUNT_KIND_LABELS[account.kind] || "Другое")} · ${account.valueMode === "debt" ? "Задолженность" : "Остаток"}</small></span>
        <b>${escapeHtml(formatMoney(account.value))}</b>
      </button>
      <button class="row-delete-button" type="button" data-account-action="delete" data-account-id="${escapeHtml(account.id)}" aria-label="Удалить счёт ${escapeHtml(account.name)}">×</button>
    </article>`).join("");
  elements.financialCategoryGroups.innerHTML = ["income", "expense", "payment"].map(renderCategoryGroup).join("");
  elements.taskCategoryGroups.innerHTML = renderCategoryGroup("task");
  elements.taskTagList.innerHTML = snapshot.taskTags.map((tag) => `<article class="task-tag-row">
    <span class="task-tag-marker" aria-hidden="true">${escapeHtml(tag.marker || "★")}</span>
    <span><strong>${escapeHtml(tag.name)}</strong><small>Необязательная метка для заметных дат</small></span>
  </article>`).join("");
}

function renderCategoryGroup(type) {
  const categories = snapshot.categories.filter((category) => category.type === type).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const chips = categories.map((category) => category.system
    ? `<span class="category-chip is-system" title="Базовая запись">${escapeHtml(category.name)}</span>`
    : `<span class="category-item"><button class="category-chip is-editable" type="button" data-category-action="edit" data-category-id="${escapeHtml(category.id)}">${escapeHtml(category.name)}</button><button class="category-delete-button" type="button" data-category-action="delete" data-category-id="${escapeHtml(category.id)}" aria-label="Удалить ${type === "task" ? "категорию" : "статью"} ${escapeHtml(category.name)}">×</button></span>`
  ).join("");
  return `<section class="category-group"><h3>${escapeHtml(TYPE_GROUP_LABELS[type])}</h3><div class="category-chips">${chips}</div></section>`;
}

function handleAccountListClick(event) {
  const button = event.target.closest("[data-account-action]");
  if (!button) return;
  const account = snapshot.accounts.find((item) => item.id === button.dataset.accountId);
  if (!account) return;
  if (button.dataset.accountAction === "edit") openAccountForm(account, button);
  if (button.dataset.accountAction === "delete") deleteAccount(account);
}

function openAccountForm(account = null, opener = document.activeElement) {
  editingAccountId = account?.id || null;
  elements.accountForm.reset();
  elements.accountFormError.classList.add("is-hidden");
  elements.accountFormError.textContent = "";
  elements.accountDialogTitle.textContent = account ? "Изменить счёт" : "Новый счёт";
  elements.accountName.value = account?.name || "";
  elements.accountKind.value = account?.kind || "bankCard";
  elements.accountValue.value = String(account?.value ?? 0);
  updateAccountValueLabel();
  openDialog(elements.accountDialog, opener);
  requestAnimationFrame(() => elements.accountName.focus());
}

function updateAccountValueLabel() {
  elements.accountValueLabel.textContent = accountValueMode(elements.accountKind.value) === "debt" ? "Задолженность, ₽" : "Остаток, ₽";
}

async function saveAccountFromForm(event) {
  event.preventDefault();
  const name = elements.accountName.value.trim();
  const kind = elements.accountKind.value;
  const value = parseMoney(elements.accountValue.value);
  if (!name) return showInlineError(elements.accountFormError, "Введите название счёта.");
  if (!(kind in ACCOUNT_KIND_LABELS)) return showInlineError(elements.accountFormError, "Выберите тип счёта.");
  if (value === null || Math.abs(value) > 999999999999.99) return showInlineError(elements.accountFormError, "Введите корректную сумму не более 999 999 999 999,99 ₽.");
  const existing = snapshot.accounts.find((item) => item.id === editingAccountId);
  const now = new Date().toISOString();
  const account = {
    id: existing?.id || createId(),
    name,
    kind,
    valueMode: accountValueMode(kind),
    value,
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
  try {
    await putOne(STORES.accounts, account);
    await refreshSnapshot();
    renderAll();
    closeDialog(elements.accountDialog);
  } catch (error) {
    console.error("Account save failed", error);
    showInlineError(elements.accountFormError, "Не удалось сохранить счёт. Данные не изменены.");
  }
}

async function deleteAccount(account) {
  if (isReferenceUsed(snapshot, "accountId", account.id)) {
    window.alert("Этот счёт используется в календарных записях. Сначала выберите для них другой счёт.");
    return;
  }
  if (!window.confirm(`Удалить счёт «${account.name}»? Отменить удаление будет нельзя.`)) return;
  try {
    await deleteOne(STORES.accounts, account.id);
    await refreshSnapshot();
    renderAll();
  } catch (error) {
    console.error("Account delete failed", error);
    window.alert("Не удалось удалить счёт. Данные не изменены.");
  }
}

function handleCategoryListClick(event) {
  const button = event.target.closest("[data-category-action]");
  if (!button) return;
  const category = snapshot.categories.find((item) => item.id === button.dataset.categoryId);
  if (!category || category.system) return;
  if (button.dataset.categoryAction === "edit") openCategoryForm(category, button, category.type === "task" ? "task" : "finance");
  if (button.dataset.categoryAction === "delete") deleteCategory(category);
}

function openCategoryForm(category = null, opener = document.activeElement, scope = "finance") {
  editingCategoryId = category?.id || null;
  categoryFormScope = category?.type === "task" ? "task" : scope;
  elements.categoryForm.reset();
  elements.categoryFormError.classList.add("is-hidden");
  elements.categoryFormError.textContent = "";
  const isTask = categoryFormScope === "task";
  elements.categoryDialogEyebrow.textContent = isTask ? "Категория задачи" : "Финансовая статья";
  elements.categoryDialogTitle.textContent = category ? `Изменить ${isTask ? "категорию" : "статью"}` : `Новая ${isTask ? "категория" : "статья"}`;
  elements.categoryType.value = category?.type || (isTask ? "task" : "expense");
  elements.categoryType.disabled = Boolean(category) || isTask;
  elements.categoryTypeField.classList.toggle("is-hidden", isTask);
  elements.categoryName.value = category?.name || "";
  openDialog(elements.categoryDialog, opener);
  requestAnimationFrame(() => elements.categoryName.focus());
}

async function saveCategoryFromForm(event) {
  event.preventDefault();
  const name = elements.categoryName.value.trim();
  const existing = snapshot.categories.find((item) => item.id === editingCategoryId);
  const type = existing?.type || (categoryFormScope === "task" ? "task" : elements.categoryType.value);
  const noun = type === "task" ? "категории" : "статьи";
  if (!name) return showInlineError(elements.categoryFormError, `Введите название ${noun}.`);
  if (!(type in TYPE_LABELS)) return showInlineError(elements.categoryFormError, "Выберите раздел статьи.");
  const now = new Date().toISOString();
  const category = {
    id: existing?.id || createId(),
    name,
    type,
    system: false,
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
  try {
    await putOne(STORES.categories, category);
    await refreshSnapshot();
    renderAll();
    closeDialog(elements.categoryDialog);
  } catch (error) {
    console.error("Category save failed", error);
    showInlineError(elements.categoryFormError, "Не удалось сохранить статью. Данные не изменены.");
  }
}

async function deleteCategory(category) {
  const noun = category.type === "task" ? "категория" : "статья";
  const accusative = category.type === "task" ? "категорию" : "статью";
  if (isReferenceUsed(snapshot, "categoryId", category.id)) {
    window.alert(`${noun === "категория" ? "Эта категория" : "Эта статья"} используется в календарных записях. Сначала выберите для них другую ${accusative}.`);
    return;
  }
  if (!window.confirm(`Удалить ${accusative} «${category.name}»? Отменить удаление будет нельзя.`)) return;
  try {
    await deleteOne(STORES.categories, category.id);
    await refreshSnapshot();
    renderAll();
  } catch (error) {
    console.error("Category delete failed", error);
    window.alert("Не удалось удалить статью. Данные не изменены.");
  }
}

function renderCalendar() {
  elements.calendarHeading.textContent = capitalize(new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" }).format(activeMonth));
  const range = visibleCalendarRange();
  const occurrences = expandEntries(snapshot.entries, snapshot.seriesExceptions, range.start, range.end)
    .filter((item) => item.type === "task" || item.type === "payment");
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
    const importantDateCount = dayOccurrences.filter(isImportantDateOccurrence).length;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "calendar-day";
    button.dataset.date = dateString;
    button.setAttribute("aria-label", calendarDayLabel(date, dayOccurrences.length, importantDateCount));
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
    if (importantDateCount) {
      button.classList.add("has-important-date");
      const importantDateMarker = document.createElement("span");
      importantDateMarker.className = "important-date-marker";
      importantDateMarker.setAttribute("aria-hidden", "true");
      importantDateMarker.textContent = "★";
      button.appendChild(importantDateMarker);
    }
    fragment.appendChild(button);
  }
  elements.calendarGrid.replaceChildren(fragment);
}

function renderSelectedDay() {
  elements.selectedDayHeading.textContent = "Ближайшие";
  elements.showAllEntriesButton.textContent = showAllUpcoming ? "Свернуть" : "Все записи";
  const occurrences = monthOccurrences()
    .filter((item) => item.displayDate >= selectedDate && (item.type === "task" || item.type === "payment"))
    .sort(compareOccurrences);
  const tasks = occurrences.filter((item) => item.type === "task");
  const payments = occurrences.filter((item) => item.type === "payment");
  const visibleTasks = showAllUpcoming ? tasks : tasks.slice(0, UPCOMING_PREVIEW_LIMIT);
  const visiblePayments = showAllUpcoming ? payments : payments.slice(0, UPCOMING_PREVIEW_LIMIT);
  elements.taskEmpty.classList.toggle("is-hidden", tasks.length > 0);
  elements.upcomingPaymentEmpty.classList.toggle("is-hidden", payments.length > 0);
  elements.showAllEntriesButton.classList.toggle("is-hidden", tasks.length <= UPCOMING_PREVIEW_LIMIT && payments.length <= UPCOMING_PREVIEW_LIMIT);
  elements.taskEntryList.innerHTML = visibleTasks.map(renderUpcomingCard).join("");
  elements.upcomingPaymentList.innerHTML = visiblePayments.map(renderUpcomingCard).join("");
}

function renderUpcomingCard(occurrence) {
  const category = categoryName(occurrence.categoryId);
  const importantDate = isImportantDateOccurrence(occurrence);
  const meta = [formatTimeRange(occurrence), category, occurrence.isRecurring ? describeRecurrence(occurrence.recurrence) : ""].filter(Boolean).join(" · ");
  const amount = occurrence.type === "task" ? "" : formatMoney(occurrence.amount);
  const date = parseLocalDate(occurrence.displayDate);
  return `<button class="entry-card reference-entry-card${importantDate ? " is-important-date" : ""}" type="button" data-occurrence-key="${escapeHtml(occurrence.occurrenceKey)}">
    <span class="entry-date"><strong>${date.getDate()}</strong><small>${escapeHtml(new Intl.DateTimeFormat("ru-RU", { month: "short" }).format(date))}</small></span>
    <span><strong>${escapeHtml(occurrence.title)}</strong><span class="entry-card-meta${importantDate ? " is-important-date" : ""}">${importantDate ? "★ " : ""}${escapeHtml(meta || TYPE_LABELS[occurrence.type])}</span></span>
    <span class="entry-card-amount">${occurrence.type === "task" ? "" : "−"}${escapeHtml(amount)}</span>
  </button>`;
}

function handleCalendarClick(event) {
  const button = event.target.closest(".calendar-day[data-date]");
  if (!button) return;
  selectedDate = button.dataset.date;
  const date = parseLocalDate(selectedDate);
  if (date.getMonth() !== activeMonth.getMonth() || date.getFullYear() !== activeMonth.getFullYear()) activeMonth = startOfMonth(date);
  renderCalendar();
  renderMonthSummary();
  renderSelectedDay();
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
    ...(formatTimeRange(occurrence) ? [["Время", formatTimeRange(occurrence)]] : []),
    [occurrence.type === "task" ? "Категория" : "Статья", categoryName(occurrence.categoryId) || "Не указана"],
    ...(occurrence.type === "task" && occurrence.taskTagId ? [["Метка", taskTagName(occurrence.taskTagId) || "Не указана"]] : []),
    ...(occurrence.type === "task" ? [] : [["Счёт", accountName(occurrence.accountId) || "Не указан"], ["Сумма", formatMoney(occurrence.amount)]]),
    ["Повтор", describeRecurrence(occurrence.recurrence)],
    ...(occurrence.note ? [["Заметка", occurrence.note]] : [])
  ];
  elements.detailContent.innerHTML = `<dl class="detail-grid">${details.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>`;
  openDialog(elements.detailDialog, opener);
}

function openCreateFromActiveView() {
  const activeView = document.querySelector(".nav-item.is-active[data-view]")?.dataset.view || "calendar";
  if (activeView !== "finance") {
    openCreateForm(selectedDate, elements.globalAddButton);
    return;
  }
  const selectedAccount = snapshot.accounts.find((account) => account.id === selectedFinanceAccountId) || null;
  const type = selectedAccount && ["creditCard", "loan"].includes(selectedAccount.kind) ? "payment" : "income";
  openCreateForm(selectedDate, elements.globalAddButton, type, selectedAccount?.id || "");
}

function openCreateForm(date, opener, type = "task", accountId = "") {
  const initial = { type, title: "", date, startTime: "", endTime: "", categoryId: firstCategoryId(type), taskTagId: "", accountId, amount: "", note: "", recurrence: normalizeRecurrence() };
  formContext = { mode: "create", scope: "single", original: null };
  populateForm(initial, "Добавить в календарь", "Новая запись", true);
  openDialog(elements.entryDialog, opener);
  requestAnimationFrame(() => elements.entryTitle.focus());
}

function openEditForm(scope, opener) {
  const master = snapshot.entries.find((item) => item.id === currentOccurrence.id);
  if (!master) return;
  const source = scope === "series" ? master : { ...currentOccurrence, date: currentOccurrence.displayDate };
  formContext = { mode: "edit", scope, original: currentOccurrence };
  const formTitle = currentOccurrence.isRecurring && scope === "series" ? "Изменить последовательность" : "Изменить запись";
  populateForm(source, "Сохранить изменения", formTitle, scope !== "occurrence");
  openDialog(elements.entryDialog, opener);
  requestAnimationFrame(() => elements.entryTitle.focus());
}

function copyCurrentOccurrence() {
  if (!currentOccurrence) return;
  const copy = { ...currentOccurrence, date: currentOccurrence.displayDate, recurrence: normalizeRecurrence() };
  closeDialog(elements.detailDialog, false);
  formContext = { mode: "copy", scope: "single", original: currentOccurrence };
  populateForm(copy, "Создать новую запись", "Копия записи", true);
  openDialog(elements.entryDialog, currentEntryOpener);
  requestAnimationFrame(() => elements.entryTitle.focus());
}

function populateForm(entry, eyebrow, title, allowRecurrence) {
  elements.entryForm.reset();
  elements.formError.classList.add("is-hidden");
  elements.formError.textContent = "";
  elements.entryDialogEyebrow.textContent = eyebrow;
  elements.entryDialogTitle.textContent = title;
  elements.saveEntryButton.textContent = "Готово";
  elements.entryType.value = entry.type || "task";
  entryMode = entry.type === "task" ? "task" : entry.type === "income" ? "income" : "outgoing";
  syncEntryModeButtons();
  elements.entryTitle.value = entry.title || "";
  elements.entryDate.value = entry.date || selectedDate;
  elements.entryStartTime.value = entry.startTime || "";
  elements.entryEndTime.value = entry.endTime || "";
  elements.entryNote.value = entry.note || "";
  elements.entryAmount.value = entry.type === "task" ? "" : (entry.amount ?? "");
  elements.repeatBox.classList.toggle("is-hidden", !allowRecurrence);
  elements.openRepeatButton.classList.toggle("is-hidden", !allowRecurrence);
  elements.extraFieldGrid.classList.toggle("is-single", !allowRecurrence);
  updateTypeFields(entry.categoryId, entry.accountId, entry.taskTagId);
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

function updateTypeFields(preferredCategory = elements.entryCategory.value, preferredAccount = elements.entryAccount.value, preferredTaskTag = elements.entryTaskTag.value) {
  const type = elements.entryType.value;
  const allowedTypes = entryMode === "outgoing" ? ["expense", "payment"] : [type];
  const categories = snapshot.categories.filter((category) => allowedTypes.includes(category.type)).sort((a, b) => {
    if (a.type !== b.type) return a.type === "payment" ? -1 : 1;
    return a.name.localeCompare(b.name, "ru");
  });
  elements.entryCategory.innerHTML = categories.map((category) => `<option value="${escapeHtml(category.id)}">${escapeHtml(category.name)}</option>`).join("");
  if (categories.some((item) => item.id === preferredCategory)) elements.entryCategory.value = preferredCategory;
  elements.entryTaskTag.innerHTML = `<option value="">Без метки</option>${snapshot.taskTags.map((tag) => `<option value="${escapeHtml(tag.id)}">${escapeHtml(`${tag.marker || "★"} ${tag.name}`)}</option>`).join("")}`;
  if (snapshot.taskTags.some((tag) => tag.id === preferredTaskTag)) elements.entryTaskTag.value = preferredTaskTag;
  syncOutgoingTypeFromCategory();
  const accounts = [...snapshot.accounts].sort(compareAccounts);
  elements.entryAccount.innerHTML = accounts.map((account) => `<option value="${escapeHtml(account.id)}">${escapeHtml(account.name)}</option>`).join("");
  if (accounts.some((item) => item.id === preferredAccount)) elements.entryAccount.value = preferredAccount;
  const isTask = entryMode === "task";
  elements.entryCategoryLabel.textContent = isTask ? "Категория задачи" : "Статья";
  elements.taskTagField.classList.toggle("is-hidden", !isTask);
  elements.financialFields.classList.toggle("is-hidden", isTask);
  elements.accountField.classList.toggle("is-hidden", isTask);
  elements.entryDateLabel.textContent = entryMode === "outgoing" ? "Дата первого платежа" : entryMode === "income" ? "Дата поступления" : "Дата";
  elements.entryAccountLabel.textContent = entryMode === "income" ? "Счёт зачисления" : "Счёт списания";
  syncEntryTimeFields();
}

function handleEntryModeClick(event) {
  const button = event.target.closest("[data-entry-mode]");
  if (!button) return;
  entryMode = button.dataset.entryMode;
  elements.entryType.value = entryMode === "outgoing" ? "payment" : entryMode;
  syncEntryModeButtons();
  updateTypeFields(firstCategoryId(elements.entryType.value), elements.entryAccount.value);
}

function syncEntryModeButtons() {
  elements.entryTypeSegments.querySelectorAll("[data-entry-mode]").forEach((button) => {
    const active = button.dataset.entryMode === entryMode;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function syncOutgoingTypeFromCategory() {
  if (entryMode === "outgoing") {
    const category = snapshot.categories.find((item) => item.id === elements.entryCategory.value);
    if (category && (category.type === "expense" || category.type === "payment")) elements.entryType.value = category.type;
  }
  syncEntryTimeFields();
}

function syncEntryTimeFields() {
  const hidden = elements.entryType.value !== "task";
  elements.entryTimeFields.classList.toggle("is-hidden", hidden);
  if (hidden) {
    elements.entryStartTime.value = "";
    elements.entryEndTime.value = "";
  }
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
  elements.repeatIntervalUnit.textContent = ({ daily: "кал. дн.", workdays: "раб. дн.", weekly: "нед.", monthly: "мес.", yearly: "г." })[frequency] || "";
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
  if (elements.entryType.value === "task") {
    const startTime = elements.entryStartTime.value;
    const endTime = elements.entryEndTime.value;
    if ((startTime && !endTime) || (!startTime && endTime)) return invalid("Укажите и время начала, и время окончания.", startTime ? elements.entryEndTime : elements.entryStartTime);
    if (startTime && (!isTimeString(startTime) || !isTimeString(endTime))) return invalid("Укажите время с точностью до минуты.", !isTimeString(startTime) ? elements.entryStartTime : elements.entryEndTime);
    if (startTime && endTime <= startTime) return invalid("Время окончания должно быть позже времени начала.", elements.entryEndTime);
  }
  if (!elements.entryCategory.value) return invalid(elements.entryType.value === "task" ? "Выберите категорию задачи." : "Выберите статью.", elements.entryCategory);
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
    startTime: type === "task" ? elements.entryStartTime.value : "",
    endTime: type === "task" ? elements.entryEndTime.value : "",
    categoryId: elements.entryCategory.value,
    taskTagId: type === "task" ? (elements.entryTaskTag.value || null) : null,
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
  showAllUpcoming = false;
  renderCalendar();
  renderMonthSummary();
  renderSelectedDay();
  renderFinance();
  updateHeaderForView(document.querySelector(".nav-item.is-active[data-view]")?.dataset.view || "calendar");
}

function returnToToday() {
  const today = new Date();
  activeMonth = startOfMonth(today);
  selectedDate = toDateString(today);
  showAllUpcoming = false;
  renderCalendar();
  renderMonthSummary();
  renderSelectedDay();
  renderFinance();
  updateHeaderForView(document.querySelector(".nav-item.is-active[data-view]")?.dataset.view || "calendar");
}

function switchView(viewName) {
  if (viewName === "data") collapseDirectoryAccordions();
  document.querySelectorAll(".view").forEach((view) => view.classList.remove("is-active"));
  document.getElementById(`${viewName}View`).classList.add("is-active");
  document.querySelectorAll(".nav-item[data-view]").forEach((button) => button.classList.toggle("is-active", button.dataset.view === viewName));
  updateHeaderForView(viewName);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function collapseDirectoryAccordions() {
  document.querySelectorAll("[data-directory-accordion]").forEach((section) => { section.open = false; });
}

function updateHeaderForView(viewName) {
  const monthLabel = capitalize(new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" }).format(activeMonth));
  const profileName = currentProfileName();
  const headers = {
    calendar: ["Планы и деньги", `${greetingForHour(new Date().getHours())}, ${profileName}`],
    finance: ["Финансы", monthLabel],
    data: ["Справочники", "Счета, статьи и задачи"],
    settings: ["Настройки", profileName]
  };
  const [title, subtitle] = headers[viewName] || headers.calendar;
  elements.appHeaderTitle.textContent = title;
  elements.appHeaderSubtitle.textContent = subtitle;
}

function startGreetingRefresh() {
  const refresh = () => updateHeaderForView(document.querySelector(".nav-item.is-active[data-view]")?.dataset.view || "calendar");
  window.setInterval(refresh, 60_000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
}

function renderProfileSettings() {
  const name = currentProfileName();
  const avatar = settingValue(PROFILE_AVATAR_KEY, "");
  const initial = profileInitial(name);
  elements.profileNameInput.value = settingValue(PROFILE_NAME_KEY, "");
  elements.profileAvatarInitial.textContent = initial;
  elements.profilePhotoInitial.textContent = initial;
  elements.profileAvatarButton.setAttribute("aria-label", `Открыть настройки профиля ${name}`);
  setProfileImage(elements.profileAvatarImage, elements.profileAvatarInitial, avatar);
  setProfileImage(elements.profilePhotoImage, elements.profilePhotoInitial, avatar);
  elements.removeProfilePhotoButton.disabled = !avatar;
  const theme = normalizeProfileTheme(settingValue(PROFILE_THEME_KEY, "plum"));
  document.querySelectorAll('input[name="profileTheme"]').forEach((input) => { input.checked = input.value === theme; });
  const passwordEnabled = Boolean(readPasswordRecord());
  elements.passwordStatus.textContent = passwordEnabled ? "Включен" : "Выключен";
  elements.configurePasswordButton.textContent = passwordEnabled ? "Изменить пароль" : "Настроить пароль";
  updateHeaderForView(document.querySelector(".nav-item.is-active[data-view]")?.dataset.view || "calendar");
}

function applyProfileAppearance() {
  const theme = normalizeProfileTheme(settingValue(PROFILE_THEME_KEY, "plum"));
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = PROFILE_THEME_COLORS[theme];
}

function continueStartupGate() {
  const passwordRecord = readPasswordRecord();
  if (passwordRecord && !startupUnlocked) {
    document.body.classList.add("profile-pending");
    elements.unlockError.classList.add("is-hidden");
    if (!elements.unlockDialog.open) openDialog(elements.unlockDialog, null);
    queueMicrotask(() => elements.unlockPassword.focus());
    return;
  }
  if (!settingValue(PROFILE_NAME_KEY, "")) {
    document.body.classList.add("profile-pending");
    elements.firstProfileError.classList.add("is-hidden");
    if (!elements.firstProfileDialog.open) openDialog(elements.firstProfileDialog, null);
    queueMicrotask(() => elements.firstProfileName.focus());
    return;
  }
  document.body.classList.remove("profile-pending");
}

async function saveFirstProfile(event) {
  event.preventDefault();
  const name = normalizeProfileName(elements.firstProfileName.value);
  if (!isValidProfileName(name)) {
    showInlineError(elements.firstProfileError, "Введите имя длиной от 1 до 40 символов.");
    return;
  }
  elements.firstProfileError.classList.add("is-hidden");
  try {
    await saveSetting(PROFILE_NAME_KEY, name);
    elements.firstProfileName.value = "";
    closeDialog(elements.firstProfileDialog, false);
    renderProfileSettings();
    continueStartupGate();
  } catch {
    showInlineError(elements.firstProfileError, "Не удалось сохранить имя. Попробуйте ещё раз.");
  }
}

async function saveProfileNameFromSettings() {
  const name = normalizeProfileName(elements.profileNameInput.value);
  if (!isValidProfileName(name)) {
    showProfileStatus("Введите имя длиной от 1 до 40 символов.", true);
    return;
  }
  try {
    await saveSetting(PROFILE_NAME_KEY, name);
    renderProfileSettings();
    showProfileStatus("Имя сохранено.");
  } catch {
    showProfileStatus("Не удалось сохранить имя.", true);
  }
}

async function saveProfilePhoto(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showProfileStatus("Выберите файл изображения.", true);
    return;
  }
  if (file.size > MAX_PROFILE_IMAGE_BYTES) {
    showProfileStatus("Изображение слишком большое. Максимальный размер — 8 МБ.", true);
    return;
  }
  try {
    const dataUrl = await prepareProfileImage(file);
    await saveSetting(PROFILE_AVATAR_KEY, dataUrl);
    renderProfileSettings();
    showProfileStatus("Изображение профиля сохранено на устройстве.");
  } catch {
    showProfileStatus("Не удалось обработать изображение.", true);
  }
}

async function removeProfilePhoto() {
  try {
    await saveSetting(PROFILE_AVATAR_KEY, "");
    renderProfileSettings();
    showProfileStatus("Изображение удалено. Показывается первая буква имени.");
  } catch {
    showProfileStatus("Не удалось удалить изображение.", true);
  }
}

async function saveProfileTheme(event) {
  const input = event.target.closest('input[name="profileTheme"]');
  if (!input) return;
  const theme = normalizeProfileTheme(input.value);
  try {
    await saveSetting(PROFILE_THEME_KEY, theme);
    applyProfileAppearance();
    renderProfileSettings();
    showProfileStatus("Цветовая гамма сохранена.");
  } catch {
    showProfileStatus("Не удалось сохранить цветовую гамму.", true);
  }
}

function openPasswordSettings() {
  const enabled = Boolean(readPasswordRecord());
  elements.passwordDialogTitle.textContent = enabled ? "Изменить пароль" : "Настроить пароль";
  elements.currentPasswordField.classList.toggle("is-hidden", !enabled);
  elements.currentPassword.required = enabled;
  elements.removePasswordButton.classList.toggle("is-hidden", !enabled);
  elements.currentPassword.value = "";
  elements.newPassword.value = "";
  elements.confirmPassword.value = "";
  elements.passwordError.classList.add("is-hidden");
  openDialog(elements.passwordDialog, elements.configurePasswordButton);
}

async function savePasswordSettings(event) {
  event.preventDefault();
  const existing = readPasswordRecord();
  elements.passwordError.classList.add("is-hidden");
  if (existing && !(await verifyPasswordRecord(elements.currentPassword.value, existing))) {
    showInlineError(elements.passwordError, "Текущий пароль указан неверно.");
    return;
  }
  if (elements.newPassword.value.length < 4) {
    showInlineError(elements.passwordError, "Новый пароль должен содержать не менее 4 символов.");
    return;
  }
  if (elements.newPassword.value !== elements.confirmPassword.value) {
    showInlineError(elements.passwordError, "Пароли не совпадают.");
    return;
  }
  elements.savePasswordButton.disabled = true;
  try {
    const record = await createPasswordRecord(elements.newPassword.value);
    localStorage.setItem(PASSWORD_STORAGE_KEY, JSON.stringify(record));
    startupUnlocked = true;
    closeDialog(elements.passwordDialog);
    renderProfileSettings();
    showProfileStatus("Локальная защита паролем включена.");
  } catch {
    showInlineError(elements.passwordError, "Не удалось сохранить пароль в этом браузере.");
  } finally {
    elements.savePasswordButton.disabled = false;
  }
}

async function removePasswordSettings() {
  const existing = readPasswordRecord();
  if (!existing) {
    closeDialog(elements.passwordDialog);
    renderProfileSettings();
    return;
  }
  elements.passwordError.classList.add("is-hidden");
  if (!(await verifyPasswordRecord(elements.currentPassword.value, existing))) {
    showInlineError(elements.passwordError, "Введите правильный текущий пароль, чтобы отключить защиту.");
    return;
  }
  clearPasswordRecord();
  startupUnlocked = false;
  closeDialog(elements.passwordDialog);
  renderProfileSettings();
  showProfileStatus("Локальная защита паролем отключена.");
}

async function unlockApplication(event) {
  event.preventDefault();
  const record = readPasswordRecord();
  if (!record) {
    startupUnlocked = true;
    closeDialog(elements.unlockDialog, false);
    continueStartupGate();
    return;
  }
  elements.unlockButton.disabled = true;
  elements.unlockError.classList.add("is-hidden");
  try {
    if (!(await verifyPasswordRecord(elements.unlockPassword.value, record))) {
      showInlineError(elements.unlockError, "Неверный пароль.");
      elements.unlockPassword.select();
      return;
    }
    startupUnlocked = true;
    elements.unlockPassword.value = "";
    closeDialog(elements.unlockDialog, false);
    continueStartupGate();
  } finally {
    elements.unlockButton.disabled = false;
  }
}

function readPasswordRecord() {
  try {
    const raw = localStorage.getItem(PASSWORD_STORAGE_KEY);
    if (!raw) return null;
    const record = JSON.parse(raw);
    if (isPasswordRecord(record)) return record;
    clearPasswordRecord();
    return null;
  } catch {
    clearPasswordRecord();
    return null;
  }
}

function clearPasswordRecord() {
  try { localStorage.removeItem(PASSWORD_STORAGE_KEY); } catch { /* Хранилище браузера недоступно. */ }
}

async function saveSetting(key, value) {
  const item = { key, value };
  await putOne(STORES.settings, item);
  const index = snapshot.settings.findIndex((setting) => setting.key === key);
  if (index >= 0) snapshot.settings[index] = item;
  else snapshot.settings.push(item);
}

function settingValue(key, fallback = "") {
  return snapshot?.settings?.find((item) => item.key === key)?.value ?? fallback;
}

function currentProfileName() {
  return normalizeProfileName(settingValue(PROFILE_NAME_KEY, "")) || "Пользователь";
}

function isValidProfileName(value) {
  return value.length >= 1 && value.length <= 40;
}

function setProfileImage(image, fallback, dataUrl) {
  const hasImage = typeof dataUrl === "string" && dataUrl.startsWith("data:image/");
  image.classList.toggle("is-hidden", !hasImage);
  fallback.classList.toggle("is-hidden", hasImage);
  if (hasImage) image.src = dataUrl;
  else image.removeAttribute("src");
}

function showProfileStatus(message, isError = false) {
  elements.profileStatus.textContent = message;
  elements.profileStatus.classList.toggle("is-error", isError);
  elements.profileStatus.classList.remove("is-hidden");
}

function prepareProfileImage(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      try {
        const side = Math.min(image.naturalWidth, image.naturalHeight);
        const sourceX = Math.floor((image.naturalWidth - side) / 2);
        const sourceY = Math.floor((image.naturalHeight - side) / 2);
        const canvas = document.createElement("canvas");
        canvas.width = 256;
        canvas.height = 256;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas unavailable");
        context.drawImage(image, sourceX, sourceY, side, side, 0, 0, 256, 256);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      } catch (error) {
        reject(error);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Image load failed"));
    };
    image.src = objectUrl;
  });
}

async function prepareOfflineMode() {
  if (!("serviceWorker" in navigator)) {
    elements.offlineStatus.textContent = "Не поддерживается браузером";
    return;
  }
  if (!location.protocol.startsWith("http")) {
    elements.offlineStatus.textContent = "Требуется открытие по HTTPS";
    return;
  }
  try {
    const registration = await navigator.serviceWorker.register("./service-worker.js");
    updateRegistration = registration;
    monitorRegistration(registration);
    await navigator.serviceWorker.ready;
    elements.offlineStatus.textContent = "Готово";
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (updateRequested) window.location.reload(); });
  } catch (error) {
    console.error("Offline mode preparation failed", error);
    elements.offlineStatus.textContent = "Не удалось подготовить";
  }
}

function exportBackup() {
  try {
    const backup = buildBackup(snapshot, APP_VERSION, DB_VERSION);
    const blob = new Blob([serializeBackup(backup)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = backupFileName();
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showDataStatus("Резервная копия подготовлена. Сохраните файл в надёжном месте.");
  } catch (error) {
    console.error("Backup export failed", error);
    showDataStatus("Не удалось создать резервную копию. Данные не изменены.", true);
  }
}

async function handleBackupFile(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > MAX_BACKUP_FILE_BYTES) {
    showDataStatus("Файл слишком большой. Максимальный размер резервной копии — 20 МБ.", true);
    return;
  }
  try {
    const parsed = parseAndValidateBackup(await file.text(), DB_VERSION);
    pendingRestore = parsed;
    const counts = backupCounts(parsed.data);
    const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" }).format(new Date(parsed.backup.exportedAt));
    elements.backupPreviewMeta.textContent = `Копия создана ${date}. Версия программы: ${parsed.backup.appVersion}.`;
    elements.backupPreviewCounts.innerHTML = [
      ["Записи календаря", counts.entries],
      ["Исключения повторов", counts.seriesExceptions],
      ["Счета", counts.accounts],
      ["Статьи и категории", counts.categories],
      ["Метки задач", counts.taskTags]
    ].map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("");
    elements.restoreError.classList.add("is-hidden");
    openDialog(elements.restoreDialog, elements.importBackupButton);
  } catch (error) {
    console.error("Backup validation failed", error);
    showDataStatus(error instanceof Error ? error.message : "Не удалось прочитать резервную копию.", true);
  }
}

async function restoreBackup() {
  if (!pendingRestore) return;
  elements.confirmRestoreButton.disabled = true;
  elements.restoreError.classList.add("is-hidden");
  try {
    snapshot = await replaceDatabaseData(pendingRestore.data);
    selectedFinanceAccountId = null;
    showFirstTip = !snapshot.settings.find((item) => item.key === "onboardingDismissed")?.value;
    applyProfileAppearance();
    closeDialog(elements.restoreDialog);
    renderAll();
    continueStartupGate();
    showDataStatus("Данные успешно восстановлены из резервной копии.");
  } catch (error) {
    console.error("Backup restore failed", error);
    elements.restoreError.textContent = "Восстановление не выполнено. Прежние данные сохранены.";
    elements.restoreError.classList.remove("is-hidden");
  } finally {
    elements.confirmRestoreButton.disabled = false;
  }
}

function openClearDataDialog() {
  resetClearDataDialog();
  openDialog(elements.clearDataDialog, elements.openClearDataButton);
}

function resetClearDataDialog() {
  clearDataStage = 1;
  elements.clearDataDialogTitle.textContent = "Очистить все данные?";
  elements.clearDataCopy.textContent = "Будут удалены все записи календаря, изменения справочников и настроек. Сначала скачайте резервную копию.";
  elements.confirmClearDataButton.textContent = "Продолжить";
  elements.confirmClearDataButton.disabled = false;
  elements.clearDataError.classList.add("is-hidden");
}

async function advanceClearData() {
  if (clearDataStage === 1) {
    clearDataStage = 2;
    elements.clearDataDialogTitle.textContent = "Последнее подтверждение";
    elements.clearDataCopy.textContent = "Отменить очистку будет нельзя. Убедитесь, что нужная резервная копия уже сохранена отдельно.";
    elements.confirmClearDataButton.textContent = "Удалить все данные";
    return;
  }
  elements.confirmClearDataButton.disabled = true;
  elements.clearDataError.classList.add("is-hidden");
  try {
    snapshot = await resetDatabaseData();
    clearPasswordRecord();
    startupUnlocked = false;
    selectedFinanceAccountId = null;
    currentOccurrence = null;
    activeMonth = startOfMonth(new Date());
    selectedDate = toDateString(new Date());
    showFirstTip = true;
    closeDialog(elements.clearDataDialog);
    applyProfileAppearance();
    renderAll();
    showDataStatus("Все данные удалены. Начальные счета и статьи восстановлены.");
    continueStartupGate();
  } catch (error) {
    console.error("Data reset failed", error);
    elements.clearDataError.textContent = "Очистка не выполнена. Текущие данные сохранены.";
    elements.clearDataError.classList.remove("is-hidden");
    elements.confirmClearDataButton.disabled = false;
  }
}

function showDataStatus(message, isError = false) {
  elements.dataActionStatus.textContent = message;
  elements.dataActionStatus.classList.toggle("is-error", isError);
  elements.dataActionStatus.classList.remove("is-hidden");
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
  document.body.classList.remove("profile-pending");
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

function monthOccurrences() {
  const start = toDateString(new Date(activeMonth.getFullYear(), activeMonth.getMonth(), 1));
  const end = toDateString(new Date(activeMonth.getFullYear(), activeMonth.getMonth() + 1, 0));
  return expandEntries(snapshot.entries, snapshot.seriesExceptions, start, end);
}

function sumOccurrences(occurrences, type) {
  return occurrences.filter((item) => item.type === type).reduce((sum, item) => sum + Number(item.amount || 0), 0);
}

function signedMoney(value, sign) {
  return `${sign}${formatMoney(Math.abs(Number(value || 0)))}`;
}

function calendarDayLabel(date, count, importantDateCount = 0) {
  const label = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(date);
  const entries = count ? `, записей: ${count}` : "";
  const importantDates = importantDateCount ? `, важных дат: ${importantDateCount}` : "";
  return `${label}${entries}${importantDates}`;
}

function categoryName(id) { return snapshot.categories.find((item) => item.id === id)?.name || ""; }
function taskTagName(id) { return snapshot.taskTags.find((item) => item.id === id)?.name || ""; }
function accountName(id) { return snapshot.accounts.find((item) => item.id === id)?.name || ""; }
function firstCategoryId(type) {
  if (type === "task" && snapshot.categories.some((item) => item.id === "category-task-personal")) return "category-task-personal";
  return snapshot.categories.find((item) => item.type === type)?.id || "";
}
function isImportantDateOccurrence(item) { return item.type === "task" && item.taskTagId === IMPORTANT_DATE_TAG_ID; }
function compareOccurrences(a, b) {
  return a.displayDate.localeCompare(b.displayDate)
    || String(a.startTime || "").localeCompare(String(b.startTime || ""))
    || String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
}
function formatTimeRange(item) {
  if (item?.type !== "task") return "";
  return isTimeString(item?.startTime) && isTimeString(item?.endTime) ? `${item.startTime}–${item.endTime}` : "";
}
function isTimeString(value) {
  if (!/^\d{2}:\d{2}$/.test(String(value || ""))) return false;
  const [hours, minutes] = value.split(":").map(Number);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}
function compareAccounts(a, b) {
  const aIndex = ACCOUNT_ORDER.indexOf(a.id);
  const bIndex = ACCOUNT_ORDER.indexOf(b.id);
  if (aIndex === -1 && bIndex === -1) return a.name.localeCompare(b.name, "ru");
  if (aIndex === -1) return 1;
  if (bIndex === -1) return -1;
  return aIndex - bIndex;
}
function invalid(message, field) { return { ok: false, message, field }; }

function showFormError(message) {
  elements.formError.textContent = message;
  elements.formError.classList.remove("is-hidden");
}

function showInlineError(element, message) {
  element.textContent = message;
  element.classList.remove("is-hidden");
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
