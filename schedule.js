// Weekly booking board, fed by the LEVEL-UP Google Calendar and the bookings
// in Supabase. Players book 1-hour sessions within the trainers' open hours.

const { TRAINERS, esc, dateKey, startOfWeek } = LevelUp;

const weekBoard = document.getElementById("weekBoard");
const weekLabel = document.getElementById("weekLabel");
const weekPrev = document.getElementById("weekPrev");
const weekNext = document.getElementById("weekNext");
const trainerFilter = document.getElementById("trainerFilter");
const bookingDialog = document.getElementById("bookingDialog");
const bookingContent = document.getElementById("bookingContent");
const questList = document.getElementById("questList");

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pad = (n) => String(n).padStart(2, "0");
const timeText = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
let weekOffset = 0;
let weekPicked = false; // false: open on the first week that still has a bookable hour
// ?trainer=pieter (e.g. from a business card QR code) opens the schedule on that trainer
let activeTrainer = new URLSearchParams(location.search).get("trainer") || "all";
let pendingSlot = null;

function weekDays(offset) {
  const monday = startOfWeek(offset);
  return DAY_NAMES.map((name, i) => {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    return { name, date, key: dateKey(date) };
  });
}

// Rows to show this week: every open hour and group session, or 09–18 when empty
function boardHours(days, trainers) {
  const hours = new Set();
  days.forEach((day) => {
    trainers.forEach((t) => LevelUp.trainerHours(t.id, day.key).forEach((h) => hours.add(h)));
    LevelUp.groupSessions(day.key).forEach((g) => hours.add(g.start.getHours()));
    shownClasses(day.key).forEach((c) => hours.add(c.hour));
    LevelUp.roomBlocksOn(day.key).forEach((r) => { for (let h = r.start; h < r.end; h++) hours.add(h); });
  });
  if (!hours.size) return Array.from({ length: 9 }, (_, i) => 9 + i);
  const list = [...hours];
  const min = Math.min(...list);
  const max = Math.max(...list);
  return Array.from({ length: max - min + 1 }, (_, i) => min + i);
}

// ---------- Group classes on the board ----------
// The trainer filter applies to classes too; a trainer's own 1:1 hour during their class is hidden
const shownClasses = (key) => LevelUp.classesOn(key).filter((c) => activeTrainer === "all" || LevelUp.classCoaches(c).includes(activeTrainer));
const classHour = (trainerId, key, hour) => LevelUp.findBooking(trainerId, key, hour)?.status === "class";
const classOpenPlaces = (c) => Math.max(0, c.capacity - c.taken);
function classState(c) {
  if (c.status === "cancelled") return "cancelled";
  if (LevelUp.classStarted(c)) return c.mine && ["attended", "booked"].includes(c.mine.status) ? "class-done" : "past";
  if (c.mine?.status === "waitlist") return "class-wait";
  if (LevelUp.classIn(c)) return "class-mine";
  return LevelUp.classFull(c) ? "class-full" : "class-open";
}
function classBadge(c) {
  const st = classState(c);
  if (st === "cancelled") return "Cancelled";
  if (st === "class-mine") return c.mine.status === "awaiting_payment" ? "Not paid yet" : "You're in ✓";
  if (st === "class-wait") return `Waitlist #${c.mine.waitPos}`;
  if (st === "class-done") return "Done";
  if (st === "past") return "Closed";
  return st === "class-full" ? `Full · waitlist` : `${c.taken}/${c.capacity}`;
}
function classButton(c, cls = "slot") {
  const t = LevelUp.trainerById(c.trainerId);
  const st = classState(c);
  return `
    <button type="button" class="${cls} class-slot ${st}" style="--c:${t?.color || "#7cff6b"};--fill:${Math.min(100, (c.taken / c.capacity) * 100).toFixed(0)}%"
      data-class="${c.id}" aria-label="${esc(c.title)} with ${esc(LevelUp.coachNames(LevelUp.classCoaches(c)))}, ${c.time}, ${c.taken} of ${c.capacity} places, ${classBadge(c)}">
      <span class="slot-time">${c.time}</span>
      <span class="slot-name">👥 ${esc(c.title)}</span>
      <span class="slot-state">${classBadge(c)}</span>
      <i class="class-fill" aria-hidden="true"></i>
    </button>`;
}

// ---------- The gym room rented out, on the board ----------
// Not something to book: it is an hour that is taken, drawn like "Booked". Everyone sees a whole-room rental
// (without a name, as "Booked"); the admin and the coaches read who rents and what (the whole room or one place),
// and also see the rentals that take only one place.
const rentalSpan = (r) => `${pad(r.start)}:00–${pad(r.end)}:00`;
const rentalWhat = (r) => !r.name ? "Booked" : r.kind === "full" ? "Whole room" : "1 place";
const rentalName = (r) => r.name ? `<span data-no-i18n>${esc(r.name)}</span>` : `<span>Room rented out</span>`;
function rentalBlock(r, hour, past) {
  return `
    <div class="slot taken rental ${r.kind} ${past ? "past" : ""}" title="${r.name ? esc(r.name) : "Room rented out"} · ${rentalSpan(r)}">
      <span class="slot-time">${pad(hour)}:00</span>
      <span class="slot-name"><span aria-hidden="true">🔑</span> ${rentalName(r)}</span>
      <span class="slot-state">${rentalWhat(r)} · ${rentalSpan(r)}</span>
    </div>`;
}

// ---------- Trainer filter ----------
// Who takes bookings now comes first, in the filter and on the board; who is away goes to the back
const byActive = (list) => [...list].sort((a, b) => Number(LevelUp.trainerAvailable(b.id)) - Number(LevelUp.trainerAvailable(a.id)));
function renderFilter() {
  const tabs = [{ id: "all", short: "All trainers" }, ...byActive(TRAINERS)];
  // The coach's photo with a ring in their colour (the colour of their hours on the board) and their name;
  // on phones the photo is bigger and the name sits under it
  trainerFilter.innerHTML = tabs.map((t) => `
    <button type="button" role="tab" data-trainer="${t.id}" aria-selected="${t.id === activeTrainer}" class="${t.id !== "all" && !LevelUp.trainerAvailable(t.id) ? "coach-away" : ""}"
      ${t.color ? `style="--c:${t.color}"` : ""}>
      <span class="filter-face" aria-hidden="true">${t.img ? `<img src="${t.img}" alt="">` : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9" r="2.6"/><path d="M3 20c.6-3.6 3-5.4 6-5.4s5.4 1.8 6 5.4M15 14.6c2.6 0 4.6 1.4 5.2 4.4"/></svg>`}</span>
      <span class="filter-name">${esc(t.id === "all" ? "All" : t.short)}</span><span class="filter-name-long">${esc(t.short)}</span>${t.id === "all" ? "" : LevelUp.coachLight(t.id)}
    </button>`).join("");
}

trainerFilter.addEventListener("click", (event) => {
  const tab = event.target.closest("[data-trainer]");
  if (!tab) return;
  activeTrainer = tab.dataset.trainer;
  if (LevelUp.isReady() && !weekHasOpen(weekOffset)) weekOffset = firstOpenWeek();
  renderFilter();
  renderBoard();
});

// ---------- Board ----------
function slotState(trainer, key, hour, now) {
  const booking = LevelUp.findBooking(trainer.id, key, hour);
  const blocker = LevelUp.slotBlocker(key, hour, now);
  if (booking?.mine) {
    if (booking.status === "completed" || blocker === "past") return { state: "done", booking };
    return { state: ["pending", "awaiting_payment"].includes(booking.status) ? "requested" : "mine", booking };
  }
  if (booking) return { state: "taken", booking };
  return { state: blocker ? "past" : "free", booking: null };
}

// The first week (from this week on) with an hour that can still be booked, for the chosen trainer(s)
function weekHasOpen(offset) {
  const now = new Date();
  const trainers = TRAINERS.filter((t) => activeTrainer === "all" || t.id === activeTrainer);
  return weekDays(offset).some((day) => trainers.some((t) =>
    LevelUp.trainerHours(t.id, day.key).some((hour) => slotState(t, day.key, hour, now).state === "free"))
    || shownClasses(day.key).some((c) => ["class-open", "class-full"].includes(classState(c))));
}
function firstOpenWeek() {
  for (let offset = 0; offset < LevelUp.BOOKING_WEEKS_AHEAD; offset++) if (weekHasOpen(offset)) return offset;
  return 0;
}

function renderBoard() {
  if (!LevelUp.isReady()) {
    weekBoard.innerHTML = `<p class="board-message">Loading the schedule…</p>`;
    if (weekList) weekList.innerHTML = `<p class="list-empty">Loading the schedule…</p>`;
    return;
  }
  if (!weekPicked) {
    weekOffset = firstOpenWeek();
    weekPicked = true;
  }
  const days = weekDays(weekOffset);
  if (activeTrainer !== "all" && !TRAINERS.some((t) => t.id === activeTrainer)) activeTrainer = "all";
  const trainers = byActive(TRAINERS).filter((t) => activeTrainer === "all" || t.id === activeTrainer);
  const hours = boardHours(days, trainers);
  const player = LevelUp.getPlayer();
  const now = new Date();
  const todayKey = dateKey(now);

  const fmt = (d, opts) => d.toLocaleDateString("en-GB", opts);
  weekLabel.innerHTML = `
    <span>${weekOffset === 0 ? "This week" : weekOffset === 1 ? "Next week" : `In ${weekOffset} weeks`}</span>
    ${fmt(days[0].date, { day: "numeric", month: "short" })} – ${fmt(days[6].date, { day: "numeric", month: "short", year: "numeric" })}`;
  weekPrev.disabled = weekOffset === 0;
  weekNext.disabled = weekOffset >= LevelUp.BOOKING_WEEKS_AHEAD - 1;

  const hourColumn = `
    <div class="board-col board-hours" aria-hidden="true">
      <div class="board-head"></div>
      ${hours.map((h) => `<div class="board-hour">${pad(h)}:00</div>`).join("")}
    </div>`;

  let anyOpen = false; // phones hide days without anything still bookable
  const dayColumns = days.map((day) => {
    let itemCount = 0;
    let openCount = 0;
    const groups = activeTrainer === "all" ? LevelUp.groupSessions(day.key) : [];
    const cells = hours.map((hour) => {
      const group = groups.filter((g) => g.start.getHours() === hour).map((g) => {
        itemCount++;
        openCount++;
        return `
          <div class="slot group" title="${esc(g.title)}">
            <span class="slot-time">${timeText(g.start)}</span>
            <span class="slot-name">${esc(g.title)}</span>
            <span class="slot-state">Group · ${timeText(g.start)}${g.location ? ` · ${esc(g.location)}` : ""}</span>
          </div>`;
      }).join("");

      const classSlots = shownClasses(day.key).filter((c) => c.hour === hour).map((c) => {
        itemCount++;
        if (!["past", "class-done"].includes(classState(c))) openCount++;
        return classButton(c);
      }).join("");

      const trainerSlots = trainers
        .filter((t) => LevelUp.trainerHours(t.id, day.key).includes(hour) && !classHour(t.id, day.key, hour))
        .map((t) => {
          itemCount++;
          const { state } = slotState(t, day.key, hour, now);
          if (state !== "past") openCount++;
          const label = { free: `Book ${t.short}`, requested: "Requested…", mine: "Confirmed ✓", done: "Done ✓", taken: "Booked", past: "Closed" }[state];
          const what = LevelUp.hourActivity(t.id, day.key, hour); // what this trainer gives in this hour (boxing, yoga …), when set
          const place = LevelUp.hourPlace(t.id, day.key, hour);     // and where; another place than the standard one shows on the hour
          const away = place !== LevelUp.defaultPlace() ? ` · <span data-no-i18n>📍 ${esc(LevelUp.shortPlace(place))}</span>` : "";
          return `
            <button type="button" class="slot ${state === "requested" ? "mine requested" : state}" style="--c:${t.color}"
              data-trainer="${t.id}" data-date="${day.key}" data-hour="${hour}"
              ${["free", "mine", "requested"].includes(state) ? "" : "disabled"}
              title="${esc(place)}" aria-label="${esc(t.name)}, ${what ? `${esc(what)}, ` : ""}${esc(place)}, ${day.name} ${pad(hour)}:00, ${label}">
              <span class="slot-time">${pad(hour)}:00</span>
              <span class="slot-name">${esc(t.short)}</span>
              <span class="slot-what">${what ? `<span data-no-i18n>${esc(what)}</span>` : `<span>Personal training</span>`}${away}</span>
              <span class="slot-state">${state === "free" ? `+${LevelUp.SESSION_XP} XP` : label}</span>
            </button>`;
        }).join("");

      // (next to a coach's hour visitors and members don't get an extra block: that hour already reads "Booked")
      const rentals = LevelUp.roomBlocksOn(day.key).filter((r) => hour >= r.start && hour < r.end && (r.name || !trainerSlots)).map((r) => {
        itemCount++;
        return rentalBlock(r, hour, LevelUp.slotStart(day.key, hour) <= now);
      }).join("");

      const content = group + classSlots + rentals + trainerSlots;
      return `<div class="board-cell ${content ? "" : "empty"}">${content}</div>`;
    }).join("");

    if (openCount) anyOpen = true;
    return `
      <div class="board-col ${day.key === todayKey ? "today" : ""} ${itemCount ? "" : "closed"} ${itemCount && !openCount ? "all-past" : ""}">
        <div class="board-head">
          <span class="board-day">${day.name}</span>
          <span class="board-date">${day.date.getDate()}</span>
        </div>
        ${cells}
        <p class="board-closed-note">No sessions this day</p>
      </div>`;
  }).join("");

  renderWeekList(days, trainers, now, todayKey);
  weekBoard.innerHTML = hourColumn + dayColumns
    + (anyOpen ? "" : `<p class="board-week-empty">No open hours left this week.${weekOffset < LevelUp.BOOKING_WEEKS_AHEAD - 1 ? " Tap ▶ for next week." : ""}</p>`);
  weekBoard.classList.toggle("signed-in", Boolean(player));
}

// ---------- Phones: the week as a list, per day one row per trainer with time buttons ----------
const weekList = document.getElementById("weekList");
let listDay = null; // the day picked in the strip (phones); null = pick one automatically
function renderWeekList(days, trainers, now, todayKey) {
  if (!weekList) return;
  const tomorrowKey = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const blocks = days.map((day) => {
    const groups = (activeTrainer === "all" ? LevelUp.groupSessions(day.key) : []).filter((g) => g.end > now);
    const rows = trainers.map((t) => {
      // one row per trainer, kind of lesson and place: "Maxim · Boxing · 📍 Big room" with its hours
      const byWhat = new Map();
      LevelUp.trainerHours(t.id, day.key).forEach((hour) => {
        const { state } = slotState(t, day.key, hour, now);
        if (state === "past" || classHour(t.id, day.key, hour)) return;
        const label = { free: `Book ${t.short}`, requested: "Requested", mine: "Confirmed", done: "Done", taken: "Booked" }[state];
        const what = LevelUp.hourActivity(t.id, day.key, hour);
        const place = LevelUp.hourPlace(t.id, day.key, hour);
        const k = `${what}\n${place}`;
        byWhat.set(k, (byWhat.get(k) || "") + `<button type="button" class="time-chip ${state}" style="--c:${t.color}"
            data-trainer="${t.id}" data-date="${day.key}" data-hour="${hour}"
            ${["free", "mine", "requested"].includes(state) ? "" : "disabled"}
            aria-label="${esc(t.name)}, ${what ? `${esc(what)}, ` : ""}${esc(place)}, ${day.name} ${pad(hour)}:00, ${label}">${pad(hour)}:00</button>`);
      });
      return [...byWhat].map(([k, chips]) => { const [what, place] = k.split("\n"); return `
        <div class="list-row" style="--c:${t.color}">
          <span class="list-trainer"><img src="${t.img}" alt="" data-coach="${t.id}"><b>${esc(t.short)}</b>${what ? `<small class="list-what" data-no-i18n>${esc(what)}</small>` : `<small class="list-what">Personal training</small>`}</span>
          <p class="list-place" data-no-i18n>📍 ${esc(place)}</p>
          <div class="list-times">${chips}</div>
        </div>`; }).join("");
    }).join("");
    const groupRows = groups.map((g) => `
      <div class="list-row list-group">
        <span class="list-trainer"><span class="list-group-icon" aria-hidden="true">👥</span><b>Group</b></span>
        <p class="list-group-text"><b>${timeText(g.start)}</b> ${esc(g.title)}${g.location ? ` · ${esc(g.location)}` : ""}</p>
      </div>`).join("");
    const dayClasses = shownClasses(day.key).filter((c) => classState(c) !== "past");
    const classRows = dayClasses.map((c) => `
      <div class="list-row list-class" style="--c:${LevelUp.trainerById(c.trainerId)?.color || "#7cff6b"}">
        ${classButton(c, "class-chip")}
      </div>`).join("");
    const rentalRows = LevelUp.roomBlocksOn(day.key).filter((r) => LevelUp.slotStart(day.key, r.end - 1).getTime() + 3600e3 > now.getTime()).map((r) => `
      <div class="list-row list-group list-rental">
        <span class="list-trainer"><span class="list-group-icon" aria-hidden="true">🔑</span><b>Room</b></span>
        <p class="list-group-text"><b>${rentalSpan(r)}</b> ${rentalName(r)} · <span>${rentalWhat(r)}</span></p>
      </div>`).join("");
    if (!rows && !groupRows && !classRows && !rentalRows) return { day, html: "", open: 0 };
    const open = (rows.match(/class="time-chip free"/g) || []).length + groups.length
      + dayClasses.filter((c) => ["class-open", "class-full"].includes(classState(c))).length;
    const when = day.key === todayKey ? "Today" : day.key === tomorrowKey ? "Tomorrow" : "";
    return { day, open, html: `
      <div class="list-day${day.key === todayKey ? " today" : ""}">
        <h3 class="list-day-head">${day.date.toLocaleDateString("en-GB", { weekday: "long" })} <span>${day.date.getDate()} ${day.date.toLocaleDateString("en-GB", { month: "short" })}</span>${when ? `<em>${when}</em>` : ""}</h3>
        ${classRows}${groupRows}${rentalRows}${rows}
      </div>` };
  });
  const withContent = blocks.filter((b) => b.html);
  if (!withContent.length) {
    weekList.innerHTML = `<p class="list-empty">No open hours left this week.${weekOffset < LevelUp.BOOKING_WEEKS_AHEAD - 1 ? " Tap ▶ for next week." : ""}</p>`;
    return;
  }
  if (!withContent.some((b) => b.day.key === listDay)) listDay = (withContent.find((b) => b.open) || withContent[0]).day.key;
  const strip = blocks.map(({ day, html, open }) => `
    <button type="button" class="day-pill${day.key === listDay ? " on" : ""}${day.key === todayKey ? " today" : ""}" data-list-day="${day.key}"
      aria-pressed="${day.key === listDay}" ${html ? "" : "disabled"} aria-label="${day.date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}${open ? `, ${open} open` : ""}">
      <small>${day.date.toLocaleDateString("en-GB", { weekday: "short" })}</small><b>${day.date.getDate()}</b><i>${open || "–"}</i>
    </button>`).join("");
  weekList.innerHTML = `<div class="day-strip" role="group" aria-label="Pick a day">${strip}</div>${blocks.find((b) => b.day.key === listDay).html}`;
}

weekList?.addEventListener("click", (event) => {
  const pill = event.target.closest("[data-list-day]");
  if (pill && !pill.disabled) { listDay = pill.dataset.listDay; renderBoard(); return; }
  const cls = event.target.closest("[data-class]");
  if (cls) { openClass(cls.dataset.class); return; }
  const chip = event.target.closest(".time-chip");
  if (!chip || chip.disabled) return;
  openSlot({ trainerId: chip.dataset.trainer, date: chip.dataset.date, hour: Number(chip.dataset.hour) });
});

weekPrev.addEventListener("click", () => { weekPicked = true; listDay = null; weekOffset = Math.max(0, weekOffset - 1); renderBoard(); });
weekNext.addEventListener("click", () => { weekPicked = true; listDay = null; weekOffset = Math.min(LevelUp.BOOKING_WEEKS_AHEAD - 1, weekOffset + 1); renderBoard(); });

// ---------- Quest board in the header: next open sessions ----------
function nextOpenSlots(limit) {
  const now = new Date();
  const found = [];
  for (let i = 0; i < LevelUp.BOOKING_WEEKS_AHEAD * 7 && found.length < limit * 3; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const key = dateKey(d);
    TRAINERS.forEach((t) => {
      LevelUp.trainerHours(t.id, key).forEach((hour) => {
        if (!LevelUp.slotBlocker(key, hour, now) && !LevelUp.findBooking(t.id, key, hour)) {
          found.push({ trainer: t, key, hour, time: LevelUp.slotStart(key, hour) });
        }
      });
    });
  }
  // Spread the list over trainers: first slot of each trainer, then the rest
  found.sort((a, b) => a.time - b.time);
  const firsts = TRAINERS.map((t) => found.find((f) => f.trainer === t)).filter(Boolean);
  const rest = found.filter((f) => !firsts.includes(f));
  return [...firsts, ...rest].slice(0, limit).sort((a, b) => a.time - b.time);
}

function renderQuestBoard() {
  if (!questList) return;
  // at most five faces: with a big team the text next to them still has room
  document.getElementById("partyFaces").innerHTML = TRAINERS.slice(0, 5).map((t) =>
    `<img src="${t.img}" alt="${esc(t.short)}" data-coach="${t.id}" style="--c:${t.color}">`).join("");
  document.getElementById("partyText").textContent = `${TRAINERS.length} trainers ready to coach you`;

  if (!LevelUp.isReady()) return;
  // the next group class with a free place goes first, then the next open 1:1 hours
  const nextClass = LevelUp.getClasses().find((c) => classState(c) === "class-open");
  const open = nextOpenSlots(nextClass ? 2 : 3);
  if (!open.length && !nextClass) {
    questList.innerHTML = `<li class="quest-empty">No open sessions right now. Check the full schedule or ask us in the chat.</li>`;
    return;
  }
  const classItem = nextClass ? (() => {
    const t = LevelUp.trainerById(nextClass.trainerId);
    return `
    <li>
      <button type="button" class="quest-item quest-class" style="--c:${t?.color || "#7cff6b"}" data-class="${nextClass.id}">
        <span class="quest-class-ico" aria-hidden="true">👥</span>
        <span class="quest-info">
          <span class="quest-when">${nextClass.day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · ${nextClass.time}</span>
          <span class="quest-who">${esc(nextClass.title)} · ${classOpenPlaces(nextClass)} place${classOpenPlaces(nextClass) === 1 ? "" : "s"} left</span>
        </span>
        <span class="xp-chip">+${nextClass.xp} XP</span>
      </button>
    </li>`;
  })() : "";
  questList.innerHTML = classItem + open.map((q) => `
    <li>
      <button type="button" class="quest-item" style="--c:${q.trainer.color}"
        data-quest-trainer="${q.trainer.id}" data-date="${q.key}" data-hour="${q.hour}">
        <img src="${q.trainer.img}" alt="" data-coach="${q.trainer.id}">
        <span class="quest-info">
          <span class="quest-when">${q.time.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · ${pad(q.hour)}:00</span>
          <span class="quest-who">1:1 with ${esc(q.trainer.short)}</span>
        </span>
        <span class="xp-chip">+${LevelUp.SESSION_XP} XP</span>
      </button>
    </li>`).join("");
}

questList?.addEventListener("click", (event) => {
  const cls = event.target.closest("[data-class]");
  if (cls) { openClass(cls.dataset.class); return; }
  const item = event.target.closest("[data-quest-trainer]");
  if (!item) return;
  openSlot({ trainerId: item.dataset.questTrainer, date: item.dataset.date, hour: Number(item.dataset.hour) });
});

// ---------- Booking dialog ----------
// A visitor's chosen hour is remembered on this device: after making an account (and clicking the link in the
// confirmation email, which opens the site again) the booking window comes back with that hour.
const SLOT_KEY = "levelup.slot";
const rememberSlot = (slot) => { try { localStorage.setItem(SLOT_KEY, JSON.stringify({ ...slot, at: Date.now() })); } catch {} };
const forgetSlot = () => { try { localStorage.removeItem(SLOT_KEY); } catch {} };
function rememberedSlot() {
  try {
    const s = JSON.parse(localStorage.getItem(SLOT_KEY) || "null");
    if (!s || Date.now() - s.at > 3 * 864e5 || !LevelUp.trainerById(s.trainerId)) return null; // three days is long enough
    return { trainerId: s.trainerId, date: s.date, hour: Number(s.hour) };
  } catch { return null; }
}
let firstFlow = false; // a first booking: account, health check, request (the window shows the three steps)
function stepsHtml(now) {
  if (!firstFlow) return "";
  return `<ol class="book-steps" aria-label="Steps">${["Account", "Health check", "Request"].map((label, i) =>
    `<li class="${i + 1 < now ? "done" : i + 1 === now ? "now" : ""}"${i + 1 === now ? ' aria-current="step"' : ""}><b>${i + 1 < now ? "✓" : i + 1}</b><span>${label}</span></li>`).join("")}</ol>`;
}
function openSlot(slot) {
  pendingSlot = slot;
  pendingClass = null;
  firstFlow = !LevelUp.getPlayer();
  if (!LevelUp.getPlayer()) rememberSlot(slot);
  renderBookingDialog();
  if (!bookingDialog.open) bookingDialog.showModal();
}
// Back on the site with an account and a remembered hour: open it again (when it is still free)
let resumed = false;
function resumeSlot() {
  if (resumed || !LevelUp.getPlayer() || !LevelUp.isReady()) return; // trainers and hours have to be in first
  const slot = rememberedSlot();
  if (!slot) { forgetSlot(); return; }
  if (bookingDialog.open || document.querySelector("dialog[open]")) return; // wait until nothing else is open
  resumed = true;
  forgetSlot();
  const start = LevelUp.slotStart ? LevelUp.slotStart(slot.date, slot.hour) : null;
  const taken = LevelUp.findBooking(slot.trainerId, slot.date, slot.hour);
  if ((start && start < new Date()) || (taken && !taken.mine)) {
    LevelUp.toast({ title: "That hour is gone", text: "Pick another hour in the schedule.", icon: "🕒" });
    LevelUp.goView?.("book");
    return;
  }
  LevelUp.goView?.("book");
  pendingSlot = slot; pendingClass = null; firstFlow = true;
  renderBookingDialog();
  bookingDialog.showModal();
}

weekBoard.addEventListener("click", (event) => {
  const cls = event.target.closest("[data-class]");
  if (cls) { openClass(cls.dataset.class); return; }
  const slot = event.target.closest("button.slot");
  if (!slot || slot.disabled) return;
  openSlot({ trainerId: slot.dataset.trainer, date: slot.dataset.date, hour: Number(slot.dataset.hour) });
});

function renderBookingDialog(message = "") {
  if (!pendingSlot) return;
  const { trainerId, date, hour } = pendingSlot;
  const trainer = LevelUp.trainerById(trainerId);
  const player = LevelUp.getPlayer();
  const booking = LevelUp.findBooking(trainerId, date, hour);
  const when = LevelUp.formatSlot(date, hour);
  const stats = LevelUp.trainerStats(trainerId);

  const trainerCard = `
    <div class="booking-trainer" style="--c:${trainer.color}">
      <img src="${trainer.img}" alt="" data-coach="${trainer.id}">
      <div>
        <p class="booking-trainer-name">${esc(trainer.name)}</p>
        <p class="muted">${esc(trainer.role)} · LVL ${stats.level} ${stats.rank.title}</p>
      </div>
    </div>
    <p class="booking-when">${when}</p>
    <p class="booking-where"><b>${LevelUp.hourActivity(trainerId, date, hour) ? `<span data-no-i18n>${esc(LevelUp.hourActivity(trainerId, date, hour))}</span>` : "Personal training"}</b> · <span data-no-i18n>📍 ${esc(LevelUp.hourPlace(trainerId, date, hour))}</span></p>
    ${booking?.mine ? "" : player
      ? `<p class="booking-price">1 hour with ${esc(trainer.short)}</p>`
      : `<p class="booking-price"><strong>${LevelUp.getPricing().introPrice > 0 ? LevelUp.euro(LevelUp.getPricing().introPrice) : "Free"}</strong> · your first session: 1 hour, 1:1 with ${esc(trainer.short)} · after that <strong>${LevelUp.euro(LevelUp.priceFor(trainerId))}</strong></p>`}`;

  // Your own booking: offer to cancel
  if (booking?.mine) {
    const own = LevelUp.playerBookings().find((b) => b.id === booking.id);
    bookingContent.innerHTML = `
      <p class="section-kicker">Your session</p>
      <h2 class="auth-title" id="bookingTitle">${booking.status === "awaiting_payment" ? "Waiting for payment" : booking.status === "pending" ? "Waiting for confirmation" : "Confirmed ✓"}</h2>
      ${trainerCard}
      <p class="status-line">${booking.status === "awaiting_payment"
        ? `<span class="status-chip pending">Not paid</span> Finish the payment to send the request to ${esc(trainer.short)}. The hour is held for a few minutes.`
        : booking.status === "pending"
        ? `<span class="status-chip pending">Pending</span> ${esc(trainer.short)} still has to confirm this session.`
        : `<span class="status-chip confirmed">Confirmed</span> ${esc(trainer.short)} will reward your +${own?.xp ?? LevelUp.SESSION_XP} XP after the session.`}</p>
      ${own ? `<p class="booking-price">${own.kind === "duo" ? "Duo session" : "1:1 session"} · <strong>${esc(LevelUp.priceLabel(own))}</strong>${LevelUp.payLabel(own) ? ` · ${esc(LevelUp.payLabel(own))}` : ""}</p>` : ""}
      ${own && LevelUp.canPayOnline(own) ? `<button type="button" class="btn btn-primary btn-block" id="payNow">Pay ${LevelUp.euro(own.price)} online ▶</button>` : ""}
      ${own?.note ? `<p class="booking-note-view">“${esc(own.note)}”</p>` : ""}
      ${own && LevelUp.isLateCancel(own) ? `<p class="booking-warning">Starts in less than ${LevelUp.FREE_CANCEL_HOURS} hours: cancelling now is charged in full (${LevelUp.euro(own.price)}).</p>` : ""}
      <p class="form-error" role="alert">${esc(message)}</p>
      <div class="btn-row">
        <a class="btn btn-ghost btn-small" href="${LevelUp.googleCalendarLink(pendingSlot)}" target="_blank" rel="noopener">Add to Google Calendar</a>
        <button type="button" class="btn btn-small btn-danger" id="cancelBooking">${["pending", "awaiting_payment"].includes(booking.status) ? "Withdraw request" : "Cancel session"}</button>
      </div>`;
    document.getElementById("payNow")?.addEventListener("click", async (event) => {
      event.target.disabled = true;
      event.target.textContent = "To the payment page…";
      try { await LevelUp.startPayment("booking", own.id); } catch (err) { renderBookingDialog(err.message); }
    });
    const cancel = document.getElementById("cancelBooking");
    cancel.addEventListener("click", async () => {
      if (own && LevelUp.isLateCancel(own) && !confirm(`Cancelling now is charged in full (${LevelUp.euro(own.price)}). Cancel anyway?`)) return;
      cancel.disabled = true;
      cancel.textContent = "Cancelling…";
      try {
        await LevelUp.cancelBooking(booking.id);
        bookingDialog.close();
      } catch (err) {
        renderBookingDialog(err.message);
      }
    });
    return;
  }

  // First booking (or the questionnaire is older than a year): health questions first
  if (player && !LevelUp.healthValid()) {
    const renewing = Boolean(player.healthForm);
    if (!renewing) firstFlow = true;
    bookingContent.innerHTML = `
      ${stepsHtml(2)}
      <p class="section-kicker">Before your ${renewing ? "next" : "first"} session</p>
      <h2 class="auth-title" id="bookingTitle">Health check</h2>
      <p class="booking-when">${when} · ${esc(trainer.short)}</p>
      <p class="muted">${renewing ? "It's been a year: please confirm your answers again." : "A few quick questions so your trainer can train you safely. Only you, your trainer and LEVEL-UP see your answers."}</p>
      ${LevelUp.healthFormHtml()}`;
    bookingContent.querySelector("[data-health-form]").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.target;
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      try {
        await LevelUp.saveHealthForm(form);
        renderBookingDialog();
      } catch (err) {
        form.querySelector(".form-error").textContent = err.message;
        submit.disabled = false;
      }
    });
    return;
  }

  bookingContent.innerHTML = `
    ${stepsHtml(player ? 3 : 1)}
    <p class="section-kicker">New booking</p>
    <h2 class="auth-title" id="bookingTitle">Book this session</h2>
    ${trainerCard}
    ${player ? `
      <form class="auth-form" id="bookingForm">
        ${bookingOptions(trainerId)}
        <label class="partner-field" hidden>Who do you train with?
          <input type="text" name="partner" maxlength="40" placeholder="Name of your training buddy">
        </label>
        <label class="repeat-field">How often?
          <select name="repeat">
            <option value="">Just this once</option>
            <option value="4">Every week · 4 weeks</option>
            <option value="8">Every week · 8 weeks</option>
            <option value="12">Every week · 12 weeks</option>
            <option value="open">Every week · until I stop it</option>
          </select>
        </label>
        <p class="repeat-note" id="repeatNote" hidden><b>${LevelUp.seriesText({ weekday: ((LevelUp.parseDate(date).getDay() + 6) % 7) + 1, hour })}</b>. <span>Your trainer answers once for all weeks. You pay per session at the headquarters, or with your pack credits. Every week can be cancelled for free up to ${LevelUp.FREE_CANCEL_HOURS} hours before, and you stop the weekly session whenever you want.</span></p>
        ${paymentOptions(trainerId)}
        <label>Note for your trainer (optional)
          <textarea name="note" rows="3" maxlength="300" placeholder="Your goal, experience level or preferred location…"></textarea>
        </label>
        <p class="form-error" role="alert">${esc(message)}</p>
        <div class="booking-reward"><span class="xp-chip">+${LevelUp.SESSION_XP} XP</span><span>after the session, rewarded by ${esc(trainer.short)}</span></div>
        <button type="submit" class="btn btn-primary btn-block" id="bookSubmit">Send booking request ▶</button>
      </form>
      <p class="auth-note">Free cancellation up to ${LevelUp.FREE_CANCEL_HOURS} hours before.</p>` : `
      <div class="booking-login">
        <p>Make a free account to book this session. <span>It takes a minute, and we keep this hour ready for you.</span></p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary btn-small" data-auth-open="signup">Create account</button>
          <button type="button" class="btn btn-ghost btn-small" data-auth-open="login">I have an account</button>
        </div>
      </div>`}`;

  updateSubmitLabel();
  document.getElementById("bookingForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = event.target.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = "Booking…";
    try {
      const form = event.target.elements;
      const weeks = form.repeat?.value || 0;
      const pay = weeks ? "in_person" : usesReward(form.kind.value) ? "reward"
        : needsPayment(pendingSlot.trainerId, form.kind.value) ? (form.pay?.value || "in_person") : "in_person";
      const booked = await LevelUp.bookSession({ ...pendingSlot, note: form.note.value.trim(), kind: form.kind.value, partner: form.partner.value, pay, weeks });
      if (booked.weekly) { showBookedWeekly(booked); return; }
      if (booked.status === "awaiting_payment") {
        submit.textContent = "To the payment page…";
        try {
          await LevelUp.startPayment("booking", booked.id);
        } catch (err) {
          showPaymentFailed(booked, err.message);
        }
        return;
      }
      showBooked(booked);
    } catch (err) {
      renderBookingDialog(err.message);
    }
  });
}

// 1:1 or duo, with the price this player pays (pack credit, first-session price or the normal price)
function bookingOptions(trainerId) {
  const solo = LevelUp.quote(trainerId, "solo");
  const duo = LevelUp.quote(trainerId, "duo");
  const euro = LevelUp.euro;
  const soloText = {
    pack: `1 pack credit <small>${solo.credits} left</small>`,
    intro: `${solo.price > 0 ? euro(solo.price) : "Free"} <small>first session, normally ${euro(solo.normal)}</small>`,
    standard: euro(solo.price)
  }[solo.type];
  const vouchers = LevelUp.availableVouchers();
  return `
    ${vouchers.length ? `
      <label class="reward-use"><input type="checkbox" name="useReward" checked>
        <span><strong>🎁 Use a free session</strong>
        <small>${vouchers.length === 1 ? "You have 1 free session" : `You have ${vouchers.length} free sessions`} · use by ${LevelUp.shortDate(vouchers[0].expiresAt)} · 1:1 only</small></span></label>` : ""}
    <fieldset class="kind-picker">
      <legend>Session</legend>
      <label class="kind-option"><input type="radio" name="kind" value="solo" checked>
        <span><strong>1:1</strong><span class="kind-price" data-solo-price>${soloText}</span>${vouchers.length ? `<span class="kind-price" data-solo-free hidden>Free 🎁 <small>your reward</small></span>` : ""}</span></label>
      <label class="kind-option"><input type="radio" name="kind" value="duo">
        <span><strong>Duo</strong><span class="kind-price">${euro(duo.price)} <small>for the two of you</small></span></span></label>
    </fieldset>`;
}

// A free session voucher or a pack credit covers a 1:1 session; everything else is paid online (preferred) or at the HQ
const usesReward = (kind) => kind === "solo" && Boolean(document.querySelector('#bookingForm [name="useReward"]')?.checked);
const needsPayment = (trainerId, kind) => kind === "duo" || (!usesReward(kind) && LevelUp.quote(trainerId, "solo").type !== "pack" && LevelUp.quote(trainerId, "solo").price > 0); // a free first session: nothing to pay

function paymentOptions(trainerId) {
  const online = LevelUp.getPricing().onlinePayments;
  // where you pay on the day: the place of this session when it isn't the standard one
  const slotPlace = pendingSlot ? LevelUp.hourPlace(pendingSlot.trainerId, pendingSlot.date, pendingSlot.hour) : LevelUp.defaultPlace();
  const payAt = slotPlace !== LevelUp.defaultPlace() ? slotPlace : LevelUp.HQ_ADDRESS;
  return `
    <fieldset class="pay-picker" ${needsPayment(trainerId, "solo") ? "" : "hidden"}>
      <legend>Payment</legend>
      ${online ? `
        <label class="pay-option"><input type="radio" name="pay" value="online" checked>
          <span><strong>Pay online now</strong> <em class="pay-tag">Recommended</em><small>Bancontact, card or Payconiq · your request goes to the trainer right after paying · money back automatically if it doesn't go ahead</small></span></label>
        <label class="pay-option"><input type="radio" name="pay" value="in_person">
          <span><strong>Pay at the headquarters</strong><small>${esc(payAt)} · pay on the day</small></span></label>`
      : `<p class="pay-note">You pay at the headquarters (${esc(payAt)}). Online payment is coming soon.</p>
         <input type="hidden" name="pay" value="in_person">`}
    </fieldset>`;
}

function updateSubmitLabel() {
  const form = document.getElementById("bookingForm");
  if (!form || !pendingSlot) return;
  const kind = form.elements.kind.value;
  // a weekly session: no free-session voucher and no online payment (every week is paid on its own)
  const weekly = Boolean(form.elements.repeat?.value);
  const reward = form.querySelector('[name="useReward"]');
  if (reward) {
    reward.disabled = weekly || kind === "duo";
    if (reward.disabled) reward.checked = false;
  }
  document.getElementById("repeatNote").hidden = !weekly;
  const pays = !weekly && needsPayment(pendingSlot.trainerId, kind);
  form.querySelector(".pay-picker").hidden = !pays;
  const q = LevelUp.quote(pendingSlot.trainerId, kind);
  const free = form.querySelector("[data-solo-free]");
  if (free) {
    free.hidden = !usesReward("solo");
    form.querySelector("[data-solo-price]").hidden = !free.hidden;
  }
  document.getElementById("bookSubmit").textContent = weekly ? "Send weekly request ▶"
    : pays && form.elements.pay?.value === "online"
    ? `Pay ${LevelUp.euro(q.price)} & send request ▶`
    : usesReward(kind) ? "Book my free session ▶" : "Send booking request ▶";
}

bookingDialog.addEventListener("change", (event) => {
  if (event.target.name === "kind") {
    const field = bookingDialog.querySelector(".partner-field");
    field.hidden = event.target.value !== "duo";
    field.querySelector("input").required = event.target.value === "duo";
    // a free session is for 1:1 only
    const reward = bookingDialog.querySelector('[name="useReward"]');
    if (reward) {
      reward.disabled = event.target.value === "duo";
      if (reward.disabled) reward.checked = false;
    }
  }
  if (["kind", "pay", "useReward", "repeat"].includes(event.target.name)) updateSubmitLabel();
});

// Online payment couldn't start: offer to pay at the HQ so the request still goes out
function showPaymentFailed(booked, message) {
  bookingContent.innerHTML = `
    <p class="section-kicker">Payment</p>
    <h2 class="auth-title" id="bookingTitle">Online payment didn't work</h2>
    <p class="booking-when">${LevelUp.formatSlot(booked.date, Number(booked.hour))}</p>
    <p class="form-error" role="alert">${esc(message)}</p>
    <p>Your hour is held for a few minutes. Pay at the headquarters (${esc(LevelUp.HQ_ADDRESS)}) instead and your request goes to the trainer right away.</p>
    <div class="btn-row">
      <button type="button" class="btn btn-primary" id="payHqInstead">Pay at the headquarters instead ▶</button>
      <button type="button" class="btn btn-ghost btn-small" id="retryOnline">Try online again</button>
    </div>`;
  document.getElementById("payHqInstead").addEventListener("click", async (event) => {
    event.target.disabled = true;
    try {
      const b = await LevelUp.payInPersonInstead(booked.id);
      showBooked(b);
    } catch (err) {
      event.target.disabled = false;
      bookingContent.querySelector(".form-error").textContent = err.message;
    }
  });
  document.getElementById("retryOnline").addEventListener("click", async (event) => {
    event.target.disabled = true;
    try { await LevelUp.startPayment("booking", booked.id); }
    catch (err) { event.target.disabled = false; bookingContent.querySelector(".form-error").textContent = err.message; }
  });
}

function showBooked(booked) {
  const trainer = LevelUp.trainerById(pendingSlot.trainerId);
  bookingContent.innerHTML = `
    ${stepsHtml(4)}
    <p class="section-kicker">Booking sent</p>
    <h2 class="auth-title" id="bookingTitle">Request sent!</h2>
    <p class="booking-when">${LevelUp.formatSlot(pendingSlot.date, pendingSlot.hour)}</p>
    <p><span class="status-chip pending">Pending</span> ${esc(trainer.name)} has been notified and will confirm or decline. You'll get an email and see the status in your profile.</p>
    <p class="booking-price">${booked?.priceType === "pack"
      ? "Paid with <strong>1 pack credit</strong>. A declined request gives it back."
      : booked?.priceType === "reward"
      ? "This is your <strong>free session</strong> 🎁. A declined request gives it back."
      : booked?.priceType === "intro" && !(Number(booked.price) > 0)
      ? "<strong>Your first session is free.</strong> <span>Nothing to pay.</span>"
      : `<span>Price:</span> <strong>${esc(LevelUp.priceLabel(booked || { price: LevelUp.priceFor(trainer.id) }))}</strong>. <span>${LevelUp.getPricing().onlinePayments ? `You pay on the spot (${esc(LevelUp.HQ_ADDRESS)}) or online from your profile.` : `You pay on the spot: ${esc(LevelUp.HQ_ADDRESS)}.`}</span>`} <span>Free cancellation up to ${LevelUp.FREE_CANCEL_HOURS} hours before.</span></p>
    <div class="booking-reward"><span class="xp-chip">+${LevelUp.SESSION_XP} XP</span><span>after the session, when ${esc(trainer.short)} rewards it</span></div>
    ${LevelUp.pushCalloutHtml(`Get a notification as soon as ${trainer.short} confirms.`)}
    <div class="btn-row">
      <a class="btn btn-small btn-primary" href="${LevelUp.googleCalendarLink(pendingSlot)}" target="_blank" rel="noopener">Add to Google Calendar</a>
      <a href="profile.html#overview" class="btn btn-small">My sessions</a>
      <button type="button" class="btn btn-ghost btn-small" data-close-dialog>Back to schedule</button>
    </div>`;
  pendingSlot = null;
  firstFlow = false;
  forgetSlot();
}

// A weekly request is out: which weeks are planned now, and which could not be
function showBookedWeekly(booked) {
  const trainer = LevelUp.trainerById(pendingSlot.trainerId);
  const { series, planned, skipped } = booked.weekly;
  const dayText = (key) => LevelUp.parseDate(key).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  bookingContent.innerHTML = `
    <p class="section-kicker">Weekly session</p>
    <h2 class="auth-title" id="bookingTitle">Weekly request sent!</h2>
    <p class="booking-when"><span>${LevelUp.seriesText(series)}</span> · <span>${LevelUp.seriesUntil(series)}</span></p>
    <p><span class="status-chip pending">Pending</span> ${esc(trainer.name)} has been notified and answers once for all weeks. You'll get an email and see the status in your profile.</p>
    <p class="booking-price"><strong>${planned.length === 1 ? "1 week is planned now" : `${planned.length} weeks are planned now`}</strong>: <span data-no-i18n>${planned.map((b) => dayText(b.date)).join(" · ")}</span>. <span>The weeks after that are added by themselves, ${LevelUp.BOOKING_WEEKS_AHEAD} weeks ahead.</span></p>
    ${skipped.length ? `<p class="booking-warning"><span>Not planned, that hour is already taken:</span> <span data-no-i18n>${skipped.map((x) => dayText(x.date)).join(" · ")}</span>. <span>Pick another hour for that week if you want.</span></p>` : ""}
    <p class="booking-price">You pay per session at the headquarters (${esc(LevelUp.HQ_ADDRESS)}), or with your pack credits. Every week can be cancelled for free up to ${LevelUp.FREE_CANCEL_HOURS} hours before.</p>
    <div class="booking-reward"><span class="xp-chip">+${LevelUp.SESSION_XP} XP</span><span>after every session, when ${esc(trainer.short)} rewards it</span></div>
    ${LevelUp.pushCalloutHtml(`Get a notification as soon as ${trainer.short} confirms.`)}
    <div class="btn-row">
      <a href="profile.html#overview" class="btn btn-small btn-primary">My sessions</a>
      <button type="button" class="btn btn-ghost btn-small" data-close-dialog>Back to schedule</button>
    </div>`;
  pendingSlot = null;
}

// ---------- Group class dialog: details, places, sign up / sign out ----------
let pendingClass = null;
function openClass(id) {
  pendingClass = id;
  pendingSlot = null;
  renderClassDialog();
  if (!bookingDialog.open) bookingDialog.showModal();
}

function classCalendarLink(c) {
  const stamp = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `LEVEL-UP ${c.title}`,
    dates: `${stamp(c.start)}/${stamp(c.end)}`,
    details: `Group class with ${LevelUp.trainerById(c.trainerId)?.name || "your coach"}.`,
    location: c.location
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

function renderClassDialog(message = "") {
  const c = LevelUp.classById(pendingClass);
  if (!c) { bookingDialog.close(); return; }
  const t = LevelUp.trainerById(c.trainerId);
  const player = LevelUp.getPlayer();
  const st = classState(c);
  const euro = LevelUp.euro;
  const dateText = c.day.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const endText = c.endTime;
  const left = classOpenPlaces(c);
  const head = `
    <div class="booking-trainer" style="--c:${t?.color || "#7cff6b"}">
      ${t?.img ? `<img src="${t.img}" alt="" data-coach="${t.id}">` : ""}
      <div>
        <p class="booking-trainer-name">${esc(c.title)}</p>
        <p class="muted">Group class with <span data-no-i18n>${esc(LevelUp.coachNames(LevelUp.classCoaches(c)))}</span></p>
      </div>
    </div>
    <p class="booking-when">${dateText} · ${c.time}–${endText}</p>
    <p class="class-where">📍 ${esc(c.location)}</p>
    <div class="class-meter" style="--fill:${Math.min(100, (c.taken / c.capacity) * 100).toFixed(0)}%">
      <span class="class-meter-bar" aria-hidden="true"><i></i></span>
      <span class="class-meter-text"><b>${c.taken}</b> of ${c.capacity} places taken${c.waitlist ? ` · ${c.waitlist} on the waitlist` : ""}${left && left <= 3 && st === "class-open" ? ` · <strong>only ${left} left</strong>` : ""}</span>
    </div>
    ${c.note ? `<p class="booking-note-view">“${esc(c.note)}”</p>` : ""}
    <p class="booking-price">${c.price > 0 ? `<strong>${euro(c.price)}</strong>` : "<strong>Free</strong>"} · <span class="xp-chip">+${c.xp} XP</span> when ${esc(t?.short || "your trainer")} ticks you off as present</p>`;

  if (st === "cancelled") {
    bookingContent.innerHTML = `
      <p class="section-kicker">Group class</p>
      <h2 class="auth-title" id="bookingTitle">Cancelled</h2>
      ${head}
      <p class="status-line"><span class="status-chip declined">Cancelled</span> ${c.cancelReason ? esc(c.cancelReason) : "This class doesn't go ahead."} ${c.mine?.payStatus === "paid" ? "Your payment is refunded." : "No costs."}</p>`;
    return;
  }

  // Your own place: status, pay, chat, sign out
  if (c.mine && !["cancelled"].includes(c.mine.status)) {
    const m = c.mine;
    const title = { booked: "You're in ✓", awaiting_payment: "Waiting for payment", waitlist: `On the waitlist (#${m.waitPos})`,
                    attended: "Present ✓", no_show: "Missed", late_cancel: "Signed out late" }[m.status] || "Your place";
    const line = {
      booked: `<span class="status-chip confirmed">Signed up</span> See you there! Your +${c.xp} XP comes when ${esc(t?.short || "your trainer")} ticks you off.`,
      awaiting_payment: `<span class="status-chip pending">Not paid</span> Finish the payment to keep your place. It's held for a few minutes.`,
      waitlist: `<span class="status-chip pending">Waitlist</span> The class is full. When a place opens up you're in automatically and get a notification.`,
      attended: `<span class="status-chip completed">Present</span> +${m.xp} XP earned. Nice work!`,
      no_show: `<span class="status-chip declined">No-show</span> You weren't ticked off as present.`,
      late_cancel: `<span class="status-chip declined">Late sign-out</span> Signed out less than ${LevelUp.getPricing().classCancelHours} hours before: charged in full.`
    }[m.status] || "";
    const started = LevelUp.classStarted(c);
    const canLeave = !started && ["booked", "awaiting_payment", "waitlist"].includes(m.status);
    const late = LevelUp.isClassLateCancel(c);
    bookingContent.innerHTML = `
      <p class="section-kicker">Your group class</p>
      <h2 class="auth-title" id="bookingTitle">${title}</h2>
      ${head}
      <p class="status-line">${line}</p>
      ${LevelUp.classPayLabel(m) ? `<p class="booking-price">${esc(LevelUp.classPayLabel(m))}</p>` : ""}
      ${LevelUp.canPayClassOnline(c) ? `<button type="button" class="btn btn-primary btn-block" id="payClass">Pay ${euro(m.price)} online ▶</button>` : ""}
      ${late ? `<p class="booking-warning">Starts in less than ${LevelUp.getPricing().classCancelHours} hours: signing out now is charged in full (${euro(m.price)}).</p>` : ""}
      <p class="form-error" role="alert">${esc(message)}</p>
      <div class="btn-row">
        ${c.chatId && c.chatOpen && LevelUp.classIn(c) ? `<a class="btn btn-small btn-primary" href="chat.html?t=${encodeURIComponent(c.chatId)}">💬 Group chat</a>` : ""}
        ${!started ? `<a class="btn btn-ghost btn-small" href="${classCalendarLink(c)}" target="_blank" rel="noopener">Add to Google Calendar</a>` : ""}
        ${canLeave ? `<button type="button" class="btn btn-small btn-danger" id="leaveClass">${m.status === "waitlist" ? "Leave the waitlist" : "Sign out"}</button>` : ""}
      </div>`;
    document.getElementById("payClass")?.addEventListener("click", async (event) => {
      event.target.disabled = true;
      event.target.textContent = "To the payment page…";
      try { await LevelUp.startPayment("class", m.id); } catch (err) { renderClassDialog(err.message); }
    });
    document.getElementById("leaveClass")?.addEventListener("click", async (event) => {
      if (late && !confirm(`Signing out now is charged in full (${euro(m.price)}). Sign out anyway?`)) return;
      event.target.disabled = true;
      try {
        const r = await LevelUp.cancelClassSignup(m.id);
        LevelUp.toast({ title: r.late ? "Signed out (charged)" : m.status === "waitlist" ? "Left the waitlist" : "Signed out", text: c.title, icon: "✓" });
        bookingDialog.close();
      } catch (err) { renderClassDialog(err.message); }
    });
    return;
  }

  if (LevelUp.classStarted(c)) {
    bookingContent.innerHTML = `<p class="section-kicker">Group class</p><h2 class="auth-title" id="bookingTitle">Already started</h2>${head}`;
    return;
  }
  if (!player) {
    bookingContent.innerHTML = `
      <p class="section-kicker">Group class</p>
      <h2 class="auth-title" id="bookingTitle">${esc(c.title)}</h2>
      ${head}
      <div class="booking-login">
        <p>Log in or create your profile to sign up and earn <strong>+${c.xp} XP</strong>.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary btn-small" data-auth-open="signup">New player</button>
          <button type="button" class="btn btn-ghost btn-small" data-auth-open="login">Log in</button>
        </div>
      </div>`;
    return;
  }
  if (player.trainerId === c.trainerId) {
    bookingContent.innerHTML = `<p class="section-kicker">Your group class</p><h2 class="auth-title" id="bookingTitle">You lead this class</h2>${head}
      <a class="btn btn-primary btn-block" href="profile.html#coach">Open the class list ▶</a>`;
    return;
  }
  if (!LevelUp.healthValid()) {
    bookingContent.innerHTML = `
      <p class="section-kicker">Before your first class</p>
      <h2 class="auth-title" id="bookingTitle">Health check</h2>
      <p class="booking-when">${esc(c.title)} · ${dateText} ${c.time}</p>
      <p class="muted">A few quick questions so your trainer can train you safely. Only you, your trainer and LEVEL-UP see your answers.</p>
      ${LevelUp.healthFormHtml()}`;
    bookingContent.querySelector("[data-health-form]").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.target;
      form.querySelector('button[type="submit"]').disabled = true;
      try { await LevelUp.saveHealthForm(form); renderClassDialog(); }
      catch (err) { form.querySelector(".form-error").textContent = err.message; form.querySelector('button[type="submit"]').disabled = false; }
    });
    return;
  }

  const full = LevelUp.classFull(c);
  const online = LevelUp.getPricing().onlinePayments && c.price > 0 && !full;
  bookingContent.innerHTML = `
    <p class="section-kicker">Group class</p>
    <h2 class="auth-title" id="bookingTitle">${full ? "Join the waitlist" : "Join this class"}</h2>
    ${head}
    <form class="auth-form" id="classForm">
      ${full ? `<p class="pay-note">This class is full. Join the waitlist: when someone signs out, you're in automatically and get a notification.</p>`
        : c.price > 0 ? `
      <fieldset class="pay-picker">
        <legend>Payment</legend>
        ${online ? `
          <label class="pay-option"><input type="radio" name="pay" value="online" checked>
            <span><strong>Pay online now</strong> <em class="pay-tag">Recommended</em><small>Bancontact, card or Payconiq · refunded automatically if the class doesn't go ahead</small></span></label>` : ""}
        <label class="pay-option"><input type="radio" name="pay" value="in_person" ${online ? "" : "checked"}>
          <span><strong>Pay at the class</strong><small>Cash or Payconiq to ${esc(t?.short || "your trainer")} when you arrive</small></span></label>
      </fieldset>` : ""}
      <p class="form-error" role="alert">${esc(message)}</p>
      <button type="submit" class="btn btn-primary btn-block" id="classSubmit">${full ? "Join the waitlist ▶" : online ? `Pay ${euro(c.price)} & sign up ▶` : "Sign up ▶"}</button>
    </form>
    <p class="auth-note"><span>${c.price > 0 ? `Free sign-out up to ${LevelUp.getPricing().classCancelHours} hours before.` : "Free class: sign out any time before the start."}</span> <span>You get a reminder before it starts, and the class chat opens for everyone who signed up.</span></p>`;
  const form = document.getElementById("classForm");
  form.addEventListener("change", () => {
    const pay = form.elements.pay ? form.querySelector("[name=pay]:checked")?.value : "in_person";
    document.getElementById("classSubmit").textContent = full ? "Join the waitlist ▶" : pay === "online" ? `Pay ${euro(c.price)} & sign up ▶` : "Sign up ▶";
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = document.getElementById("classSubmit");
    submit.disabled = true;
    submit.textContent = "Signing up…";
    const pay = full ? "in_person" : form.querySelector("[name=pay]:checked")?.value || "in_person";
    try {
      const done = await LevelUp.signupClass(c.id, pay);
      if (done.mine?.status === "awaiting_payment") {
        submit.textContent = "To the payment page…";
        try { await LevelUp.startPayment("class", done.mine.id); }
        catch (err) { renderClassDialog(`${err.message} Your place is held for a few minutes: try again or choose to pay at the class.`); }
        return;
      }
      showClassSignedUp(done);
    } catch (err) {
      renderClassDialog(err.message);
    }
  });
}

function showClassSignedUp(c) {
  const waiting = c.mine?.status === "waitlist";
  bookingContent.innerHTML = `
    <p class="section-kicker">Group class</p>
    <h2 class="auth-title" id="bookingTitle">${waiting ? "You're on the waitlist" : "You're in! 🎉"}</h2>
    <p class="booking-when">${esc(c.title)} · ${c.day.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} · ${c.time}</p>
    <p>${waiting
      ? `<span>Waitlist number <strong>${c.mine.waitPos}</strong>.</span> <span>When a place opens up you're in automatically and get a notification.</span>`
      : `<span>${c.taken} of ${c.capacity} places taken.</span> ${c.price > 0 && c.mine?.payStatus !== "paid" ? `<span>Pay <strong>${LevelUp.euro(c.price)}</strong> at the class.</span>` : ""} <span>You get a reminder before it starts.</span>`}</p>
    ${LevelUp.pushCalloutHtml("Get the reminder and the class chat on this phone.")}
    <div class="btn-row">
      ${!waiting && c.chatId ? `<a class="btn btn-small btn-primary" href="chat.html?t=${encodeURIComponent(c.chatId)}">💬 Group chat</a>` : ""}
      ${!waiting ? `<a class="btn btn-small" href="${classCalendarLink(c)}" target="_blank" rel="noopener">Add to Google Calendar</a>` : ""}
      <button type="button" class="btn btn-ghost btn-small" data-close-dialog>Back to schedule</button>
    </div>`;
  pendingClass = null;
}

// When a guest logs in from the booking dialog, reopen the slot they picked
let reopenAfterLogin = false;

// Closing the login dialog without logging in forgets the pending slot
document.addEventListener("close", (event) => {
  if (event.target !== bookingDialog && event.target.returnValue !== "success" && !LevelUp.getPlayer()) reopenAfterLogin = false;
}, true);

bookingDialog.addEventListener("click", (event) => {
  if (event.target === bookingDialog || event.target.closest("[data-close], [data-close-dialog]")) {
    reopenAfterLogin = false;
    forgetSlot(); // closed by hand: the hour is no longer kept
    bookingDialog.close();
  } else if (event.target.closest("[data-auth-open]")) {
    reopenAfterLogin = true;
    bookingDialog.close(); // the login dialog opens next
  }
});

// ---------- Trainer stats on the team cards ----------
function availabilityText(trainer) {
  // Open hours in the next 4 weeks, grouped per weekday
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const perDay = new Map();
  const now = new Date();
  for (let i = 0; i < LevelUp.BOOKING_WEEKS_AHEAD * 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const hours = LevelUp.trainerHours(trainer.id, dateKey(d));
    if (hours.length && !perDay.has(d.getDay())) perDay.set(d.getDay(), [hours[0], hours[hours.length - 1] + 1]);
  }
  if (!LevelUp.trainerAvailable(trainer.id)) return "Away for now";
  if (!perDay.size) return "Open hours coming soon";
  return [...perDay.entries()]
    .sort((a, b) => ((a[0] + 6) % 7) - ((b[0] + 6) % 7))
    .map(([day, [from, to]]) => `${names[day]} ${pad(from)}:00–${pad(to)}:00`)
    .join(" · ");
}

// Bookable hours of a trainer in the coming 7 days (shown on the team card's photo)
function freeSpotsThisWeek(trainerId) {
  const now = new Date();
  let n = 0;
  for (let i = 0; i < 7; i++) {
    const key = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i));
    LevelUp.trainerHours(trainerId, key).forEach((hour) => {
      if (!LevelUp.slotBlocker(key, hour, now) && !LevelUp.findBooking(trainerId, key, hour)) n++;
    });
  }
  return n;
}
function renderTeamSpots() {
  document.querySelectorAll("[data-team-spots]").forEach((el) => {
    if (!LevelUp.isReady()) { el.hidden = true; return; }
    const id = el.dataset.teamSpots;
    const away = !LevelUp.trainerAvailable(id);
    // the light on the card: green = takes bookings, grey = away for now (then no booking either)
    const card = el.closest(".team-card");
    if (card) {
      card.classList.toggle("coach-away", away);
      let light = card.querySelector(".team-light");
      if (!light) { light = document.createElement("span"); light.className = "team-light"; el.parentElement.appendChild(light); }
      light.innerHTML = LevelUp.coachLight(id, true);
      const book = card.querySelector("[data-book-trainer]");
      if (book) { // away: the button stays but leads nowhere (the tap explains why)
        book.classList.toggle("disabled", away); book.setAttribute("aria-disabled", String(away));
        if (away) book.removeAttribute("href"); else book.setAttribute("href", "#schedule");
      }
    }
    el.classList.toggle("away", away);
    if (away) { el.hidden = true; return; } // the light on the card already says "Away for now"
    const n = freeSpotsThisWeek(id);
    el.hidden = false;
    el.classList.toggle("full", n === 0);
    el.classList.toggle("few", n > 0 && n <= 3);
    el.textContent = n === 0 ? "Fully booked this week" : n <= 3 ? `Only ${n} spot${n === 1 ? "" : "s"} left this week` : `${n} open hours this week`;
  });
  syncTeamCards();
  sortTeam();
}

// The texts on a coach card follow the trainer: a card that was built earlier (or stands in the page itself) takes
// the name, title and specialties the admin gave it in Admin → Team.
function syncTeamCards() {
  document.querySelectorAll('#team .team-grid > .team-card[id^="team-"]').forEach((card) => {
    const t = LevelUp.trainerById(card.id.slice(5));
    if (!t || !(t.dynamic || t.edited)) return; // one of the first trainers, never changed: the page's own texts stand
    const chips = String(t.specialties || "").split(/[,·]/).map((x) => x.trim()).filter(Boolean).slice(0, 4);
    const sig = JSON.stringify([t.name, t.role, chips]);
    if (card.dataset.texts === sig) return;
    card.dataset.texts = sig;
    const role = card.querySelector(".team-role"), name = card.querySelector(".team-body h3"), list = card.querySelector(".team-chips");
    if (role) {
      role.dataset.own = role.dataset.own ?? role.textContent; // the title is unchanged: the page's own line stands ("Head coach · Founder")
      role.textContent = !t.dynamic && t.role === t.codeRole ? role.dataset.own : t.role;
    }
    if (name) name.textContent = t.name;
    card.querySelector("img.team-photo")?.setAttribute("alt", t.name);
    if (list && !chips.length) list.remove();
    else if (list) list.innerHTML = chips.map((c) => `<li>${esc(c)}</li>`).join("");
    else if (name && chips.length) name.insertAdjacentHTML("afterend", `<ul class="team-chips">${chips.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>`);
    const book = card.querySelector("[data-book-trainer]");
    if (book) book.textContent = `Book ${t.short}`;
  });
}

// Level 3: the cards sort themselves, so nobody has to look for who can take them. Active coaches first, the
// highest level and XP in front; who is away for now goes to the back (before the "coach wanted" card).
function sortTeam() {
  const grid = document.querySelector("#team .team-grid");
  if (!grid || !LevelUp.isReady()) return;
  const recruit = [...grid.children].find((c) => c.classList.contains("team-card-recruit") && c.dataset.loopClone !== "1") || null;
  const cards = [...grid.children].filter((c) => c.dataset.loopClone !== "1" && c.id.startsWith("team-") && LevelUp.trainerById(c.id.slice(5)));
  const rank = (card) => {
    const id = card.id.slice(5);
    const s = LevelUp.trainerStats(id);
    return [LevelUp.trainerAvailable(id) ? 1 : 0, s.level, s.into];
  };
  const sorted = cards.map((card, i) => ({ card, i, r: rank(card) }))
    .sort((a, b) => b.r[0] - a.r[0] || b.r[1] - a.r[1] || b.r[2] - a.r[2] || a.i - b.i).map((x) => x.card);
  if (sorted.every((card, i) => card === cards[i])) return; // already in order: leave the row (and its swipe) alone
  sorted.forEach((card) => grid.insertBefore(card, recruit));
}

function renderTrainerStats() {
  document.querySelectorAll("[data-trainer-stats]").forEach((el) => {
    const trainer = LevelUp.trainerById(el.dataset.trainerStats);
    const s = LevelUp.trainerStats(trainer.id);
    el.innerHTML = `
      <div class="trainer-level">
        <span class="rank-badge" data-tier="${LevelUp.RANKS.indexOf(s.rank)}">LVL ${s.level} · ${s.rank.title}</span>
        <span class="muted">${s.sessions} session${s.sessions === 1 ? "" : "s"} · ${s.clients} player${s.clients === 1 ? "" : "s"}</span>
      </div>
      <div class="mini-xp wide" aria-hidden="true"><i style="width:${s.pct.toFixed(1)}%"></i></div>
      <p class="trainer-availability">🕒 ${LevelUp.isReady() ? availabilityText(trainer) : "Loading…"}</p>`;
  });
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("[data-book-trainer]");
  if (!link) return;
  if (!LevelUp.trainerAvailable(link.dataset.bookTrainer)) { // away: nothing to book
    event.preventDefault();
    LevelUp.toast({ title: "Away for now", text: `${LevelUp.trainerById(link.dataset.bookTrainer)?.short || "This coach"} takes no bookings at the moment. Pick another coach.`, icon: "⏸" });
    return;
  }
  activeTrainer = link.dataset.bookTrainer;
  weekPicked = false; // "Book Filip": jump to Filip's first week with open hours
  renderFilter();
  renderBoard();
});

// ---------- Team: cards for trainers approved via the admin dashboard ----------
function renderDynamicTeam() {
  const grid = document.querySelector("#team .team-grid");
  const recruit = grid?.querySelector(".team-card-recruit");
  if (!grid || !recruit) return;
  TRAINERS.filter((t) => t.dynamic && !document.getElementById(`team-${t.id}`)).forEach((t) => {
    const card = document.createElement("article");
    card.className = "team-card";
    card.id = `team-${t.id}`;
    card.style.setProperty("--c", t.color);
    const chips = String(t.specialties || "").split(/[,·]/).map((x) => x.trim()).filter(Boolean).slice(0, 4);
    card.innerHTML = `
      <div class="team-photo-wrap">${t.img && t.img !== t.defaultImg
        ? `<img src="${esc(t.img)}" alt="${esc(t.name)}" class="team-photo" loading="lazy">`
        : `<div class="team-photo team-photo-new" aria-hidden="true"><span>${esc(t.short.charAt(0).toUpperCase())}</span></div>`}<span class="team-spots" data-team-spots="${t.id}" hidden></span></div>
      <div class="team-body">
        <p class="team-role">${esc(t.role)}</p>
        <h3>${esc(t.name)}</h3>
        ${chips.length ? `<ul class="team-chips">${chips.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}
        <div class="trainer-stats" data-trainer-stats="${t.id}"></div>
        <div class="btn-row team-actions">
          <a href="#schedule" class="btn btn-small btn-primary" data-book-trainer="${t.id}">Book ${esc(t.short)}</a>
          <button type="button" class="btn btn-small btn-ghost btn-chat" data-chat-trainer="${t.id}">Chat</button>
        </div>
      </div>`;
    grid.insertBefore(card, recruit);
  });
  document.getElementById("recruitTitle").textContent = `Coach #${TRAINERS.length + 1}?`;
  document.getElementById("trainerCount").textContent = TRAINERS.length;
}

// ---------- High scores: arcade board with a podium, all time or this month ----------
let hsPeriod = "all";
const HS_MAX = 200;    // the board lists everyone, up to this many (the server sends no more)
const HS_VISIBLE = 8;  // rows in sight below the podium; the rest by scrolling
const HS_MEDALS = ["#ffd23f", "#c9d1d9", "#cd7f32"];
// Confetti over the number one of the podium: a fixed set of pieces (place, colour, speed, start), so it looks the
// same on every draw and never jumps. Pure CSS (see .hs-confetti); off with "reduce motion".
const HS_CONFETTI = (() => {
  const colors = ["var(--gold)", "var(--green-bright)", "#ff7eb6", "#5ac8fa", "#ffffff"];
  const pieces = Array.from({ length: 16 }, (_, k) => {
    const x = 4 + ((k * 37) % 90);              // % from the left, spread over the width
    const t = 2.6 + ((k * 7) % 9) * 0.2;        // seconds for one fall
    const d = -((k * 11) % 16) * 0.27;          // negative start: already falling when it appears
    const dx = ((k * 13) % 9 - 4) * 5;          // px of drift sideways
    const w = 5 + (k % 3) * 2, h = k % 2 ? 5 : 9;
    return `<i style="--x:${x}%;--t:${t.toFixed(1)}s;--d:${d.toFixed(2)}s;--dx:${dx}px;--w:${w}px;--h:${h}px;--c:${colors[k % colors.length]}"></i>`;
  }).join("");
  return `<span class="hs-confetti" aria-hidden="true">${pieces}</span>`;
})();
const HS_ROW_COLORS = ["#4dd4ff", "#ff7eb6", "#7cff6b", "#ffd23f", "#b46cff"];
const HS_TIER_COLORS = ["#5ee6a8", "#5ab0ff", "#b18cff", "#ff9a4d", "#ff6b9d", "#ffcf5a"]; // Rookie … Legend
// 4TH in English; Dutch has one ending ("4e"), so it is written here and not looked up in i18n-nl.js
const ordinal = (n) => (window.LEVELUP_LANG === "nl" ? `${n}e` : `${n}${n % 100 >= 11 && n % 100 <= 13 ? "TH" : ["TH", "ST", "ND", "RD"][n % 10] || "TH"}`);

// Player of the Month: last month's winner of the "This month" board (crowned on the 1st)
const potmTag = (r) => r.potm ? ` <span class="hs-potm-tag" title="Player of the Month">👑 POTM</span>` : "";
function renderPotm() {
  const box = document.getElementById("hsPotm");
  const w = LevelUp.getPlayerOfMonth?.();
  if (!box) return;
  box.hidden = !w;
  if (!w) return;
  const month = new Date(w.month + "T12:00:00").toLocaleDateString("en-GB", { month: "short" });
  box.innerHTML = `
    <span class="hs-potm-av-wrap" data-profile="${esc(w.userId || "")}"><span class="hs-potm-av">${w.avatarUrl ? `<img src="${esc(w.avatarUrl)}" alt="" loading="lazy" decoding="async">` : esc(w.name.trim().charAt(0).toUpperCase())}</span>${LevelUp.likeHtml(w)}</span>
    <span class="hs-potm-text"><small>👑 Player of the Month</small><b>${esc(w.name)}${w.isMe ? " (you!)" : ""}</b></span>
    <span class="hs-potm-xp">${Number(w.xp).toLocaleString("en-US")} XP<small>in ${esc(month)}</small></span>`;
}

// The home page on a phone points to the high scores with the top 3 of all time (index.html #homeLinks)
function renderHomeTop() {
  const box = document.getElementById("homeTop");
  if (!box || !LevelUp.isReady()) return;
  const rows = (LevelUp.getLeaderboard("all") || []).filter((r) => r.place <= 3).slice(0, 3);
  box.innerHTML = rows.length ? rows.map((r, i) => `
    <span class="home-top-row">
      <i class="home-top-place" style="--m:${HS_MEDALS[i]}">${r.place}</i>
      <span class="home-top-av">${r.avatarUrl ? `<img src="${esc(r.avatarUrl)}" alt="" loading="lazy" decoding="async">` : esc(r.name.trim().charAt(0).toUpperCase())}</span>
      <span class="home-top-name">${esc(r.name)}</span>
      <span class="home-top-xp">${r.xp.toLocaleString("en-US")} XP</span>
    </span>`).join("") : `<span class="home-top-empty">No scores yet. Claim the #1 spot!</span>`;
}

function renderHighScores() {
  const list = document.getElementById("hsList");
  const podium = document.getElementById("hsPodium");
  const foot = document.getElementById("hsFoot");
  if (!list || !LevelUp.isReady()) return;
  document.querySelectorAll("[data-hs-period]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.hsPeriod === hsPeriod)));
  renderPotm();
  const rows = LevelUp.getLeaderboard(hsPeriod);
  if (!rows) {
    podium.innerHTML = "";
    list.innerHTML = `<li class="hs-empty">Loading…</li>`;
    return;
  }
  const player = LevelUp.getPlayer();
  const top = rows.filter((r) => r.place <= HS_MAX);
  const me = rows.find((r) => r.isMe);
  const level = (r) => LevelUp.progress(r.totalXp).level;
  const score = (r) => r.xp.toLocaleString("en-US");

  if (!top.length) {
    podium.innerHTML = "";
    list.innerHTML = `<li class="hs-empty">${hsPeriod === "month" ? "No XP earned this month yet. Book a session and take the #1 spot!" : "No scores yet. Create your player and claim the #1 spot!"}</li>`;
  } else {
    // podium: 2nd · 1st · 3rd
    podium.innerHTML = [1, 0, 2].filter((i) => top[i]).map((i) => {
      const r = top[i];
      return `
        <div class="hs-pod p${i + 1} ${r.isMe ? "me" : ""}" data-profile="${esc(r.userId || "")}" title="${esc(r.name)}">${i === 0 ? HS_CONFETTI : ""}
          <div class="hs-pod-av ${r.avatarUrl ? "photo" : ""}" style="--m:${HS_MEDALS[i]}">${i === 0 ? `<span class="hs-crown" aria-hidden="true">👑</span>` : ""}${r.avatarUrl ? `<img src="${esc(r.avatarUrl)}" alt="" loading="lazy" decoding="async">` : esc(r.name.trim().charAt(0).toUpperCase())}${LevelUp.likeHtml(r, "big")}</div>
          <span class="hs-pod-name">${esc(r.name)}${r.isMe ? ` <span class="hs-you">You</span>` : ""}</span>
          <span class="hs-pod-score">${score(r)}</span>
          <span class="hs-pod-lvl">LVL ${level(r)}</span>
          <div class="hs-pod-block" style="--m:${HS_MEDALS[i]}">${r.place}</div>
        </div>`;
    }).join("");
    const row = (r, k) => {
      const tier = LevelUp.RANKS.indexOf(LevelUp.progress(r.totalXp).rank);
      return `
        <li class="hs-row ${r.isMe ? "me" : ""}" style="--c:${HS_ROW_COLORS[k % HS_ROW_COLORS.length]};--tier:${HS_TIER_COLORS[tier] || HS_TIER_COLORS[0]}">
          <span class="hs-rank">${r.isMe ? `<b aria-hidden="true">▶</b>` : ""}${ordinal(r.place)}</span>
          <span class="hs-name" data-profile="${esc(r.userId || "")}"><span class="hs-av">${r.avatarUrl ? `<img class="hs-face" src="${esc(r.avatarUrl)}" alt="" loading="lazy" decoding="async">` : `<i aria-hidden="true">${esc(r.name.trim().charAt(0).toUpperCase())}</i>`}${LevelUp.likeHtml(r, "small")}</span><span>${esc(r.name)}</span>${potmTag(r)}${r.isMe ? `<span class="hs-you">You</span>` : ""}</span>
          <span class="hs-lvl">${level(r)}</span>
          <span class="hs-score">${score(r)}</span>
        </li>`;
    };
    list.innerHTML = top.slice(3).map(row).join("")
      + (me && me.place > HS_MAX ? `<li class="hs-gap" aria-hidden="true">···</li>${row(me, 0)}` : "");
    list.classList.toggle("hs-scroll", top.length - 3 > HS_VISIBLE); // more players than fit: the list scrolls
  }

  let msg;
  if (!player) {
    msg = `<button type="button" class="link-btn" data-auth-open="signup">Create your profile</button> to get on the board.`;
  } else if (player.trainerId) {
    msg = "You're a trainer: your level shows on your team card.";
  } else if (player.showOnLeaderboard === false) {
    msg = `You're hidden from the high scores. <a href="profile.html#account" class="text-link">Change this</a>.`;
  } else if (!me) {
    msg = hsPeriod === "month" ? "Earn XP this month to get on the board." : "";
  } else {
    const ahead = rows.filter((r) => r.place < me.place).pop();
    msg = `You're <b>#${me.place}</b>${ahead ? ` · <b>${(ahead.xp - me.xp + 1).toLocaleString("en-US")} XP</b> to pass ${esc(ahead.name)}` : " · You're the champion! 👑"}`;
  }
  foot.innerHTML = `<span class="hs-next">${msg}</span><a href="#schedule" class="hs-coin">Book a session ▸ +${LevelUp.SESSION_XP} XP</a>`;
}

document.addEventListener("click", async (event) => {
  const tab = event.target.closest("[data-hs-period]");
  if (!tab || tab.dataset.hsPeriod === hsPeriod) return;
  hsPeriod = tab.dataset.hsPeriod;
  renderHighScores();
  if (!LevelUp.getLeaderboard(hsPeriod)) {
    await LevelUp.loadLeaderboard(hsPeriod);
    renderHighScores();
  }
});

function renderAll() {
  renderDynamicTeam();
  renderHighScores();
  renderHomeTop();
  renderBoard();
  renderQuestBoard();
  renderTrainerStats();
  renderTeamSpots();
}

document.addEventListener("levelup:change", () => {
  renderFilter();
  renderAll();
  if (reopenAfterLogin && LevelUp.getPlayer() && (pendingSlot || pendingClass)) {
    reopenAfterLogin = false;
    resumed = true; forgetSlot();
    if (pendingClass) renderClassDialog(); else renderBookingDialog();
    bookingDialog.showModal();
  } else if (LevelUp.getPlayer() && !resumed) {
    resumeSlot();
  } else if (bookingDialog.open && pendingClass && !bookingDialog.querySelector("form :focus")) {
    renderClassDialog(); // live counts while the dialog is open
  }
});

document.getElementById("noticeText").textContent = `Closed: book at least ${LevelUp.BOOKING_NOTICE_HOURS} hours ahead`;
renderFilter();
renderAll();

// ---------- Price list (from the server's prices) ----------
function renderPriceList() {
  const el = document.getElementById("priceList");
  if (!el) return;
  const p = LevelUp.getPricing();
  const euro = LevelUp.euro;
  const best = [...p.packs].sort((a, b) => a.price / a.size - b.price / b.size)[0];
  el.innerHTML = [
    { tag: "First session", price: p.introPrice > 0 ? euro(p.introPrice) : "Free", note: "Try any trainer, 1:1", featured: true },
    { tag: "1:1 session", price: euro(p.price), note: "1 hour with your trainer" },
    { tag: "Duo session", price: euro(p.duoPrice), note: "Train with a friend, 1 hour" },
    best && { tag: `${best.size}-session pack`, price: euro(best.price), note: `${euro(best.price / best.size)} per session` }
  ].filter(Boolean).map((c) => `
    <li class="price-card${c.featured ? " featured" : ""}"><span class="price-tag">${c.tag}</span><strong>${c.price}</strong><span>${c.note}</span></li>`).join("")
    + `<li class="price-loyalty"><span aria-hidden="true">🎁</span><span><strong>Loyalty reward:</strong> every ${LevelUp.LOYALTY_SESSIONS} sessions your next 1:1 is free. Plus a free session at the Champion and Legend ranks.</span></li>`;
}
renderPriceList();
document.addEventListener("levelup:change", renderPriceList);

// ---------- For member.html (a coach's page): the same board and booking window, for that one trainer ----------
window.LevelUpSchedule = {
  showTrainer(id) {
    activeTrainer = id;
    weekPicked = false;
    listDay = null;
    renderFilter();
    renderAll();
  },
  openClass,
  refresh: renderAll
};
