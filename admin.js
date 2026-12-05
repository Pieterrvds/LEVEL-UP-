// LEVEL-UP admin dashboard: members, bookings and trainers at a glance.
// Only accounts listed in ADMIN_EMAILS (game.js) can open it.

const root = document.getElementById("adminRoot");
const { esc, TRAINERS, RANKS } = LevelUp;

// Chart colours for the dark surface. Trainers use their own chartColor
// (validated pair); single-series charts use one green.
const SINGLE = "#3fa34d";
const CHART = { grid: "#1f3026", axis: "#3a5242" };

const state = {
  query: "",
  sort: "joined",
  bookingView: "upcoming",
  bookingTrainer: "all",
  tables: {}, // chart key -> showing table view
  tab: "overview", // open page tab (see ADMIN_TABS)
  tabFromLink: false,
  folds: {}, // long panels that open on a click (reviews, messages): key -> open
  fin: { mode: "month", offset: 0, statementMonth: null },
  teamKind: "members", // Team tab: "members" (everyone and what they give), "week", "solo" (1:1 hours), "group" (classes) or "log"
  teamCard: "", // Team tab: the lesson whose card (photo and text) is open, as "<trainer>|<key>"
  teamEdit: "" // Team tab: the trainer whose name and title are being changed
};
let data = null;
const tips = new Map();

const euro = (n) => `€${n.toFixed(2)}`;
const fmtDate = (value) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const fmtShort = (d) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const isUpcoming = (b) => ["awaiting_payment", "pending", "confirmed"].includes(b.status) && LevelUp.slotStart(b.date, b.hour) > new Date();
const STATUS_LABEL = { awaiting_payment: "Not paid yet", cancelled: "Cancelled", pending: "Pending", confirmed: "Confirmed", declined: "Declined", completed: "Completed", late_cancel: "Late cancel · charged", no_show: "No-show · charged", expired: "Expired" };
const STATUS_CLASS = { late_cancel: "declined", no_show: "declined", expired: "declined", cancelled: "declined", awaiting_payment: "pending" };
// Sessions the player still has to pay (at the HQ, or online later)
const toCollect = (b) => !["pack", "reward"].includes(b.payMethod) && b.payStatus === "unpaid" && ["pending", "confirmed", "completed", "no_show", "late_cancel"].includes(b.status);
const BILLABLE = ["completed", "no_show", "late_cancel"];
// Confirmed sessions from their day on that nobody rewarded or marked as no-show yet
const toSettle = (b) => b.status === "confirmed" && b.date <= LevelUp.dateKey();
const slotLabel = (b) => {
  const d = LevelUp.parseDate(b.date);
  return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · ${String(b.hour).padStart(2, "0")}:00`;
};

// ---------- Data ----------
async function loadData() {
  const [{ players, bookings, applications, unlinkedTrainers, pricing, packs, vouchers, hours }, pushKey, reviews, classes, shop, room, orders] = await Promise.all([ // (the kinds of training load along)
    LevelUp.adminData(),
    LevelUp.pushServerReady(),
    LevelUp.adminReviews().catch(() => []),
    LevelUp.classManageList(800).catch(() => []),
    LevelUp.adminShop().catch(() => null),
    LevelUp.adminRoom().catch(() => null), // the room rentals, for the finances (null: database not updated yet)
    LevelUp.adminOrders().catch(() => null), // the web shop's orders (null: database not updated yet)
    LevelUp.loadTrainingKinds() // the kinds of training, with the new ones that wait for approval
  ]);
  // Finished group classes count in the finances as one line each: what the players were charged and the trainer's fee
  const classLines = classes.filter((c) => c.status === "done").map((c) => ({
    id: c.id, kind: "class", trainerId: c.trainerId, date: c.date, hour: c.hour, name: c.title, partner: `${Number(c.present)} present`,
    status: "completed", price: Number(c.charged), trainerFee: Number(c.trainerFee), payoutAt: c.payoutAt,
    priceType: "class", payMethod: "class", payStatus: "paid"
  }));
  const rows = players.map((p) => {
    const own = bookings.filter((b) => b.email === p.email);
    return {
      ...p,
      prog: LevelUp.progress(p.xp),
      sessions: own.filter((b) => b.status === "completed").length,
      upcoming: own.filter(isUpcoming).length,
      spent: p.purchases.filter((o) => o.status !== "open").reduce((sum, o) => sum + o.total, 0),
      lastSeen: p.lastLogin || p.createdAt
    };
  });
  return {
    applications,
    unlinkedTrainers,
    pricing,
    packs,
    vouchers,
    pushReady: Boolean(pushKey),
    reviews,
    hours,
    rawBookings: bookings,
    classes,
    shop: shop || { items: [], tabs: [], packs: [], gifts: [] },
    orders,
    finLines: [...bookings, ...classLines],
    // room rentals that stand (not cancelled); "past" = over, so it counts as income
    rentals: (room?.rentals || []).filter((x) => x.status === "booked").map((x) => ({ ...x, hours: Number(x.hours), price: Number(x.price), total: Number(x.total) })),
    players: rows,
    members: rows.filter((p) => !p.admin),
    active: bookings.filter((b) => ["pending", "confirmed", "completed"].includes(b.status)),
    bookings: [...bookings].sort((a, b) => LevelUp.slotStart(a.date, a.hour) - LevelUp.slotStart(b.date, b.hour))
  };
}

// ---------- Gate ----------
function renderGate(kind) {
  root.innerHTML = kind === "login" ? `
    <section class="no-save pixel-frame">
      <p class="section-kicker">Admin console</p>
      <h1 class="section-title">Admin dashboard</h1>
      <p>Log in with the admin account to see members, bookings and trainers.</p>
      <div class="btn-row"><button type="button" class="btn btn-primary" data-auth-open="login">Log in</button></div>
    </section>` : `
    <section class="no-save pixel-frame">
      <p class="section-kicker">Access denied</p>
      <h1 class="section-title">Admins only</h1>
      <p>This page is for the LEVEL-UP admin. Head back to your own profile.</p>
      <div class="btn-row"><a href="profile.html" class="btn btn-primary">My profile</a></div>
    </section>`;
}

// ---------- Layout ----------
let loading = null;

async function render() {
  if (!LevelUp.isReady()) {
    root.innerHTML = `<p class="board-message">Loading the console…</p>`;
    return;
  }
  const player = LevelUp.getPlayer();
  if (!player) return renderGate("login");
  if (!LevelUp.isAdmin()) return renderGate("denied");

  if (!data) root.innerHTML = `<p class="board-message">Loading members and bookings…</p>`;
  // Only one load at a time; the latest change wins
  const current = (loading = loadData());
  try {
    const fresh = await current;
    if (current !== loading) return;
    data = fresh;
  } catch (err) {
    root.innerHTML = `<section class="no-save pixel-frame"><p class="section-kicker">Server error</p><h1 class="section-title">Can't load data</h1><p>${esc(err.message)}</p></section>`;
    return;
  }
  root.innerHTML = `
    <header class="admin-head">
      <div>
        <p class="section-kicker">Admin console</p>
        <h1 class="section-title">Admin dashboard</h1>
        <p class="muted">Members, bookings and trainers at a glance.</p>
      </div>
      <p class="data-note"><strong>Live data</strong> from the LEVEL-UP server. Schedule: ${LevelUp.calendarStatus() === "ok" ? "open hours come from the Google Calendar." : "the Google Calendar couldn't be read, so the fallback hours are used."}</p>
    </header>

    ${LevelUp.pageTabsHtml(adminTabs(), state.tab)}

    <div data-pane="overview">
    <section class="panel admin-panel" id="adminReviews">${reviewsPanelInner()}</section>
    ${LevelUp.getPricing().onlinePayments ? "" : `
    <section class="panel admin-panel todo-panel">
      <div class="panel-head"><h2>To do: online payments</h2><span class="status-chip pending">Not active</span></div>
      <p>Everyone pays at the headquarters for now. To switch on Mollie (Bancontact, card, Payconiq):</p>
      <ol>
        <li>Create a Mollie account and copy the <strong>test key</strong> (<code>test_…</code>) under Developers → API keys.</li>
        <li>Supabase → Edge Functions → Secrets: set <code>MOLLIE_API_KEY</code> to that key.</li>
        <li>SQL Editor: <code>update public.app_config set value = 'on' where key = 'online_payments';</code></li>
        <li>Book a test session and choose "Paid" on Mollie's test page, then swap the secret for your <strong>live key</strong>.</li>
      </ol>
      <p class="muted small">This reminder disappears once online payments are on. Full guide: README → Payments.</p>
    </section>`}

    ${data.pushReady ? "" : `
    <section class="panel admin-panel todo-panel">
      <div class="panel-head"><h2>To do: push notifications</h2><span class="status-chip pending">Not active</span></div>
      <p>The website is ready; the server part needs to be switched on once:</p>
      <ol>
        <li>Supabase → Edge Functions → Deploy a new function → Via Editor: name it <code>push</code>, paste everything from <code>supabase/functions/push/index.ts</code>, deploy.</li>
        <li>Edge Functions → push → Details: turn <strong>Enforce JWT verification</strong> off → Save.</li>
        <li>Open your own account → <strong>Me</strong> → <strong>Turn on notifications</strong>. You get a test message, and this card disappears.</li>
        <li>Optional, for session reminders the day before: run the cron SQL from README → Push notifications.</li>
      </ol>
      <p class="muted small">No keys or secrets to copy: the server makes its own. Full guide: README → Push notifications.</p>
    </section>`}

    <section class="panel admin-panel applications" id="applications"></section>

    <section class="panel admin-panel" id="newsPanel"></section>

    <section class="kpi-row" id="kpis" aria-label="Key numbers"></section>

    <section class="chart-grid">
      ${chartCard("weekly", "Sessions per week", "Last 4 weeks and the next 4, by trainer", true)}
      ${chartCard("trainers", "Sessions by trainer", "All-time sessions, including sessions from before the online schedule")}
      ${chartCard("growth", "Members", "Total members over time")}
      ${chartCard("ranks", "Members by rank", "Where your players are on the ladder")}
    </section>
    </div>

    <div data-pane="finances">
    <section class="panel admin-panel finances" id="finances"></section>

    <section class="panel admin-panel" id="packsPanel"></section>

    <section class="panel admin-panel" id="rewardsPanel"></section>
    </div>

    <div data-pane="team">
    <section class="panel admin-panel" id="teamTop" hidden><div id="kindRequests"></div></section>
    <div class="coach-tabs team-tabs" id="teamKind" role="tablist" aria-label="Team"></div>
    <p class="muted team-hint" id="teamHint"></p>

    <section class="panel admin-panel" id="teamMembers" data-team-pane="members"></section>
    <section class="panel admin-panel" id="teamPlan" data-team-pane="week"><div id="teamWeek"></div></section>
    <section class="panel admin-panel" id="hoursPanel" data-team-pane="solo"></section>
    <section class="panel admin-panel" id="adminKindsSolo" data-team-pane="solo"></section>
    <section class="panel admin-panel gc-wrap" id="adminClasses" data-team-pane="group"></section>
    <section class="panel admin-panel" id="adminKinds" data-team-pane="group"></section>
    <section class="panel admin-panel" id="teamLog" data-team-pane="log"></section>
    </div>

    <div data-pane="room" id="adminRoom"></div>
    <div data-pane="levelupy" id="adminLevelupy"></div>

    <div data-pane="shop">
    <section class="panel admin-panel" id="ordersPanel"></section>
    <section class="panel admin-panel" id="tabsPanel"></section>
    <section class="panel admin-panel" id="shopPanel"></section>
    <section class="panel admin-panel" id="deliveryPanel"></section>
    <section class="panel admin-panel" id="bundlePanel"></section>
    <section class="panel admin-panel" id="fridgePanel"></section>
    </div>

    <section class="panel admin-panel" data-pane="bookings">
      <div class="panel-head">
        <h2>Bookings</h2>
        <div class="admin-filters">
          <div class="filter-tabs" role="tablist" aria-label="Booking period">
            ${["upcoming", "past", "all"].map((v) => `<button type="button" role="tab" data-booking-view="${v}" aria-selected="${state.bookingView === v}">${v}</button>`).join("")}
          </div>
          <div class="filter-tabs" role="tablist" aria-label="Trainer">
            ${[{ id: "all", short: "All" }, ...TRAINERS].map((t) => `<button type="button" role="tab" data-booking-trainer="${t.id}" aria-selected="${state.bookingTrainer === t.id}">${t.color ? `<span class="dot" style="--c:${t.chartColor}" aria-hidden="true"></span>` : ""}${esc(t.short)}</button>`).join("")}
          </div>
        </div>
      </div>
      <div id="bookingTable"></div>
    </section>

    <section class="panel admin-panel" data-pane="members">
      <div class="panel-head">
        <h2>Members</h2>
        <div class="admin-filters">
          <label class="search-field"><span class="sr-only">Search members</span>
            <input type="search" id="memberSearch" placeholder="Search name or email…" value="${esc(state.query)}">
          </label>
          <label class="sort-field"><span>Sort</span>
            <select id="memberSort">
              ${[["joined", "Newest"], ["xp", "Most XP"], ["sessions", "Most sessions"], ["spent", "Most spent"], ["name", "Name"]]
                .map(([v, l]) => `<option value="${v}" ${state.sort === v ? "selected" : ""}>${l}</option>`).join("")}
            </select>
          </label>
        </div>
      </div>
      <div id="memberTable"></div>
    </section>

    <dialog class="auth-dialog member-dialog" id="memberDialog" aria-labelledby="memberTitle">
      <button type="button" class="dialog-close" data-close aria-label="Close">✕</button>
      <div id="memberContent"></div>
    </dialog>`;

  // first render: open the tab the link points to (admin.html#finances, #applications …)
  if (!state.tabFromLink) {
    state.tabFromLink = true;
    state.tab = LevelUp.tabFromHash(root, ADMIN_TABS.map((t) => t.id)) || state.tab;
    if (location.hash === "#classes") { state.tab = "team"; state.teamKind = "group"; } // old links to the Group classes tab
    if (location.hash === "#changes") { state.tab = "team"; state.teamKind = "log"; } // the notification "a coach changed something"
  }
  LevelUp.showPageTab(root, state.tab);
  renderApplications();
  if (location.hash === "#applications" && !render.scrolled) {
    render.scrolled = true;
    document.getElementById("applications").scrollIntoView({ block: "start" });
  }
  renderKpis();
  renderFinances();
  renderPacks();
  renderRewards();
  renderCharts();
  renderHours();
  renderBookings();
  renderMembers();
  renderShopAdmin();
  renderNewsPanel();
  LevelUpClasses.mount(document.getElementById("adminClasses"), { admin: true });
  window.LevelUpRoom?.mount(document.getElementById("adminRoom"));
  window.LevelUpAssistantAdmin?.mount(document.getElementById("adminLevelupy"));
  renderKinds();
  renderTeam();
}

// ---------- New kinds of training from the coaches: nothing of them shows to players until approved here ----------
const pendingKinds = () => (LevelUp.getTrainingKinds() || []).filter((k) => k.status === "pending");
function kindRequestsHtml() {
  const list = pendingKinds();
  if (!list.length) return "";
  const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const hh = (h) => `${String(h).padStart(2, "0")}:00`;
  const short = (key) => LevelUp.parseDate(key).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const who = (id) => LevelUp.trainerById(id)?.short || id;
  return `
    <h3 class="panel-sub">To approve <span class="count-chip">${list.length}</span></h3>
    <p class="muted small-text">A coach made a new kind of training. Players don't see its card, its hours or its classes until you approve it.</p>
    <ul class="kind-req-list">${list.map((k) => {
      const hours = k.hours.map((h) => `${esc(who(h.trainerId))} · ${h.date ? short(h.date) : `every ${DAY[h.weekday]}`} ${hh(h.start)}–${hh(h.end)}`);
      const first = k.classes[0];
      const classes = first ? [`${esc(who(first.trainerId))} · ${short(first.date)} ${first.time}${k.classes.length > 1 ? ` (+${k.classes.length - 1} more${first.weekly ? ", weekly" : ""})` : ""}`] : [];
      return `
      <li class="kind-req" data-kind-req="${esc(k.key)}">
        <div class="kind-req-photo">${k.photoUrl ? `<img src="${esc(k.photoUrl)}" alt="">` : `<span>No photo</span>`}</div>
        <div>
          <p class="kind-req-title"><b>${esc(k.title)}</b> ${k.hours.length ? `<span class="kind-tag">1:1</span>` : ""} ${k.classes.length ? `<span class="kind-tag">Group</span>` : ""} <span class="muted small">by ${esc(who(k.trainerId))}</span></p>
          ${k.description ? `<p class="small">${esc(k.description)}</p>` : ""}
          <p class="muted small">${[...hours, ...classes].join("<br>") || "Nothing planned with it yet."}</p>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-small btn-primary" data-kind-approve="${esc(k.key)}">Approve</button>
          <button type="button" class="btn btn-small btn-ghost" data-kind-rename="${esc(k.key)}">Other name…</button>
          <button type="button" class="btn btn-small btn-ghost" data-kind-decline="${esc(k.key)}">Decline</button>
        </div>
      </li>`; }).join("")}</ul>`;
}
root.addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-kind-approve], [data-kind-rename], [data-kind-decline]");
  if (!btn) return;
  const key = btn.dataset.kindApprove || btn.dataset.kindRename || btn.dataset.kindDecline;
  const kind = pendingKinds().find((k) => k.key === key);
  if (!kind) return;
  let title = null, reason = "";
  if (btn.dataset.kindRename) {
    title = prompt("Approve with this name (on the card and in the schedule):", kind.title);
    if (title === null || !title.trim()) return;
  }
  if (btn.dataset.kindDecline) {
    reason = prompt(`Decline "${kind.title}"? What was planned with it is removed and the coach gets a message.\n\nWhy (shown to the coach):`, "");
    if (reason === null) return;
  }
  btn.disabled = true;
  try {
    await LevelUp.adminKindDecide(key, !btn.dataset.kindDecline, title, reason);
    LevelUp.toast(btn.dataset.kindDecline ? { title: "Declined", text: "The coach got a message", icon: "✕" } : { title: "Approved", text: `${title || kind.title} is live for players`, icon: "✓", tone: "green" });
  } catch (err) { btn.disabled = false; alert(err.message); }
});

// ---------- Team: everyone on the team and what they give, the week, the 1:1 hours, the group classes, and what the coaches changed ----------
const teamClasses = () => LevelUpClasses.list("admin") || data.classes || [];
const TEAM_VIEWS = [
  { id: "members", label: "Team", hint: "Every trainer: active or away, his 1:1 lessons and his group classes. Open a card to change its photo and text." },
  { id: "week", label: "Week", hint: "The week of the whole team. Tap ＋ on a day to plan something, tap a class to change or cancel it." },
  { id: "solo", label: "1:1 hours", hint: "The hours players can book each trainer, what is given in them and where. Below: the 1:1 cards on the home page." },
  { id: "group", label: "Group classes", hint: "Plan, change or cancel a class, see who is coming, put several trainers on it. Below: the group cards on the home page." },
  { id: "log", label: "Changes", hint: "What the coaches changed themselves. You also get a notification each time." }
];
let coachLog = { unread: 0, items: [], at: 0, loading: false, off: false };
function teamTabsHtml() {
  const list = teamClasses();
  const count = {
    group: list.filter((c) => c.canFinish).length + list.reduce((n, c) => n + (c.refunds?.length || 0), 0),
    log: coachLog.unread
  };
  return TEAM_VIEWS.filter((v) => v.id !== "log" || !coachLog.off).map((v) => `
    <button type="button" role="tab" data-team-kind="${v.id}" aria-selected="${state.teamKind === v.id}">${v.label}${count[v.id] ? ` <span class="count-chip">${count[v.id]}</span>` : ""}</button>`).join("");
}
// Plan something for a trainer: a group class (the class form) or 1:1 hours (the hours form)
function teamPlan(what, { date, trainerId } = {}) {
  if (what === "class") {
    showTeamKind("group");
    LevelUpClasses.create({ date: date || undefined, trainerId }, "admin");
    focusClassForm();
    return;
  }
  state.hoursList = true; // the list has the form with every field; the planner is one tap away
  showTeamKind("solo");
  LevelUpHours.start("admin", { type: what, date: date || "", weekday: date ? LevelUp.parseDate(date).getDay() : undefined, trainerId });
}
function focusClassForm() {
  setTimeout(() => { const form = document.querySelector("#adminClasses form.gc-form:not(.gc-edit)"); form?.scrollIntoView({ block: "start", behavior: "smooth" }); form?.elements.title?.focus({ preventScroll: true }); }, 60);
}
function teamOpenHours(trainerId) {
  state.hoursList = true; // the list, on that trainer's card
  showTeamKind("solo");
  LevelUpHours.show("admin", trainerId);
  document.getElementById("hoursPanel").scrollIntoView({ block: "start", behavior: "smooth" });
}
function teamOpenClass(id) {
  showTeamKind("group");
  LevelUpClasses.show(id, "admin");
  setTimeout(() => document.querySelector(`#adminClasses [data-gc="${id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 350);
}
function renderTeam() {
  const week = document.getElementById("teamWeek");
  if (!week) return;
  LevelUpWeek.render(week, {
    key: "team",
    trainers: TRAINERS.map((t) => t.id),
    weeks: 8,
    title: "Team week",
    help: "The 1:1 hours and the group classes of every trainer. Tap ＋ on a day to plan something, tap a group class to see who is coming, change or cancel it.",
    bookings: () => data.bookings,
    classes: teamClasses,
    onClass: teamOpenClass,
    onSolo: teamOpenHours,
    onPlan: teamPlan
  });
  const requests = kindRequestsHtml();
  document.getElementById("kindRequests").innerHTML = requests;
  document.getElementById("teamTop").hidden = !requests;
  renderTeamMembers();
  renderTeamLog();
  showTeamKind(state.teamKind, false);
  if (!coachLog.loading && Date.now() - coachLog.at > 20000) loadCoachLog(state.tab === "team" && state.teamKind === "log");
}
// One of the views of the Team tab
function showTeamKind(kind, draw = true) {
  if (!TEAM_VIEWS.some((v) => v.id === kind)) kind = "members";
  state.teamKind = kind;
  root.querySelectorAll("[data-team-pane]").forEach((el) => { el.hidden = el.dataset.teamPane !== kind; });
  const tabs = document.getElementById("teamKind");
  if (tabs) tabs.innerHTML = teamTabsHtml();
  const hint = document.getElementById("teamHint");
  if (hint) hint.textContent = TEAM_VIEWS.find((v) => v.id === kind).hint;
  if (draw && kind === "solo") renderHours();
  if (draw && kind === "week") LevelUpWeek.refresh("team"); // it measures nothing, but a class may have changed meanwhile
  if (draw && kind === "log") { renderTeamLog(); if (coachLog.unread) loadCoachLog(true); }
}
LevelUpClasses.onChange((key) => { // a class was planned, changed or cancelled: the week, the counters and the team follow
  if (key !== "admin" || !document.getElementById("teamWeek")) return;
  LevelUpWeek.refresh("team");
  document.getElementById("teamKind").innerHTML = teamTabsHtml();
  renderTeamMembers();
});

// What the coaches changed. seen = the admin is looking at the list: the counter goes back to zero.
async function loadCoachLog(seen = false) {
  coachLog.loading = true;
  try {
    const res = await LevelUp.adminCoachLog(seen);
    coachLog = { unread: seen ? 0 : res.unread || 0, items: res.items || [], at: Date.now(), loading: false, off: false };
  } catch (err) {
    coachLog = { ...coachLog, at: Date.now(), loading: false, off: true }; // a database without the log: the view stays away
  }
  const tabs = document.getElementById("teamKind");
  if (tabs) tabs.innerHTML = teamTabsHtml();
  renderTeamLog();
  renderTeamMembers();
  const top = root.querySelector('[data-page-tab="team"]'); // the counter on the Team tab itself
  if (top) {
    const n = adminTabs().find((t) => t.id === "team").badge;
    top.querySelector(".tab-badge")?.remove();
    if (n) top.insertAdjacentHTML("beforeend", `<span class="tab-badge">${n}</span>`);
  }
}
function renderTeamLog() {
  const el = document.getElementById("teamLog");
  if (!el) return;
  const when = (iso) => { const d = new Date(iso); return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`; };
  el.innerHTML = `
    <div class="panel-head"><h2>Changes by the coaches</h2><span class="muted">Hours, group classes, moved sessions, new kinds of training, active or away. The last 30 days.</span></div>
    ${coachLog.items.length ? `<ul class="coach-log">${coachLog.items.map((l) => {
      const t = LevelUp.trainerById(l.trainerId);
      return `
      <li class="${l.unread ? "unread" : ""}" style="--c:${t?.chartColor || "var(--line)"}">
        ${t ? `<img src="${t.img}" alt="">` : `<span class="cl-noimg"></span>`}
        <div><p><b>${esc(t?.short || l.trainerId || "Coach")}</b> · ${esc(l.title)} ${l.unread ? `<span class="status-chip pending">New</span>` : ""}</p>
          ${l.detail ? `<p class="muted small">${esc(l.detail)}</p>` : ""}
          <p class="muted small cl-when">${when(l.at)}</p></div>
      </li>`; }).join("")}</ul>` : `<p class="coach-empty">No changes by the coaches yet. When a coach changes his hours or a class, you see it here and you get a notification.</p>`}`;
}

// The admin changes what a trainer's card says (name, title, what he coaches, a few lines about him)
root.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-team-edit-form]");
  if (!form) return;
  event.preventDefault();
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  try {
    await LevelUp.adminTrainerUpdate(form.dataset.teamEditForm, { name: form.elements.name.value, role: form.elements.role.value, specialties: form.elements.specialties.value, bio: form.elements.bio.value });
    state.teamEdit = "";
    document.activeElement?.blur();
    LevelUp.toast({ title: "Saved", text: "The card shows it right away", icon: "✓", tone: "green" });
    renderTeamMembers();
  } catch (err) { btn.disabled = false; form.querySelector(".form-error").textContent = err.message; }
});

// The team, one card per trainer: active or away, his numbers, his 1:1 lessons with their hours and his group classes.
// Every lesson has its card (photo and text on the home page) one tap away.
function hoursLine(h) {
  const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const hh = (n) => `${String(n).padStart(2, "0")}:00`;
  const day = h.date ? LevelUp.parseDate(h.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : `Every ${DAY[h.weekday]}`;
  return `${day} <span class="nw">${hh(h.start)}–${hh(h.end)}</span>${h.location ? ` · 📍 ${esc(LevelUp.shortPlace(h.location))}` : ""}`;
}
function memberLessons(t, cards) {
  const today = LevelUp.dateKey();
  const key = LevelUp.kindKey;
  const rows = (LevelUp.getOpeningHours() || []).filter((h) => h.trainerId === t.id && h.kind === "open" && (!h.date || h.date >= today))
    .sort((a, b) => (a.date ? 1 : 0) - (b.date ? 1 : 0) || String(a.date || "").localeCompare(String(b.date || "")) || ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7) || a.start - b.start);
  const solo = [];
  rows.forEach((h) => {
    const title = h.activity || "Personal training";
    let item = solo.find((x) => x.key === key(title));
    if (!item) {
      item = { key: key(title), title, hours: [], pending: false, card: h.activity ? cards.solo.find((c) => c.key === key(title)) : null };
      solo.push(item);
    }
    item.hours.push(h);
    if (h.pending) item.pending = true;
  });
  const group = [];
  teamClasses().filter((c) => c.status === "scheduled" && LevelUp.classCoaches(c).includes(t.id)).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).forEach((c) => {
    let item = group.find((x) => x.key === key(c.title));
    if (!item) { item = { key: key(c.title), title: c.title, classes: [], card: cards.group.find((k) => k.key === key(c.title)) || cards.solo.find((k) => k.key === key(c.title)) }; group.push(item); }
    item.classes.push(c);
  });
  return { solo, group };
}
function lessonHtml(t, item, kind) {
  const card = item.card;
  const id = `${t.id}|${item.key}`;
  const open = state.teamCard === id && card;
  const img = card?.photoUrl || card?.stdImg || "";
  const next = kind === "group" ? item.classes.find((c) => !c.canFinish) || item.classes[0] : null;
  const withWho = next ? LevelUp.classCoaches(next).filter((x) => x !== t.id) : [];
  return `
    <li class="tm-lesson ${open ? "open" : ""}" data-tm-lesson="${esc(id)}">
      <div class="tm-photo">${img ? `<img src="${esc(img)}" alt="">` : `<span>${kind === "group" ? "Standard photo" : "1:1"}</span>`}</div>
      <div class="tm-what">
        <p class="tm-title"><b>${esc(item.title)}</b> <span class="kind-tag">${kind === "group" ? "Group" : "1:1"}</span>${item.pending ? ` <span class="status-chip pending">⏳ To approve</span>` : ""}${card?.hidden ? ` <span class="status-chip declined">Card hidden</span>` : ""}</p>
        ${kind === "solo" ? `<ul class="tm-hours">${item.hours.map((h) => `
          <li><span>${hoursLine(h)}</span><button type="button" class="link-btn" data-team-to-group="${esc(String(h.id))}" title="Turn these 1:1 hours into a group class">→ Group class</button></li>`).join("")}</ul>` : `
        <p class="muted small">${item.classes.length === 1 ? "1 class planned" : `${item.classes.length} classes planned`} · next: <span class="nw">${fmtDate(next.date)} ${esc(next.time)}</span> · ${next.taken}/${next.capacity} in${withWho.length ? ` · with ${esc(LevelUp.coachNames(withWho))}` : ""}${next.location && next.location !== LevelUp.defaultPlace() ? ` · 📍 ${esc(LevelUp.shortPlace(next.location))}` : ""}</p>`}
      </div>
      <div class="tm-actions">
        ${kind === "solo" ? `<button type="button" class="btn btn-small btn-ghost" data-team-hours="${t.id}">Hours</button>` : `<button type="button" class="btn btn-small btn-ghost" data-team-class="${esc(next.id)}">Classes</button>`}
        ${card ? `<button type="button" class="btn btn-small btn-ghost" data-team-card="${esc(id)}" aria-expanded="${Boolean(open)}">Photo &amp; text</button>` : ""}
        ${kind === "group" ? `<button type="button" class="btn btn-small btn-ghost tm-danger" data-team-delete="${esc(item.key)}" data-title="${esc(item.title)}">Delete</button>`
          : `<button type="button" class="btn btn-small btn-ghost tm-danger" data-team-drop="${esc(id)}" data-title="${esc(item.title)}">Delete</button>`}
      </div>
      ${open ? `<ul class="kind-list tm-card">${kindRowHtml(card)}</ul>` : ""}
    </li>`;
}
function renderTeamMembers() {
  const el = document.getElementById("teamMembers");
  if (!el) return;
  if (el.querySelector("textarea:focus, .tm-edit-form input:focus")) return; // don't redraw while typing
  const cards = kindCards();
  const unread = coachLog.unread;
  el.innerHTML = `
    <div class="panel-head"><h2>Your team</h2><span class="muted">${TRAINERS.filter((t) => LevelUp.trainerAvailable(t.id)).length} of ${TRAINERS.length} active</span></div>
    ${unread ? `<button type="button" class="tm-news" data-team-kind="log">🔔 <span><b>${unread === 1 ? "1 change" : `${unread} changes`} by your coaches</b> since you last looked</span><span class="tm-news-go">See ›</span></button>` : ""}
    <div class="tm-grid">${TRAINERS.map((t) => {
      const s = LevelUp.trainerStats(t.id);
      const occ = occupancy(t);
      const mine = data.bookings.filter((b) => b.trainerId === t.id);
      const next = mine.find(isUpcoming);
      const on = LevelUp.trainerAvailable(t.id);
      const { solo, group } = memberLessons(t, cards);
      // his standard cards on the home page (CrossFit, Calisthenics …) that have no lesson line of their own above
      const own = LevelUp.PERSONAL_TRAININGS.filter((p) => p.trainer === t.id).map((p) => cards.solo.find((c) => c.key === LevelUp.kindKey(p.title)))
        .filter((c) => c && !solo.concat(group).some((x) => x.key === c.key && x.card));
      const extra = own.find((c) => `${t.id}|${c.key}` === state.teamCard);
      return `
      <article class="tm-card-wrap trainer-admin ${on ? "" : "tm-away"}" style="--c:${t.chartColor}" data-tm="${t.id}">
        <div class="trainer-admin-head">
          <span class="coach-face"><img src="${t.img}" alt="">${LevelUp.coachLight(t.id)}</span>
          <div>
            <h3>${esc(t.name)}</h3>
            <p class="muted">${esc(t.role)} <button type="button" class="link-btn tm-edit" data-team-edit="${t.id}" aria-expanded="${state.teamEdit === t.id}">✎ Edit</button></p>
            <span class="rank-badge" data-tier="${RANKS.indexOf(s.rank)}">LVL ${s.level} · ${s.rank.title}</span>
          </div>
          <button type="button" class="coach-switch ${on ? "on" : "off"}" role="switch" aria-checked="${on}" data-team-available="${t.id}" title="Active: players can book. Away: no new bookings, what is planned stays.">
            <span class="cs-track"><i></i></span><span class="cs-text"><b>${on ? "Active" : "Away"}</b></span></button>
        </div>
        ${state.teamEdit === t.id ? `
        <form class="tm-edit-form" data-team-edit-form="${t.id}">
          <label>Name <small class="muted">on the card, in the schedule and in messages</small><input name="name" required minlength="2" maxlength="60" value="${esc(t.name)}"></label>
          <label>Title under the name <small class="muted">e.g. Boxing coach</small><input name="role" maxlength="60" value="${esc(t.role === "Personal trainer" && t.dynamic ? "" : t.role || "")}" placeholder="Personal trainer"></label>
          <label>Coaches <small class="muted">the small labels on the card, with commas</small><input name="specialties" maxlength="200" value="${esc(t.specialties || "")}" placeholder="e.g. Boxing, conditioning"></label>
          <label>About <small class="muted">optional, on the coach's own page</small><textarea name="bio" rows="3" maxlength="600">${esc(t.bio || "")}</textarea></label>
          <p class="form-error" role="alert"></p>
          <div class="btn-row"><button type="submit" class="btn btn-small btn-primary">Save</button><button type="button" class="btn btn-small btn-ghost" data-team-edit="${t.id}">Cancel</button></div>
        </form>` : ""}
        <div class="trainer-admin-stats">
          <div><span class="kpi-label">Sessions</span><strong>${s.sessions}</strong></div>
          <div><span class="kpi-label">Players</span><strong>${s.clients}</strong></div>
          <div><span class="kpi-label">Upcoming</span><strong>${mine.filter(isUpcoming).length}</strong></div>
        </div>
        <div class="meter-row" title="Booked hours of all open hours in the next ${LevelUp.BOOKING_WEEKS_AHEAD} weeks">
          <span class="kpi-label">Occupancy</span>
          <span class="meter" aria-hidden="true"><i style="width:${occ.pct.toFixed(1)}%"></i></span>
          <span class="meter-value">${occ.booked}/${occ.open} h · ${Math.round(occ.pct)}%</span>
        </div>
        <p class="muted trainer-next">${next ? `Next: ${slotLabel(next)} with ${esc(next.name)}` : "No upcoming sessions"}</p>

        <h4 class="tm-sub">1:1 lessons <span class="muted">${solo.length ? "" : "· none yet"}</span></h4>
        ${solo.length ? `<ul class="tm-lessons">${solo.map((x) => lessonHtml(t, x, "solo")).join("")}</ul>` : ""}
        ${own.length ? `<p class="tm-own"><span class="muted small">His 1:1 cards on the home page:</span> ${own.map((c) => `<button type="button" class="tm-chip ${c.hidden ? "off" : ""}" data-team-card="${esc(`${t.id}|${c.key}`)}" aria-expanded="${extra === c}">${esc(c.title)}${c.hidden ? " (hidden)" : ""}</button>`).join("")}</p>` : ""}
        ${extra ? `<ul class="kind-list tm-card">${kindRowHtml(extra)}</ul>` : ""}
        <h4 class="tm-sub">Group classes <span class="muted">${group.length ? "" : "· none planned"}</span></h4>
        ${group.length ? `<ul class="tm-lessons">${group.map((x) => lessonHtml(t, x, "group")).join("")}</ul>` : ""}
        <div class="btn-row tm-plan">
          <button type="button" class="btn btn-small btn-ghost" data-team-plan="weekly" data-trainer="${t.id}">＋ 1:1 hours</button>
          <button type="button" class="btn btn-small btn-ghost" data-team-plan="class" data-trainer="${t.id}">＋ Group class</button>
          <button type="button" class="btn btn-small btn-ghost" data-team-plan="closed" data-trainer="${t.id}">＋ Day off</button>
        </div>
      </article>`;
    }).join("")}</div>
    <p class="form-error" role="alert">${esc(kindsError)}</p>`;
}
root.addEventListener("click", async (event) => {
  const el = event.target.closest("[data-team-available], [data-team-hours], [data-team-class], [data-team-card], [data-team-plan], [data-team-to-group], [data-team-delete], [data-team-drop], [data-team-edit]");
  if (!el) return;
  const d = el.dataset;
  if (d.teamEdit) { state.teamEdit = state.teamEdit === d.teamEdit ? "" : d.teamEdit; document.activeElement?.blur(); renderTeamMembers(); return; }
  if (d.teamHours) return teamOpenHours(d.teamHours);
  if (d.teamClass) return teamOpenClass(d.teamClass);
  if (d.teamPlan) return teamPlan(d.teamPlan, { trainerId: d.trainer });
  if (d.teamCard) { state.teamCard = state.teamCard === d.teamCard ? "" : d.teamCard; renderTeamMembers(); return; }
  if (d.teamToGroup) {
    const h = (LevelUp.getOpeningHours() || []).find((x) => String(x.id) === d.teamToGroup);
    if (!h) return;
    let date = h.date;
    if (!date) { const day = new Date(); do { day.setDate(day.getDate() + 1); } while (day.getDay() !== h.weekday); date = LevelUp.dateKey(day); }
    showTeamKind("group");
    LevelUpClasses.create({ fromHours: h.id, fromLabel: hoursLine(h).replace(/<[^>]+>/g, ""), title: h.activity || "", trainerId: h.trainerId, date, time: `${String(h.start).padStart(2, "0")}:00`,
      repeatWeeks: h.date ? 1 : 8, location: h.location || "" }, "admin");
    focusClassForm();
    return;
  }
  if (d.teamAvailable) {
    const t = LevelUp.trainerById(d.teamAvailable);
    const on = !LevelUp.trainerAvailable(t.id);
    if (!on && !confirm(`Set ${t.short} to away? Players can't book ${t.short} until you (or ${t.short}) switch it back on. What is planned stays.`)) return;
    el.disabled = true;
    try {
      await LevelUp.setTrainerAvailable(t.id, on);
      LevelUp.toast(on ? { title: `${t.short} is active`, text: "Players can book again", icon: "🟢", tone: "green" } : { title: `${t.short} is away`, text: "No new bookings for now", icon: "⏸" });
    } catch (err) { el.disabled = false; alert(err.message); }
    renderTeamMembers();
    return;
  }
  if (d.teamDrop) { // a 1:1 lesson of one trainer goes: all the hours he gives it in
    const [trainerId, key] = d.teamDrop.split("|");
    const t = LevelUp.trainerById(trainerId);
    const today = LevelUp.dateKey();
    const rows = (LevelUp.getOpeningHours() || []).filter((h) => h.trainerId === trainerId && h.kind === "open" && (!h.date || h.date >= today) && LevelUp.kindKey(h.activity || "Personal training") === key);
    if (!rows.length || !confirm(`Delete the 1:1 lesson "${d.title}" of ${t.short}?\n\n${rows.length === 1 ? "His hours for it are" : `His ${rows.length} blocks of hours for it are`} removed, so players can no longer book it with him. Sessions that are already booked must be moved or cancelled first.`)) return;
    el.disabled = true;
    try {
      for (const h of rows) await LevelUp.deleteOpeningHours(h.id);
      LevelUp.toast({ title: `${d.title} removed`, text: `${t.short} no longer gives it 1:1`, icon: "🗑" });
    } catch (err) { alert(err.message); }
    renderTeamMembers();
    return;
  }
  if (d.teamDelete) {
    const n = teamClasses().filter((c) => c.status === "scheduled" && LevelUp.kindKey(c.title) === d.teamDelete).length;
    const reason = prompt(`Delete "${d.title}" for the whole team?\n\n• ${n === 1 ? "1 planned class is" : `${n} planned classes are`} cancelled; who signed up gets a message and paid places are refunded\n• its group chat is deleted\n• its card leaves the home page\n\nWhy (shown to the players, may stay empty):`, "");
    if (reason === null) return;
    el.disabled = true;
    try {
      const res = await LevelUp.adminClassKindDelete(d.teamDelete, reason);
      await LevelUpClasses.reload("admin");
      LevelUp.toast({ title: `${d.title} deleted`, text: `${res?.cancelled || 0} classes cancelled, chat and card removed`, icon: "🗑" });
    } catch (err) { el.disabled = false; alert(err.message); }
  }
});

// ---------- Group trainings on the home page: one card per kind of class, with your own text and photo ----------
let kindsLoaded = false;
let kindsError = "";
// The cards under "Choose your training", in two lists: the personal trainings (below the 1:1 hours) and the group
// trainings (below the group classes). Each card: its own photo and text, or the standard ones; and show or hide.
function kindCards() {
  const kinds = LevelUp.getClassKinds();
  const key = LevelUp.kindKey;
  const names = (ids) => [...new Set(ids)].map((id) => LevelUp.trainerById(id)?.short).filter(Boolean).join(", ");
  const builtin = LevelUp.PERSONAL_TRAININGS.map((p) => {
    const k = kinds.find((x) => x.key === key(p.title)) || {};
    return { key: key(p.title), title: p.title, photoUrl: k.photoUrl, description: k.description, hidden: Boolean(k.hidden),
      stdImg: p.img, stdText: p.about, line: `1:1 · ${names([p.trainer, ...(k.soloTrainers || [])])}` };
  });
  const added = kinds.filter((k) => (k.soloTrainers || []).length && k.key !== "personal training" && !builtin.some((b) => b.key === k.key))
    .map((k) => ({ ...k, hidden: Boolean(k.hidden), stdText: "One hour 1:1 with your coach, at your level and at your pace.", line: `1:1 · ${names(k.soloTrainers)}` }));
  const solo = [...builtin, ...added];
  const group = kinds.filter((k) => k.hasClasses !== false && !solo.some((s) => s.key === k.key))
    .map((k) => ({ ...k, hidden: Boolean(k.hidden), stdText: "", line: `${k.next ? `next: ${fmtDate(k.next)}` : "no date planned"} · ${names(k.trainers || [])}` }));
  return { solo, group };
}
function kindRowHtml(k) {
  return `
      <li class="kind-row ${k.hidden ? "kind-hidden" : ""}" data-kind="${esc(k.key)}" data-kind-title="${esc(k.title)}">
        <div class="kind-photo">${k.photoUrl ? `<img src="${esc(k.photoUrl)}" alt="">` : k.stdImg ? `<img src="${esc(k.stdImg)}" alt=""><span class="kind-photo-tag">Standard</span>` : `<span>Standard photo</span>`}</div>
        <form class="kind-form" data-kind-form="${esc(k.key)}">
          <p><b>${esc(k.title)}</b> ${k.hidden ? `<span class="status-chip declined">Hidden</span>` : ""} <span class="muted small-text">${esc(k.line)}</span></p>
          <label>Text on the card's window <small class="muted">(what is it, for whom, what to bring; 600 characters${k.stdText ? "; empty = the standard text" : ""})</small>
            <textarea name="description" rows="3" maxlength="600" placeholder="${esc(k.stdText || "e.g. We run 5 to 8 km at an easy pace, every Wednesday. Everyone welcome.")}">${esc(k.description || "")}</textarea></label>
          <div class="btn-row">
            <button type="submit" class="btn btn-small btn-primary">Save text</button>
            <label class="btn btn-small btn-ghost">${k.photoUrl ? "Change photo" : "Add your own photo"}<input type="file" accept="image/*" data-kind-photo="${esc(k.key)}" hidden></label>
            ${k.photoUrl ? `<button type="button" class="btn btn-small btn-ghost" data-kind-photo-remove="${esc(k.key)}">Back to the standard photo</button>` : ""}
            <button type="button" class="btn btn-small btn-ghost" data-kind-hide="${esc(k.key)}" data-hidden="${k.hidden}">${k.hidden ? "Show the card again" : "Hide the card"}</button>
          </div>
        </form>
      </li>`;
}
function renderKinds() {
  const box = document.getElementById("adminKinds");
  const soloBox = document.getElementById("adminKindsSolo");
  if (!box || !soloBox) return;
  if (!kindsLoaded) { kindsLoaded = true; LevelUp.loadClassKinds().then(renderKinds); }
  if (root.querySelector(".kind-form textarea:focus")) return; // don't redraw while typing
  renderTeamMembers();
  const { solo, group } = kindCards();
  soloBox.innerHTML = `
    <div class="panel-head"><h2>Personal trainings on the home page</h2></div>
    <p class="muted">The 1:1 cards under "Choose your training": the six that are always there, and every kind a trainer gives in his hours. Give a card your own photo and text, or hide it.</p>
    <ul class="kind-list">${solo.map(kindRowHtml).join("")}</ul>
    <p class="form-error" role="alert">${esc(kindsError)}</p>`;
  box.innerHTML = `
    <div class="panel-head"><h2>Group trainings on the home page</h2></div>
    <p class="muted">Every kind of group class (by its name) gets its own card under "Choose your training", first in the row, as long as a class of that name is planned or was held in the last 30 days. Give each one a photo and a few lines; without them it gets a photo and text that fit its name.</p>
    ${group.length ? `<ul class="kind-list">${group.map(kindRowHtml).join("")}</ul>` : `<p class="muted">No group trainings yet. Plan a class above and its card appears here and on the home page.</p>`}
    <p class="form-error" role="alert">${esc(kindsError)}</p>`;
}
const kindTitle = (key) => root.querySelector(`.kind-row[data-kind="${CSS.escape(key)}"]`)?.dataset.kindTitle || "";
root.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-kind-form]");
  if (!form) return;
  event.preventDefault();
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  kindsError = "";
  try {
    await LevelUp.adminClassKind(form.dataset.kindForm, { description: form.elements.description.value, title: kindTitle(form.dataset.kindForm) });
    LevelUp.toast({ title: "Saved", text: "The home page shows it right away", icon: "✓", tone: "green" });
  } catch (err) { kindsError = err.message; }
  form.querySelector("textarea")?.blur();
  renderKinds();
});
root.addEventListener("change", async (event) => {
  const input = event.target.closest("[data-kind-photo]");
  if (!input || !input.files?.[0]) return;
  input.closest("label").classList.add("busy");
  kindsError = "";
  try {
    await LevelUp.uploadKindPhoto(input.dataset.kindPhoto, input.files[0], kindTitle(input.dataset.kindPhoto));
    LevelUp.toast({ title: "Photo saved", text: "It's on the card on the home page", icon: "📷", tone: "green" });
  } catch (err) { kindsError = err.message; }
  renderKinds();
});
root.addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-kind-photo-remove], [data-kind-hide]");
  if (!btn) return;
  btn.disabled = true;
  kindsError = "";
  try {
    if (btn.dataset.kindHide) {
      const hide = btn.dataset.hidden !== "true";
      await LevelUp.adminClassKind(btn.dataset.kindHide, { hidden: hide, title: kindTitle(btn.dataset.kindHide) });
      LevelUp.toast(hide ? { title: "Card hidden", text: "It no longer shows on the home page", icon: "🙈" } : { title: "Card shown", text: "It is back on the home page", icon: "✓", tone: "green" });
    } else {
      await LevelUp.adminClassKind(btn.dataset.kindPhotoRemove, { photoUrl: "" });
    }
  } catch (err) { kindsError = err.message; }
  renderKinds();
});

// ---------- Page tabs ----------
const ADMIN_TABS = [
  { id: "overview", label: "Overview" },
  { id: "bookings", label: "Bookings" },
  { id: "room", label: "Gym room" },
  { id: "finances", label: "Finances" },
  { id: "shop", label: "Shop" },
  { id: "team", label: "Team" },
  { id: "members", label: "Members" },
  { id: "levelupy", label: "Levelupy" }
];

// Counters on the tabs: things waiting for the admin
function adminTabs() {
  const now = new Date();
  const badge = {
    overview: data.applications.filter((a) => a.status === "pending").length + data.reviews.filter((r) => r.status === "pending").length,
    bookings: data.rawBookings.filter((b) => b.status === "pending" && LevelUp.slotStart(b.date, b.hour) > now).length,
    team: data.classes.filter((c) => c.canFinish).length + data.classes.reduce((n, c) => n + (c.refunds?.length || 0), 0) + pendingKinds().length + coachLog.unread, // classes to finish or to refund, new trainings to approve, changes by the coaches
    finances: data.packs.filter((pk) => pk.status === "requested").length
      + data.vouchers.filter((v) => v.hoodie && !v.hoodieGivenAt).length
      + data.rawBookings.filter((b) => b.refundStatus === "manual").length,
    shop: new Set(data.shop.tabs.map((o) => o.userId)).size + data.shop.gifts.length + (data.orders || []).filter((o) => o.fulfil !== "done").length
  };
  return ADMIN_TABS.map((t) => ({ ...t, badge: badge[t.id] || 0 }));
}

root.addEventListener("click", (event) => {
  // a tab, or a button elsewhere on the page that jumps to one (data-go-tab)
  const tab = event.target.closest("[data-page-tab], [data-go-tab]");
  if (!tab) return;
  state.tab = tab.dataset.pageTab || tab.dataset.goTab;
  LevelUp.showPageTab(root, state.tab);
  history.replaceState(null, "", `#${state.tab}`);
  if (state.tab === "overview") renderCharts(); // charts measure their width, which is 0 while hidden
  LevelUp.scrollToTabs(root);
});

function chartCard(key, title, subtitle, legend = false) {
  return `
    <figure class="chart-card">
      <div class="chart-card-head">
        <figcaption>
          <h3>${title}</h3>
          <p class="muted">${subtitle}</p>
        </figcaption>
        <button type="button" class="chart-toggle" data-toggle="${key}" aria-pressed="${Boolean(state.tables[key])}">${state.tables[key] ? "Chart" : "Table"}</button>
      </div>
      ${legend ? `<ul class="chart-legend">${TRAINERS.map((t) => `<li><span class="swatch" style="--c:${t.chartColor}"></span>${esc(t.short)}</li>`).join("")}</ul>` : ""}
      <div class="chart-body" data-chart="${key}"></div>
    </figure>`;
}

// ---------- Trainer applications ----------
function renderApplications() {
  const el = document.getElementById("applications");
  const pending = data.applications.filter((a) => a.status === "pending");
  const reviewed = data.applications.filter((a) => a.status !== "pending").slice(0, 5);
  const options = [
    `<option value="">New trainer card</option>`,
    ...data.unlinkedTrainers.map((id) => `<option value="${esc(id)}">Link to ${esc(LevelUp.trainerById(id)?.name || id)}'s card</option>`)
  ].join("");
  const suggested = (a) => data.unlinkedTrainers.find((id) => {
    const t = LevelUp.trainerById(id);
    return t && a.name.toLowerCase().includes(t.short.toLowerCase());
  });

  el.innerHTML = `
    <div class="panel-head">
      <h2>Trainer applications ${pending.length ? `<span class="count-chip">${pending.length}</span>` : ""}</h2>
      <span class="muted">People who signed up as personal trainer</span>
    </div>
    ${pending.length ? `<ul class="application-list">${pending.map((a) => `
      <li class="application-item">
        <div>
          <p class="coach-who">${esc(a.name)} <span class="muted small">· ${esc(a.email)}</span></p>
          <p><strong>${esc(a.role || "Personal trainer")}</strong>${a.specialties ? ` · ${esc(a.specialties)}` : ""}</p>
          ${a.bio ? `<p class="muted">${esc(a.bio)}</p>` : ""}
          <p class="muted small">Applied ${fmtDate(a.createdAt)}</p>
        </div>
        <div class="application-actions">
          <label class="sr-only" for="card-${a.id}">Trainer card</label>
          <select id="card-${a.id}" data-card-for="${a.id}">${options.replace(`value="${suggested(a) || "__none__"}"`, `value="${suggested(a)}" selected`)}</select>
          <button type="button" class="btn btn-small btn-primary" data-review="approve" data-id="${a.id}">Approve</button>
          <button type="button" class="btn btn-small btn-ghost" data-review="reject" data-id="${a.id}">Reject</button>
        </div>
      </li>`).join("")}</ul>` : `<p class="muted">No open applications. New trainer sign-ups appear here and you get an email.</p>`}
    ${reviewed.length ? `<h3 class="panel-sub">Recently reviewed</h3><ul class="detail-list">${reviewed.map((a) => `
      <li><span>${esc(a.name)} · ${esc(a.role || "Personal trainer")} <span class="status-chip ${a.status === "approved" ? "confirmed" : "declined"}">${a.status}</span></span><span class="muted small">${a.reviewedAt ? fmtDate(a.reviewedAt) : ""}${a.trainerId ? ` · card: ${esc(a.trainerId)}` : ""}</span></li>`).join("")}</ul>` : ""}`;
}

// ---------- Finances ----------
// Clients pay the venue (you) per session; trainers get their fee per completed
// session. The owner's own sessions keep the full price.
const money = LevelUp.euro;

// Selected finance period: this/previous week or month, or all time
function periodRange(mode, offset) {
  const today = LevelUp.parseDate(LevelUp.dateKey());
  if (mode === "week") {
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((today.getDay() + 6) % 7) + offset * 7);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return { from: LevelUp.dateKey(monday), to: LevelUp.dateKey(sunday), label: `Week ${isoWeek(monday)} · ${fmtShort(monday)} – ${fmtShort(sunday)} ${sunday.getFullYear()}` };
  }
  if (mode === "month") {
    const first = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    return LevelUpStatements.monthRange(`${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}`);
  }
  return { from: "0000-01-01", to: "9999-12-31", label: "All time" };
}
function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
}
const inRange = (key, r) => key >= r.from && key <= r.to;
const packDay = (pk) => pk.paidAt ? LevelUp.dateKey(new Date(pk.paidAt)) : "";

// Money in a period: charged sessions by session date, packs by payment date
function periodTotals(r) {
  const owner = data.pricing.ownerTrainerId;
  const done = data.finLines.filter((b) => BILLABLE.includes(b.status) && inRange(b.date, r));
  const revenue = done.reduce((s, b) => s + b.price, 0);
  const fees = done.filter((b) => b.trainerId !== owner).reduce((s, b) => s + b.trainerFee, 0);
  const packs = data.packs.filter((pk) => pk.status === "paid" && inRange(packDay(pk), r)).reduce((s, pk) => s + pk.price, 0);
  const free = done.filter((b) => b.priceType === "reward").length;
  // room rental: the rentals that are over, by their date. All of it is yours.
  const rented = data.rentals.filter((x) => x.past && inRange(x.date, r));
  const rent = rented.reduce((s, x) => s + x.total, 0);
  return { ...r, done, sessions: done.length, free, revenue, fees, rented, rent, rentHours: rented.reduce((s, x) => s + x.hours, 0), share: revenue - fees + rent, packs };
}

// Per trainer: the period's sessions, plus what is owed right now (all time)
function financeRows(r) {
  const { pricing } = data;
  const rawBookings = data.finLines;
  const trainerIds = [...new Set([...TRAINERS.map((t) => t.id), ...rawBookings.map((b) => b.trainerId)])];
  return trainerIds.map((id) => {
    const own = rawBookings.filter((b) => b.trainerId === id);
    const all = own.filter((b) => BILLABLE.includes(b.status));
    const done = all.filter((b) => inRange(b.date, r));
    const isOwner = id === pricing.ownerTrainerId;
    const earnedAll = all.reduce((s, b) => s + b.trainerFee, 0);
    const paidAll = isOwner ? earnedAll : all.filter((b) => b.payoutAt).reduce((s, b) => s + b.trainerFee, 0);
    const payouts = all.map((b) => b.payoutAt).filter(Boolean).sort();
    const upcoming = own.filter(isUpcoming);
    return {
      id,
      trainer: LevelUp.trainerById(id),
      isOwner,
      sessions: done.length,
      revenue: done.reduce((s, b) => s + b.price, 0),
      earned: done.reduce((s, b) => s + b.trainerFee, 0),
      owed: earnedAll - paidAll,
      unpaidSessions: isOwner ? 0 : all.filter((b) => !b.payoutAt).length,
      expected: upcoming.filter((b) => b.status === "confirmed").reduce((s, b) => s + b.trainerFee, 0),
      pipeline: upcoming.reduce((s, b) => s + b.price, 0),
      lastPayout: payouts[payouts.length - 1] || null
    };
  }).filter((x) => x.trainer || x.sessions);
}

// Rows of the overview table: the 12 weeks/months up to the selected one (all time: every month)
function overviewRows() {
  const { mode, offset } = state.fin;
  const first = [...data.finLines.map((b) => b.date), ...data.packs.map(packDay), ...data.rentals.map((x) => x.date)].filter(Boolean).sort()[0] || LevelUp.dateKey();
  // no rows before LEVEL-UP's first booking (the selected period always shows)
  const keep = (rows) => rows.filter((o, i) => i === 0 || o.to >= first);
  if (mode === "week") return keep(Array.from({ length: 12 }, (_, i) => periodTotals(periodRange("week", offset - i))));
  let count = 12;
  if (mode === "all") {
    const today = new Date();
    count = first ? Math.max(1, (today.getFullYear() - +first.slice(0, 4)) * 12 + today.getMonth() + 1 - +first.slice(5, 7) + 1) : 1;
  }
  return keep(Array.from({ length: count }, (_, i) => periodTotals(periodRange("month", (mode === "month" ? offset : 0) - i))));
}

function renderFinances() {
  const el = document.getElementById("finances");
  const { pricing } = data;
  const { mode, offset } = state.fin;
  const period = periodTotals(periodRange(mode, offset));
  const rows = financeRows(period);
  const owed = rows.reduce((s, r) => s + r.owed, 0);
  const pipeline = rows.reduce((s, r) => s + r.pipeline, 0);
  const paidPacks = data.packs.filter((pk) => pk.status === "paid");
  const unusedCredits = paidPacks.reduce((n, pk) => n + pk.remaining, 0);
  const collect = data.rawBookings.filter(toCollect);
  const refundsOpen = data.rawBookings.filter((b) => b.refundStatus === "manual");
  const rentOpen = data.rentals.filter((x) => x.past && !x.paidAt);                 // rented hours that are over and not paid
  const rentOpenTotal = rentOpen.reduce((s, x) => s + x.total, 0);
  const rentAhead = data.rentals.filter((x) => !x.past).reduce((s, x) => s + x.total, 0);
  const collectTotal = collect.reduce((s, b) => s + b.price, 0) + rentOpenTotal;
  // per renter: this period, and what is open right now
  const renters = [...new Set([...period.rented, ...rentOpen].map((x) => x.renter))].sort((a, b) => a.localeCompare(b)).map((name) => {
    const mine = period.rented.filter((x) => x.renter === name);
    return { name, hours: mine.reduce((s, x) => s + x.hours, 0), total: mine.reduce((s, x) => s + x.total, 0),
      paid: mine.filter((x) => x.paidAt).reduce((s, x) => s + x.total, 0), open: rentOpen.filter((x) => x.renter === name).reduce((s, x) => s + x.total, 0) };
  });
  const overview = overviewRows();
  const months = LevelUpStatements.recentMonths(13);
  const statementMonth = state.fin.statementMonth || (mode === "month" ? period.from.slice(0, 7) : months[0]);
  const tile = (label, value, note, cls = "") => `
    <div class="kpi ${cls}"><span class="kpi-label">${label}</span><span class="kpi-value">${value}</span><span class="kpi-note">${note}</span></div>`;

  el.innerHTML = `
    <div class="panel-head">
      <h2>Finances</h2>
      <span class="muted">${money(pricing.price)} per session · trainer gets ${money(pricing.fee)} · you keep ${money(pricing.price - pricing.fee)} (and the full ${money(pricing.price)} for your own sessions)</span>
    </div>

    <div class="period-bar">
      <div class="filter-tabs" role="tablist" aria-label="Period">
        ${[["week", "Week"], ["month", "Month"], ["all", "All time"]].map(([v, l]) => `<button type="button" role="tab" data-fin-mode="${v}" aria-selected="${mode === v}">${l}</button>`).join("")}
      </div>
      <div class="period-nav">
        ${mode === "all" ? "" : `<button type="button" class="week-btn" data-fin-step="-1" aria-label="Previous ${mode}">◀</button>`}
        <strong class="period-label">${esc(period.label)}</strong>
        ${mode === "all" ? "" : `<button type="button" class="week-btn" data-fin-step="1" aria-label="Next ${mode}" ${offset >= 0 ? "disabled" : ""}>▶</button>`}
        ${mode !== "all" && offset !== 0 ? `<button type="button" class="link-btn" data-fin-now>Back to this ${mode}</button>` : ""}
      </div>
      <button type="button" class="btn btn-small btn-ghost" data-export="sessions">Download sessions (CSV)</button>
    </div>

    <div class="finance-kpis">
      ${tile("Session revenue", money(period.revenue), `${plural(period.sessions, "charged session")}${period.free ? ` · ${period.free} free (reward)` : ""}`)}
      ${tile("Trainer fees", money(period.fees), "Earned by the trainers")}
      ${tile("Room rental", money(period.rent), period.rentHours ? `${plural(period.rentHours, "hour")} rented out` : "No rental in this period")}
      ${tile("Your share", money(period.share), "Venue share + your own sessions + room rental", "good")}
      ${tile("Packs sold", money(period.packs), "Paid up front (their sessions count at pack price)")}
    </div>
    <p class="kpi-caption">Right now</p>
    <div class="finance-kpis">
      ${tile("Owed to trainers", money(owed), owed ? "Pay out below" : "All trainers are paid", owed ? "warn" : "")}
      ${tile("To collect", money(collectTotal), [collect.length ? `${plural(collect.length, "session")} not paid yet (HQ)` : "", rentOpenTotal ? `${money(rentOpenTotal)} room rental` : ""].filter(Boolean).join(" · ") || "Everything is paid", collectTotal ? "warn" : "")}
      ${tile("Booked ahead", money(pipeline + rentAhead), `Pending + confirmed upcoming sessions${rentAhead ? ` · ${money(rentAhead)} room rental` : ""}`)}
      ${tile("Unused credits", String(unusedCredits), `${plural(paidPacks.length, "pack")} sold in total`)}
    </div>

    <div class="table-wrap">
      <table class="data-table finance-table">
        <thead><tr><th>Trainer</th><th class="num">Sessions</th><th class="num">Revenue</th><th class="num">Trainer earned</th><th class="num">Owed now</th><th class="num">Expected</th><th></th></tr></thead>
        <tbody>${rows.map((r) => `
          <tr>
            <td><span class="dot" style="--c:${r.trainer?.chartColor || "#888"}" aria-hidden="true"></span>${esc(r.trainer?.name || r.id)}${r.isOwner ? ` <span class="muted small">· owner</span>` : ""}</td>
            <td class="num">${r.sessions}</td>
            <td class="num">${money(r.revenue)}</td>
            <td class="num">${r.isOwner ? `<span class="muted">you</span>` : money(r.earned)}</td>
            <td class="num ${r.owed ? "owed" : ""}">${r.isOwner ? "–" : money(r.owed)}</td>
            <td class="num">${r.isOwner ? "–" : money(r.expected)}</td>
            <td class="finance-action">${!r.isOwner && r.owed
              ? `<button type="button" class="btn btn-small btn-primary" data-payout="${esc(r.id)}">Mark ${money(r.owed)} paid</button>`
              : r.lastPayout ? `<span class="muted small">Last paid ${fmtDate(r.lastPayout)}</span>` : ""}</td>
          </tr>`).join("")}
        </tbody>
      </table>
    </div>
    <p class="muted small">Sessions, revenue and trainer earned are for ${esc(period.label.toLowerCase() === "all time" ? "all time" : period.label)}; "Owed now" and "Expected" are always the current totals.</p>
    ${(() => {
      const open = data.rawBookings.filter(toSettle);
      return (refundsOpen.length ? `<p class="settle-note">⚠ ${plural(refundsOpen.length, "payment")} made at the HQ must be given back by hand (${money(refundsOpen.reduce((s, b) => s + b.price, 0))}). Press "Refunded" in Bookings once done.</p>` : "")
        + (open.length ? `<p class="settle-note">⚠ ${plural(open.length, "confirmed session")} still to settle (reward or no-show). Trainers have ${LevelUp.REWARD_WINDOW_DAYS} days; you can settle any time under Bookings → past.</p>` : "");
    })()}

    <div class="fin-sub-head">
      <h3 class="panel-sub">Room rental</h3>
      <span class="btn-row">
        ${period.rented.length ? `<button type="button" class="btn btn-small btn-ghost" data-export="rentals">Download rentals (CSV)</button>` : ""}
        <button type="button" class="btn btn-small btn-ghost" data-go-tab="room">Manage in Gym room ▸</button>
      </span>
    </div>
    ${renters.length ? `<div class="table-wrap">
      <table class="data-table rent-table">
        <thead><tr><th>Renter</th><th class="num">Hours</th><th class="num">Rental</th><th class="num">Paid</th><th class="num">Open now</th></tr></thead>
        <tbody>${renters.map((x) => `
          <tr><td>${esc(x.name)}</td><td class="num">${x.hours || `<span class="muted">0</span>`}</td><td class="num">${money(x.total)}</td><td class="num">${money(x.paid)}</td><td class="num ${x.open ? "owed" : ""}">${money(x.open)}</td></tr>`).join("")}
          <tr class="total-row"><td>Total</td><td class="num">${period.rentHours}</td><td class="num">${money(period.rent)}</td><td class="num">${money(renters.reduce((t, x) => t + x.paid, 0))}</td><td class="num">${money(rentOpenTotal)}</td></tr>
        </tbody>
      </table>
    </div>
    <p class="muted small">Hours, rental and paid are the rented hours that are over in ${esc(period.label.toLowerCase() === "all time" ? "all time" : period.label)}; "Open now" is everything that renter still has to pay. Mark payments in the Gym room tab.</p>`
      : `<p class="muted">No room rental in this period${rentAhead ? ` (${money(rentAhead)} is planned ahead)` : ""}.</p>`}

    <div class="fin-sub-head">
      <h3 class="panel-sub">Overview per ${mode === "week" ? "week" : "month"}</h3>
      <button type="button" class="btn btn-small btn-ghost" data-export="overview">Download overview (CSV)</button>
    </div>
    <div class="table-wrap">
      <table class="data-table overview-table">
        <thead><tr><th>${mode === "week" ? "Week" : "Month"}</th><th class="num">Sessions</th><th class="num">Revenue</th><th class="num">Trainer fees</th><th class="num">Room rental</th><th class="num">Your share</th><th class="num">Packs sold</th></tr></thead>
        <tbody>${overview.map((o, i) => `
          <tr class="${i === 0 && mode !== "all" ? "current" : ""}">
            <td class="nowrap">${esc(mode === "week" ? o.label.split(" · ")[0] + " · " + o.label.split(" · ")[1] : o.label)}</td>
            <td class="num">${o.sessions || `<span class="muted">0</span>`}</td>
            <td class="num">${money(o.revenue)}</td>
            <td class="num">${money(o.fees)}</td>
            <td class="num">${money(o.rent)}</td>
            <td class="num">${money(o.share)}</td>
            <td class="num">${money(o.packs)}</td>
          </tr>`).join("")}
          <tr class="total-row">
            <td>Total</td>
            <td class="num">${overview.reduce((s, o) => s + o.sessions, 0)}</td>
            <td class="num">${money(overview.reduce((s, o) => s + o.revenue, 0))}</td>
            <td class="num">${money(overview.reduce((s, o) => s + o.fees, 0))}</td>
            <td class="num">${money(overview.reduce((s, o) => s + o.rent, 0))}</td>
            <td class="num">${money(overview.reduce((s, o) => s + o.share, 0))}</td>
            <td class="num">${money(overview.reduce((s, o) => s + o.packs, 0))}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="fin-sub-head">
      <h3 class="panel-sub">Monthly statements per trainer</h3>
      <label class="sort-field"><span>Month</span>
        <select id="statementMonth">${months.map((m) => `<option value="${m}" ${m === statementMonth ? "selected" : ""}>${esc(LevelUpStatements.monthRange(m).label)}</option>`).join("")}</select>
      </label>
    </div>
    <p class="muted small">A list of every charged session and the total fee, as the basis for the trainer's invoice to you. Trainers can download their own statement in their profile too.</p>
    <ul class="statement-list">${rows.filter((r) => !r.isOwner).map((r) => {
      const st = LevelUpStatements.build(r.id, statementMonth, data.finLines);
      return `<li>
        <span><span class="dot" style="--c:${r.trainer?.chartColor || "#888"}" aria-hidden="true"></span><strong>${esc(r.trainer?.name || r.id)}</strong>
          <span class="muted small">${plural(st.rows.length, "session")} · ${money(st.total)}${st.open ? ` · ${money(st.open)} still to pay` : st.rows.length ? " · all paid out" : ""}</span></span>
        <span class="statement-actions">
          <button type="button" class="btn btn-small btn-primary" data-statement="pdf" data-trainer="${esc(r.id)}">PDF</button>
          <button type="button" class="btn btn-small btn-ghost" data-statement="csv" data-trainer="${esc(r.id)}">CSV</button>
        </span>
      </li>`;
    }).join("")}</ul>

    <details class="price-editor">
      <summary>Prices per trainer</summary>
      <p class="muted small">Leave a field empty to use the default (${money(pricing.price)} per session, trainer gets ${money(pricing.fee)}). First session ${money(pricing.introPrice)}, duo ${money(pricing.duoPrice)} (trainer ${money(pricing.duoFee)}) and packs are the same for every trainer. New prices only apply to new bookings.</p>
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Trainer</th><th>Price per session</th><th>Trainer gets</th><th></th></tr></thead>
        <tbody>${TRAINERS.map((t) => {
          const own = pricing.trainers[t.id] || {};
          const isOwner = t.id === pricing.ownerTrainerId;
          return `<tr data-price-row="${esc(t.id)}">
            <td class="nowrap"><span class="dot" style="--c:${t.chartColor}" aria-hidden="true"></span>${esc(t.name)}</td>
            <td><input type="number" min="0" max="500" step="1" class="price-input" name="price" value="${own.price ?? ""}" placeholder="${pricing.price}" aria-label="Price for ${esc(t.short)}"></td>
            <td>${isOwner ? `<span class="muted">you keep it all</span>` : `<input type="number" min="0" max="500" step="1" class="price-input" name="fee" value="${own.fee ?? ""}" placeholder="${pricing.fee}" aria-label="Fee for ${esc(t.short)}">`}</td>
            <td><button type="button" class="btn btn-small btn-ghost" data-save-price="${esc(t.id)}">Save</button></td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>
    </details>
    <p class="muted small">A session counts once it is rewarded, marked as no-show or cancelled late by the client (those two are charged in full). First sessions (${money(pricing.introPrice)}) still pay the trainer their full fee; the difference comes out of your share. Pack sessions count at their pack price per session. "Expected" is the trainer fee of confirmed upcoming sessions. "Mark paid" records that you paid the trainer yourself (bank transfer or cash).</p>`;
}

// ---------- Session packs ----------
function renderPacks() {
  const el = document.getElementById("packsPanel");
  const requested = data.packs.filter((pk) => pk.status === "requested");
  const paid = data.packs.filter((pk) => pk.status === "paid");
  el.innerHTML = `
    <div class="panel-head">
      <h2>Session packs ${requested.length ? `<span class="count-chip">${requested.length}</span>` : ""}</h2>
      <span class="muted">${LevelUp.getPricing().packs.map((o) => `${o.size} for ${money(o.price)}`).join(" · ")}</span>
    </div>
    ${requested.length ? `<ul class="application-list">${requested.map((pk) => `
      <li class="application-item">
        <div>
          <p class="coach-who">${esc(pk.name)} <span class="muted small">· ${esc(pk.email)}</span></p>
          <p><strong>${pk.size}-session pack · ${money(pk.price)}</strong> <span class="status-chip pending">${pk.payMethod === "online" ? "Paying online" : "Pays at the HQ"}</span></p>
          <p class="muted small">Requested ${fmtDate(pk.createdAt)}. ${pk.payMethod === "online" ? "Activates automatically once the online payment is in." : "Mark it as paid once you have the money."}</p>
        </div>
        <div class="application-actions">
          <button type="button" class="btn btn-small btn-primary" data-pack-paid="${pk.id}">Mark paid</button>
          <button type="button" class="btn btn-small btn-ghost" data-pack-cancel="${pk.id}">Cancel</button>
        </div>
      </li>`).join("")}</ul>` : `<p class="muted">No pack requests waiting. Players request packs in their profile; you get an email.</p>`}
    ${paid.length ? `<h3 class="panel-sub">Active and used packs</h3><ul class="detail-list">${paid.map((pk) => `
      <li><span>${esc(pk.name)} · ${pk.size}-session pack · ${money(pk.price)}</span><span class="muted small">Paid ${fmtDate(pk.paidAt)} · ${pk.used}/${pk.size} used · ${pk.remaining} left</span></li>`).join("")}</ul>` : ""}`;
}

// Free sessions earned by members (loyalty card + Champion / Legend) and Legend hoodies to hand out
function renderRewards() {
  const el = document.getElementById("rewardsPanel");
  const source = (v) => `${LevelUp.REWARD_SOURCES[v.source].icon} ${LevelUp.REWARD_SOURCES[v.source].title}${v.source === "loyalty" ? ` #${v.seq}` : ""}`;
  const hoodies = data.vouchers.filter((v) => v.hoodie && !v.hoodieGivenAt);
  const open = data.vouchers.filter(LevelUp.voucherOpen);
  const used = data.vouchers.filter((v) => v.bookingId);
  const expired = data.vouchers.filter((v) => !v.bookingId && !LevelUp.voucherOpen(v));
  el.innerHTML = `
    <div class="panel-head">
      <h2>Rewards ${hoodies.length ? `<span class="count-chip">${hoodies.length}</span>` : ""}</h2>
      <span class="muted">Free 1:1 every ${LevelUp.LOYALTY_SESSIONS} sessions · Champion · Legend (+ hoodie)</span>
    </div>
    ${hoodies.length ? `<h3 class="panel-sub">Hoodies to hand out</h3><ul class="application-list">${hoodies.map((v) => `
      <li class="application-item">
        <div>
          <p class="coach-who">${esc(v.name)} <span class="muted small">· ${esc(v.email)}</span></p>
          <p><strong>★ Reached Legend</strong> on ${fmtDate(v.earnedAt)}: give them a LEVEL-UP hoodie at the desk.</p>
        </div>
        <div class="application-actions"><button type="button" class="btn btn-small btn-primary" data-hoodie="${v.id}">Hoodie given</button></div>
      </li>`).join("")}</ul>` : ""}
    ${open.length ? `<h3 class="panel-sub">Free sessions waiting to be booked</h3><ul class="detail-list">${open.map((v) => `
      <li><span>${esc(v.name)} · ${source(v)}</span><span class="muted small">Earned ${fmtDate(v.earnedAt)} · use by ${fmtDate(v.expiresAt)}</span></li>`).join("")}</ul>`
      : `<p class="muted">No open free sessions. Members earn one every ${LevelUp.LOYALTY_SESSIONS} completed sessions and at the Champion and Legend ranks.</p>`}
    <p class="muted small">${plural(used.length, "free session")} booked · ${plural(expired.length, "voucher")} expired unused. A free session costs you the trainer's fee (shown in the finances).</p>`;
}

// ---------- KPI tiles ----------
function renderKpis() {
  const { members, bookings, players } = data;
  const now = new Date();
  const weekAgo = new Date(now - 7 * 864e5);
  const newMembers = members.filter((m) => new Date(m.createdAt) >= weekAgo).length;
  const upcoming = bookings.filter(isUpcoming);
  const next = upcoming[0];
  const thisWeekStart = LevelUp.startOfWeek(0);
  const nextWeekStart = LevelUp.startOfWeek(1);
  const requests = bookings.filter((b) => b.status === "pending" && isUpcoming(b)).length;
  const thisWeek = data.active.filter((b) => {
    const t = LevelUp.slotStart(b.date, b.hour);
    return t >= thisWeekStart && t < nextWeekStart;
  }).length;
  const orders = players.flatMap((p) => p.purchases);
  const revenue = orders.reduce((sum, o) => sum + o.total, 0);
  const healthDone = members.filter((m) => m.healthForm?.valid).length;
  const healthRisk = members.filter((m) => m.healthForm?.valid && m.healthForm.hasRisk).length;
  const avgLevel = members.length ? members.reduce((sum, m) => sum + m.prog.level, 0) / members.length : 0;

  const tile = (label, value, note, good) => `
    <div class="kpi">
      <span class="kpi-label">${label}</span>
      <span class="kpi-value">${value}</span>
      <span class="kpi-note ${good ? "good" : ""}">${note}</span>
    </div>`;

  document.getElementById("kpis").innerHTML = [
    tile("Members", members.length, newMembers ? `▲ ${newMembers} new this week` : "No new members this week", newMembers > 0),
    tile("Upcoming sessions", upcoming.length, requests ? `⚠ ${plural(requests, "request")} waiting for a trainer` : next ? `Next: ${slotLabel(next)} · ${esc(LevelUp.trainerById(next.trainerId).short)}` : "Nothing booked yet", false),
    tile("Sessions this week", thisWeek, `${plural(data.active.filter((b) => b.status === "completed").length, "completed session")} in total`),
    tile("Shop revenue", euro(revenue), plural(orders.length, "order")),
    tile("Health checks", `${healthDone}/${members.length}`, healthRisk ? `⚠ ${plural(healthRisk, "member")} with health info` : "Filled in before the first booking"),
    tile("Average level", avgLevel ? avgLevel.toFixed(1) : "–", members.length ? `${plural(members.length, "member")}` : "No members yet")
  ].join("");
}

// ---------- Chart helpers ----------
function niceStep(max) {
  if (max <= 5) return 1;
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

function scaleMax(value) {
  const step = niceStep(Math.max(1, value));
  return { max: Math.max(step, Math.ceil(value / step) * step), step };
}

// Column with a 4px rounded data-end and a square base
function colPath(x, y, w, h, rounded) {
  if (h <= 0) return "";
  const r = rounded ? Math.min(4, h, w / 2) : 0;
  return `M${x},${y + h}V${y + r}${r ? `Q${x},${y} ${x + r},${y}` : ""}H${x + w - r}${r ? `Q${x + w},${y} ${x + w},${y + r}` : ""}V${y + h}Z`;
}

// Horizontal bar with a rounded data-end on the right
function barPath(x, y, w, h) {
  if (w <= 0) return "";
  const r = Math.min(4, w, h / 2);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}

function gridAndTicks(m, width, h, max, step) {
  let out = "";
  for (let t = 0; t <= max; t += step) {
    const y = m.top + h - (t / max) * h;
    out += `<line x1="${m.left}" x2="${width - m.right}" y1="${y}" y2="${y}" stroke="${t === 0 ? CHART.axis : CHART.grid}" stroke-width="1"/>`;
    out += `<text x="${m.left - 8}" y="${y + 4}" text-anchor="end" class="tick">${t.toLocaleString("en-US")}</text>`;
  }
  return out;
}

// Stacked (or single-series) column chart
function columnChart({ key, width, labels, series, marker, label }) {
  const height = 250;
  const m = { top: 26, right: 12, bottom: 36, left: 36 };
  const w = width - m.left - m.right;
  const h = height - m.top - m.bottom;
  const totals = labels.map((_, i) => series.reduce((sum, s) => sum + s.values[i], 0));
  const { max, step } = scaleMax(Math.max(...totals));
  const band = w / labels.length;
  const barW = Math.min(24, band * 0.55);

  let svg = gridAndTicks(m, width, h, max, step);
  if (marker !== undefined) {
    const x = m.left + band * marker;
    svg += `<line x1="${x}" x2="${x}" y1="${m.top - 14}" y2="${m.top + h}" stroke="${CHART.axis}" stroke-width="1"/>`;
    svg += `<text x="${x + 6}" y="${m.top - 6}" class="tick">today</text>`;
  }

  labels.forEach((lab, i) => {
    const cx = m.left + band * i + band / 2;
    const segs = series.map((s) => ({ s, v: s.values[i] })).filter((seg) => seg.v > 0);
    let base = m.top + h;
    segs.forEach((seg, j) => {
      const segH = (seg.v / max) * h;
      const gap = j > 0 ? 2 : 0; // 2px surface gap between stacked segments
      svg += `<path d="${colPath(cx - barW / 2, base - segH, barW, segH - gap, j === segs.length - 1)}" fill="${seg.s.color}" class="mark"/>`;
      base -= segH;
    });
    if (totals[i] > 0) svg += `<text x="${cx}" y="${base - 7}" text-anchor="middle" class="val">${totals[i]}</text>`;
    svg += `<text x="${cx}" y="${height - 12}" text-anchor="middle" class="xlab ${lab.strong ? "strong" : ""}">${esc(band < 52 ? lab.short : lab.text)}</text>`;

    const tipKey = `${key}:${i}`;
    tips.set(tipKey, {
      title: lab.full || lab.text,
      rows: series.map((s) => ({ name: s.name, color: s.color, value: s.values[i] })),
      total: series.length > 1 ? totals[i] : null
    });
    svg += `<rect class="hit" x="${m.left + band * i}" y="${m.top}" width="${band}" height="${h}" fill="transparent" tabindex="0" data-tip="${tipKey}" aria-label="${esc(lab.full || lab.text)}: ${totals[i]}"/>`;
  });

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">${svg}</svg>`;
}

function barChart({ key, width, rows, label }) {
  const rowH = 52;
  const m = { top: 8, right: 112, bottom: 8, left: 76 };
  const height = m.top + m.bottom + rows.length * rowH;
  const w = width - m.left - m.right;
  const max = Math.max(1, ...rows.map((r) => r.value));
  let svg = `<line x1="${m.left}" x2="${m.left}" y1="${m.top}" y2="${height - m.bottom}" stroke="${CHART.axis}" stroke-width="1"/>`;

  rows.forEach((r, i) => {
    const y = m.top + i * rowH + (rowH - 22) / 2;
    const bw = (r.value / max) * w;
    svg += `<text x="${m.left - 10}" y="${y + 15}" text-anchor="end" class="ylab">${esc(r.label)}</text>`;
    svg += `<path d="${barPath(m.left, y, bw, 22)}" fill="${r.color}" class="mark"/>`;
    svg += `<text x="${m.left + bw + 8}" y="${y + 15}" class="val">${esc(r.valueLabel)}</text>`;
    const tipKey = `${key}:${i}`;
    tips.set(tipKey, { title: r.label, rows: r.tipRows, total: null });
    svg += `<rect class="hit" x="0" y="${m.top + i * rowH}" width="${width}" height="${rowH}" fill="transparent" tabindex="0" data-tip="${tipKey}" aria-label="${esc(r.label)}: ${esc(r.valueLabel)}"/>`;
  });
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">${svg}</svg>`;
}

function lineChart({ key, width, points, label }) {
  const height = 250;
  const m = { top: 26, right: 40, bottom: 36, left: 36 };
  const w = width - m.left - m.right;
  const h = height - m.top - m.bottom;
  const { max, step } = scaleMax(Math.max(...points.map((p) => p.value)));
  const x = (i) => m.left + (points.length === 1 ? w / 2 : (i / (points.length - 1)) * w);
  const y = (v) => m.top + h - (v / max) * h;

  let svg = gridAndTicks(m, width, h, max, step);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.value)}`).join("");
  svg += `<path d="${line}L${x(points.length - 1)},${m.top + h}L${x(0)},${m.top + h}Z" fill="${SINGLE}" opacity="0.1"/>`;
  svg += `<path d="${line}" fill="none" stroke="${SINGLE}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;

  const last = points[points.length - 1];
  svg += `<circle cx="${x(points.length - 1)}" cy="${y(last.value)}" r="4" fill="${SINGLE}" stroke="var(--panel)" stroke-width="2"/>`;
  svg += `<text x="${x(points.length - 1) + 8}" y="${y(last.value) + 4}" class="val">${last.value}</text>`;

  // x labels: first, middle, last
  const idx = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
  idx.forEach((i) => {
    const anchor = i === 0 ? "start" : i === points.length - 1 ? "end" : "middle";
    svg += `<text x="${x(i)}" y="${height - 12}" text-anchor="${anchor}" class="xlab">${fmtShort(points[i].date)}</text>`;
  });

  // crosshair
  svg += `<line class="xhair" x1="0" x2="0" y1="${m.top}" y2="${m.top + h}" stroke="${CHART.axis}" stroke-width="1" visibility="hidden"/>`;
  svg += `<circle class="xdot" r="4" fill="${SINGLE}" stroke="var(--panel)" stroke-width="2" visibility="hidden"/>`;
  points.forEach((p, i) => tips.set(`${key}:${i}`, {
    title: p.date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
    rows: [{ name: "Members", color: SINGLE, value: p.value }],
    total: null,
    x: x(i),
    y: y(p.value)
  }));
  svg += `<rect class="line-hit" x="${m.left}" y="${m.top}" width="${w}" height="${h}" fill="transparent" tabindex="0"
    data-line="${key}" data-count="${points.length}" data-left="${m.left}" data-w="${w}" aria-label="${esc(label)}. Use arrow keys to move."/>`;

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">${svg}</svg>`;
}

function tableView(head, rows) {
  return `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead>
        <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody>
      </table>
    </div>`;
}

const emptyChart = (text) => `<div class="chart-empty"><span class="pixel-heart" aria-hidden="true"></span><p>${text}</p></div>`;

// ---------- Charts ----------
function weeklyData() {
  const weeks = [];
  for (let offset = -4; offset < LevelUp.BOOKING_WEEKS_AHEAD; offset++) {
    const start = LevelUp.startOfWeek(offset);
    const end = LevelUp.startOfWeek(offset + 1);
    weeks.push({ offset, start, end });
  }
  const series = TRAINERS.map((t) => ({
    name: t.short,
    color: t.chartColor,
    values: weeks.map((wk) => data.bookings.filter((b) => {
      const time = LevelUp.slotStart(b.date, b.hour);
      return b.status !== "declined" && b.trainerId === t.id && time >= wk.start && time < wk.end;
    }).length)
  }));
  const labels = weeks.map((wk) => ({
    text: wk.offset === 0 ? "This wk" : fmtShort(wk.start),
    short: wk.offset === 0 ? "Now" : `${wk.start.getDate()}/${wk.start.getMonth() + 1}`,
    full: `Week of ${fmtShort(wk.start)}${wk.offset === 0 ? " (this week)" : ""}`,
    strong: wk.offset === 0
  }));
  return { weeks, series, labels };
}

function renderCharts() {
  tips.clear();
  document.querySelectorAll("[data-chart]").forEach((body) => {
    const key = body.dataset.chart;
    const width = Math.max(260, body.clientWidth);
    const showTable = state.tables[key];

    if (key === "weekly") {
      const { series, labels } = weeklyData();
      body.innerHTML = showTable
        ? tableView(["Week", ...series.map((s) => esc(s.name)), "Total"], labels.map((l, i) => [l.full, ...series.map((s) => s.values[i]), series.reduce((sum, s) => sum + s.values[i], 0)]))
        : columnChart({ key, width, labels, series, marker: 4, label: "Sessions per week by trainer" });
    }

    if (key === "trainers") {
      const rows = TRAINERS.map((t) => {
        const s = LevelUp.trainerStats(t.id);
        return {
          label: t.short,
          value: s.sessions,
          color: t.chartColor,
          valueLabel: `${plural(s.sessions, "session")}`,
          tipRows: [
            { name: "Sessions", color: t.chartColor, value: s.sessions },
            { name: "Players", color: t.chartColor, value: s.clients },
            { name: "Level", color: t.chartColor, value: s.level }
          ],
          stats: s
        };
      });
      body.innerHTML = showTable
        ? tableView(["Trainer", "Sessions", "Players", "Level"], rows.map((r) => [esc(r.label), r.stats.sessions, r.stats.clients, `LVL ${r.stats.level} · ${r.stats.rank.title}`]))
        : barChart({ key, width, rows, label: "Sessions by trainer" });
    }

    if (key === "growth") {
      const joined = data.members.map((m) => new Date(m.createdAt)).sort((a, b) => a - b);
      if (!joined.length) {
        body.innerHTML = emptyChart("No members yet. The line starts with the first sign-up.");
        return;
      }
      const first = new Date(joined[0].getFullYear(), joined[0].getMonth(), joined[0].getDate());
      const today = new Date();
      const points = [];
      for (let d = new Date(first); d <= today; d.setDate(d.getDate() + 1)) {
        const endOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
        points.push({ date: new Date(d), value: joined.filter((j) => j < endOfDay).length });
      }
      if (points.length === 1) points.unshift({ date: new Date(first.getTime() - 864e5), value: 0 });
      body.innerHTML = showTable
        ? tableView(["Date", "Members"], points.filter((p, i) => i === 0 || p.value !== points[i - 1].value).map((p) => [fmtDate(p.date), p.value]))
        : lineChart({ key, width, points, label: "Total members over time" });
    }

    if (key === "ranks") {
      const counts = RANKS.map((r) => data.members.filter((m) => m.prog.rank.title === r.title).length);
      const labels = RANKS.map((r) => ({ text: r.title, short: `L${r.level}`, full: `${r.title} (LVL ${r.level}+)` }));
      body.innerHTML = showTable
        ? tableView(["Rank", "From level", "Members"], RANKS.map((r, i) => [r.title, r.level, counts[i]]))
        : columnChart({ key, width, labels, series: [{ name: "Members", color: SINGLE, values: counts }], label: "Members by rank" });
    }
  });
}

// ---------- Tooltip ----------
const tip = document.createElement("div");
tip.className = "chart-tip";
tip.setAttribute("role", "tooltip");
tip.hidden = true;
document.body.appendChild(tip);

function showTip(key, clientX, clientY) {
  const d = tips.get(key);
  if (!d) return;
  tip.replaceChildren();
  const title = document.createElement("p");
  title.className = "tip-title";
  title.textContent = d.title;
  tip.appendChild(title);
  d.rows.forEach((row) => {
    const line = document.createElement("p");
    line.className = "tip-row";
    const k = document.createElement("span");
    k.className = "tip-key";
    k.style.background = row.color;
    const v = document.createElement("strong");
    v.textContent = row.value.toLocaleString("en-US");
    const n = document.createElement("span");
    n.textContent = row.name;
    line.append(k, v, n);
    tip.appendChild(line);
  });
  if (d.total !== null) {
    const total = document.createElement("p");
    total.className = "tip-total";
    total.textContent = `Total ${d.total}`;
    tip.appendChild(total);
  }
  tip.hidden = false;
  const box = tip.getBoundingClientRect();
  const left = Math.min(window.innerWidth - box.width - 8, clientX + 14);
  const top = clientY - box.height - 12 < 8 ? clientY + 16 : clientY - box.height - 12;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${top}px`;
}

function hideTip() {
  tip.hidden = true;
  root.querySelectorAll(".mark.hover").forEach((m) => m.classList.remove("hover"));
}

function lineHover(hit, index) {
  const svg = hit.ownerSVGElement;
  const d = tips.get(`${hit.dataset.line}:${index}`);
  if (!d) return;
  hit.dataset.index = index;
  const xh = svg.querySelector(".xhair");
  const xd = svg.querySelector(".xdot");
  xh.setAttribute("x1", d.x); xh.setAttribute("x2", d.x); xh.setAttribute("visibility", "visible");
  xd.setAttribute("cx", d.x); xd.setAttribute("cy", d.y); xd.setAttribute("visibility", "visible");
  const rect = svg.getBoundingClientRect();
  showTip(`${hit.dataset.line}:${index}`, rect.left + d.x, rect.top + d.y);
}

function lineOut(hit) {
  const svg = hit.ownerSVGElement;
  svg.querySelector(".xhair")?.setAttribute("visibility", "hidden");
  svg.querySelector(".xdot")?.setAttribute("visibility", "hidden");
  hideTip();
}

root.addEventListener("pointermove", (event) => {
  const hit = event.target.closest?.(".hit, .line-hit");
  if (!hit) return;
  if (hit.classList.contains("line-hit")) {
    const rect = hit.getBoundingClientRect();
    const count = Number(hit.dataset.count);
    const index = Math.round(((event.clientX - rect.left) / rect.width) * (count - 1));
    lineHover(hit, Math.max(0, Math.min(count - 1, index)));
  } else {
    showTip(hit.dataset.tip, event.clientX, event.clientY);
  }
});

root.addEventListener("pointerout", (event) => {
  const hit = event.target.closest?.(".hit, .line-hit");
  if (!hit) return;
  if (hit.classList.contains("line-hit")) lineOut(hit);
  else hideTip();
});

root.addEventListener("focusin", (event) => {
  const hit = event.target.closest?.(".hit, .line-hit");
  if (!hit) return;
  if (hit.classList.contains("line-hit")) {
    lineHover(hit, Number(hit.dataset.count) - 1);
  } else {
    const rect = hit.getBoundingClientRect();
    showTip(hit.dataset.tip, rect.left + rect.width / 2, rect.top + 20);
  }
});

root.addEventListener("focusout", (event) => {
  const hit = event.target.closest?.(".hit, .line-hit");
  if (hit?.classList.contains("line-hit")) lineOut(hit);
  else if (hit) hideTip();
});

root.addEventListener("keydown", (event) => {
  const hit = event.target.closest?.(".line-hit");
  if (!hit || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  const count = Number(hit.dataset.count);
  const current = Number(hit.dataset.index ?? count - 1);
  lineHover(hit, Math.max(0, Math.min(count - 1, current + (event.key === "ArrowRight" ? 1 : -1))));
});

// ---------- Trainers ----------
function occupancy(trainer) {
  const now = new Date();
  let open = 0;
  let booked = 0;
  for (let d = new Date(now.getFullYear(), now.getMonth(), now.getDate()); d < LevelUp.startOfWeek(LevelUp.BOOKING_WEEKS_AHEAD); d.setDate(d.getDate() + 1)) {
    const key = LevelUp.dateKey(d);
    LevelUp.trainerHours(trainer.id, key).forEach((hour) => {
      if (LevelUp.slotStart(key, hour) <= now) return;
      open++;
      const b = LevelUp.findBooking(trainer.id, key, hour);
      if (b && !b.room) booked++; // an hour the room is full for another reason is not this trainer's booking
    });
  }
  return { open, booked, pct: open ? (booked / open) * 100 : 0 };
}

// ---------- Opening hours (shared editor in hours-editor.js) ----------
function renderHours() {
  const el = document.getElementById("hoursPanel");
  const head = (extra = "") => `<div class="panel-head"><h2>Opening hours</h2><span class="muted">When players can book each trainer. Trainers can also change their own hours in their profile.</span>${extra}</div>`;
  // Desktop: the team planner with every trainer; small screens (or "List view"): the list editor
  if (window.innerWidth >= 900 && !state.hoursList) {
    LevelUpPlanner.render(el, {
      bookings: () => data.bookings,
      intro: head(),
      onList: () => { state.hoursList = true; renderHours(); }
    });
    return;
  }
  LevelUpHours.render(el, {
    key: "admin",
    trainers: TRAINERS.map((t) => t.id),
    bookings: () => data.bookings,
    intro: head(window.innerWidth >= 900 ? `<button type="button" class="btn btn-small btn-ghost" data-hours-planner>Planner view</button>` : "")
  });
}

// ---------- Bookings table ----------
function renderBookings() {
  let list = data.bookings;
  if (state.bookingView === "upcoming") list = list.filter(isUpcoming);
  if (state.bookingView === "past") list = list.filter((b) => !isUpcoming(b)).reverse();
  if (state.bookingTrainer !== "all") list = list.filter((b) => b.trainerId === state.bookingTrainer);

  const el = document.getElementById("bookingTable");
  if (!list.length) {
    el.innerHTML = `<p class="muted">No ${state.bookingView === "all" ? "" : `${state.bookingView} `}bookings${state.bookingTrainer !== "all" ? ` for ${esc(LevelUp.trainerById(state.bookingTrainer).short)}` : ""}.</p>`;
    return;
  }
  el.innerHTML = tableView(
    ["When", "Trainer", "Player", "Status", "Price", "Payment", "Note", ""],
    list.map((b) => {
      const t = LevelUp.trainerById(b.trainerId);
      return [
        `<span class="nowrap">${slotLabel(b)}</span>`,
        `<span class="nowrap"><span class="dot" style="--c:${t.chartColor}" aria-hidden="true"></span>${esc(t.short)}</span>`,
        `<button type="button" class="link-btn" data-member="${esc(b.email)}">${esc(b.name)}</button><br><a class="muted small" href="mailto:${esc(b.email)}">${esc(b.email)}</a>${LevelUp.healthFlagHtml(b.health)}`,
        `<span class="status-chip ${STATUS_CLASS[b.status] || b.status}">${STATUS_LABEL[b.status] || b.status}</span>`,
        `<span class="nowrap">${esc(LevelUp.priceLabel(b))}</span>`,
        `<span class="nowrap">${esc(LevelUp.payLabel(b) || (b.payMethod === "pack" ? "Pack credit" : b.payMethod === "reward" ? "Free session 🎁" : "–"))}</span>`,
        b.note ? esc(b.note) : `<span class="muted">–</span>`,
        `<span class="admin-actions">${[
          b.status === "pending" && isUpcoming(b) ? `<button type="button" class="btn btn-small btn-primary" data-admin-respond="confirm" data-id="${b.id}">Confirm</button><button type="button" class="btn btn-small btn-ghost" data-admin-respond="decline" data-id="${b.id}">Decline</button>` : "",
          toCollect(b) || b.status === "awaiting_payment" ? `<button type="button" class="btn btn-small btn-ghost" data-paid-hq="${b.id}">Paid ✓</button>` : "",
          b.refundStatus === "manual" ? `<button type="button" class="btn btn-small btn-ghost" data-refunded="${b.id}">Refunded</button>` : "",
          toSettle(b) ? `<button type="button" class="btn btn-small btn-primary" data-admin-reward="${b.id}">Reward</button>` : "",
          toSettle(b) && LevelUp.hasStarted(b) ? `<button type="button" class="btn btn-small btn-ghost" data-admin-noshow="${b.id}">No-show</button>` : "",
          isUpcoming(b) ? `<button type="button" class="btn btn-small btn-ghost" data-admin-cancel="${b.id}">Cancel</button>` : ""
        ].join("")}</span>`
      ];
    })
  );
}

// ---------- Members table ----------
function renderMembers() {
  const q = state.query.trim().toLowerCase();
  const sorters = {
    joined: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
    xp: (a, b) => b.xp - a.xp,
    sessions: (a, b) => b.sessions - a.sessions,
    spent: (a, b) => b.spent - a.spent,
    name: (a, b) => a.name.localeCompare(b.name)
  };
  const list = data.players
    .filter((p) => !q || p.name.toLowerCase().includes(q) || p.email.includes(q))
    .sort(sorters[state.sort]);

  const el = document.getElementById("memberTable");
  if (!list.length) {
    el.innerHTML = `<p class="muted">${data.players.length ? "No members match your search." : "No members yet."}</p>`;
    return;
  }
  el.innerHTML = tableView(
    ["Player", "Level", "XP", "Sessions", "Spent", "Joined", "Last login", ""],
    list.map((p) => [
      `<span class="member-cell">${LevelUp.avatarHtml(p)}<span><strong>${esc(p.name)}</strong>${p.admin ? ` <span class="admin-tag">Admin</span>` : ""}<br><span class="muted small">${esc(p.email)}</span></span></span>`,
      `<span class="nowrap">LVL ${p.prog.level} · ${p.prog.rank.title}</span>`,
      `<span class="num">${p.xp.toLocaleString("en-US")}</span>`,
      `<span class="num">${p.sessions}${p.upcoming ? ` <span class="muted small">(${p.upcoming} upcoming)</span>` : ""}</span>`,
      `<span class="num">${euro(p.spent)}</span>`,
      `<span class="nowrap">${fmtDate(p.createdAt)}</span>`,
      `<span class="nowrap">${fmtDate(p.lastSeen)}</span>`,
      `<span class="btn-row nowrap"><button type="button" class="btn btn-small btn-ghost" data-member="${esc(p.email)}">View</button><button type="button" class="btn btn-small btn-primary" data-member="${esc(p.email)}" data-member-xp>+ XP</button></span>`
    ])
  );
}

// ---------- Member detail ----------
function openMember(email) {
  const p = data.players.find((x) => x.email === email);
  if (!p) return;
  const own = data.bookings.filter((b) => b.email === email);
  const upcoming = own.filter(isUpcoming);
  const past = own.filter((b) => !isUpcoming(b)).reverse();
  const stats = p.bodyStats[0];
  const unlocked = LevelUp.ACHIEVEMENTS.filter((a) => p.achievements[a.id]);
  const bookingItem = (b) => {
    const t = LevelUp.trainerById(b.trainerId);
    return `<li><span><span class="dot" style="--c:${t.chartColor}" aria-hidden="true"></span>${slotLabel(b)} · ${esc(t.short)}</span>${b.note ? `<span class="muted small">“${esc(b.note)}”</span>` : ""}</li>`;
  };

  document.getElementById("memberContent").innerHTML = `
    <div class="member-head">
      ${LevelUp.avatarHtml(p, "xl")}
      <div>
        <p class="section-kicker">${p.admin ? "Admin" : "Player"} · joined ${fmtDate(p.createdAt)}</p>
        <h2 class="auth-title" id="memberTitle">${esc(p.name)}</h2>
        <p><a class="text-link" href="mailto:${esc(p.email)}">${esc(p.email)}</a></p>
        ${p.avatarUrl ? `<button type="button" class="btn btn-small btn-ghost" data-clear-avatar="${p.id}">Remove photo</button>` : ""}
      </div>
    </div>
    <div class="xp-bar"><i style="width:${p.prog.pct.toFixed(1)}%"></i></div>
    <p class="xp-caption"><span>LVL ${p.prog.level} · ${p.prog.rank.title}</span><span>${p.xp.toLocaleString("en-US")} XP · ${p.prog.toNext} to LVL ${p.prog.level + 1}</span></p>

    <form class="xp-grant" data-xp-grant="${esc(p.id)}" data-email="${esc(p.email)}" id="xpGrant">
      <h3 class="panel-sub first">Reward with XP</h3>
      <p class="muted small-text">For example for helping LEVEL-UP. ${esc(p.name)} gets a notification with your reason and the XP.</p>
      <div class="xp-quick" role="group" aria-label="Quick amounts">
        ${[25, 50, 100, 250].map((n) => `<button type="button" class="btn btn-small btn-ghost" data-xp-quick="${n}">+${n}</button>`).join("")}
      </div>
      <div class="field-row">
        <label>XP<input name="amount" type="number" step="5" min="-5000" max="5000" value="50" required></label>
        <label>Reason (${esc(p.name)} sees it)<input name="reason" maxlength="140" placeholder="e.g. Helped at the open day" required></label>
      </div>
      <p class="form-error" role="alert"></p>
      <button type="submit" class="btn btn-small btn-primary">Give XP ▶</button>
      <p class="muted small-text">A negative number takes XP back (a correction).</p>
    </form>

    <div class="member-grid">
      <div class="tile"><span class="tile-label">Sessions</span><span class="tile-value">${own.length}</span></div>
      <div class="tile"><span class="tile-label">Health check</span><span class="tile-value">${!p.healthForm?.valid ? "–" : p.healthForm.hasRisk ? "⚠" : "✓"}</span></div>
      <div class="tile"><span class="tile-label">Spent</span><span class="tile-value">${euro(p.spent)}</span></div>
      <div class="tile"><span class="tile-label">Achievements</span><span class="tile-value">${unlocked.length}/${LevelUp.ACHIEVEMENTS.length}</span></div>
    </div>

    <h3 class="panel-sub">Upcoming sessions</h3>
    ${upcoming.length ? `<ul class="detail-list">${upcoming.map(bookingItem).join("")}</ul>` : `<p class="muted">None.</p>`}
    ${past.length ? `<h3 class="panel-sub">Past sessions</h3><ul class="detail-list">${past.slice(0, 8).map(bookingItem).join("")}</ul>` : ""}

    <h3 class="panel-sub">Body stats</h3>
    ${stats ? `<p>${stats.weight} kg · ${stats.height} cm · ${stats.age} y · BMI ${stats.bmi} · target ${stats.target.toLocaleString("en-US")} kcal · goal: ${esc(stats.goal)} <span class="muted small">(${fmtDate(stats.date)}, ${p.bodyStats.length} ${p.bodyStats.length === 1 ? "entry" : "entries"})</span></p>` : `<p class="muted">Not saved yet.</p>`}

    <h3 class="panel-sub">Achievements</h3>
    ${unlocked.length ? `<p class="badge-row">${unlocked.map((a) => `<span class="badge-chip">${a.icon} ${esc(a.title)}</span>`).join("")}</p>` : `<p class="muted">None yet.</p>`}

    ${p.purchases.length ? `<h3 class="panel-sub">Orders</h3><ul class="detail-list">${p.purchases.map((o) => `<li><span>${fmtDate(o.date)} · ${euro(o.total)}</span><span class="muted small">${o.items.map((i) => `${i.qty}× ${esc(i.name)}${i.size ? ` (${i.size})` : ""}`).join(", ")}</span></li>`).join("")}</ul>` : ""}

    ${p.healthForm?.hasRisk ? LevelUp.healthFlagHtml(p.healthForm) : ""}`;
  document.getElementById("memberDialog").showModal();
}

// ---------- Events ----------
root.addEventListener("click", (event) => {
  const toggle = event.target.closest("[data-toggle]");
  if (toggle) {
    state.tables[toggle.dataset.toggle] = !state.tables[toggle.dataset.toggle];
    toggle.setAttribute("aria-pressed", String(state.tables[toggle.dataset.toggle]));
    toggle.textContent = state.tables[toggle.dataset.toggle] ? "Chart" : "Table";
    renderCharts();
    return;
  }
  const view = event.target.closest("[data-booking-view]");
  if (view) {
    state.bookingView = view.dataset.bookingView;
    root.querySelectorAll("[data-booking-view]").forEach((b) => b.setAttribute("aria-selected", String(b === view)));
    renderBookings();
    return;
  }
  const trainer = event.target.closest("[data-booking-trainer]");
  if (trainer) {
    state.bookingTrainer = trainer.dataset.bookingTrainer;
    root.querySelectorAll("[data-booking-trainer]").forEach((b) => b.setAttribute("aria-selected", String(b === trainer)));
    renderBookings();
    return;
  }
  const review = event.target.closest("[data-review]");
  if (review) {
    const approve = review.dataset.review === "approve";
    const card = root.querySelector(`[data-card-for="${review.dataset.id}"]`)?.value || null;
    const app = data.applications.find((a) => a.id === review.dataset.id);
    const what = approve ? (card ? `link ${app.name} to ${LevelUp.trainerById(card)?.name}'s trainer card` : `create a new trainer card for ${app.name}`) : `reject ${app.name}'s application`;
    if (!confirm(`Are you sure you want to ${what}? They get an email.`)) return;
    review.disabled = true;
    LevelUp.reviewApplication(review.dataset.id, approve, card).catch((err) => { review.disabled = false; alert(err.message); });
    return;
  }
  const payout = event.target.closest("[data-payout]");
  if (payout) {
    const row = financeRows(periodRange(state.fin.mode, state.fin.offset)).find((r) => r.id === payout.dataset.payout);
    if (!row || !confirm(`Did you pay ${row.trainer?.name || row.id} ${money(row.owed)} for ${plural(row.unpaidSessions, "session")}? This marks them as paid out.`)) return;
    payout.disabled = true;
    LevelUp.markPayout(row.id)
      .then((res) => LevelUp.toast({ title: "Payout recorded", text: `${money(res.amount)} paid to ${row.trainer?.short || row.id}.`, icon: "€" }))
      .catch((err) => { payout.disabled = false; alert(err.message); });
    return;
  }
  const respond = event.target.closest("[data-admin-respond]");
  const reward = event.target.closest("[data-admin-reward]");
  if (respond || reward) {
    const btn = respond || reward;
    btn.disabled = true;
    const action = reward ? LevelUp.rewardSession(btn.dataset.adminReward) : LevelUp.respondBooking(btn.dataset.id, btn.dataset.adminRespond === "confirm");
    action.catch((err) => { btn.disabled = false; alert(err.message); });
    return;
  }
  const teamKind = event.target.closest("[data-team-kind]");
  if (teamKind) {
    showTeamKind(teamKind.dataset.teamKind);
    const bar = document.getElementById("teamKind"); // the bar sticks: bring the top of the new view below it
    if (document.getElementById("teamHint").getBoundingClientRect().top < bar.getBoundingClientRect().bottom) bar.scrollIntoView({ block: "start" });
    return;
  }
  if (event.target.closest("[data-hours-planner]")) {
    state.hoursList = false;
    renderHours();
    return;
  }
  const finMode = event.target.closest("[data-fin-mode]");
  const finStep = event.target.closest("[data-fin-step]");
  if (finMode || finStep || event.target.closest("[data-fin-now]")) {
    if (finMode) state.fin = { ...state.fin, mode: finMode.dataset.finMode, offset: 0 };
    else if (finStep) state.fin.offset = Math.min(0, state.fin.offset + Number(finStep.dataset.finStep));
    else state.fin.offset = 0;
    state.fin.statementMonth = null;
    renderFinances();
    return;
  }
  const exportBtn = event.target.closest("[data-export]");
  if (exportBtn) {
    const period = periodTotals(periodRange(state.fin.mode, state.fin.offset));
    const tag = state.fin.mode === "all" ? "all-time" : period.from + "_" + period.to;
    if (exportBtn.dataset.export === "sessions") {
      LevelUpStatements.sessionsCsv(`level-up-sessions-${tag}.csv`,
        [...period.done].sort((a, b) => (a.date + a.hour).localeCompare(b.date + b.hour)), data.pricing.ownerTrainerId);
    } else if (exportBtn.dataset.export === "rentals") {
      LevelUpStatements.rentalsCsv(`level-up-room-rental-${tag}.csv`, [...period.rented].sort((a, b) => (a.date + String(a.start).padStart(2, "0")).localeCompare(b.date + String(b.start).padStart(2, "0"))));
    } else {
      LevelUpStatements.overviewCsv(`level-up-overview-per-${state.fin.mode === "week" ? "week" : "month"}.csv`,
        overviewRows().map((o) => ({ ...o, label: o.label })));
    }
    return;
  }
  const statementBtn = event.target.closest("[data-statement]");
  if (statementBtn) {
    const month = document.getElementById("statementMonth").value;
    const st = LevelUpStatements.build(statementBtn.dataset.trainer, month, data.finLines);
    if (statementBtn.dataset.statement === "pdf") LevelUpStatements.statementPdf(st);
    else LevelUpStatements.statementCsv(st);
    return;
  }
  const paidHq = event.target.closest("[data-paid-hq]");
  const refunded = event.target.closest("[data-refunded]");
  if (paidHq || refunded) {
    const btn = paidHq || refunded;
    const b = data.bookings.find((x) => x.id === btn.dataset[paidHq ? "paidHq" : "refunded"]);
    if (!b || !confirm(paidHq
      ? `Did ${b.name} pay ${money(b.price)} at the headquarters for ${slotLabel(b)}?`
      : `Did you give ${b.name} their ${money(b.price)} back?`)) return;
    btn.disabled = true;
    (paidHq ? LevelUp.markPaidInPerson(b.id) : LevelUp.markRefunded(b.id)).catch((err) => { btn.disabled = false; alert(err.message); });
    return;
  }
  const clearAvatar = event.target.closest("[data-clear-avatar]");
  if (clearAvatar) {
    if (!confirm("Remove this player's profile photo? They can upload a new one.")) return;
    clearAvatar.disabled = true;
    LevelUp.adminClearAvatar(clearAvatar.dataset.clearAvatar)
      .then(() => { document.getElementById("memberDialog")?.close(); render(); })
      .catch((err) => { clearAvatar.disabled = false; alert(err.message); });
    return;
  }
  const hoodie = event.target.closest("[data-hoodie]");
  if (hoodie) {
    const v = data.vouchers.find((x) => x.id === hoodie.dataset.hoodie);
    if (!v || !confirm(`Did you give ${v.name} their Legend hoodie?`)) return;
    hoodie.disabled = true;
    LevelUp.markHoodieGiven(v.id).then(() => render()).catch((err) => { hoodie.disabled = false; alert(err.message); });
    return;
  }
  const packPaid = event.target.closest("[data-pack-paid]");
  const packCancel = event.target.closest("[data-pack-cancel]");
  if (packPaid || packCancel) {
    const pk = data.packs.find((x) => x.id === (packPaid || packCancel).dataset[packPaid ? "packPaid" : "packCancel"]);
    const btn = packPaid || packCancel;
    if (!pk || !confirm(packPaid
      ? `Did ${pk.name} pay ${money(pk.price)}? Their ${pk.size} credits become active and they get an email.`
      : `Cancel ${pk.name}'s request for a ${pk.size}-session pack?`)) return;
    btn.disabled = true;
    (packPaid ? LevelUp.markPackPaid(pk.id) : LevelUp.cancelPackRequest(pk.id))
      .then(() => { if (packCancel) render(); })
      .catch((err) => { btn.disabled = false; alert(err.message); });
    return;
  }
  const savePrice = event.target.closest("[data-save-price]");
  if (savePrice) {
    const row = savePrice.closest("tr");
    const num = (name) => { const v = row.querySelector(`[name=${name}]`)?.value.trim(); return v ? Number(v) : null; };
    savePrice.disabled = true;
    LevelUp.setTrainerPricing(savePrice.dataset.savePrice, num("price"), num("fee"))
      .then(() => LevelUp.toast({ title: "Price saved", text: `${LevelUp.trainerById(savePrice.dataset.savePrice).short}: applies to new bookings`, icon: "€", tone: "green" }))
      .catch((err) => { savePrice.disabled = false; alert(err.message); });
    return;
  }
  const noShow = event.target.closest("[data-admin-noshow]");
  if (noShow) {
    const b = data.bookings.find((x) => x.id === noShow.dataset.adminNoshow);
    if (!b || !confirm(`Mark ${b.name} as no-show on ${slotLabel(b)}? The session is charged in full (${money(b.price)}), the trainer keeps ${money(b.trainerFee)} and ${b.name} gets an email.`)) return;
    noShow.disabled = true;
    LevelUp.markNoShow(b.id).catch((err) => { noShow.disabled = false; alert(err.message); });
    return;
  }
  const cancel = event.target.closest("[data-admin-cancel]");
  if (cancel) {
    const b = data.bookings.find((x) => x.id === cancel.dataset.adminCancel);
    if (!b || !confirm(`Cancel ${b.name}'s session with ${LevelUp.trainerById(b.trainerId).short} on ${slotLabel(b)}? They get an email.`)) return;
    cancel.disabled = true;
    LevelUp.cancelBooking(b.id).catch((err) => {
      cancel.disabled = false;
      alert(err.message);
    });
    return;
  }
  const member = event.target.closest("[data-member]");
  if (member) {
    openMember(member.dataset.member);
    if (member.hasAttribute("data-member-xp")) {
      const form = document.getElementById("xpGrant");
      form?.scrollIntoView({ block: "center" });
      form?.elements.reason.focus();
    }
    return;
  }
  const quick = event.target.closest("[data-xp-quick]");
  if (quick) {
    const form = quick.closest("form");
    form.elements.amount.value = quick.dataset.xpQuick;
    form.elements.reason.focus();
    return;
  }
  const dialog = document.getElementById("memberDialog");
  if (dialog && (event.target === dialog || event.target.closest("[data-close]"))) dialog.close();
});

root.addEventListener("input", (event) => {
  if (event.target.id === "memberSearch") {
    state.query = event.target.value;
    renderMembers();
  }
});

root.addEventListener("change", (event) => {
  if (event.target.id === "memberSort") {
    state.sort = event.target.value;
    renderMembers();
  }
  if (event.target.id === "statementMonth") {
    state.fin.statementMonth = event.target.value;
    renderFinances();
  }
});

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (data) renderCharts(); }, 150);
});

document.addEventListener("levelup:change", render);
render();

// ---------- Reviews: approve what players wrote, or add one a client sent you ----------
function reviewsPanelInner() {
  const list = data.reviews || [];
  const pending = list.filter((r) => r.status === "pending").length;
  const stars = (n) => `<span class="stars">${"★".repeat(n)}<i>${"★".repeat(5 - n)}</i></span>`;
  const label = { pending: "Waiting", approved: "On the site", hidden: "Hidden" };
  // a review you added yourself has no account behind it: pick the member whose profile photo shows with it
  const members = [...(data.players || [])].sort((a, b) => a.name.localeCompare(b.name));
  const memberOptions = (picked) => `<option value="">No photo (first letter)</option>${members.map((m) =>
    `<option value="${esc(m.id)}" ${m.id === picked ? "selected" : ""}>${esc(m.name)}${m.avatarUrl ? "" : " (no photo yet)"}</option>`).join("")}`;
  const live = list.filter((r) => r.status === "approved").length;
  return `
    <details class="admin-fold" data-fold="reviews" ${state.folds.reviews ? "open" : ""}>
    <summary class="panel-head"><h2>Reviews</h2>
      <span class="fold-info">${pending ? `<span class="status-chip pending">${pending} to approve</span>` : ""}<span class="muted">${live} on the site · ${list.length} in total</span></span></summary>
    <p class="muted">Players with a completed session can write one in My account. Only approved reviews show on the home page (first name + photo). For a review you added yourself, pick the member under it to show their profile photo.</p>
    ${list.length ? `<ul class="review-admin-list">${list.map((r) => `
      <li class="review-admin ${r.status}">
        <div><span class="review-admin-face">${r.avatarUrl ? `<img src="${esc(r.avatarUrl)}" alt="">` : esc(r.name.trim().charAt(0).toUpperCase())}</span>
          ${stars(Number(r.rating))} <b>${esc(r.name)}</b> <span class="muted small-text">${r.sample ? "example (marked as such on the site: delete it once real reviews are in)" : r.byAdmin ? "added by you" : esc(r.email || "")} · ${fmtDate(r.createdAt)}</span>
          <span class="status-chip ${r.status === "approved" ? "confirmed" : "pending"}">${label[r.status]}</span></div>
        <p>“${esc(r.quote)}”</p>
        ${r.byAdmin ? `<label class="review-photo-pick">Photo of member
          <select data-review-photo="${r.id}">${memberOptions(r.photoUser)}</select></label>` : ""}
        <div class="btn-row">
          ${r.status !== "approved" ? `<button type="button" class="btn btn-small btn-primary" data-review-set="approved" data-id="${r.id}">Approve</button>` : ""}
          ${r.status !== "hidden" ? `<button type="button" class="btn btn-small btn-ghost" data-review-set="hidden" data-id="${r.id}">Hide</button>` : ""}
          <button type="button" class="btn btn-small btn-ghost" data-review-set="delete" data-id="${r.id}">Delete</button>
        </div>
      </li>`).join("")}</ul>` : `<p class="muted">No reviews yet.</p>`}
    <details class="review-add">
      <summary>Add a review a client sent you</summary>
      <form id="addReviewForm" class="auth-form">
        <p class="muted small-text">Only with the client's permission. Shown with their first name.</p>
        <div class="field-row">
          <label>First name<input name="name" maxlength="24" required></label>
          <label>Stars<select name="rating">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${"★".repeat(n)}</option>`).join("")}</select></label>
        </div>
        <label>Review<textarea name="quote" rows="3" minlength="10" maxlength="300" required></textarea></label>
        <label>Photo of member <small class="muted">(optional: their profile photo shows with the review)</small>
          <select name="photoUser">${memberOptions("")}</select></label>
        <p class="form-error" role="alert"></p>
        <button type="submit" class="btn btn-small btn-primary">Add to the site</button>
      </form>
    </details>
    </details>`;
}

async function refreshReviewsPanel() {
  data.reviews = await LevelUp.adminReviews();
  const box = document.getElementById("adminReviews");
  if (box) box.innerHTML = reviewsPanelInner();
}

root.addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-review-set]");
  if (!btn) return;
  if (btn.dataset.reviewSet === "delete" && !confirm("Delete this review for good?")) return;
  btn.disabled = true;
  try {
    await LevelUp.adminSetReview(btn.dataset.id, btn.dataset.reviewSet);
    await refreshReviewsPanel();
  } catch (err) {
    alert(err.message);
    btn.disabled = false;
  }
});

root.addEventListener("submit", async (event) => {
  if (event.target.id !== "addReviewForm") return;
  event.preventDefault();
  const f = event.target;
  try {
    const name = f.elements.name.value.trim(), quote = f.elements.quote.value.trim(), photoUser = f.elements.photoUser.value;
    await LevelUp.adminAddReview(name, quote, f.elements.rating.value);
    await refreshReviewsPanel();
    const added = photoUser && (data.reviews || []).find((r) => r.byAdmin && r.name === name.slice(0, 24) && r.quote === quote && !r.photoUser);
    if (added) { await LevelUp.adminReviewPhoto(added.id, photoUser); await refreshReviewsPanel(); }
  } catch (err) {
    f.querySelector(".form-error").textContent = err.message;
  }
});

root.addEventListener("change", async (event) => {
  const pick = event.target.closest("[data-review-photo]");
  if (!pick) return;
  pick.disabled = true;
  try {
    await LevelUp.adminReviewPhoto(pick.dataset.reviewPhoto, pick.value);
    await refreshReviewsPanel();
  } catch (err) {
    alert(err.message);
    pick.disabled = false;
  }
});

// Reward a member with XP (or take some back) — the player gets a push notification
root.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-xp-grant]");
  if (!form) return;
  event.preventDefault();
  const amount = Math.round(Number(form.elements.amount.value));
  const reason = form.elements.reason.value.trim();
  const error = form.querySelector(".form-error");
  const p = data.players.find((x) => x.id === form.dataset.xpGrant);
  error.textContent = "";
  if (!amount) { error.textContent = "Enter an amount of XP."; return; }
  if (reason.length < 3) { error.textContent = "Write a short reason (the player sees it)."; return; }
  const what = amount > 0 ? `give ${p?.name || "this player"} +${amount} XP` : `take ${-amount} XP back from ${p?.name || "this player"}`;
  if (!confirm(`Are you sure you want to ${what}?\n“${reason}”`)) return;
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  try {
    const r = await LevelUp.adminGrantXp(form.dataset.xpGrant, amount, reason);
    LevelUp.toast({ title: amount > 0 ? `+${amount} XP sent` : `${amount} XP`, text: `${p?.name || ""}: ${reason}`, icon: "🎁", tone: "green" });
    document.getElementById("memberDialog")?.close();
    await render();
    if (p) openMember(form.dataset.email);
  } catch (err) {
    error.textContent = err.message;
    btn.disabled = false;
  }
});

// Phones: every table row becomes a card; each cell gets its column name (admin.css shows it as a label)
function labelTables() {
  root.querySelectorAll("table.data-table").forEach((table) => {
    const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent.trim());
    table.querySelectorAll("tbody tr").forEach((tr) => {
      [...tr.children].forEach((td, i) => { if (!td.hasAttribute("data-label")) td.setAttribute("data-label", heads[i] || ""); });
    });
  });
}
new MutationObserver(labelTables).observe(root, { childList: true, subtree: true });
labelTables();

// ---------- Shop: products, open tabs, bundles and the fridge poster ----------
const SHOP_URL = "https://pieterrvds.github.io/LEVEL-UP-/shop.html";
const FRIDGE_URL = `${SHOP_URL}?fridge`;
const CATEGORY_LABEL = { supps: "Supplements", merch: "Merch", tools: "Tools", fuel: "Fuel", limited: "Limited" };
const shopItemInfo = (id) => LevelUp.ITEMS.find((i) => i.id === id);
const shopName = (id) => LevelUp.ITEMS.find((i) => i.id === id)?.name || data.shop.items.find((i) => i.id === id)?.name || id;
// <input type="datetime-local"> wants local time without a zone
const localInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const salePctOf = (i) => Math.round((1 - Number(i.salePrice) / Number(i.price)) * 100);
function shopStatus(i) {
  if (!i.active) return `<span class="status-chip">Off</span>`;
  if (i.dropEndsAt && new Date(i.dropEndsAt) <= new Date()) return `<span class="status-chip declined">Drop ended</span>`;
  if (i.stock != null && i.stock <= 0) return `<span class="status-chip declined">Sold out</span>`;
  return `<span class="status-chip confirmed">In the shop</span>${i.onSale ? ` <span class="status-chip sale">Sale −${salePctOf(i)}%</span>` : ""}`;
}

function renderShopAdmin() {
  renderOrdersPanel();
  renderTabsPanel();
  renderShopPanel();
  renderDeliveryPanel();
  renderBundlePanel();
  renderFridgePanel();
}

// Web shop orders: what to hand over or send. new -> ready (pickup) or sent (delivery) -> done.
const ORDER_STEP = {
  pickup: { new: ["ready", "Ready to pick up"], ready: ["done", "Picked up"] },
  ship: { new: ["sent", "Sent"], sent: ["done", "Done"] }
};
const ORDER_STATE = { new: ["pending", "To do"], ready: ["confirmed", "Ready to pick up"], sent: ["confirmed", "Sent"], done: ["", "Done"] };
function orderRow(o) {
  const step = ORDER_STEP[o.delivery]?.[o.fulfil];
  const [tone, label] = ORDER_STATE[o.fulfil] || ["", o.fulfil];
  return `
    <li class="application-item order-item">
      <div>
        <p class="coach-who">${esc(o.name || "Guest")} ${o.email ? `<span class="muted small">· ${esc(o.email)}</span>` : ""} ${o.guest ? `<span class="status-chip">No account</span>` : ""}</p>
        <p class="order-lines">${o.items.map((i) => `${i.qty}× ${esc(i.name)}${i.size ? ` (${esc(i.size)})` : ""}`).join(", ")}</p>
        <p class="muted small">${fmtDate(o.date)} · €${Number(o.total).toFixed(2)}${Number(o.shipping) ? ` (€${Number(o.shipping).toFixed(2)} delivery)` : ""} · <span class="order-id">${esc(o.id)}</span></p>
        <p class="order-how">${o.delivery === "ship" ? `🚚 Send to: <strong>${esc(o.address || "no address received: mail the buyer")}</strong>` : "📍 Pickup at the gym"}</p>
        ${o.note ? `<p class="order-note">💬 ${esc(o.note)}</p>` : ""}
      </div>
      <div class="application-actions">
        <span class="status-chip ${tone}">${label}</span>
        ${step ? `<button type="button" class="btn btn-small btn-primary" data-order-set="${esc(o.id)}" data-to="${step[0]}">${step[1]}</button>` : ""}
        ${o.fulfil !== "new" ? `<button type="button" class="btn btn-small btn-ghost" data-order-set="${esc(o.id)}" data-to="new" title="Put it back on the to-do list">↩ Undo</button>` : ""}
      </div>
    </li>`;
}
function renderOrdersPanel() {
  const el = document.getElementById("ordersPanel");
  if (!el) return;
  if (!data.orders) {
    el.innerHTML = `<div class="panel-head"><h2>Orders</h2></div>
      <p class="muted">Run the latest <code>supabase/schema.sql</code> in the Supabase SQL Editor to see the web shop's orders here.</p>`;
    return;
  }
  const todo = data.orders.filter((o) => o.fulfil !== "done");
  const done = data.orders.filter((o) => o.fulfil === "done");
  el.innerHTML = `
    <div class="panel-head">
      <h2>Orders ${todo.length ? `<span class="count-chip">${todo.length}</span>` : ""}</h2>
      <span class="muted">${todo.length ? "Paid in the web shop: hand over or send" : "Orders paid in the web shop show up here"}</span>
    </div>
    ${todo.length ? `<ul class="application-list">${todo.map(orderRow).join("")}</ul>`
      : `<p class="muted">Nothing to do. A new order shows here with what was bought, pickup or delivery, and the address. The buyer hears it when you mark it ready or sent.</p>`}
    ${done.length ? `<details class="order-done"><summary>Handled orders (${done.length})</summary><ul class="application-list">${done.map(orderRow).join("")}</ul></details>` : ""}
    <p class="form-error" role="alert" id="ordersError"></p>`;
}

// Delivery: pickup is always possible; sending is a switch with a fee and a "free from" amount
function renderDeliveryPanel() {
  const el = document.getElementById("deliveryPanel");
  if (!el) return;
  const s = LevelUp.getPricing().shipping;
  if (!s) {
    el.innerHTML = `<div class="panel-head"><h2>Delivery</h2></div>
      <p class="muted">Run the latest <code>supabase/schema.sql</code> in the Supabase SQL Editor to set up delivery.</p>`;
    return;
  }
  el.innerHTML = `
    <div class="panel-head">
      <h2>Delivery</h2>
      <span class="muted">${s.on ? "Pickup at the gym or sent in Belgium" : "Pickup at the gym only"}</span>
    </div>
    <form class="bulk-sale" id="deliveryForm">
      <label class="switch-field"><input type="checkbox" name="on" ${s.on ? "checked" : ""}> <span>Send orders to addresses in Belgium</span></label>
      <label><span>Fee €</span><input type="number" name="fee" min="0" max="50" step="0.05" value="${s.fee}" required></label>
      <label><span>Free from € (empty = never)</span><input type="number" name="freeFrom" min="0" max="1000" step="1" value="${s.freeFrom ?? ""}" placeholder="—"></label>
      <button type="submit" class="btn btn-small btn-primary">Save</button>
    </form>
    <p class="muted small">Pickup at the gym is always free. With sending on, the buyer chooses in the bag and gives the address to PayPal. Drinks and bars from the fridge are never sent.</p>
    <p class="form-error" role="alert" id="deliveryError"></p>`;
}

// Open tabs, per member: what they took and "Paid" once they paid at the desk
function renderTabsPanel() {
  const el = document.getElementById("tabsPanel");
  const byUser = new Map();
  data.shop.tabs.forEach((o) => {
    if (!byUser.has(o.userId)) byUser.set(o.userId, { name: o.name, email: o.email, orders: [] });
    byUser.get(o.userId).orders.push(o);
  });
  const people = [...byUser.entries()];
  const total = data.shop.tabs.reduce((n, o) => n + Number(o.total), 0);
  el.innerHTML = `
    <div class="panel-head">
      <h2>Open tabs ${people.length ? `<span class="count-chip">${people.length}</span>` : ""}</h2>
      <span class="muted">${people.length ? `${money(total)} to collect` : `Drinks and bars members put on their tab · max ${money(LevelUp.getPricing().tabLimit)} each`}</span>
    </div>
    ${people.length ? `<ul class="application-list">${people.map(([userId, p]) => {
      const sum = p.orders.reduce((n, o) => n + Number(o.total), 0);
      return `
      <li class="application-item">
        <div>
          <p class="coach-who">${esc(p.name)} <span class="muted small">· ${esc(p.email)}</span></p>
          <ul class="tab-lines">${p.orders.map((o) => `
            <li><span>${o.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(", ")}</span>
              <span class="muted small">${fmtDate(o.date)} · ${money(o.total)}</span>
              <button type="button" class="btn btn-small btn-ghost" data-tab-void="${esc(o.id)}" aria-label="Cancel this line">✕</button></li>`).join("")}</ul>
        </div>
        <div class="application-actions">
          <strong class="tab-sum">${money(sum)}</strong>
          <button type="button" class="btn btn-small btn-primary" data-tab-paid="${esc(userId)}">Paid ${money(sum)}</button>
        </div>
      </li>`;
    }).join("")}</ul>` : `<p class="muted">No open tabs. Members put drinks and bars from the fridge on their tab via the QR code; they pay here at the desk and get the XP once you mark it paid.</p>`}`;
}

// Products: on/off, price, discount, stock and the end of a drop
function renderShopPanel() {
  const el = document.getElementById("shopPanel");
  const anySale = data.shop.items.some((i) => i.salePrice != null);
  const off = data.shop.items.filter((i) => !i.active).length;
  const row = (i) => { const info = shopItemInfo(i.id); return `
      <li>
        <form class="shop-row" data-shop-item="${esc(i.id)}">
          <div class="shop-row-main">
            <div class="shop-row-name">
              <span class="shop-row-title">${info?.img ? `<img src="${info.img}" alt="" loading="lazy" width="44" height="44">` : `<span class="shop-row-art" aria-hidden="true">${info?.art || "📦"}</span>`}
                <span><strong>${esc(shopName(i.id))}</strong>
                <span class="muted small">${i.sold} sold${info?.example ? " · example article" : ""}</span></span></span>
              <span>${shopStatus(i)}</span>
            </div>
            <label class="switch-field"><input type="checkbox" name="active" ${i.active ? "checked" : ""}> <span>In the shop</span></label>
            <label><span>Price €</span><input type="number" name="price" min="0" max="1000" step="0.05" value="${Number(i.price)}" required></label>
            <label><span>Stock</span><input type="number" name="stock" min="0" max="10000" step="1" value="${i.stock ?? ""}" placeholder="∞"></label>
            <label><span>Drop ends</span><input type="datetime-local" name="dropEndsAt" value="${localInput(i.dropEndsAt)}"></label>
            <button type="submit" class="btn btn-small btn-primary">Save</button>
          </div>
          <div class="shop-row-sale">
            <label><span>Discount</span><select data-sale-pct>
              <option value="">${i.salePrice != null ? `Now −${salePctOf(i)}%` : "No discount"}</option>
              ${[10, 15, 20, 25, 30, 40, 50].map((pct) => `<option value="${pct}">−${pct}%</option>`).join("")}
              ${i.salePrice != null ? `<option value="0">Remove discount</option>` : ""}
            </select></label>
            <label><span>Sale price €</span><input type="number" name="salePrice" min="0" max="1000" step="0.05" value="${i.salePrice ?? ""}" placeholder="—"></label>
            <label><span>Sale ends (optional)</span><input type="datetime-local" name="saleEndsAt" value="${localInput(i.saleEndsAt)}"></label>
            <label class="switch-field"><input type="checkbox" name="notify" ${i.category === "fuel" ? "" : "checked"}> <span>📣 Tell members when it's new or on sale</span></label>
          </div>
        </form>
      </li>`; };
  const groups = Object.keys(CATEGORY_LABEL).map((c) => [c, data.shop.items.filter((i) => i.category === c)]).filter(([, list]) => list.length);
  const rest = data.shop.items.filter((i) => !CATEGORY_LABEL[i.category]);
  if (rest.length) groups.push(["other", rest]);
  el.innerHTML = `
    <div class="panel-head">
      <h2>Products</h2>
      <span class="panel-links">
        <button type="button" class="btn btn-small btn-ghost" data-qr-labels="shop" title="A QR code per product that is in the shop, to stick next to it at the gym">QR labels</button>
        <a class="btn btn-small btn-ghost" href="shop.html?preview" target="_blank" rel="noopener">Preview all ${data.shop.items.length} ↗</a>
        <a class="btn btn-small btn-ghost" href="shop.html" target="_blank" rel="noopener">Open the shop ↗</a>
      </span>
    </div>
    <p class="muted small">Switched-off products don't show in the shop${off ? ` (${off} are off now)` : ""}. "Preview" shows you all of them, also the ones that are off.
    Leave stock empty for unlimited; a limited drop shows "Only N left" and counts down.
    A discount shows the normal price crossed out with a −% label; XP counts on what the member pays. Prices count for new orders.</p>
    <p class="muted small"><strong>Example articles</strong> have a drawn picture and an example text. Before you switch one on: check that you really sell it,
    set the price and the stock, and for supplements make sure the ingredients and allergens match the label of the product you sell.</p>
    ${groups.map(([c, list]) => `
      <details class="shop-group" ${list.some((i) => i.active) || c === "fuel" ? "open" : ""}>
        <summary>${CATEGORY_LABEL[c] || "Other"} <span class="muted small">${list.filter((i) => i.active).length} of ${list.length} in the shop</span></summary>
        <ul class="shop-admin-list">${list.map(row).join("")}</ul>
      </details>`).join("")}
    <p class="form-error" role="alert" id="shopError"></p>

    <h3 class="panel-sub">Sale on a whole category</h3>
    <form class="bulk-sale" id="bulkSale">
      <label><span>What</span><select name="category">
        <option value="all">Everything in the shop</option><option value="supps">Supplements</option><option value="merch">Merch</option><option value="tools">Tools</option>
        <option value="fuel">Fuel</option><option value="limited">Limited</option></select></label>
      <label><span>Discount</span><select name="pct">${[10, 15, 20, 25, 30, 40, 50].map((pct) => `<option value="${pct}" ${pct === 20 ? "selected" : ""}>−${pct}%</option>`).join("")}</select></label>
      <label><span>Until (optional)</span><input type="datetime-local" name="ends"></label>
      <label class="switch-field"><input type="checkbox" name="notify" checked> <span>📣 Tell members (one message)</span></label>
      <button type="submit" class="btn btn-small btn-primary">Start sale</button>
      ${anySale ? `<button type="button" class="btn btn-small btn-ghost" data-end-sales>End all discounts</button>` : ""}
    </form>
    <p class="muted small">Members get a message at most once per product every 3 days, at most 2 news notifications a day, and never at night (it waits until 8:00).</p>
    <p class="form-error" role="alert" id="bulkSaleError"></p>`;
}

// Session packs with a free item, and gifts to hand out at the desk
function renderBundlePanel() {
  const el = document.getElementById("bundlePanel");
  const packs = data.shop.packs || [];
  const options = (gift) => `<option value="">No gift</option>${data.shop.items.map((i) =>
    `<option value="${esc(i.id)}" ${gift === i.id ? "selected" : ""}>${esc(shopName(i.id))} (€${Number(i.price).toFixed(2)})</option>`).join("")}`;
  el.innerHTML = `
    <div class="panel-head">
      <h2>Bundles ${data.shop.gifts.length ? `<span class="count-chip">${data.shop.gifts.length}</span>` : ""}</h2>
      <span class="muted">A free item with a session pack</span>
    </div>
    <ul class="detail-list">${packs.map((o) => `
      <li><span>${o.size}-session pack · ${money(o.price)}</span>
        <label class="bundle-select"><span class="sr-only">Gift with the ${o.size}-session pack</span>
          <select data-pack-gift="${o.size}">${options(o.gift)}</select></label></li>`).join("")}</ul>
    <p class="muted small">Shows in the shop and in the pack options. The gift is for packs requested from now on; you hand it out once the pack is paid.</p>
    ${data.shop.gifts.length ? `<h3 class="panel-sub">Gifts to hand out</h3><ul class="application-list">${data.shop.gifts.map((pk) => `
      <li class="application-item">
        <div>
          <p class="coach-who">${esc(pk.name)} <span class="muted small">· ${esc(pk.email)}</span></p>
          <p><strong>🎁 ${esc(shopName(pk.gift))}</strong> with their ${pk.size}-session pack (paid ${fmtDate(pk.paidAt)})</p>
        </div>
        <div class="application-actions"><button type="button" class="btn btn-small btn-primary" data-gift-given="${pk.id}">Handed out</button></div>
      </li>`).join("")}</ul>` : ""}`;
}

// The QR code for the fridge: members scan it, tap what they take and put it on their tab
let qrLib = null;
function loadQrLib() {
  if (window.qrcode) return Promise.resolve(window.qrcode);
  qrLib ||= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js";
    script.onload = () => resolve(window.qrcode);
    script.onerror = () => { qrLib = null; reject(new Error("The QR code couldn't load. Check your connection.")); };
    document.head.appendChild(script);
  });
  return qrLib;
}
function qrSvg(url, cell = 6) {
  const qr = window.qrcode(0, "M");
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
}
function renderFridgePanel() {
  const el = document.getElementById("fridgePanel");
  const fuel = data.shop.items.filter((i) => i.category === "fuel");
  const on = fuel.filter((i) => i.active);
  el.innerHTML = `
    <div class="panel-head">
      <h2>The fridge</h2>
      <span class="muted">${on.length ? `${on.length} of ${fuel.length} drinks and bars on sale` : "Switch on the drinks and bars above first"}</span>
    </div>
    <div class="fridge-admin">
      <div class="fridge-qr" id="fridgeQr" aria-label="QR code to the fridge page"></div>
      <div>
        <p>Two kinds of QR codes, both made here:</p>
        <ul class="qr-kinds">
          <li><strong>The fridge poster</strong> (this code): members scan it, tap what they take and put it on their tab (max ${money(LevelUp.getPricing().tabLimit)}) or pay right away.</li>
          <li><strong>A label per product</strong>: stick it on the shelf or next to the price. One scan and that drink or snack is already counted; the member only confirms.</li>
        </ul>
        <p>They pay the tab here at the desk: tap <strong>Paid</strong> under Open tabs and the XP lands on their profile.</p>
        <p class="muted small"><a class="text-link" href="shop.html?fridge" target="_blank" rel="noopener">${esc(FRIDGE_URL)}</a></p>
        <div class="btn-row">
          <button type="button" class="btn btn-small btn-primary" data-fridge-poster>Print fridge poster</button>
          <button type="button" class="btn btn-small btn-ghost" data-qr-labels="fuel" ${on.length ? "" : "disabled"}>Print QR labels (${on.length})</button>
        </div>
      </div>
    </div>`;
  loadQrLib().then(() => {
    const box = document.getElementById("fridgeQr");
    if (box) box.innerHTML = qrSvg(FRIDGE_URL);
  }).catch((err) => {
    const box = document.getElementById("fridgeQr");
    if (box) box.textContent = err.message;
  });
}

// A printable A4 poster: logo, QR code and the prices
// The admin page is English, but what hangs at the gym is Dutch: fetch the dictionary when something is printed
let nlDict = null;
function loadNl() {
  if (window.LEVELUP_NL) return Promise.resolve();
  nlDict ||= new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "i18n-nl.js";
    script.onload = script.onerror = () => resolve(); // without it the names stay English
    document.head.appendChild(script);
  });
  return nlDict;
}
// A product's name in Dutch (the labels and the poster hang at the gym)
const nlName = (id) => { const name = shopName(id); return window.LEVELUP_NL?.translate(name) ?? name; };

// QR labels to cut out: one per product. A drink or snack: one scan and it is counted in the fridge bag.
// Anything else: the scan opens that product's page in the shop.
function printQrLabels(kind) {
  const items = data.shop.items.filter((i) => i.active && (kind === "fuel" ? i.category === "fuel" : i.category !== "fuel"));
  if (!items.length) { alert("Switch on the products first."); return; }
  const w = window.open("", "_blank");
  if (!w) { alert("Allow pop-ups for this page to print the labels."); return; }
  w.document.write("<p style='font-family:sans-serif'>Making the labels…</p>");
  Promise.all([loadQrLib(), loadNl()]).then(() => {
    const url = (i) => (i.category === "fuel" ? `${FRIDGE_URL}&take=${encodeURIComponent(i.id)}` : `${SHOP_URL}?p=${encodeURIComponent(i.id)}`);
    const price = (i) => `€${Number(i.salePrice != null && i.onSale ? i.salePrice : i.price).toFixed(2).replace(".", ",")}`;
    w.document.open();
    w.document.write(`<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>LEVEL-UP QR-etiketten</title>
      <style>
        @page { size: A4; margin: 10mm; }
        body { margin: 0; font-family: Arial, sans-serif; color: #000; }
        .sheet { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; }
        .label { box-sizing: border-box; height: 68mm; padding: 4mm 4mm 3mm; border: 0.3mm dashed #999; text-align: center; break-inside: avoid; display: grid; grid-template-rows: auto auto 1fr auto; justify-items: center; }
        .name { font: italic 900 13pt "Arial Black", Arial, sans-serif; line-height: 1.1; }
        .price { font: 900 15pt "Arial Black", Arial, sans-serif; margin-top: 1mm; }
        .qr { width: 34mm; align-self: center; } .qr svg { width: 100%; height: auto; display: block; }
        .how { font-size: 8pt; color: #333; }
        .brand { font: italic 900 7pt "Arial Black", Arial, sans-serif; letter-spacing: 1px; }
      </style></head><body>
      <div class="sheet">${items.map((i) => `
        <div class="label">
          <div class="name">${esc(nlName(i.id))}</div>
          <div class="price">${price(i)}</div>
          <div class="qr">${qrSvg(url(i), 6)}</div>
          <div class="how">${i.category === "fuel" ? "Scan · tik · op je rekening" : "Scan en bestel in de shop"}<br><span class="brand">LEVEL-UP · €1 = 10 XP</span></div>
        </div>`).join("")}</div>
      <script>setTimeout(function () { window.print(); }, 400);<\/script>
      </body></html>`);
    w.document.close();
  }).catch((err) => { w.close(); alert(err.message); });
}

function printFridgePoster() {
  const w = window.open("", "_blank");
  if (!w) { alert("Allow pop-ups for this page to print the poster."); return; }
  w.document.write("<p style='font-family:sans-serif'>Making the poster…</p>");
  Promise.all([loadQrLib(), loadNl()]).then(() => {
    const fuel = data.shop.items.filter((i) => i.category === "fuel" && i.active);
    const base = new URL(".", location.href).href;
    // The poster hangs at the gym: Dutch, with a short English line for everyone else
    w.document.open();
    w.document.write(`<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>LEVEL-UP frigo</title>
      <style>
        @page { size: A4; margin: 14mm; }
        body { font-family: "Arial Black", Arial, sans-serif; text-align: center; color: #000; margin: 0; }
        img.logo { width: 34mm; margin-top: 4mm; }
        h1 { font-size: 34pt; margin: 4mm 0 0; font-style: italic; letter-spacing: 1px; }
        .sub { font-family: Arial, sans-serif; font-size: 15pt; margin: 2mm 0 6mm; }
        .qr { width: 105mm; margin: 0 auto; }
        .qr svg { width: 100%; height: auto; display: block; }
        ol { font-family: Arial, sans-serif; font-size: 13pt; text-align: left; width: 120mm; margin: 6mm auto; }
        table { margin: 4mm auto 0; border-collapse: collapse; font-family: Arial, sans-serif; font-size: 13pt; }
        td { padding: 1.5mm 6mm; border-bottom: 1px solid #ccc; } td:last-child { text-align: right; font-weight: bold; }
        .xp { margin-top: 6mm; font-size: 14pt; }
        .url { font-family: Arial, sans-serif; font-size: 9pt; color: #555; margin-top: 4mm; }
        .en { font-family: Arial, sans-serif; font-size: 10pt; color: #444; margin: 2mm 0 0; }
      </style></head><body>
      <img class="logo" src="${base}img/app/icon-512.png" alt="">
      <h1>PAK HET. TIK HET AAN.</h1>
      <p class="sub">Scan, tik aan wat je neemt, betaal meteen of zet het op je rekening.</p>
      <div class="qr">${qrSvg(FRIDGE_URL, 10)}</div>
      <ol><li>Scan de code en log in</li><li>Tik aan wat je neemt</li><li>Zet het op je rekening en betaal aan de balie, of betaal meteen</li></ol>
      ${fuel.length ? `<table>${fuel.map((i) => `<tr><td>${esc(nlName(i.id))}</td><td>€${Number(i.price).toFixed(2).replace(".", ",")}</td></tr>`).join("")}</table>` : ""}
      <p class="xp">€1 = 10 XP ⚡</p>
      <p class="en">EN · Scan, tap what you took, pay now or put it on your tab and pay at the desk.</p>
      <p class="url">${esc(FRIDGE_URL)}</p>
      <script>
        var go = function () { setTimeout(function () { window.print(); }, 300); };
        var logo = document.querySelector("img.logo");
        if (logo.complete) go(); else { logo.addEventListener("load", go); logo.addEventListener("error", go); }
      <\/script>
      </body></html>`);
    w.document.close();
  }).catch((err) => { w.close(); alert(err.message); });
}

root.addEventListener("submit", async (event) => {
  const delivery = event.target.closest("#deliveryForm");
  if (delivery) {
    event.preventDefault();
    const error = document.getElementById("deliveryError");
    const btn = delivery.querySelector("button[type=submit]");
    error.textContent = "";
    btn.disabled = true;
    try {
      await LevelUp.adminShopDelivery(delivery.on.checked, delivery.fee.value, delivery.freeFrom.value);
      await LevelUp.loadPricing();
      LevelUp.toast({ title: "Delivery saved", text: delivery.on.checked ? `Sending on · €${Number(delivery.fee.value).toFixed(2)}` : "Pickup at the gym only", icon: "🚚", tone: "green" });
      renderDeliveryPanel();
    } catch (err) { btn.disabled = false; error.textContent = err.message; }
    return;
  }
  const form = event.target.closest("[data-shop-item]");
  if (!form) return;
  event.preventDefault();
  await saveShopItem(form);
});
// A discount on a whole category (or everything) in one go
async function bulkSale(category, pct, ends, notify, btn) {
  const error = document.getElementById("bulkSaleError");
  error.textContent = "";
  btn.disabled = true;
  try {
    const r = await LevelUp.adminShopSale(category, pct, ends, notify);
    await Promise.all([LevelUp.loadShopCatalog(), LevelUp.loadPricing()]);
    LevelUp.toast({ title: pct ? `−${pct}% on ${r.items} product${r.items === 1 ? "" : "s"}` : "Discounts ended",
      text: pct && notify ? `Members told · ${r.reached} notification${r.reached === 1 ? "" : "s"}` : pct ? "Not announced" : `${r.items} product${r.items === 1 ? "" : "s"} back to the normal price`, icon: "🔥", tone: "green" });
    render();
  } catch (err) {
    btn.disabled = false;
    error.textContent = err.message;
  }
}
root.addEventListener("submit", (event) => {
  if (event.target.id !== "bulkSale") return;
  event.preventDefault();
  const f = event.target.elements;
  const label = f.category.options[f.category.selectedIndex].text.toLowerCase();
  if (!confirm(`Start −${f.pct.value}% on ${label}${f.ends.value ? ` until ${new Date(f.ends.value).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}?${f.notify.checked ? " Members get one message." : ""}`)) return;
  bulkSale(f.category.value, Number(f.pct.value), f.ends.value ? new Date(f.ends.value).toISOString() : null, f.notify.checked, event.target.querySelector("[type=submit]"));
});

// ---------- Messages to everyone (the bell + a notification) ----------
function renderNewsPanel() {
  const el = document.getElementById("newsPanel");
  if (!el) return;
  const list = LevelUp.getNews();
  el.innerHTML = `
    <details class="admin-fold" data-fold="news" ${state.folds.news ? "open" : ""}>
    <summary class="panel-head">
      <h2>Message to everyone</h2>
      <span class="fold-info"><span class="muted">${list.length ? `${list.length} behind the 🔔 now` : "Nothing behind the 🔔 now"}</span></span>
    </summary>
    <p class="muted">Shows behind the 🔔 on every page and goes out as a notification.</p>
    <form class="announce-form" id="announceForm">
      <label><span>Title</span><input name="title" maxlength="60" required placeholder="e.g. Closed on Monday 11 November"></label>
      <label><span>Message (optional)</span><input name="body" maxlength="200" placeholder="Public holiday. See you on Tuesday!"></label>
      <label><span>Opens</span><select name="url">
        <option value="index.html">Home</option><option value="index.html#schedule">Schedule</option><option value="shop.html">Shop</option>
        <option value="index.html#highScores">High scores</option><option value="profile.html">Their profile</option></select></label>
      <button type="submit" class="btn btn-small btn-primary">📣 Send to everyone</button>
    </form>
    <p class="muted small">At most 3 a day. New group classes, new products and discounts are announced by themselves, so keep this for real news.</p>
    <p class="form-error" role="alert" id="announceError"></p>
    ${list.length ? `<h3 class="panel-sub">Behind the bell now</h3><ul class="detail-list news-admin">${list.map((n) => `
      <li><span><b>${esc(n.title)}</b>${n.body ? ` <span class="muted">· ${esc(n.body)}</span>` : ""}</span>
        <span class="muted small">${fmtDate(n.date)} <button type="button" class="btn btn-small btn-ghost" data-news-delete="${n.id}" aria-label="Remove this news item">✕</button></span></li>`).join("")}</ul>` : ""}
    </details>`;
}
// Long panels on the overview stay closed until you click their title; a redraw keeps them as you left them
root.addEventListener("toggle", (event) => {
  const fold = event.target.closest?.("details[data-fold]");
  if (fold && fold === event.target) state.folds[fold.dataset.fold] = fold.open;
}, true);
root.addEventListener("submit", async (event) => {
  if (event.target.id !== "announceForm") return;
  event.preventDefault();
  const f = event.target.elements;
  const error = document.getElementById("announceError");
  error.textContent = "";
  if (!confirm(`Send "${f.title.value.trim()}" to every member now?`)) return;
  const btn = event.target.querySelector("[type=submit]");
  btn.disabled = true;
  try {
    const r = await LevelUp.adminAnnounce(f.title.value.trim(), f.body.value.trim(), f.url.value);
    await LevelUp.loadPricing();
    LevelUp.toast({ title: "Message sent", text: `${r.reached} notification${r.reached === 1 ? "" : "s"} · everyone sees it behind the bell`, icon: "📣", tone: "green" });
    render();
  } catch (err) {
    btn.disabled = false;
    error.textContent = err.message;
  }
});
root.addEventListener("change", (event) => {
  if (event.target.name === "active" && event.target.closest("[data-shop-item]")) saveShopItem(event.target.closest("[data-shop-item]"));
  // The discount list fills in the sale price (still to be saved)
  const pctSelect = event.target.closest("[data-sale-pct]");
  if (pctSelect && pctSelect.value !== "") {
    const f = pctSelect.closest("form").elements;
    const pct = Number(pctSelect.value);
    f.salePrice.value = pct ? (Math.round(Number(f.price.value) * (100 - pct)) / 100).toFixed(2) : "";
    if (!pct) f.saleEndsAt.value = "";
  }
  const giftSelect = event.target.closest("[data-pack-gift]");
  if (giftSelect) {
    giftSelect.disabled = true;
    LevelUp.packGift(Number(giftSelect.dataset.packGift), giftSelect.value)
      .then(() => LevelUp.loadPricing())
      .then(() => { LevelUp.toast({ title: "Bundle saved", text: giftSelect.value ? `+ free ${shopName(giftSelect.value)}` : "No gift", icon: "🎁", tone: "green" }); render(); })
      .catch((err) => { giftSelect.disabled = false; alert(err.message); });
  }
});
async function saveShopItem(form) {
  const f = form.elements;
  const error = document.getElementById("shopError");
  error.textContent = "";
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  try {
    const r = await LevelUp.adminShopUpdate(form.dataset.shopItem, {
      active: f.active.checked,
      price: f.price.value,
      stock: f.stock.value.trim(),
      dropEndsAt: f.dropEndsAt.value ? new Date(f.dropEndsAt.value).toISOString() : "",
      salePrice: f.salePrice.value.trim(),
      saleEndsAt: f.saleEndsAt.value ? new Date(f.saleEndsAt.value).toISOString() : "",
      notify: f.notify.checked
    });
    await Promise.all([LevelUp.loadShopCatalog(), LevelUp.loadPricing()]);
    const told = r?.announced === "new" ? "Members told: new in the shop" : r?.announced === "sale" ? "Members told about the discount" : "";
    LevelUp.toast({ title: "Saved", text: told ? `${told} · ${r.reached} notification${r.reached === 1 ? "" : "s"}` : `${shopName(form.dataset.shopItem)}${f.active.checked ? " · in the shop" : " · off"}`, icon: told ? "📣" : "✓", tone: "green" });
    render();
  } catch (err) {
    btn.disabled = false;
    error.textContent = `${shopName(form.dataset.shopItem)}: ${err.message}`;
  }
}
root.addEventListener("click", async (event) => {
  if (event.target.closest("[data-fridge-poster]")) { printFridgePoster(); return; }
  const labels = event.target.closest("[data-qr-labels]");
  if (labels) { printQrLabels(labels.dataset.qrLabels); return; }
  const endSales = event.target.closest("[data-end-sales]");
  if (endSales) {
    if (!confirm("End every discount in the shop? All products go back to their normal price.")) return;
    bulkSale("all", 0, null, false, endSales);
    return;
  }
  const newsDel = event.target.closest("[data-news-delete]");
  if (newsDel) {
    if (!confirm("Remove this news item for everyone? Notifications that were already sent stay sent.")) return;
    newsDel.disabled = true;
    try { await LevelUp.adminDeleteNews(Number(newsDel.dataset.newsDelete)); await LevelUp.loadPricing(); render(); }
    catch (err) { newsDel.disabled = false; alert(err.message); }
    return;
  }
  const orderSet = event.target.closest("[data-order-set]");
  if (orderSet) {
    const o = (data.orders || []).find((x) => x.id === orderSet.dataset.orderSet);
    if (!o) return;
    orderSet.disabled = true;
    try {
      await LevelUp.adminOrderSet(o.id, orderSet.dataset.to);
      const told = !o.guest && ["ready", "sent"].includes(orderSet.dataset.to);
      LevelUp.toast({ title: "Order updated", text: `${o.name || "Guest"}${told ? " · they got a notification" : ""}`, icon: "📦", tone: "green" });
      render();
    } catch (err) { orderSet.disabled = false; document.getElementById("ordersError").textContent = err.message; }
    return;
  }
  const paid = event.target.closest("[data-tab-paid]");
  const voidBtn = event.target.closest("[data-tab-void]");
  const gift = event.target.closest("[data-gift-given]");
  if (paid) {
    const orders = data.shop.tabs.filter((o) => o.userId === paid.dataset.tabPaid);
    const sum = orders.reduce((n, o) => n + Number(o.total), 0);
    if (!orders.length || !confirm(`Did ${orders[0].name} pay ${money(sum)} for their tab? They get +${orders.reduce((n, o) => n + o.xp, 0)} XP.`)) return;
    paid.disabled = true;
    try {
      for (const o of orders) await LevelUp.tabPaid(o.id);
      LevelUp.toast({ title: "Tab paid", text: `${orders[0].name} · ${money(sum)}`, icon: "🧾", tone: "green" });
      render();
    } catch (err) { paid.disabled = false; alert(err.message); render(); }
    return;
  }
  if (voidBtn) {
    const o = data.shop.tabs.find((x) => x.id === voidBtn.dataset.tabVoid);
    if (!o || !confirm(`Remove ${o.items.map((i) => `${i.qty}× ${i.name}`).join(", ")} (${money(o.total)}) from ${o.name}'s tab? They don't pay for it.`)) return;
    voidBtn.disabled = true;
    try { await LevelUp.tabCancel(o.id); render(); } catch (err) { voidBtn.disabled = false; alert(err.message); }
    return;
  }
  if (gift) {
    const pk = data.shop.gifts.find((x) => x.id === gift.dataset.giftGiven);
    if (!pk || !confirm(`Did you give ${pk.name} their ${shopName(pk.gift)}? It goes into their inventory.`)) return;
    gift.disabled = true;
    try { await LevelUp.markPackGiftGiven(pk.id); render(); } catch (err) { gift.disabled = false; alert(err.message); }
  }
});
