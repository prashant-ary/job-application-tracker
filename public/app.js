const STATUSES = ["Applied", "Interview", "Offer", "Rejected"];
const TOKEN_KEY = "jobTrackerToken";

const state = {
  applications: [],
  reminders: [],
  notifiedReminderIds: new Set(JSON.parse(localStorage.getItem("jobTrackerNotifiedReminders") || "[]")),
  user: null,
  token: localStorage.getItem(TOKEN_KEY),
  authMode: "login",
  resetToken: new URLSearchParams(window.location.search).get("resetToken"),
  search: "",
  filter: "All"
};

const elements = {
  authShell: document.querySelector("#authShell"),
  appShell: document.querySelector("#appShell"),
  authForm: document.querySelector("#authForm"),
  loginModeButton: document.querySelector("#loginModeButton"),
  signupModeButton: document.querySelector("#signupModeButton"),
  authSubmitButton: document.querySelector("#authSubmitButton"),
  nameField: document.querySelector("#nameField"),
  nameInput: document.querySelector("#nameInput"),
  emailInput: document.querySelector("#emailInput"),
  passwordField: document.querySelector("#passwordField"),
  passwordInput: document.querySelector("#passwordInput"),
  resetPasswordField: document.querySelector("#resetPasswordField"),
  resetPasswordInput: document.querySelector("#resetPasswordInput"),
  authError: document.querySelector("#authError"),
  authNotice: document.querySelector("#authNotice"),
  forgotPasswordButton: document.querySelector("#forgotPasswordButton"),
  logoutButton: document.querySelector("#logoutButton"),
  notificationButton: document.querySelector("#notificationButton"),
  userLabel: document.querySelector("#userLabel"),
  applicationForm: document.querySelector("#applicationForm"),
  applicationId: document.querySelector("#applicationId"),
  formTitle: document.querySelector("#formTitle"),
  formError: document.querySelector("#formError"),
  companyInput: document.querySelector("#companyInput"),
  roleInput: document.querySelector("#roleInput"),
  linkInput: document.querySelector("#linkInput"),
  statusInput: document.querySelector("#statusInput"),
  notesInput: document.querySelector("#notesInput"),
  cancelEditButton: document.querySelector("#cancelEditButton"),
  showFormButton: document.querySelector("#showFormButton"),
  searchInput: document.querySelector("#searchInput"),
  filterInput: document.querySelector("#filterInput"),
  applicationList: document.querySelector("#applicationList"),
  emptyState: document.querySelector("#emptyState"),
  reminderForm: document.querySelector("#reminderForm"),
  reminderApplicationInput: document.querySelector("#reminderApplicationInput"),
  reminderDateInput: document.querySelector("#reminderDateInput"),
  reminderMessageInput: document.querySelector("#reminderMessageInput"),
  reminderError: document.querySelector("#reminderError"),
  reminderList: document.querySelector("#reminderList"),
  reminderEmptyState: document.querySelector("#reminderEmptyState"),
  countTotal: document.querySelector("#countTotal"),
  countApplied: document.querySelector("#countApplied"),
  countInterview: document.querySelector("#countInterview"),
  countOffer: document.querySelector("#countOffer"),
  countRejected: document.querySelector("#countRejected")
};

async function request(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };

  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const response = await fetch(path, {
    ...options,
    headers
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ errors: ["Something went wrong."] }));
    throw new Error(error.errors?.join(" ") || "Something went wrong.");
  }

  if (response.status === 204) {
    return null;
  }

  return response.json();
}

function setAuthMode(mode) {
  state.authMode = mode;
  const isSignup = mode === "signup";
  const isForgot = mode === "forgot";
  const isReset = mode === "reset";
  const usesLoginPassword = mode === "login" || isSignup;

  elements.nameField.classList.toggle("hidden", !isSignup);
  elements.nameInput.required = isSignup;
  elements.passwordField.classList.toggle("hidden", !usesLoginPassword);
  elements.passwordInput.required = usesLoginPassword;
  elements.resetPasswordField.classList.toggle("hidden", !isReset);
  elements.resetPasswordInput.required = isReset;
  elements.emailInput.closest("label").classList.toggle("hidden", isReset);
  elements.authSubmitButton.textContent = isSignup
    ? "Create account"
    : isForgot
      ? "Send reset link"
      : isReset
        ? "Reset password"
        : "Log in";
  elements.loginModeButton.className = `flex-1 rounded px-3 py-2 text-sm font-bold ${mode === "login" || isForgot || isReset ? "bg-white shadow-sm" : ""}`;
  elements.signupModeButton.className = `flex-1 rounded px-3 py-2 text-sm font-bold ${isSignup ? "bg-white shadow-sm" : ""}`;
  elements.forgotPasswordButton.textContent = isForgot || isReset ? "Back to login" : "Forgot password?";
  elements.authError.classList.add("hidden");
  elements.authNotice.classList.add("hidden");
}

function setSession({ user, token }) {
  state.user = user;
  state.token = token;
  localStorage.setItem(TOKEN_KEY, token);
  renderShell();
}

function clearSession() {
  state.user = null;
  state.token = null;
  state.applications = [];
  state.reminders = [];
  state.notifiedReminderIds.clear();
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem("jobTrackerNotifiedReminders");
  renderShell();
}

function renderShell() {
  const isLoggedIn = Boolean(state.user && state.token);
  elements.authShell.classList.toggle("hidden", isLoggedIn);
  elements.appShell.classList.toggle("hidden", !isLoggedIn);
  elements.appShell.classList.toggle("flex", isLoggedIn);
  elements.userLabel.textContent = isLoggedIn ? `${state.user.name}'s workspace` : "Applications";
  renderNotificationButton();
}

function statusClass(status) {
  const classes = {
    Applied: "bg-mint text-moss",
    Interview: "bg-gold/30 text-[#7a5212]",
    Offer: "bg-[#e2f0ff] text-[#1f5f91]",
    Rejected: "bg-red-50 text-red-700"
  };

  return classes[status] || "bg-black/5 text-black/70";
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(value));
}

function formatDateTime(value) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}

function updateCounts() {
  const counts = Object.fromEntries(STATUSES.map((status) => [status, 0]));

  for (const application of state.applications) {
    counts[application.status] += 1;
  }

  elements.countTotal.textContent = state.applications.length;
  elements.countApplied.textContent = counts.Applied;
  elements.countInterview.textContent = counts.Interview;
  elements.countOffer.textContent = counts.Offer;
  elements.countRejected.textContent = counts.Rejected;
}

function getVisibleApplications() {
  const query = state.search.toLowerCase();

  return state.applications.filter((application) => {
    const matchesStatus = state.filter === "All" || application.status === state.filter;
    const matchesSearch = [application.company, application.role, application.notes]
      .join(" ")
      .toLowerCase()
      .includes(query);

    return matchesStatus && matchesSearch;
  });
}

function renderApplications() {
  const visibleApplications = getVisibleApplications();
  elements.applicationList.innerHTML = "";
  elements.emptyState.classList.toggle("hidden", visibleApplications.length > 0);

  for (const application of visibleApplications) {
    const item = document.createElement("article");
    item.className = "grid gap-4 p-4 lg:grid-cols-[1fr_auto]";

    const link = application.link
      ? `<a class="font-semibold text-moss underline-offset-4 hover:underline" href="${escapeAttribute(application.link)}" target="_blank" rel="noreferrer">Open role</a>`
      : "";

    item.innerHTML = `
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="break-words text-lg font-bold">${escapeHtml(application.company)}</h3>
          <span class="rounded-full px-2.5 py-1 text-xs font-bold ${statusClass(application.status)}">${application.status}</span>
        </div>
        <p class="mt-1 break-words font-medium text-black/70">${escapeHtml(application.role)}</p>
        <p class="mt-2 text-sm text-black/50">Added ${formatDate(application.date)}</p>
        ${application.notes ? `<p class="mt-3 max-w-3xl break-words text-sm leading-6 text-black/65">${escapeHtml(application.notes)}</p>` : ""}
        <div class="mt-3">${link}</div>
      </div>
      <div class="flex flex-wrap items-start gap-2 lg:justify-end">
        <select class="status-select rounded-md border border-black/15 px-3 py-2 text-sm font-semibold outline-none focus:border-moss focus:ring-2 focus:ring-moss/20" data-id="${application.id}">
          ${STATUSES.map((status) => `<option ${status === application.status ? "selected" : ""}>${status}</option>`).join("")}
        </select>
        <button class="edit-button rounded-md border border-black/10 px-3 py-2 text-sm font-semibold hover:bg-black/5" data-id="${application.id}">Edit</button>
        <button class="delete-button rounded-md border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50" data-id="${application.id}">Delete</button>
      </div>
    `;

    elements.applicationList.appendChild(item);
  }
}

function renderReminderApplicationOptions() {
  elements.reminderApplicationInput.innerHTML = state.applications.length
    ? state.applications
        .map((application) => `<option value="${application.id}">${escapeHtml(application.company)} - ${escapeHtml(application.role)}</option>`)
        .join("")
    : `<option value="">Add an application first</option>`;
  elements.reminderApplicationInput.disabled = state.applications.length === 0;
}

function renderReminders() {
  elements.reminderList.innerHTML = "";
  elements.reminderEmptyState.classList.toggle("hidden", state.reminders.length > 0);

  for (const reminder of state.reminders) {
    const item = document.createElement("article");
    item.className = `grid gap-3 p-4 md:grid-cols-[auto_1fr_auto] ${reminder.completed ? "bg-black/[0.02]" : ""}`;
    item.innerHTML = `
      <input class="reminder-toggle mt-1 h-5 w-5 accent-moss" type="checkbox" data-id="${reminder.id}" ${reminder.completed ? "checked" : ""} />
      <div class="min-w-0">
        <p class="break-words font-bold ${reminder.completed ? "text-black/45 line-through" : ""}">${escapeHtml(reminder.message)}</p>
        <p class="mt-1 text-sm text-black/55">${formatDateTime(reminder.remindAt)} · ${escapeHtml(reminder.applicationCompany)} / ${escapeHtml(reminder.applicationRole)}</p>
      </div>
      <button class="delete-reminder-button rounded-md border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50" data-id="${reminder.id}">Delete</button>
    `;

    elements.reminderList.appendChild(item);
  }
}

function renderNotificationButton() {
  if (!("Notification" in window)) {
    elements.notificationButton.textContent = "Notifications unavailable";
    elements.notificationButton.disabled = true;
    elements.notificationButton.classList.add("opacity-60");
    return;
  }

  elements.notificationButton.textContent =
    Notification.permission === "granted" ? "Notifications enabled" : "Enable notifications";
  elements.notificationButton.disabled = Notification.permission === "denied";
}

function persistNotifiedReminderIds() {
  localStorage.setItem("jobTrackerNotifiedReminders", JSON.stringify([...state.notifiedReminderIds]));
}

function checkDueReminders() {
  if (!state.user || !("Notification" in window) || Notification.permission !== "granted") {
    return;
  }

  const now = Date.now();

  for (const reminder of state.reminders) {
    const isDue = new Date(reminder.remindAt).getTime() <= now;

    if (reminder.completed || !isDue || state.notifiedReminderIds.has(reminder.id)) {
      continue;
    }

    new Notification("Job application reminder", {
      body: `${reminder.message} (${reminder.applicationCompany} - ${reminder.applicationRole})`,
      tag: `job-tracker-reminder-${reminder.id}`
    });
    state.notifiedReminderIds.add(reminder.id);
  }

  persistNotifiedReminderIds();
}

function render() {
  updateCounts();
  renderApplications();
  renderReminderApplicationOptions();
  renderReminders();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    };

    return entities[character];
  });
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, "&#096;");
}

function resetForm() {
  elements.applicationForm.reset();
  elements.applicationId.value = "";
  elements.formTitle.textContent = "Add application";
  elements.formError.classList.add("hidden");
  elements.cancelEditButton.classList.add("hidden");
}

function showForm() {
  elements.applicationForm.classList.remove("hidden");
  elements.companyInput.focus();
}

function editApplication(id) {
  const application = state.applications.find((item) => item.id === id);
  if (!application) return;

  elements.applicationId.value = application.id;
  elements.companyInput.value = application.company;
  elements.roleInput.value = application.role;
  elements.linkInput.value = application.link;
  elements.statusInput.value = application.status;
  elements.notesInput.value = application.notes;
  elements.formTitle.textContent = "Edit application";
  elements.cancelEditButton.classList.remove("hidden");
  showForm();
  elements.applicationForm.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function loadApplications() {
  state.applications = await request("/api/applications");
}

async function loadReminders() {
  state.reminders = await request("/api/reminders");
}

async function loadWorkspace() {
  await Promise.all([loadApplications(), loadReminders()]);
  render();
  checkDueReminders();
}

elements.authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  elements.authError.classList.add("hidden");
  elements.authNotice.classList.add("hidden");

  const payload = {
    name: elements.nameInput.value,
    email: elements.emailInput.value,
    password: elements.passwordInput.value
  };

  try {
    let result;

    if (state.authMode === "forgot") {
      result = await request("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: elements.emailInput.value })
      });
      elements.authNotice.textContent = result.resetUrl
        ? `${result.message} Local reset link: ${result.resetUrl}`
        : result.message;
      elements.authNotice.classList.remove("hidden");
      return;
    }

    if (state.authMode === "reset") {
      result = await request("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
          token: state.resetToken,
          password: elements.resetPasswordInput.value
        })
      });
      window.history.replaceState({}, document.title, window.location.pathname);
    } else {
      result = await request(`/api/auth/${state.authMode}`, {
        method: "POST",
        body: JSON.stringify(payload)
      });
    }

    setSession(result);
    await loadWorkspace();
  } catch (error) {
    elements.authError.textContent = error.message;
    elements.authError.classList.remove("hidden");
  }
});

elements.applicationForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  elements.formError.classList.add("hidden");

  const payload = {
    company: elements.companyInput.value,
    role: elements.roleInput.value,
    link: elements.linkInput.value,
    status: elements.statusInput.value,
    notes: elements.notesInput.value
  };

  try {
    const id = elements.applicationId.value;
    const path = id ? `/api/applications/${id}` : "/api/applications";
    const method = id ? "PUT" : "POST";
    await request(path, {
      method,
      body: JSON.stringify(payload)
    });
    resetForm();
    await loadWorkspace();
  } catch (error) {
    elements.formError.textContent = error.message;
    elements.formError.classList.remove("hidden");
  }
});

elements.reminderForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  elements.reminderError.classList.add("hidden");

  try {
    await request("/api/reminders", {
      method: "POST",
      body: JSON.stringify({
        applicationId: elements.reminderApplicationInput.value,
        remindAt: elements.reminderDateInput.value,
        message: elements.reminderMessageInput.value
      })
    });
    elements.reminderForm.reset();
    await loadReminders();
    renderReminders();
    checkDueReminders();
  } catch (error) {
    elements.reminderError.textContent = error.message;
    elements.reminderError.classList.remove("hidden");
  }
});

elements.applicationList.addEventListener("change", async (event) => {
  if (!event.target.matches(".status-select")) return;

  await request(`/api/applications/${event.target.dataset.id}`, {
    method: "PUT",
    body: JSON.stringify({ status: event.target.value })
  });
  await loadApplications();
  render();
});

elements.applicationList.addEventListener("click", async (event) => {
  const editButton = event.target.closest(".edit-button");
  const deleteButton = event.target.closest(".delete-button");

  if (editButton) {
    editApplication(Number(editButton.dataset.id));
  }

  if (deleteButton) {
    await request(`/api/applications/${deleteButton.dataset.id}`, { method: "DELETE" });
    await loadWorkspace();
  }
});

elements.reminderList.addEventListener("change", async (event) => {
  if (!event.target.matches(".reminder-toggle")) return;

  await request(`/api/reminders/${event.target.dataset.id}`, {
    method: "PUT",
    body: JSON.stringify({ completed: event.target.checked })
  });
  await loadReminders();
  renderReminders();
  checkDueReminders();
});

elements.reminderList.addEventListener("click", async (event) => {
  const deleteButton = event.target.closest(".delete-reminder-button");
  if (!deleteButton) return;

  await request(`/api/reminders/${deleteButton.dataset.id}`, { method: "DELETE" });
  await loadReminders();
  renderReminders();
  checkDueReminders();
});

elements.searchInput.addEventListener("input", (event) => {
  state.search = event.target.value;
  renderApplications();
});

elements.filterInput.addEventListener("change", (event) => {
  state.filter = event.target.value;
  renderApplications();
});

elements.cancelEditButton.addEventListener("click", resetForm);
elements.showFormButton.addEventListener("click", showForm);
elements.loginModeButton.addEventListener("click", () => setAuthMode("login"));
elements.signupModeButton.addEventListener("click", () => setAuthMode("signup"));
elements.logoutButton.addEventListener("click", clearSession);
elements.forgotPasswordButton.addEventListener("click", () => {
  setAuthMode(state.authMode === "forgot" || state.authMode === "reset" ? "login" : "forgot");
});
elements.notificationButton.addEventListener("click", async () => {
  if (!("Notification" in window)) return;
  await Notification.requestPermission();
  renderNotificationButton();
  checkDueReminders();
});

setAuthMode(state.resetToken ? "reset" : "login");
renderShell();
setInterval(() => {
  if (!state.user) return;
  loadReminders()
    .then(() => {
      renderReminders();
      checkDueReminders();
    })
    .catch(() => {});
}, 60000);

if (state.token) {
  request("/api/auth/me")
    .then(({ user }) => {
      state.user = user;
      renderShell();
      return loadWorkspace();
    })
    .catch(clearSession);
}
