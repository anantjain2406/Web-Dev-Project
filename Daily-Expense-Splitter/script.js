/* ---------- STATE ---------- */
// v2 starts with no sample people or groups.
const STORAGE_KEY = "expenseSplitter.v2";
const RATES_KEY = "expenseSplitter.rates";
let state = { groups: [], activeGroupId: null };
let rates = { INR: 1 };
let currentCurrency = "INR";
let editingId = null;

const $ = id => document.getElementById(id);

function activeGroup() {
  return state.groups.find(group => group.id === state.activeGroupId) || null;
}

/* ---------- LOCAL STORAGE ---------- */
function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn("Could not save app data:", e);
  }
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.groups)) {
      state = saved;
    }
  } catch (e) {
    console.warn("Could not load app data:", e);
  }

  // Ensure the selected group still exists.
  if (!state.groups.some(group => group.id === state.activeGroupId)) {
    state.activeGroupId = state.groups[0]?.id ?? null;
  }
}

/* ---------- CURRENCY API ---------- */
async function fetchRates() {
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/INR");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    if (data.result !== "success") throw new Error("API error");
    rates = data.rates;
    localStorage.setItem(RATES_KEY, JSON.stringify(rates));
    $("rateStatus").textContent = "Live rates ✔";
  } catch (err) {
    try {
      const cached = JSON.parse(localStorage.getItem(RATES_KEY) || "null");
      if (cached) {
        rates = cached;
        $("rateStatus").textContent = "Offline – using saved rates";
      } else {
        rates = { INR: 1, USD: 0.012, EUR: 0.011, GBP: 0.0095 };
        $("rateStatus").textContent = "Offline – approx. rates";
      }
    } catch {
      rates = { INR: 1, USD: 0.012, EUR: 0.011, GBP: 0.0095 };
      $("rateStatus").textContent = "Offline – approx. rates";
    }
  }
  fillCurrencySelect();
  renderAll();
}

function fillCurrencySelect() {
  const codes = Object.keys(rates).sort();
  $("currency").innerHTML = codes.map(code =>
    `<option value="${code}">${code}</option>`
  ).join("");
  if (!rates[currentCurrency]) currentCurrency = "INR";
  $("currency").value = currentCurrency;
}

function fmt(inrAmount) {
  const value = inrAmount * (rates[currentCurrency] || 1);
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currentCurrency
    }).format(value);
  } catch (e) {
    return value.toFixed(2) + " " + currentCurrency;
  }
}

/* ---------- CORE LOGIC ---------- */
// Equal split: amount divided by the number of selected members.
function calcSplit(expense) {
  return expense.members.length ? expense.amount / expense.members.length : 0;
}

function calcSummary(list, group) {
  if (!group) return [];
  return group.people.map(person => {
    const paid = list.reduce(
      (sum, expense) => sum + (expense.paidBy === person ? expense.amount : 0), 0
    );
    const share = list.reduce(
      (sum, expense) => sum +
        (expense.members.includes(person) ? calcSplit(expense) : 0), 0
    );
    return { person, paid, share, balance: paid - share };
  });
}

const totalOf = list => list.reduce((sum, expense) => sum + expense.amount, 0);

function getVisibleExpenses(group) {
  if (!group) return [];
  const query = $("search").value.trim().toLowerCase();
  const person = $("filterPerson").value;
  return group.expenses.filter(expense =>
    expense.title.toLowerCase().includes(query) &&
    (person === "all" || expense.paidBy === person || expense.members.includes(person))
  );
}

/* ---------- GROUP MANAGEMENT ---------- */
function createGroup() {
  const name = $("newGroup").value.trim();
  const error = $("groupError");

  if (!name) {
    error.textContent = "Enter a group name.";
    return;
  }
  if (state.groups.some(group => group.name.toLowerCase() === name.toLowerCase())) {
    error.textContent = "A group with this name already exists.";
    return;
  }

  const group = {
    id: Date.now().toString(),
    name,
    people: [],
    expenses: []
  };

  state.groups.push(group);
  state.activeGroupId = group.id;
  $("newGroup").value = "";
  error.textContent = "";
  resetForm();
  saveState();
  renderAll();
}

function changeGroup() {
  state.activeGroupId = $("groupSelect").value || null;
  resetForm();
  $("search").value = "";
  saveState();
  renderAll();
}

/* ---------- PEOPLE MANAGEMENT ---------- */
function addPerson() {
  const group = activeGroup();
  const name = $("newPerson").value.trim();
  const error = $("personError");

  if (!group) {
    error.textContent = "Create or select a group first.";
    return;
  }
  if (!name) {
    error.textContent = "Enter a name.";
    return;
  }
  if (group.people.some(person => person.toLowerCase() === name.toLowerCase())) {
    error.textContent = "This person is already in the group.";
    return;
  }

  group.people.push(name);
  $("newPerson").value = "";
  error.textContent = "";
  saveState();
  renderAll();
}

/* ---------- EXPENSE CRUD ---------- */
function saveExpense() {
  const group = activeGroup();
  const title = $("title").value.trim();
  const amount = parseFloat($("amount").value);
  const paidBy = $("paidBy").value;
  const members = [
    ...document.querySelectorAll("#memberBoxes input:checked")
  ].map(checkbox => checkbox.value);
  const error = $("formError");

  if (!group) return (error.textContent = "Create a group first.");
  if (group.people.length === 0) {
    return (error.textContent = "Add at least one person to this group first.");
  }
  if (!title) return (error.textContent = "Please enter a title.");
  if (isNaN(amount) || amount <= 0) {
    return (error.textContent = "Amount must be greater than 0.");
  }
  if (!paidBy) return (error.textContent = "Select who paid.");
  if (members.length === 0) {
    return (error.textContent = "Select at least one member.");
  }

  error.textContent = "";

  if (editingId !== null) {
    const expense = group.expenses.find(item => item.id === editingId);
    if (expense) Object.assign(expense, { title, amount, paidBy, members });
  } else {
    group.expenses.push({
      id: Date.now(),
      title,
      amount,
      paidBy,
      members
    });
  }

  saveState();
  resetForm();
  renderAll();
}

function startEdit(id) {
  const group = activeGroup();
  if (!group) return;

  const expense = group.expenses.find(item => item.id === id);
  if (!expense) return;

  editingId = id;
  $("title").value = expense.title;
  $("amount").value = expense.amount;
  $("paidBy").value = expense.paidBy;

  document.querySelectorAll("#memberBoxes input").forEach(checkbox => {
    checkbox.checked = expense.members.includes(checkbox.value);
  });

  $("formTitle").textContent = "Edit Expense";
  $("saveBtn").textContent = "Update Expense";
  $("cancelBtn").style.display = "";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function deleteExpense(id) {
  const group = activeGroup();
  if (!group || !confirm("Delete this expense?")) return;

  group.expenses = group.expenses.filter(expense => expense.id !== id);
  if (editingId === id) resetForm();
  saveState();
  renderAll();
}

function resetForm() {
  editingId = null;
  $("title").value = "";
  $("amount").value = "";
  $("formError").textContent = "";
  document.querySelectorAll("#memberBoxes input").forEach(checkbox => {
    checkbox.checked = true;
  });
  $("formTitle").textContent = "Add Expense";
  $("saveBtn").textContent = "Add Expense";
  $("cancelBtn").style.display = "none";
}

/* ---------- RENDER ---------- */
function esc(value) {
  const div = document.createElement("div");
  div.textContent = String(value);
  return div.innerHTML;
}

function renderGroups() {
  $("groupSelect").innerHTML = state.groups.map(group =>
    `<option value="${esc(group.id)}">${esc(group.name)}</option>`
  ).join("");

  if (state.activeGroupId) {
    $("groupSelect").value = state.activeGroupId;
  }

  const hasGroup = Boolean(activeGroup());
  $("groupSelect").disabled = !hasGroup;
  $("saveBtn").disabled = !hasGroup || activeGroup().people.length === 0;
  $("addPersonBtn").disabled = !hasGroup;
}

function renderPeople(group) {
  const hasGroup = Boolean(group);
  $("newPerson").disabled = !hasGroup;
  $("peopleList").textContent = hasGroup
    ? (group.people.length ? "Members: " + group.people.join(", ") : "No members added yet.")
    : "Create a group to start adding people.";

  const previousChecked = new Set(
    [...document.querySelectorAll("#memberBoxes input:checked")]
      .map(checkbox => checkbox.value)
  );

  $("memberBoxes").innerHTML = hasGroup
    ? group.people.map(person => `
        <label>
          <input type="checkbox" value="${esc(person)}"
            ${previousChecked.size === 0 || previousChecked.has(person) ? "checked" : ""}>
          ${esc(person)}
        </label>
      `).join("")
    : "";

  const previousPaid = $("paidBy").value;
  $("paidBy").innerHTML = hasGroup
    ? group.people.map(person =>
        `<option value="${esc(person)}">${esc(person)}</option>`
      ).join("")
    : "";

  if (group && group.people.includes(previousPaid)) {
    $("paidBy").value = previousPaid;
  }

  const previousFilter = $("filterPerson").value || "all";
  $("filterPerson").innerHTML = `<option value="all">All people</option>` +
    (hasGroup ? group.people.map(person =>
      `<option value="${esc(person)}">${esc(person)}</option>`
    ).join("") : "");

  $("filterPerson").value =
    group && group.people.includes(previousFilter) ? previousFilter : "all";
}

function renderAll() {
  const group = activeGroup();

  renderGroups();
  renderPeople(group);

  const list = getVisibleExpenses(group);

  $("expenseList").innerHTML = list.length ? list.map(expense => `
    <li class="expense">
      <div>
        <strong>${esc(expense.title)}</strong> — ${fmt(expense.amount)}
        <div class="meta">Paid by ${esc(expense.paidBy)} · Split among ${expense.members.map(esc).join(", ")}</div>
        <div class="meta">Each pays: ${fmt(calcSplit(expense))}</div>
      </div>
      <div class="actions">
        <button class="small" onclick="startEdit(${expense.id})">Edit</button>
        <button class="small del" onclick="deleteExpense(${expense.id})">Delete</button>
      </div>
    </li>
  `).join("") : `<li class="empty">${group ? "No expenses found in this group." : "Create a group to start tracking expenses."}</li>`;

  $("totalSpent").textContent = fmt(totalOf(list));
  $("totalNote").textContent = group
    ? `${list.length} expense(s) in "${group.name}"` +
      (list.length !== group.expenses.length
        ? ` · Showing ${list.length} of ${group.expenses.length} expenses (filtered)`
        : "")
    : "Create a group to get started.";

  $("summaryBody").innerHTML = group
    ? calcSummary(group.expenses, group).map(summary => `
        <tr>
          <td>${esc(summary.person)}</td>
          <td>${fmt(summary.paid)}</td>
          <td>${fmt(summary.share)}</td>
          <td class="${summary.balance >= 0 ? "pos" : "neg"}">
            ${summary.balance >= 0 ? "+" : "−"}${fmt(Math.abs(summary.balance))}
          </td>
        </tr>
      `).join("")
    : `<tr><td colspan="4" class="empty">No group selected.</td></tr>`;

  $("saveBtn").disabled = !group || group.people.length === 0;
}

/* ---------- EVENTS ---------- */
$("saveBtn").addEventListener("click", saveExpense);
$("cancelBtn").addEventListener("click", resetForm);
$("createGroupBtn").addEventListener("click", createGroup);
$("groupSelect").addEventListener("change", changeGroup);
$("addPersonBtn").addEventListener("click", addPerson);
$("newGroup").addEventListener("keydown", event => {
  if (event.key === "Enter") createGroup();
});
$("newPerson").addEventListener("keydown", event => {
  if (event.key === "Enter") addPerson();
});
$("search").addEventListener("input", renderAll);
$("filterPerson").addEventListener("change", renderAll);
$("currency").addEventListener("change", event => {
  currentCurrency = event.target.value;
  renderAll();
});

/* ---------- INIT ---------- */
loadState();
renderAll();
fetchRates();
