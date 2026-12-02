/* aroclin behaviour. Content lives in data.js. */

const STORAGE_KEYS = {
  appointments: "carewell_appointments",
  enquiries: "carewell_enquiries"
};

const state = {
  specialty: "All",
  group: "All",
  location: "All",
  availability: "All",
  fee: "All",
  gender: "All",
  query: "",
  selectedSlot: "",
  activeTrigger: null,
  lastBooking: null,
  rescheduleId: null,
  openReviews: ""
};

const $ = (selector) => document.querySelector(selector);

const { escapeHtml, toISODate, readJson, writeJson, showToast, refreshIcons } = window.CareWellCore;

function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00`);
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

function formatDate(iso) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short"
  });
}

function formatSlot(slot) {
  const [hourValue, minute] = slot.split(":").map(Number);
  const suffix = hourValue >= 12 ? "PM" : "AM";
  const hour = hourValue % 12 || 12;
  return `${hour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

function formatInr(amount) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(amount);
}

function initials(name) {
  const parts = name.replace(/^Dr\.\s*/i, "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase();
}

function doctorPortraitSvg(doctor) {
  const isFemale = doctor.gender === "Female";
  if (isFemale) {
    return `<img src="assets/doctor-female.jpg" alt="Portrait of ${escapeHtml(doctor.name)}" class="h-14 w-14 rounded-2xl border border-sky-200 object-cover shadow-xs shrink-0" loading="lazy">`;
  }
  const coatColor = "#0B4F6C";
  const hairColor = "#0F172A";
  const badge = initials(doctor.name);
  return `
    <svg viewBox="0 0 64 64" class="h-14 w-14 rounded-2xl border border-sky-200 shadow-xs shrink-0" role="img" aria-label="Portrait of ${escapeHtml(doctor.name)}">
      <defs>
        <linearGradient id="bg-${escapeHtml(doctor.id)}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#F0F7FF"/>
          <stop offset="100%" stop-color="#A7F3D0"/>
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#bg-${escapeHtml(doctor.id)})"/>
      <path d="M12 64c2-13 10-19 20-19s18 6 20 19z" fill="${coatColor}"/>
      <path d="M25 45l7 11 7-11z" fill="#FFFFFF"/>
      <circle cx="32" cy="27" r="11" fill="#FDE68A"/>
      <path d="${isFemale ? "M20 27c0-9 5-14 12-14s12 5 12 14c-2-5-6-7-12-7s-10 2-12 7z" : "M21 25c0-8 5-12 11-12s11 4 11 12c-3-4-7-5-11-5s-8 1-11 5z"}" fill="${hairColor}"/>
      <text x="54" y="14" text-anchor="end" font-size="8" font-weight="700" fill="#0B4F6C" font-family="Inter, sans-serif">${badge}</text>
    </svg>`;
}

function doctorById(id) {
  return CareWellData.doctors.find((doctor) => doctor.id === id) || null;
}

function isClosed(iso) {
  return CareWellData.clinic.closedWeekdays.includes(new Date(`${iso}T00:00:00`).getDay());
}

function isPastDate(iso) {
  return iso < toISODate(new Date());
}

function isPastSlot(iso, slot) {
  if (iso !== toISODate(new Date())) return false;
  const [hour, minute] = slot.split(":").map(Number);
  const now = new Date();
  return hour < now.getHours() || (hour === now.getHours() && minute <= now.getMinutes());
}

function nextOpenDate(fromIso) {
  let cursor = new Date(`${fromIso}T00:00:00`);
  for (let i = 0; i < 21; i += 1) {
    const iso = toISODate(cursor);
    const hasSlot = CareWellData.clinic.slots.some((slot) => !isPastSlot(iso, slot));
    if (!isClosed(iso) && hasSlot) return iso;
    cursor.setDate(cursor.getDate() + 1);
  }
  return fromIso;
}

/* Appointments & enquiries local fallback cache helpers live in CareWellCore. */

function getAppointments() {
  const rows = readJson(STORAGE_KEYS.appointments, []);
  return Array.isArray(rows) ? rows : [];
}

function setAppointments(rows) {
  writeJson(STORAGE_KEYS.appointments, rows);
}

function activeAppointments() {
  return getAppointments().filter((row) => row.status === "booked" || row.status === "confirmed");
}

function takenSlots(doctorId, iso) {
  const taken = new Set();
  activeAppointments().forEach((row) => {
    if (row.doctorId === doctorId && row.date === iso) taken.add(row.slot);
  });
  return taken;
}

function getBlocks() {
  const rows = readJson("carewell_blocks", []);
  return Array.isArray(rows) ? rows : [];
}

function setBlocks(rows) {
  writeJson("carewell_blocks", rows);
}

function isSlotBlocked(doctorId, iso, slot) {
  return getBlocks().some((row) => row.doctorId === doctorId && row.date === iso && (!row.slot || row.slot === slot));
}

function seatCount(doctorId, iso, slot, ignoreId) {
  const live = getAppointments().filter((row) => (
    row.id !== ignoreId
    && row.doctorId === doctorId
    && row.date === iso
    && row.slot === slot
    && row.status !== "cancelled"
  )).length;
  const load = (CareWellData.clinic.slotLoad?.[doctorId] || {})[slot] || 0;
  return live + load;
}

function seatsLeft(doctorId, iso, slot, ignoreId) {
  if (isSlotBlocked(doctorId, iso, slot)) return 0;
  const capacity = CareWellData.clinic.slotCapacity || 4;
  return Math.max(0, capacity - seatCount(doctorId, iso, slot, ignoreId));
}

function hasOpenSeat(doctor, iso) {
  if (!doctor || isClosed(iso)) return false;
  return CareWellData.clinic.slots.some((slot) => !isPastSlot(iso, slot) && seatsLeft(doctor.id, iso, slot) > 0);
}

/* TODO: WhatsApp Business API — queue this outbox to the message template
   endpoint instead of keeping it in LocalStorage. */
function pushOutbox(entry) {
  const rows = readJson("carewell_outbox", []);
  rows.unshift(entry);
  writeJson("carewell_outbox", rows.slice(0, 40));
  if (window.CareWellSystem) window.CareWellSystem.refresh();
}

function phoneDigits(value) {
  return window.CareWellCore?.normalizePhone
    ? window.CareWellCore.normalizePhone(value)
    : String(value || "").replace(/\D/g, "");
}

function validPhone(value) {
  return /^\d{10}$/.test(value);
}

function renderNav() {
  const linkHtml = CareWellData.nav.map((item) => {
    const count = item.count ? ' <span class="booking-count rounded-full bg-mint px-2 py-0.5 text-xs text-tealbrand font-bold">0</span>' : "";
    return `<a href="${item.href}" class="inline-flex items-center gap-1 whitespace-nowrap hover:text-tealbrand text-xs font-semibold px-2 py-1 rounded-lg transition" data-nav-link>${item.label}${count}</a>`;
  }).join("");

  $("#desktop-nav").innerHTML = linkHtml;
  $("#mobile-menu").innerHTML = `
    <div class="flex flex-col gap-1 text-sm font-medium text-slate-700">
      ${CareWellData.nav.map((item) => {
        const count = item.count ? ' <span class="booking-count rounded-full bg-mint px-2 py-0.5 text-xs text-tealbrand font-bold">0</span>' : "";
        return `<a href="${item.href}" class="rounded-xl px-3 py-2.5 hover:bg-mint flex items-center justify-between" data-nav-link>${item.label}${count}</a>`;
      }).join("")}
      <div class="pt-2 mt-1 border-t border-slate-100 flex flex-col gap-2">
        <button type="button" onclick="window.CareWellAuth ? window.CareWellAuth.openModal('patient', 'login') : window.location.href='/login'" class="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-tealbrand text-xs font-semibold text-white shadow-2xs">
          <span class="icon icon-key"></span> Login / Sign Up (Patient, Doctor, Admin)
        </button>
        <a href="/login" class="inline-flex h-9 items-center justify-center gap-2 rounded-xl bg-mint border border-sky-200 text-xs font-semibold text-tealbrand">
          <span class="icon icon-shield"></span> All Roles Gateway
        </a>
        <button type="button" data-open-booking class="inline-flex h-11 items-center justify-center rounded-xl border border-sky-200 bg-white text-xs font-semibold text-tealbrand">Book Appointment</button>
      </div>
    </div>`;
}

function updateHeaderBrand(name) {
  const cleanName = String(name || "").trim();
  const brandName = $("#brand-name");
  if (brandName) brandName.textContent = cleanName;
  const useAroclinLogo = cleanName.toLowerCase() === "aroclin";
  $("#brand-logo-image")?.classList.toggle("hidden", !useAroclinLogo);
  $("#brand-logo-image-dark")?.classList.toggle("hidden", !useAroclinLogo);
  $("#brand-copy")?.classList.toggle("hidden", useAroclinLogo);
}

function renderHero() {
  const { hero, clinic } = CareWellData;
  updateHeaderBrand(clinic.shortName);
  $("#hero-kicker").textContent = hero.kicker;
  $("#hero-title").textContent = hero.title;
  $("#hero-emphasis").textContent = hero.titleEmphasis;
  $("#hero-body").textContent = hero.body;
  $("#hero-primary").textContent = hero.primaryCta;
  $("#hero-secondary").textContent = hero.secondaryCta;
  $("#hero-call-label").textContent = hero.callCta;
  $("#hero-call").href = `tel:+91${clinic.phone}`;
  const heroWa = $("#hero-whatsapp");
  if (heroWa) {
    heroWa.href = whatsappUrl("Hello, I would like to book an OPD appointment slot at aroclin.");
  }

  const fees = CareWellData.doctors.map((doctor) => doctor.fee);
  const minFee = Math.min(...fees);
  const stats = [
    [`${CareWellData.doctors.length} doctors`, "OPD panel"],
    ["Mon–Sat", "Sunday: closed"],
    [`From ${formatInr(minFee)}`, "Consultation fee"]
  ];
  $("#trust-row").innerHTML = stats.map(([value, label]) => `
    <div class="rounded-2xl border border-sky-100 bg-white px-4 py-3">
      <dt class="text-xs font-medium text-slate-500">${label}</dt>
      <dd class="mt-1 font-display text-2xl text-slate-950">${value}</dd>
    </div>`).join("");

  $("#hours-list").innerHTML = clinic.hours.map((row) => `
    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs sm:text-sm">
      <dt class="whitespace-nowrap text-slate-500">${escapeHtml(row.days)}</dt>
      <dd class="text-right font-medium text-slate-800 whitespace-nowrap">${escapeHtml(row.time)}</dd>
    </div>`).join("");
}

function renderClinicStatus() {
  const today = toISODate(new Date());
  const status = $("#clinic-status");
  const copy = $("#next-slot-copy");
  if (!status || !copy) return;
  if (isClosed(today)) {
    status.textContent = "Closed on Sunday";
    const next = nextOpenDate(addDays(today, 1));
    copy.textContent = `The clinic reopens on ${formatDate(next)}. Select a doctor below to check live slots.`;
    return;
  }
  const sampleDoctor = CareWellData.doctors[0];
  if (!sampleDoctor) {
    status.textContent = "Clinic is open";
    copy.textContent = "Select a doctor and date to view live OPD availability.";
    return;
  }
  status.textContent = "Clinic is open";
  copy.textContent = `Checking live OPD slots for ${sampleDoctor.name}...`;
  fetch(`/api/doctors/${encodeURIComponent(sampleDoctor.id)}/slots?date=${encodeURIComponent(today)}`, { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data || !Array.isArray(data.slots)) {
        copy.textContent = `${sampleDoctor.name} OPD (${sampleDoctor.timing || "Mon–Sat"}) — open live booking to view slots.`;
        return;
      }
      if (data.isOnLeave) {
        copy.textContent = `${sampleDoctor.name} is currently on OPD leave. Other clinic doctors remain open.`;
        return;
      }
      if (data.isClosedDay) {
        status.textContent = "OPD closed today";
        copy.textContent = `Check another date or specialist below for upcoming OPD slots.`;
        return;
      }
      const openSlots = data.slots.filter((item) => item.isAvailable && !isPastSlot(today, item.slot));
      if (openSlots.length > 0) {
        copy.textContent = `${sampleDoctor.name} has a slot available today at ${formatSlot(openSlots[0].slot)}.`;
      } else {
        const anyFutureToday = data.slots.some((item) => !isPastSlot(today, item.slot));
        if (!anyFutureToday) {
          status.textContent = "Today's morning/OPD window ended";
          copy.textContent = `Check tomorrow or another specialist for the next open slot.`;
        } else {
          copy.textContent = "Today's slots for this doctor are filled. Check tomorrow or choose another doctor.";
        }
      }
    })
    .catch(() => {
      copy.textContent = `${sampleDoctor.name} OPD — choose a doctor and date to view available slots.`;
    });
}

function renderServices() {
  $("#service-grid").innerHTML = CareWellData.services.map((service) => `
    <article class="ux-card-hover flex h-full flex-col rounded-2xl border border-sky-100 bg-white p-6 shadow-sm">
      <span class="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-mint text-tealbrand">
        <span class="icon icon-stethoscope text-tealbrand"></span>
      </span>
      <h3 class="mt-4 font-display text-2xl text-slate-950">${escapeHtml(service.title)}</h3>
      <p class="mt-2 flex-1 text-sm leading-6 text-slate-600">${escapeHtml(service.text)}</p>
      <button type="button" data-jump-specialty="${escapeHtml(service.specialty)}" class="mt-5 inline-flex min-h-[48px] items-center gap-2 text-sm font-semibold text-tealbrand hover:text-teal-700 transition">
        Meet Our Doctors <span class="icon icon-arrow-right"></span>
      </button>
    </article>`).join("");
}

function doctorBadge(doctor) {
  const today = toISODate(new Date());
  if (isClosed(today)) return CareWellData.messages.closedToday;
  const future = CareWellData.clinic.slots.filter((slot) => !isPastSlot(today, slot));
  if (!future.length) return CareWellData.messages.dayFinished;
  const free = future.filter((slot) => seatsLeft(doctor.id, today, slot) > 0);
  return free.length ? CareWellData.messages.slotsOpen : CareWellData.messages.slotsFull;
}

function renderPackages() {
  const box = $("#package-grid");
  if (!box || !Array.isArray(CareWellData.packages)) return;
  box.innerHTML = CareWellData.packages.map((pkg) => `
    <article class="ux-card-hover flex h-full flex-col rounded-2xl border border-sky-200 bg-white p-6 shadow-sm">
      <div class="flex items-start justify-between gap-2">
        <h4 class="font-display text-xl font-semibold text-slate-950">${escapeHtml(pkg.title)}</h4>
        <div class="text-right shrink-0">
          <span class="block text-lg font-bold text-tealbrand">${formatInr(pkg.price)}</span>
          <span class="block text-[11px] line-through text-slate-400">${formatInr(pkg.mrp)}</span>
        </div>
      </div>
      <p class="mt-2 flex-1 text-xs leading-5 text-slate-600">${escapeHtml(pkg.tests)}</p>
      <p class="mt-2 text-[11px] font-semibold text-tealbrand mb-4">${escapeHtml(pkg.turnaround)}</p>
      <button type="button" data-book-package="${escapeHtml(pkg.title)}" data-doctor="${escapeHtml(pkg.doctorId)}" class="mt-auto pt-0 inline-flex min-h-[48px] w-full items-center justify-center rounded-full bg-mint border border-sky-200 text-xs font-bold text-tealbrand hover:bg-sky-100 transition">
        Book Package · ${formatInr(pkg.price)}
      </button>
    </article>`).join("");
}

function renderFilters() {
  const groups = ["All", "General", "Pediatrics", "Skin", "Dental", "ENT", "Ortho", "Cardiology", "Gynecology"];
  $("#doctor-filters").innerHTML = groups.map((group) => {
    const selected = group === state.group;
    return `<button type="button" role="tab" aria-selected="${selected}" data-group="${escapeHtml(group)}" class="finder-chip shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${selected ? "bg-tealbrand text-white" : "border border-sky-200 bg-white text-slate-700"}">${escapeHtml(group)}</button>`;
  }).join("");
  document.querySelectorAll(".finder-chip").forEach((chip) => {
    const key = chip.dataset.group ? "group" : chip.dataset.location ? "location" : chip.dataset.availability ? "availability" : chip.dataset.fee ? "fee" : "";
    if (!key) return;
    const on = chip.dataset[key] === state[key];
    chip.classList.toggle("bg-tealbrand", on);
    chip.classList.toggle("text-white", on);
    chip.classList.toggle("border-sky-200", !on);
    chip.classList.toggle("bg-white", !on);
    chip.classList.toggle("text-slate-700", !on);
  });
}

function nextSlotLabel(doctor) {
  let cursor = toISODate(new Date());
  for (let day = 0; day < 14; day += 1) {
    if (!isClosed(cursor)) {
      const slot = CareWellData.clinic.slots.find((item) => !isPastSlot(cursor, item) && seatsLeft(doctor.id, cursor, item) > 0);
      if (slot) return `${formatDate(cursor)}, ${formatSlot(slot)}`;
    }
    cursor = addDays(cursor, 1);
  }
  return "No slots available";
}

function filteredDoctors() {
  const query = state.query.trim().toLowerCase();
  const today = toISODate(new Date());
  const tomorrow = addDays(today, 1);
  return CareWellData.doctors.filter((doctor) => {
    if (state.group !== "All" && doctor.group !== state.group) return false;
    if (state.location === "Near Me" && doctor.location !== CareWellData.clinic.nearLocation) return false;
    if (state.location !== "All" && state.location !== "Near Me" && doctor.location !== state.location) return false;
    if (state.fee === "under500" && doctor.fee > 500) return false;
    if (state.fee === "mid" && (doctor.fee < 500 || doctor.fee > 700)) return false;
    if (state.fee === "high" && doctor.fee <= 700) return false;
    if (state.gender === "Female" && doctor.gender !== "Female") return false;
    if (state.availability === "today" && !hasOpenSeat(doctor, today)) return false;
    if (state.availability === "tomorrow" && !hasOpenSeat(doctor, tomorrow)) return false;
    if (query && !`${doctor.name} ${doctor.specialty} ${doctor.group} ${(doctor.languages || []).join(" ")}`.toLowerCase().includes(query)) return false;
    return true;
  });
}

function renderDoctors() {
  const list = filteredDoctors();
  const empty = $("#doctor-empty");
  if (empty) {
    empty.textContent = "No doctors found for this filter. Please adjust your search criteria.";
    empty.classList.toggle("hidden", list.length > 0);
  }
  $("#doctor-grid").innerHTML = list.map((doctor) => {
    const onLeave = Boolean(doctor.isOnLeave);
    const todayIso = toISODate(new Date());
    const availToday = !onLeave && (typeof hasOpenSeat === "function" ? hasOpenSeat(doctor, todayIso) : true);
    const timingHint = onLeave
      ? "Currently on leave"
      : (doctor.timing || (availToday ? "Live OPD Slots Open" : "See Live Schedule"));
    const availBadge = onLeave
      ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">${escapeHtml(timingHint)}</span>`
      : availToday
        ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-mint text-tealbrand border border-sky-200"><span class="w-1.5 h-1.5 rounded-full bg-tealbrand"></span> ${escapeHtml(timingHint)}</span>`
        : `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">${escapeHtml(timingHint)}</span>`;
    return `
    <article class="ux-card-hover flex h-full flex-col rounded-3xl border border-sky-100 bg-white p-5 shadow-xs">
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-start gap-3">
          <div class="relative">
            ${doctorPortraitSvg(doctor)}
            <span class="absolute -bottom-1 -right-1 w-4 h-4 rounded-full ${availToday ? "bg-tealbrand" : "bg-amber-400"} border-2 border-white" title="${availToday ? "Available today" : "Next available tomorrow"}"></span>
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <h3 class="font-display text-xl leading-tight text-slate-950">${escapeHtml(doctor.name)}</h3>
              ${availBadge}
            </div>
            <p class="mt-0.5 text-xs font-semibold text-tealbrand">${escapeHtml(doctor.specialty)} · <span class="text-slate-500 font-normal">${escapeHtml(doctor.location || "Pune")}</span></p>
            <p class="text-[11px] font-medium text-slate-400 mt-0.5">${escapeHtml(doctor.qualifications)}${doctor.regNo ? ` · Reg: ${escapeHtml(doctor.regNo)}` : ""}</p>
          </div>
        </div>
        <span class="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
           ${doctor.rating || 4.8}
        </span>
      </div>

      <p class="mt-3 flex-1 text-xs leading-5 text-slate-600">${escapeHtml(doctor.bio)}</p>
      ${doctor.reviews && doctor.reviews.length > 0 ? `
        <div class="mt-2.5 rounded-2xl bg-sky-50/70 border border-sky-100 p-3 text-xs text-slate-700">
          <span class="text-amber-500 font-bold mr-1">★★★★★</span>
          <span class="italic">"${escapeHtml(doctor.reviews[0].text.slice(0, 90))}${doctor.reviews[0].text.length > 90 ? "..." : ""}"</span>
          <span class="block mt-1 font-semibold text-slate-500">— ${escapeHtml(doctor.reviews[0].name)} <span class="text-tealbrand font-bold not-italic text-[10px] ml-1">Verified OPD Visit</span></span>
        </div>
      ` : ""}

      <dl class="mt-3.5 grid grid-cols-2 gap-2 text-xs">
        <div class="rounded-2xl bg-mint/60 border border-sky-100/60 px-3 py-2">
          <dt class="text-[10px] uppercase font-semibold text-slate-500">Experience</dt>
          <dd class="font-bold text-slate-800 text-sm mt-0.5">${doctor.experienceYears} yrs</dd>
        </div>
        <div class="rounded-2xl bg-mint/60 border border-sky-100/60 px-3 py-2">
          <dt class="text-[10px] uppercase font-semibold text-slate-500">OPD Fee</dt>
          <dd class="font-bold text-tealbrand text-sm mt-0.5">${formatInr(doctor.fee)}</dd>
        </div>
      </dl>

      <!-- Next Slot Highlight Box -->
      <div class="mt-3 p-3 rounded-2xl bg-mint/80 border border-sky-100 flex items-center justify-between text-xs">
        <div>
          <span class="text-[10px] font-semibold text-tealbrand uppercase tracking-wider block">Next Available Slot</span>
          <span class="font-bold text-slate-900">${escapeHtml(nextSlotLabel(doctor))}</span>
        </div>
        <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-sky-200 text-tealbrand shadow-2xs">${escapeHtml(doctorBadge(doctor))}</span>
      </div>

      <div class="mt-2.5 flex items-center justify-between text-[11px] text-slate-500">
        <span class="truncate"> ${(doctor.languages || []).join(", ")}</span>
        <button type="button" data-reviews="${escapeHtml(doctor.id)}" class="shrink-0 text-tealbrand font-semibold hover:underline">
          ${state.openReviews === doctor.id ? "Reviews Hide" : `${doctor.reviewCount || 0} Reviews`}
        </button>
      </div>

      ${state.openReviews === doctor.id ? `<ul class="mt-2.5 space-y-2 text-xs text-slate-600 animate-in fade-in">${(doctor.reviews || []).map((review) => `<li class="rounded-xl bg-slate-50 border border-slate-100 p-2.5"><span class="font-semibold text-slate-800">${escapeHtml(review.name)}:</span> "${escapeHtml(review.text)}"</li>`).join("")}</ul>` : ""}

      <button type="button" data-open-booking data-doctor="${escapeHtml(doctor.id)}" class="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-tealbrand text-xs sm:text-sm font-semibold text-white hover:bg-[#083D54] transition shadow-xs">
        <span class="icon icon-calendar"></span>
        ${CareWellData.messages.bookCta}
      </button>
    </article>`;
  }).join("");
}

function renderSteps() {
  $("#step-list").innerHTML = CareWellData.steps.map((step, index) => `
    <li class="ux-card-hover h-full rounded-2xl border border-sky-100 bg-white p-6 shadow-sm">
      <span class="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-mint text-tealbrand">
        <span class="icon icon-check text-tealbrand"></span>
      </span>
      <p class="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Step ${index + 1}</p>
      <h3 class="mt-1 font-display text-2xl text-slate-950">${escapeHtml(step.title)}</h3>
      <p class="mt-2 text-sm leading-6 text-slate-600">${escapeHtml(step.text)}</p>
    </li>`).join("");
}

function renderStories() {
  $("#story-grid").innerHTML = CareWellData.testimonials.map((story) => `
    <figure class="ux-card-hover flex h-full flex-col rounded-2xl border border-sky-100 bg-white p-6 shadow-sm">
      <div class="flex items-center justify-between">
        <span class="icon icon-quote text-tealbrand"></span>
        <span class="text-amber-500 text-xs font-bold">${"★".repeat(story.rating || 5)}</span>
      </div>
      <blockquote class="mt-3 flex-1 text-base leading-7 text-slate-800">“${escapeHtml(story.quote)}”</blockquote>
      <figcaption class="mt-5 text-sm">
        <span class="font-semibold text-slate-900">${escapeHtml(story.name)}</span>
        <span class="text-slate-500"> · ${escapeHtml(story.area)}</span>
        <span class="mt-1 block text-tealbrand">${escapeHtml(story.visit)}</span>
      </figcaption>
    </figure>`).join("");
}

let activeFaqCat = "All";

const FAQ_CAT_ICONS = {
  Booking: `<span class="icon icon-sm icon-calendar text-tealbrand"></span>`,
  Fees:    `<span class="icon icon-sm icon-shield text-tealbrand"></span>`,
  Clinic:  `<span class="icon icon-sm icon-map-pin text-tealbrand"></span>`,
};

function renderFaqs() {
  const box = $("#faq-list");
  if (!box) return;
  const query = ($("#faq-search")?.value || "").trim().toLowerCase();
  const filtered = CareWellData.faqs.filter((item) => {
    const catOk = activeFaqCat === "All" || (item.cat || "Clinic") === activeFaqCat;
    const qOk = !query || `${item.q} ${item.a} ${item.cat || ""}`.toLowerCase().includes(query);
    return catOk && qOk;
  });

  if (!filtered.length) {
    box.innerHTML = `
      <div class="px-6 py-10 text-center">
        <p class="text-sm font-semibold text-slate-700">No results found</p>
        <p class="mt-1 text-xs text-slate-500">Try a different keyword, or use the AI Receptionist below for a specific query.</p>
      </div>`;
    return;
  }

  box.innerHTML = filtered.map((item, index) => {
    const catIcon = FAQ_CAT_ICONS[item.cat] || FAQ_CAT_ICONS.Clinic;
    const isFirst = index === 0;
    return `
    <div class="faq-item">
      <button type="button"
        class="flex w-full items-start gap-4 px-5 py-5 text-left transition hover:bg-slate-50 focus-visible:bg-slate-50"
        data-faq-button
        aria-expanded="${isFirst}"
        aria-controls="faq-panel-${index}">
        <span class="mt-0.5 shrink-0 inline-flex h-8 w-8 items-center justify-center rounded-xl bg-mint border border-sky-100">
          ${catIcon}
        </span>
        <span class="flex-1 min-w-0">
          <span class="block text-sm font-semibold leading-snug text-slate-900">${escapeHtml(item.q)}</span>
          <span class="mt-0.5 block text-[11px] font-medium text-tealbrand/70 uppercase tracking-wide">${escapeHtml(item.cat || "Info")}</span>
        </span>
        <span class="shrink-0 mt-1 icon icon-chevron-down text-slate-400 transition-transform duration-200 ${isFirst ? "rotate-180" : ""}"></span>
      </button>
      <div
        id="faq-panel-${index}"
        data-faq-panel
        class="${isFirst ? "" : "hidden "}px-5 pb-5 text-sm leading-7 text-slate-600 border-t border-sky-50 pt-4 ml-12">
        ${escapeHtml(item.a)}
      </div>
    </div>`;
  }).join("");
}

$("#faq-search")?.addEventListener("input", renderFaqs);
document.querySelectorAll("[data-faq-cat]").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeFaqCat = btn.dataset.faqCat || "All";
    document.querySelectorAll("[data-faq-cat]").forEach((b) => {
      const on = b === btn;
      b.className = on
        ? "finder-chip px-4 py-2 rounded-full bg-tealbrand text-white text-xs font-semibold transition"
        : "finder-chip px-4 py-2 rounded-full border border-sky-200 bg-white text-slate-700 text-xs font-semibold hover:bg-mint transition";
    });
    renderFaqs();
  });
});
function bookingShareText(row) {
  const doctor = doctorById(row.doctorId);
  return [
    `aroclin booking ${row.bookingId || row.token}`,
    `Token No. ${row.tokenNo || ""}`,
    `Patient: ${row.patientName}`,
    `Doctor: ${doctor ? doctor.name : row.doctorId}`,
    `Visit: ${row.visitType}`,
    `Date: ${formatDate(row.date)}`,
    `Time: ${formatSlot(row.slot)}`,
    ...(row.paymentMode && row.paymentMode.includes("UPI") ? [`UPI Pay Link: upi://pay?pa=carewell@upi&pn=CareWellClinic&am=100&tn=${row.bookingId || row.token}`] : [])
  ].join("\n");
}

/* TODO: WhatsApp Business API — POST the confirmed template
   appointment_confirmed to the patient's phone. The wa.me link below
   is only the demo stand-in until that API is connected. */
function whatsappUrl(text) {
  return `https://wa.me/91${CareWellData.clinic.whatsapp}?text=${encodeURIComponent(text)}`;
}

function downloadCalendar(row) {
  const doctor = doctorById(row.doctorId);
  const [hour, minute] = row.slot.split(":").map(Number);
  const start = new Date(`${row.date}T00:00:00`);
  start.setHours(hour, minute, 0, 0);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const stamp = (date) => {
    const pad = (part) => String(part).padStart(2, "0");
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}00`;
  };
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//aroclin//Demo//EN",
    "BEGIN:VEVENT",
    `UID:${row.id}@carewell.example`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:aroclin - ${doctor ? doctor.name : "Appointment"}`,
    `LOCATION:${CareWellData.clinic.address}`,
    `DESCRIPTION:${bookingShareText(row).replace(/\n/g, "\\n")}`,
    "END:VEVENT",
    "END:VCALENDAR"
  ].join("\r\n");
  const blob = new Blob([ics], { type: "text/calendar" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${row.token}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function renderAppointments() {
  const rows = activeAppointments().slice().sort((a, b) => `${a.date}${a.slot}`.localeCompare(`${b.date}${b.slot}`));
  document.querySelectorAll(".booking-count").forEach((node) => {
    node.textContent = String(rows.length);
  });
  if (!rows.length) {
    $("#booking-list").innerHTML = `
      <div class="rounded-3xl border border-dashed border-sky-200 bg-white p-6 text-sm leading-6 text-slate-600 lg:col-span-2">
        ${escapeHtml(CareWellData.messages.emptyBookings)}
      </div>`;
    return;
  }
  $("#booking-list").innerHTML = rows.map((row) => {
    const doctor = doctorById(row.doctorId);
    return `
      <article class="ux-card-hover flex h-full flex-col rounded-2xl border border-sky-100 bg-white p-6 shadow-sm">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wide text-tealbrand">${escapeHtml(row.bookingId || row.token)} · Token No. ${escapeHtml(row.tokenNo || "—")}</p>
            <h3 class="mt-1 font-display text-2xl text-slate-950">${escapeHtml(row.patientName)}</h3>
            <p class="mt-1 text-sm text-slate-600">${escapeHtml(doctor ? doctor.name : "Doctor")} · ${escapeHtml(doctor ? doctor.specialty : "")}</p>
          </div>
          <span class="rounded-full bg-mint px-3 py-1 text-xs font-semibold text-tealbrand">${escapeHtml(row.status === "booked" ? "Confirmed" : row.status)}</span>
        </div>
        <p class="mt-4 text-sm font-medium text-slate-800">${formatDate(row.date)} · ${formatSlot(row.slot)}</p>
        <p class="mt-1 text-sm text-slate-500">${escapeHtml(row.phone)}${row.reason ? ` · ${escapeHtml(row.reason)}` : ""}${row.paymentMode ? ` · ${escapeHtml(row.paymentMode)}` : ""}</p>
        <div class="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          ${row.videoRoomUrl ? `<a class="inline-flex h-11 items-center justify-center rounded-full bg-tealbrand text-sm font-semibold text-white sm:col-span-2 hover:bg-[#083D54] transition" target="_blank" rel="noopener" href="${escapeHtml(row.videoRoomUrl)}">Join Video Consult</a>` : ""}
          <a class="inline-flex h-11 items-center justify-center rounded-full border border-sky-200 text-sm font-semibold text-tealbrand" target="_blank" rel="noopener" href="${whatsappUrl(bookingShareText(row))}">WhatsApp</a>
          <a class="inline-flex h-11 items-center justify-center rounded-full border border-sky-200 text-sm font-semibold text-slate-700" href="sms:+91${escapeHtml(row.phone)}?body=${encodeURIComponent(bookingShareText(row))}">SMS Fallback</a>
          <button type="button" data-calendar="${escapeHtml(row.id)}" class="inline-flex h-11 items-center justify-center rounded-full border border-sky-200 text-sm font-semibold text-tealbrand">Calendar</button>
          <button type="button" data-reschedule="${escapeHtml(row.id)}" data-doctor="${escapeHtml(row.doctorId)}" class="inline-flex h-11 items-center justify-center rounded-full border border-sky-200 text-sm font-semibold text-tealbrand">Reschedule</button>
          <button type="button" data-rebook="${escapeHtml(row.id)}" class="inline-flex h-11 items-center justify-center rounded-full border border-sky-100 bg-mint/60 text-sm font-semibold text-tealbrand">1-Tap Rebook</button>
          <button type="button" data-cancel="${escapeHtml(row.id)}" class="inline-flex h-11 items-center justify-center rounded-full border border-red-200 text-sm font-semibold text-red-700">${CareWellData.messages.cancelCta}</button>
          ${row.status === "completed" ? `<a href="https://g.page/r/review" target="_blank" rel="noopener" class="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 text-xs font-bold text-amber-800 sm:col-span-2"><span class="icon icon-star icon-sm"></span> Rate Dr. ${escapeHtml(doctor ? doctor.name.split(" ")[1] : "Doctor")}</a>` : ""}
        </div>
      </article>`;
  }).join("");
}

function renderVisit() {
  const { clinic } = CareWellData;
  $("#visit-address").textContent = `${clinic.address}. ${clinic.city}.`;
  const branchesBox = $("#visit-branches");
  if (branchesBox && Array.isArray(clinic.branches)) {
    branchesBox.innerHTML = clinic.branches.map((b) => `
      <div class="rounded-2xl border border-sky-100 bg-mint/60 p-3">
        <p class="font-semibold text-tealbrand">${escapeHtml(b.label)}</p>
        <p class="mt-0.5 text-slate-600">${escapeHtml(b.address)}</p>
      </div>
    `).join("");
  }
  const hoursSource = Array.isArray(clinic.weekHours) ? clinic.weekHours.map((w) => ({ days: w.day, time: w.time })) : clinic.hours;
  $("#hours-list") && ($("#visit-hours").innerHTML = hoursSource.map((row) => `
    <div class="flex justify-between gap-4 border-b border-sky-200 pb-1">
      <dt class="font-semibold text-slate-700">${escapeHtml(row.days)}</dt>
      <dd class="font-medium text-slate-800 text-right">${escapeHtml(row.time)}</dd>
    </div>`).join(""));
  $("#emergency-note").textContent = "For emergency symptoms — chest pain, difficulty breathing, or heavy bleeding — do not wait for a clinic slot. Proceed immediately to the nearest emergency service.";
  const tel = `tel:+91${clinic.phone}`;
  $("#visit-call").href = tel;
  $("#emergency-call").href = tel;
  $("#emergency-float").href = tel;
  $("#visit-whatsapp").href = whatsappUrl("Hello, I would like to know more about aroclin's OPD hours.");
  $("#wa-float").href = whatsappUrl("Hello, I would like to get in touch with aroclin.");
  $("#visit-maps").href = clinic.mapsUrl;
}

function renderFooter() {
  const { clinic, nav } = CareWellData;
  const isAroclinBrand = String(clinic.name || "").trim().toLowerCase() === "aroclin";
  const brandMark = isAroclinBrand
    ? '<img src="/assets/aroclin-mark.png?v=20261202-10" alt="" class="h-10 w-10 shrink-0 object-contain" decoding="async">'
    : '<span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-tealbrand"><span class="icon icon-heart text-amber-300"></span></span>';
  $("#site-footer").innerHTML = `
    <!-- Medical Privacy & Role Access Banner -->
    <div class="mb-12 pb-8 border-b border-slate-700 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div class="flex items-start sm:items-center gap-3.5">
        <span class="w-12 h-12 rounded-2xl bg-white/10 text-amber-300 border border-amber-400/40 flex items-center justify-center font-bold text-xl shrink-0">
          <span class="icon icon-shield text-amber-300" aria-hidden="true"></span>
        </span>
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <h4 class="font-display text-lg font-bold text-white">Role-Scoped Clinic Access &amp; Privacy</h4>
          </div>
          <p class="text-xs text-slate-300 mt-0.5 leading-relaxed">
            HTTP-only signed sessions · CSRF-protected mutations · Patient-scoped prescriptions &amp; diagnostic reports
          </p>
        </div>
      </div>
      <a href="/login" class="px-5 py-2.5 rounded-xl bg-white text-tealbrand hover:bg-sky-50 font-bold text-xs shadow-md transition flex items-center justify-center gap-2 shrink-0">
        <span class="icon icon-shield"></span>
        <span>Portal Sign In</span>
      </a>
    </div>

    <!-- 5-Column Main Footer Grid -->
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8 text-xs">
      
      <!-- Col 1: Brand & Credentials -->
      <div class="lg:col-span-2 space-y-4">
        <div class="flex items-center gap-2.5">
          ${brandMark}
          <div>
            <span class="block font-display text-xl font-bold leading-none text-white">${escapeHtml(clinic.name)}</span>
            <span class="block text-[11px] text-amber-300 font-medium mt-0.5">Primary Care & Multi-Speciality Clinic</span>
          </div>
        </div>
        <p class="text-sky-100/80 text-xs leading-relaxed max-w-sm">
          Camp Pune's premier paperless healthcare facility. Zero waiting room crowds with live queue tracking, digital prescriptions, WhatsApp auto-reminders, and 24/7 AI voice call recovery.
        </p>
      </div>

      <!-- Col 2: Clinical Specialities -->
      <div class="space-y-3">
        <span class="font-bold text-white text-xs uppercase tracking-wider block border-b border-sky-200 pb-2">
          Clinical Specialities
        </span>
        <div class="flex flex-col gap-2 text-sky-200/90">
          <a class="hover:text-white transition flex items-center gap-1.5" href="#services">
            <span class="icon icon-stethoscope text-amber-300"></span> General Physician OPD
          </a>
          <a class="hover:text-white transition flex items-center gap-1.5" href="#services">
            <span class="icon icon-heart text-amber-300"></span> Pediatrics & Child Care
          </a>
          <a class="hover:text-white transition flex items-center gap-1.5" href="#services">
            <span class="icon icon-heart text-amber-300"></span> Dermatology & Skin Care
          </a>
          <a class="hover:text-white transition flex items-center gap-1.5" href="#services">
            <span class="icon icon-heart text-amber-300"></span> Dental Surgery & Toothache
          </a>
          <a class="hover:text-white transition flex items-center gap-1.5" href="#services">
            <span class="icon icon-heart text-amber-300"></span> ENT (Ear, Nose, Throat)
          </a>
          <a class="hover:text-white transition flex items-center gap-1.5" href="#services">
            <span class="icon icon-heart text-amber-300"></span> Orthopedics & Joint Care
          </a>
        </div>
      </div>

      <!-- Col 3: Role Portals & Patient Tools -->
      <div class="space-y-3">
        <span class="font-bold text-white text-xs uppercase tracking-wider block border-b border-sky-200 pb-2">
          Dedicated Portals
        </span>
        <div class="flex flex-col gap-2 text-sky-200/90">
          <a class="hover:text-white transition flex items-center gap-1.5" href="/patient">
            <span class="icon icon-user text-amber-300"></span> Patient Portal (Rx & Reports)
          </a>
          <a class="hover:text-white transition flex items-center gap-1.5" href="/doctor">
            <span class="icon icon-stethoscope text-amber-300"></span> Doctor OPD Console
          </a>
          <a class="hover:text-white transition flex items-center gap-1.5" href="/admin">
            <span class="icon icon-shield"></span> Reception & Admin Desk
          </a>
          <a class="hover:text-white transition flex items-center gap-1.5" href="/login">
            <span class="icon icon-key"></span> Role Gateway & Sign Up
          </a>
          <a class="hover:text-white transition flex items-center gap-1.5" href="#queue">
            <span class="icon icon-radio text-amber-300"></span> Live OPD Token Stepper
          </a>
          <button type="button" onclick="window.CareWellSystem ? window.CareWellSystem.openAICallModal() : null" class="text-left hover:text-white transition flex items-center gap-1.5 text-amber-300 font-semibold">
            <span class="icon icon-bot text-tealbrand"></span> 24/7 AI Night Receptionist
          </button>
        </div>
      </div>

      <!-- Col 4: Timings & Emergency -->
      <div class="space-y-3">
        <span class="font-bold text-white text-xs uppercase tracking-wider block border-b border-sky-200 pb-2">
          OPD Hours & Location
        </span>
        <div class="space-y-2 text-sky-100/90 leading-relaxed">
          <p><strong class="text-white block">Monday – Saturday:</strong> 9:00 AM – 1:00 PM<br>4:00 PM – 7:00 PM</p>
          <p><strong class="text-white block">Sunday:</strong> Emergency On-Call Only</p>
          <div class="pt-2 border-t border-sky-200">
            <p class="font-bold text-white">Emergency Helpline:</p>
            <a href="tel:+919876543210" class="text-amber-300 font-bold hover:underline block text-sm mt-0.5">+91 98765 43210</a>
            <p class="text-[11px] text-amber-300 mt-1">214, MG Road, Camp, Pune</p>
          </div>
        </div>
      </div>

    </div>

    <!-- Bottom Legal & Compliance Sub-Bar -->
    <div class="mt-12 pt-6 border-t border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[11px] text-amber-300/80">
      <div class="space-y-1">
        <p>© 2026 aroclin Healthcare & Multi-Speciality Clinic Systems. All rights reserved.</p>
        <p class="text-tealbrand">Medical Disclaimer: Clinical records, vitals and digital prescriptions are strictly encrypted under patient-only access controls.</p>
      </div>
      <div class="flex flex-wrap items-center gap-4 text-sky-200">
        <a href="/privacy" class="hover:text-white transition">Privacy Policy</a>
        <span>·</span>
        <a href="/terms" class="hover:text-white transition">Terms of Service</a>
        <span>·</span>
        <a href="/refund" class="hover:text-white transition">Refund Policy</a>
        <span>·</span>
        <a href="${whatsappUrl("Hello, I need support with the aroclin website.")}" target="_blank" rel="noopener" class="text-amber-300 hover:text-white transition font-semibold">Patient Support</a>
        <span>·</span>
        <a href="/login" class="hover:text-white transition">Staff Portals</a>
      </div>
    </div>`;
}

function updateBookingCountAndLists() {
  renderDoctors();
  renderAppointments();
  renderClinicStatus();
  if (window.CareWellSystem) window.CareWellSystem.refresh();
  refreshIcons();
}

function fillDoctorSelect(preferredId) {
  const select = $("#patient-doctor");
  select.innerHTML = `<option value="">Select Doctor</option>${CareWellData.doctors.map((doctor) => `
    <option value="${escapeHtml(doctor.id)}">${escapeHtml(doctor.name)} · ${escapeHtml(doctor.specialty)}</option>`).join("")}`;
  if (preferredId && doctorById(preferredId)) select.value = preferredId;
  updateDoctorMeta();
}

function updateDoctorMeta() {
  const doctor = doctorById($("#patient-doctor").value);
  $("#doctor-meta").textContent = doctor
    ? `${doctor.specialty} · ${doctor.qualifications} · ${formatInr(doctor.fee)}`
    : "Doctor select karte hi fee yahan dikhegi.";
}

let _slotFetchSeq = 0;

function renderSlots() {
  const date = $("#patient-date").value;
  const doctorId = $("#patient-doctor").value;
  const grid = $("#slot-grid");
  const empty = $("#slot-empty");
  const messages = CareWellData.messages;

  if (!date || !doctorId) {
    grid.innerHTML = "";
    empty.textContent = messages.pickFirst;
    empty.classList.remove("hidden");
    return;
  }
  if (isPastDate(date) || isClosed(date)) {
    grid.innerHTML = "";
    state.selectedSlot = "";
    empty.textContent = isPastDate(date) ? messages.pastDate : messages.closed;
    empty.classList.remove("hidden");
    return;
  }

  renderDateChips();
  const reqId = ++_slotFetchSeq;
  grid.innerHTML = "";
  empty.textContent = "Loading live doctor schedule slots...";
  empty.classList.remove("hidden");

  fetch(`/api/doctors/${encodeURIComponent(doctorId)}/slots?date=${encodeURIComponent(date)}`, { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed to load slots"))))
    .then((data) => {
      if (reqId !== _slotFetchSeq) return;
      if (data.isOnLeave) {
        grid.innerHTML = "";
        state.selectedSlot = "";
        empty.textContent = "Selected doctor is currently on leave. Please pick another doctor.";
        empty.classList.remove("hidden");
        return;
      }
      const visible = (Array.isArray(data.slots) ? data.slots : []).filter((s) => !isPastSlot(date, s.slot));
      if (data.isClosedDay || !visible.length) {
        grid.innerHTML = "";
        state.selectedSlot = "";
        empty.textContent = data.isClosedDay ? messages.closed : messages.dayOver;
        empty.classList.remove("hidden");
        return;
      }
      const matchingSelected = visible.find((s) => s.slot === state.selectedSlot);
      if (!matchingSelected || !matchingSelected.isAvailable) {
        state.selectedSlot = "";
      }
      empty.classList.add("hidden");
      const groups = [
        ["Subah", visible.filter((item) => Number(item.slot.slice(0, 2)) < 13)],
        ["Shaam", visible.filter((item) => Number(item.slot.slice(0, 2)) >= 13)]
      ];
      grid.innerHTML = groups.filter(([, slots]) => slots.length).map(([label, slots]) => `
        <div>
          <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">${label}</p>
          <div class="grid grid-cols-3 gap-2 sm:grid-cols-4">
            ${slots.map((item) => {
              const full = !item.isAvailable;
              const tone = full ? "is-full" : "is-open";
              const note = full ? "Full" : "Available";
              const selected = item.slot === state.selectedSlot;
              return `<button type="button" class="slot-btn ${tone} ${selected ? "is-selected" : ""}" data-slot="${escapeHtml(item.slot)}" ${full ? "disabled" : ""}>${formatSlot(item.slot)}<span class="mt-0.5 block text-[10px] font-medium">${note}</span></button>`;
            }).join("")}
          </div>
        </div>`).join("");
    })
    .catch(() => {
      if (reqId !== _slotFetchSeq) return;
      const available = CareWellData.clinic.slots.filter((slot) => !isPastSlot(date, slot));
      if (!available.length) {
        grid.innerHTML = "";
        state.selectedSlot = "";
        empty.textContent = messages.dayOver;
        empty.classList.remove("hidden");
        return;
      }
      if (!available.includes(state.selectedSlot) || seatsLeft(doctorId, date, state.selectedSlot, state.rescheduleId) <= 0) {
        state.selectedSlot = "";
      }
      empty.classList.add("hidden");
      const groups = [
        ["Subah", available.filter((slot) => Number(slot.slice(0, 2)) < 13)],
        ["Shaam", available.filter((slot) => Number(slot.slice(0, 2)) >= 13)]
      ];
      grid.innerHTML = groups.filter(([, slots]) => slots.length).map(([label, slots]) => `
        <div>
          <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">${label}</p>
          <div class="grid grid-cols-3 gap-2 sm:grid-cols-4">
            ${slots.map((slot) => {
              const left = seatsLeft(doctorId, date, slot, state.rescheduleId);
              const full = left <= 0;
              const tone = full ? "is-full" : left <= 2 ? "is-low" : "is-open";
              const note = full ? "Full" : left <= 2 ? `${left} Slot${left === 1 ? "" : "s"} Left` : "Available";
              const selected = slot === state.selectedSlot;
              return `<button type="button" class="slot-btn ${tone} ${selected ? "is-selected" : ""}" data-slot="${slot}" ${full ? "disabled" : ""}>${formatSlot(slot)}<span class="mt-0.5 block text-[10px] font-medium">${note}</span></button>`;
            }).join("")}
          </div>
        </div>`).join("");
    });
}

function renderDateChips() {
  const box = $("#date-chips");
  const input = $("#patient-date");
  if (!box || !input) return;
  const dates = [];
  let cursor = toISODate(new Date());
  for (let i = 0; i < 21 && dates.length < 3; i += 1) {
    if (!isClosed(cursor)) dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  box.innerHTML = dates.map((iso) => {
    const on = iso === input.value;
    const label = new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric" });
    return `<button type="button" data-date-chip="${iso}" class="shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${on ? "bg-tealbrand text-white" : "border border-sky-200 bg-white text-slate-700"}">${label}</button>`;
  }).join("");
}

function nextTokenNo(doctorId, date) {
  const used = getAppointments()
    .filter((row) => row.doctorId === doctorId && row.date === date && row.status !== "cancelled")
    .map((row) => Number(row.tokenNo) || 0);
  return Math.max(8, ...used, 0) + 1;
}

function setBookingError(message) {
  const node = $("#booking-error");
  if (!message) {
    node.textContent = "";
    node.classList.add("hidden");
    return;
  }
  node.textContent = message;
  node.classList.remove("hidden");
}

function showBookingForm() {
  $("#booking-form-view").hidden = false;
  $("#booking-success-view").hidden = true;
}

function showBookingSuccess(row) {
  const doctor = doctorById(row.doctorId);
  state.lastBooking = row;
  $("#success-copy").textContent = `${row.patientName}, your appointment with ${doctor ? doctor.name : "the doctor"} is confirmed for ${formatDate(row.date)} at ${formatSlot(row.slot)}.`;
  $("#success-channels").textContent = "Your booking is confirmed. A WhatsApp confirmation is queued; delivery requires the clinic messaging service to be configured.";
  $("#success-details").innerHTML = [
    ["Booking ID", row.bookingId || row.token],
    ["Token No.", row.tokenNo || "—"],
    ["Doctor", doctor ? `${doctor.name} · ${doctor.specialty}` : ""],
    ["Phone", row.phone],
    ["Age", row.age || "—"],
    ["Visit", row.visitType],
    ["Payment", row.upiRef ? `${row.paymentMode} (Ref: ${row.upiRef})` : (row.paymentMode || "Pay at Clinic")],
    ...(row.videoRoomUrl ? [["Video Link", `<a class="text-tealbrand underline" target="_blank" rel="noopener noreferrer" href="${escapeHtml(row.videoRoomUrl)}">Join video consultation</a>`]] : []),
    ["When", `${formatDate(row.date)} · ${formatSlot(row.slot)}`]
  ].map(([label, value]) => `
    <div class="flex justify-between gap-4">
      <dt class="text-slate-500">${label}</dt>
      <dd class="text-right font-semibold text-slate-900">${label === "Video Link" ? value : escapeHtml(value)}</dd>
    </div>`).join("");
  const waBox = $("#success-wa-preview");
  if (waBox) {
    const clinicLabel = ($("#brand-name")?.textContent || "aroclin").trim();
    const docLabel = doctor ? doctor.name : "Doctor";
    waBox.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-1.5">
        <span class="inline-flex items-center gap-1 font-bold text-[#075E54] uppercase tracking-wider text-[10px]">
          <span class="icon icon-message icon-xs"></span> WhatsApp Confirmation Preview
        </span>
        <span class="text-[10px] font-semibold text-tealbrand">Queued</span>
      </div>
      <div class="rounded-xl bg-white p-3 shadow-2xs border border-sky-100 leading-relaxed text-slate-800">
        <strong>${escapeHtml(clinicLabel)}:</strong> Dear ${escapeHtml(row.patientName)}, your Token No. <strong>${escapeHtml(row.tokenNo || "12")}</strong> is confirmed. ${escapeHtml(docLabel)} · ${escapeHtml(formatDate(row.date))} ${escapeHtml(formatSlot(row.slot))}.<br>
        <span class="text-tealbrand font-semibold">Reply 1 to confirm, 2 to cancel.</span>
      </div>`;
  }
  $("#booking-form-view").hidden = true;
  $("#booking-success-view").hidden = false;
  refreshIcons();
}

function openMenu() {
  $("#mobile-menu").classList.remove("hidden");
  $("#nav-toggle").setAttribute("aria-expanded", "true");
  $("#nav-toggle").setAttribute("aria-label", "Close menu");
  $("#icon-menu").classList.add("hidden");
  $("#icon-close").classList.remove("hidden");
}

function closeMenu() {
  $("#mobile-menu").classList.add("hidden");
  $("#nav-toggle").setAttribute("aria-expanded", "false");
  $("#nav-toggle").setAttribute("aria-label", "Open menu");
  $("#icon-menu").classList.remove("hidden");
  $("#icon-close").classList.add("hidden");
}

function openBooking(doctorId, trigger, rescheduleId) {
  closeMenu();
  state.activeTrigger = trigger || null;
  state.selectedSlot = "";
  state.lastBooking = null;
  state.rescheduleId = rescheduleId || null;
  showBookingForm();
  $("#booking-form").reset();
  const today = toISODate(new Date());
  const dateInput = $("#patient-date");
  dateInput.min = today;
  dateInput.max = addDays(today, 30);
  dateInput.value = nextOpenDate(today);
  $("#booking-title").textContent = state.rescheduleId ? "Reschedule Appointment" : "Book Appointment";
  const current = state.rescheduleId ? getAppointments().find((item) => item.id === state.rescheduleId) : null;
  fillDoctorSelect(current ? current.doctorId : doctorId);
  if (current) {
    $("#patient-name").value = current.patientName;
    $("#patient-phone").value = current.phone;
    $("#patient-age").value = current.age || "";
    $("#patient-reason").value = current.reason || "";
    dateInput.value = current.date;
    state.selectedSlot = current.slot;
    const radio = document.querySelector(`input[name="visit-type"][value="${current.visitType}"]`);
    if (radio) radio.checked = true;
  }
  setBookingError("");
  _bookingStep = 1;
  goBookingStep(1);
  renderSlots();
  const modal = $("#booking-modal");
  modal.classList.remove("hidden");
  document.body.classList.add("overflow-hidden");
  requestAnimationFrame(() => modal.classList.add("is-open"));
  refreshIcons();
  setTimeout(() => $("#patient-doctor").focus(), 80);
}

function closeBooking() {
  const modal = $("#booking-modal");
  modal.classList.remove("is-open");
  document.body.classList.remove("overflow-hidden");
  setTimeout(() => {
    if (!modal.classList.contains("is-open")) modal.classList.add("hidden");
  }, 280);
  if (state.activeTrigger && typeof state.activeTrigger.focus === "function") {
    state.activeTrigger.focus();
  }
}

function seedAppointments() {
  if (localStorage.getItem(STORAGE_KEYS.appointments)) return;
  const firstDay = nextOpenDate(toISODate(new Date()));
  const secondDay = nextOpenDate(addDays(firstDay, 1));
  const futureSlot = CareWellData.clinic.slots.find((slot) => !isPastSlot(firstDay, slot)) || "10:00";
  setAppointments([
    {
      id: "cw-demo-1",
      bookingId: "CW-2401",
      tokenNo: 11,
      token: "CW-2401",
      patientName: "Ritu Sharma",
      phone: "9845011122",
      age: 34,
      doctorId: "ananya-rao",
      date: firstDay,
      slot: futureSlot,
      reason: "BP follow-up",
      visitType: "Follow-up",
      status: "confirmed",
      createdAt: new Date().toISOString()
    },
    {
      id: "cw-demo-2",
      bookingId: "CW-2402",
      tokenNo: 6,
      token: "CW-2402",
      patientName: "Imran Qureshi",
      phone: "9765432109",
      age: 9,
      doctorId: "sameer-khan",
      date: secondDay,
      slot: "16:30",
      reason: "Fever review",
      visitType: "Follow-up",
      status: "confirmed",
      createdAt: new Date().toISOString()
    }
  ]);
}

async function submitBooking(event) {
  event.preventDefault();
  const messages = CareWellData.messages;
  const patientName = $("#patient-name").value.trim();
  const email = ($("#patient-email")?.value || "").trim().toLowerCase();
  const phone = phoneDigits($("#patient-phone").value);
  $("#patient-phone").value = phone;
  const doctorId = $("#patient-doctor").value;
  const date = $("#patient-date").value;
  const reason = $("#patient-reason").value.trim();
  const age = Number($("#patient-age").value);
  const visitType = document.querySelector('input[name="visit-type"]:checked')?.value || "New visit";
  const paymentMode = document.querySelector('input[name="payment-mode"]:checked')?.value || "Pay at Clinic";
  const consentChecked = $("#patient-consent") ? $("#patient-consent").checked : true;
  const abhaId = $("#patient-abha")?.value.trim() || "";
  const abhaConsent = Boolean($("#abha-consent")?.checked);

  if (!consentChecked) return setBookingError("Please consent to receive appointment updates on WhatsApp to continue.");
  if (abhaId && (!/^\d{14}$/.test(abhaId) || !abhaConsent)) return setBookingError("Enter a valid 14-digit ABHA number and consent to store it, or leave the field blank.");

  if (patientName.length < 2) return setBookingError(messages.name);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setBookingError("Enter a valid email address for sign-in verification.");
  if (!validPhone(phone)) return setBookingError(messages.phone);
  if (!Number.isInteger(age) || age < 1 || age > 110) return setBookingError(messages.age);
  if (reason.length < 3) return setBookingError(messages.problem);
  if (!doctorById(doctorId)) return setBookingError(messages.doctor);
  if (!date) return setBookingError(messages.date);
  if (isPastDate(date)) return setBookingError(messages.pastDate);
  if (isClosed(date)) return setBookingError(messages.closed);
  if (!state.selectedSlot) return setBookingError(messages.slot);
  if (isPastSlot(date, state.selectedSlot)) return setBookingError(messages.dayOver);
  if (seatsLeft(doctorId, date, state.selectedSlot, state.rescheduleId) <= 0) return setBookingError(messages.taken);
  const clash = activeAppointments().some((row) => row.id !== state.rescheduleId && row.phone === phone && row.date === date && row.slot === state.selectedSlot);
  if (clash) return setBookingError(messages.clash);

  const existing = state.rescheduleId ? getAppointments().find((item) => item.id === state.rescheduleId) : null;
  let serverAppointment = null;
  if (!existing) {
    if (!window.CareWellApi) return setBookingError("Booking service is unavailable. Please refresh and try again.");
    try {
      const session = await window.CareWellApi.getSession().catch(() => null);
      const isSignedInSameEmail = session?.user?.role === "patient" && String(session.user.email || "").toLowerCase() === email;
      if (!isSignedInSameEmail) {
        const pwd = $("#booking-account-password")?.value || "";
        if (!pwd) return setBookingError("Set a password (new user) or enter your existing password to confirm booking.");
        if (_bookingAuthMode === "signup") {
          if (pwd.length < 8) return setBookingError("Password must be at least 8 characters.");
          const authRes = await window.CareWellApi.signupPatient({ name: patientName, email, phone, age, password: pwd });
          saveLocalPatientSession(authRes.patient);
        } else {
          const authRes = await window.CareWellApi.loginPatient(email, pwd);
          saveLocalPatientSession(authRes.patient);
        }
        refreshBookingAuthCard();
      }
      const response = await window.CareWellApi.bookAppointment({
        doctorId, date, slot: state.selectedSlot, patientName, patientEmail: email, patientPhone: phone,
        age, problem: reason, paymentMode, visitType, whatsappConsent: consentChecked, abhaId: abhaConsent ? abhaId : ""
      });
      serverAppointment = response.appointment;
    } catch (error) {
      return setBookingError(error.message || "We could not confirm this booking. Please try another slot.");
    }
  }
  const bookingId = serverAppointment?.id || existing?.bookingId || `CW-${String(2000 + (Date.now() % 7000)).padStart(4, "0")}`;
  const tokenNo = serverAppointment?.tokenNo || existing?.tokenNo || nextTokenNo(doctorId, date);
  const videoRoomUrl = serverAppointment?.videoRoomUrl || existing?.videoRoomUrl || "";
  const upiRef = paymentMode.includes("UPI") ? (existing?.upiRef || `CW-UPI-${String(Date.now()).slice(-6)}`) : "";
  const row = {
    id: serverAppointment?.id || existing?.id || `cw-${Date.now()}`,
    bookingId,
    tokenNo,
    token: bookingId,
    patientName,
    phone,
    age,
    doctorId,
    date,
    slot: state.selectedSlot,
    reason,
    visitType,
    paymentMode,
    upiRef,
    videoRoomUrl,
    status: "confirmed",
    createdAt: existing?.createdAt || new Date().toISOString()
  };
  const rows = existing
    ? getAppointments().map((item) => (item.id === existing.id ? row : item))
    : getAppointments().concat(row);
  setAppointments(rows);
  state.rescheduleId = null;
  setBookingError("");
  showBookingSuccess(row);
  updateBookingCountAndLists();
  showToast(existing ? messages.rescheduled : messages.saved);
}

function submitEnquiry(event) {
  event.preventDefault();
  const messages = CareWellData.messages;
  const name = $("#enquiry-name").value.trim();
  const phone = phoneDigits($("#enquiry-phone").value);
  const message = $("#enquiry-message").value.trim();
  $("#enquiry-phone").value = phone;
  const error = $("#visit-error");
  const success = $("#visit-success");
  success.classList.add("hidden");

  let problem = "";
  if (name.length < 2) problem = messages.enquiryName;
  else if (!validPhone(phone)) problem = messages.enquiryPhone;
  else if (message.length < 10) problem = messages.enquiryMessage;

  if (problem) {
    error.textContent = problem;
    error.classList.remove("hidden");
    return;
  }
  error.classList.add("hidden");
  /* TODO: Supabase — insert into public.enquiries instead of LocalStorage. */
  const existing = readJson(STORAGE_KEYS.enquiries, []);
  existing.push({ id: `en-${Date.now()}`, name, phone, message, createdAt: new Date().toISOString() });
  writeJson(STORAGE_KEYS.enquiries, existing);
  if (window.CareWellApi) {
    window.CareWellApi.submitEnquiry({ name, phone, message }).catch(() => {});
  }
  $("#visit-form").reset();
  success.textContent = messages.enquirySaved;
  success.classList.remove("hidden");
  showToast(messages.enquirySaved);
}

function cancelAppointment(id) {
  const row = activeAppointments().find((item) => item.id === id);
  if (!row) return;
  const ok = window.confirm(`Cancel ${row.patientName}'s appointment (${row.token})?`);
  if (!ok) return;
  setAppointments(getAppointments().map((item) => (item.id === id ? { ...item, status: "cancelled" } : item)));
  updateBookingCountAndLists();
  if (!$("#booking-modal").classList.contains("hidden")) renderSlots();
  showToast(CareWellData.messages.cancelled);
}


// ============================================================
// BOOKING STEPPER (3-step flow)
// ============================================================
let _bookingStep = 1;
let _bookingAuthMode = "signup";

function saveLocalPatientSession(patient) {
  if (!patient || !patient.id) return;
  localStorage.setItem("carewell_patient_auth", "true");
  localStorage.setItem("carewell_active_patient_member", patient.id);
  localStorage.setItem("carewell_session_exp", String(Date.now() + 86400000));
  window.CareWellCore?.writeJson("carewell_active_patient_user", patient);
  window.CareWellAuth?.renderHeaderAuth?.();
}

function refreshBookingAuthCard() {
  const fields = $("#booking-auth-fields");
  const googleBtn = $("#booking-google-btn");
  const status = $("#booking-auth-status");
  if (!fields || !status) return;
  const email = ($("#patient-email")?.value || "").trim().toLowerCase();
  const activeUser = window.CareWellCore?.readJson("carewell_active_patient_user", null);
  const isPat = localStorage.getItem("carewell_patient_auth") === "true" && activeUser && String(activeUser.email || "").toLowerCase() === email;
  fields.classList.toggle("hidden", Boolean(isPat));
  googleBtn?.classList.toggle("hidden", Boolean(isPat));
  if (isPat) {
    status.textContent = `Signed in as ${email}. Ready to confirm booking.`;
    status.classList.remove("hidden");
  } else {
    status.textContent = "";
    status.classList.add("hidden");
  }
}

function goBookingStep(step) {
  _bookingStep = step;
  const s1 = $("#booking-step-1");
  const s2 = $("#booking-step-2");
  const s3 = $("#booking-step-3");
  const prevBtn = $("#booking-prev-btn");
  const nextBtn = $("#booking-next-btn");
  const submitBtn = $("#booking-submit-btn");
  if (!s1 || !s2 || !s3) return;

  s1.classList.toggle("hidden", step !== 1);
  s2.classList.toggle("hidden", step !== 2);
  s3.classList.toggle("hidden", step !== 3);

  prevBtn && prevBtn.classList.toggle("hidden", step === 1);
  prevBtn && (prevBtn.style.display = step === 1 ? "none" : "inline-flex");

  if (step === 3) {
    nextBtn && nextBtn.classList.add("hidden");
    submitBtn && submitBtn.classList.remove("hidden");
    submitBtn && (submitBtn.style.display = "inline-flex");
    // Render booking summary
    const summaryEl = $("#booking-summary-preview");
    if (summaryEl) {
      const docEl = $("#patient-doctor");
      const docName = docEl ? docEl.options[docEl.selectedIndex]?.text || "" : "";
      const dateVal = $("#patient-date")?.value || "";
      const slotVal = state.selectedSlot ? formatSlot(state.selectedSlot) : "—";
      const name = $("#patient-name")?.value.trim() || "—";
      const phone = $("#patient-phone")?.value || "—";
      const visitType = document.querySelector('input[name="visit-type"]:checked')?.value || "New visit";
      summaryEl.innerHTML = `
        <p class="font-bold text-tealbrand mb-2">Booking Summary</p>
        <div class="flex justify-between"><span class="text-slate-500">Doctor:</span><span class="font-semibold">${escapeHtml(docName)}</span></div>
        <div class="flex justify-between"><span class="text-slate-500">Date:</span><span class="font-semibold">${escapeHtml(formatDate(dateVal))}</span></div>
        <div class="flex justify-between"><span class="text-slate-500">Slot:</span><span class="font-semibold">${escapeHtml(slotVal)}</span></div>
        <div class="flex justify-between"><span class="text-slate-500">Patient:</span><span class="font-semibold">${escapeHtml(name)} (Phone: ${escapeHtml(phone)})</span></div>
        <div class="flex justify-between"><span class="text-slate-500">Visit Type:</span><span class="font-semibold">${escapeHtml(visitType)}</span></div>
      `;
    }
    refreshBookingAuthCard();
  } else {
    nextBtn && nextBtn.classList.remove("hidden");
    submitBtn && submitBtn.classList.add("hidden");
    submitBtn && (submitBtn.style.display = "none");
  }

  // Update step dots
  [1,2,3].forEach(n => {
    const dot = $("#step-dot-" + n);
    if (!dot) return;
    if (n < step) {
      dot.className = "h-8 w-8 rounded-full bg-tealbrand text-white flex items-center justify-center text-xs font-bold";
      dot.textContent = n < step ? "✓" : String(n);
    } else if (n === step) {
      dot.className = "h-8 w-8 rounded-full bg-tealbrand text-white flex items-center justify-center text-xs font-bold shadow-sm";
      dot.textContent = String(n);
    } else {
      dot.className = "h-8 w-8 rounded-full bg-sky-200 text-slate-500 flex items-center justify-center text-xs font-bold";
      dot.textContent = String(n);
    }
    const stepLabelMap = { 1: "Doctor & Slot", 2: "Your Details", 3: "Verify & Pay" };
    const span = dot.nextElementSibling;
    if (span) {
      span.className = n <= step ? "mt-1 text-[10px] font-semibold text-tealbrand" : "mt-1 text-[10px] font-semibold text-slate-400";
    }
  });

  // Update next button label
  if (nextBtn) {
    if (step === 1) nextBtn.textContent = "Patient Details →";
    if (step === 2) nextBtn.textContent = "Review & Confirm →";
  }

  // Auto-fill from previous booking if phone matches (repeat patient)
  if (step === 2) {
    const phoneInput = $("#patient-phone");
    if (phoneInput) {
      phoneInput.addEventListener("blur", () => {
        const ph = phoneDigits(phoneInput.value);
        const prev = getAppointments().find(a => a.phone === ph && a.status !== "cancelled");
        if (prev) {
          const nameIn = $("#patient-name");
          const ageIn = $("#patient-age");
          if (nameIn && !nameIn.value.trim()) nameIn.value = prev.patientName;
          if (ageIn && !ageIn.value) ageIn.value = prev.age || "";
          showToast("Returning patient details filled in automatically.");
        }
      }, { once: true });
    }
  }
}

function bindStepperEvents() {
  const nextBtn = $("#booking-next-btn");
  const prevBtn = $("#booking-prev-btn");
  const googleBtn = $("#booking-google-btn");
  const pwdInput = $("#booking-account-password");

  nextBtn?.addEventListener("click", () => {
    if (_bookingStep === 1) {
      // Validate step 1: doctor and slot
      const doctorId = $("#patient-doctor")?.value;
      if (!doctorId || !doctorById(doctorId)) return showToast("Please select a doctor.");
      if (!$("#patient-date")?.value) return showToast("Please choose a date.");
      if (!state.selectedSlot) return showToast("Please select a time slot.");
      setBookingError("");
      goBookingStep(2);
      setTimeout(() => $("#patient-name")?.focus(), 50);
    } else if (_bookingStep === 2) {
      // Validate step 2: name, email, contact phone, age, reason
      const name = $("#patient-name")?.value.trim() || "";
      const email = ($("#patient-email")?.value || "").trim().toLowerCase();
      const phone = phoneDigits($("#patient-phone")?.value || "");
      const age = Number($("#patient-age")?.value);
      const reason = $("#patient-reason")?.value.trim() || "";
      if (name.length < 2) return showToast(CareWellData.messages.name);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast("Please enter a valid email address.");
      if (!validPhone(phone)) return showToast(CareWellData.messages.phone);
      if (!Number.isInteger(age) || age < 1 || age > 110) return showToast(CareWellData.messages.age);
      if (reason.length < 3) return showToast(CareWellData.messages.problem);
      $("#patient-phone").value = phone;
      setBookingError("");
      if (pwdInput) pwdInput.value = "";
      goBookingStep(3);
    }
  });

  prevBtn?.addEventListener("click", () => {
    if (_bookingStep > 1) {
      setBookingError("");
      goBookingStep(_bookingStep - 1);
    }
  });

  document.querySelectorAll("[data-booking-auth-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      _bookingAuthMode = btn.dataset.bookingAuthMode === "login" ? "login" : "signup";
      document.querySelectorAll("[data-booking-auth-mode]").forEach((b) => {
        const active = b.dataset.bookingAuthMode === _bookingAuthMode;
        b.className = `h-8 rounded-lg transition ${active ? "bg-tealbrand text-white" : "text-slate-600 hover:text-slate-900"}`;
      });
      if (pwdInput) {
        pwdInput.placeholder = _bookingAuthMode === "signup" ? "Set a password (min 8 chars)" : "Enter your password";
        pwdInput.autocomplete = _bookingAuthMode === "signup" ? "new-password" : "current-password";
      }
    });
  });

  googleBtn?.addEventListener("click", async () => {
    if (!window.CareWellApi) return setBookingError("Google sign-in is unavailable.");
    googleBtn.disabled = true;
    try {
      const result = await window.CareWellApi.signInWithGoogle();
      if (result && result.redirecting) return;
      if (result?.patient) {
        saveLocalPatientSession(result.patient);
        if ($("#patient-email") && result.patient.email) $("#patient-email").value = result.patient.email;
        if ($("#patient-name") && result.patient.name && result.patient.name !== "Verified Patient") $("#patient-name").value = result.patient.name;
        refreshBookingAuthCard();
        showToast("Signed in with Google. Tap Confirm Booking to continue.");
      }
    } catch (error) {
      setBookingError(error.message || "Google sign-in failed.");
    } finally {
      googleBtn.disabled = false;
    }
  });
}

function bindEvents() {
  $("#nav-toggle").addEventListener("click", () => {
    const open = $("#nav-toggle").getAttribute("aria-expanded") === "true";
    if (open) closeMenu();
    else openMenu();
  });

  document.body.addEventListener("click", (event) => {
    const navLink = event.target.closest("[data-nav-link]");
    if (navLink) closeMenu();

    const specialtyJump = event.target.closest("[data-jump-specialty]");
    if (specialtyJump) {
      const match = CareWellData.doctors.find((doctor) => doctor.specialty === specialtyJump.dataset.jumpSpecialty);
      state.group = match ? match.group : "All";
      renderFilters();
      renderDoctors();
      refreshIcons();
      $("#doctors").scrollIntoView({ behavior: "smooth" });
    }

    const group = event.target.closest("[data-group]");
    if (group && group.closest("#doctor-filters")) {
      state.group = group.dataset.group;
      renderFilters();
      renderDoctors();
      refreshIcons();
    }

    const location = event.target.closest("[data-location]");
    if (location) {
      state.location = location.dataset.location;
      renderFilters();
      renderDoctors();
      refreshIcons();
    }

    const availability = event.target.closest("[data-availability]");
    if (availability) {
      state.availability = availability.dataset.availability;
      renderFilters();
      renderDoctors();
      refreshIcons();
    }

    const pkgBtn = event.target.closest("[data-book-package]");
    if (pkgBtn) {
      openBooking(pkgBtn.dataset.doctor || "", pkgBtn);
      const reasonInput = $("#patient-reason");
      if (reasonInput) reasonInput.value = `Package: ${pkgBtn.dataset.bookPackage}`;
      return;
    }

    const genderBtn = event.target.closest("[data-gender]");
    if (genderBtn) {
      state.gender = state.gender === "Female" ? "All" : "Female";
      genderBtn.classList.toggle("bg-tealbrand", state.gender === "Female");
      genderBtn.classList.toggle("text-white", state.gender === "Female");
      renderDoctors();
      refreshIcons();
    }

    const fee = event.target.closest("[data-fee]");
    if (fee) {
      state.fee = fee.dataset.fee;
      renderFilters();
      renderDoctors();
      refreshIcons();
    }

    const reviews = event.target.closest("[data-reviews]");
    if (reviews) {
      state.openReviews = state.openReviews === reviews.dataset.reviews ? "" : reviews.dataset.reviews;
      renderDoctors();
      refreshIcons();
    }

    const chip = event.target.closest("[data-date-chip]");
    if (chip) {
      $("#patient-date").value = chip.dataset.dateChip;
      state.selectedSlot = "";
      renderSlots();
    }

    const reschedule = event.target.closest("[data-reschedule]");
    if (reschedule) openBooking(reschedule.dataset.doctor || "", reschedule, reschedule.dataset.reschedule);

    const faqButton = event.target.closest("[data-faq-button]");
    if (faqButton) {
      const panel = document.getElementById(faqButton.getAttribute("aria-controls"));
      const expanded = faqButton.getAttribute("aria-expanded") === "true";
      faqButton.setAttribute("aria-expanded", String(!expanded));
      panel.classList.toggle("hidden", expanded);
      // rotate chevron to show open/closed state
      const chevron = faqButton.querySelector(".icon-chevron-down");
      if (chevron) chevron.classList.toggle("rotate-180", !expanded);
    }

    const opener = event.target.closest("[data-open-booking]");
    if (opener) openBooking(opener.dataset.doctor || "", opener);

    const slot = event.target.closest("[data-slot]");
    if (slot && !slot.disabled) {
      state.selectedSlot = slot.dataset.slot;
      setBookingError("");
      renderSlots();
    }

    const cancel = event.target.closest("[data-cancel]");
    if (cancel) cancelAppointment(cancel.dataset.cancel);

    const calendar = event.target.closest("[data-calendar]");
    if (calendar) {
      const row = getAppointments().find((item) => item.id === calendar.dataset.calendar);
      if (row) downloadCalendar(row);
    }
  });

  $("#booking-form").addEventListener("submit", submitBooking);
  $("#visit-form").addEventListener("submit", submitEnquiry);
  $("#patient-doctor").addEventListener("change", () => {
    state.selectedSlot = "";
    updateDoctorMeta();
    renderSlots();
  });
  ["#sym-fever", "#sym-area", "#sym-chronic"].forEach((sel) => {
    $(sel)?.addEventListener("change", (e) => {
      const docId = e.target.value;
      if (!docId) return;
      $("#patient-doctor").value = docId;
      state.selectedSlot = "";
      updateDoctorMeta();
      renderSlots();
      const doc = doctorById(docId);
      if (doc) showToast(`Suggested: ${doc.name} (${doc.specialty})`);
    });
  });
  $("#patient-date").addEventListener("change", () => {
    state.selectedSlot = "";
    renderSlots();
  });
  $("#doctor-search").addEventListener("input", () => {
    state.query = $("#doctor-search").value;
    renderDoctors();
    refreshIcons();
  });
  $("#patient-phone").addEventListener("input", () => {
    $("#patient-phone").value = phoneDigits($("#patient-phone").value);
  });
  $("#patient-age").addEventListener("input", () => {
    $("#patient-age").value = $("#patient-age").value.replace(/\D/g, "").slice(0, 3);
  });
  $("#enquiry-phone").addEventListener("input", () => {
    $("#enquiry-phone").value = phoneDigits($("#enquiry-phone").value);
  });
  $("#booking-close").addEventListener("click", closeBooking);
  $("#booking-success-close")?.addEventListener("click", closeBooking);
  $("#booking-backdrop").addEventListener("click", closeBooking);
  $("#success-done").addEventListener("click", () => {
    closeBooking();
    $("#bookings").scrollIntoView({ behavior: "smooth" });
  });
  $("#success-email").addEventListener("click", () => {
    if (!state.lastBooking) return;
    const row = state.lastBooking;
    const doctor = doctorById(row.doctorId);
    const body = bookingShareText(row);
    window.location.href = `mailto:${CareWellData.clinic.email}?subject=${encodeURIComponent(`aroclin confirmation ${row.bookingId || row.token}`)}&body=${encodeURIComponent(`${body}\n\nDoctor: ${doctor ? doctor.name : ""}\n`)}`;
  });
  $("#success-whatsapp").addEventListener("click", () => {
    if (!state.lastBooking) return;
    window.open(whatsappUrl(bookingShareText(state.lastBooking)), "_blank", "noopener");
  });
  $("#success-calendar").addEventListener("click", () => {
    if (state.lastBooking) downloadCalendar(state.lastBooking);
  });

  // Priority OPD Slot form submission -> WhatsApp Auto-Booking
  const freeSlotForm = $("#form-hold-free-slot");
  if (freeSlotForm) {
    freeSlotForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = ($("#free-slot-name")?.value || "").trim();
      const phone = phoneDigits($("#free-slot-phone")?.value || "");
      if ($("#free-slot-phone")) $("#free-slot-phone").value = phone;
      if (name.length < 2) {
        showToast(CareWellData.messages.name);
        $("#free-slot-name")?.focus();
        return;
      }
      if (!validPhone(phone)) {
        showToast(CareWellData.messages.phone);
        $("#free-slot-phone")?.focus();
        return;
      }
      const service = $("#free-slot-service")?.value || "General Physician OPD Consultation";
      const slot = $("#free-slot-time")?.value || "Today 11:30 AM";
      if (window.CareWellSystem && typeof window.CareWellSystem.testWhatsAppAutoBooking === "function") {
        window.CareWellSystem.testWhatsAppAutoBooking(name, phone, service, slot);
        freeSlotForm.reset();
      }
    });
  }

  // Sync booking count & lists when WhatsApp Hold or Admin updates appointments
  document.addEventListener("carewell:bookings-updated", () => {
    updateBookingCountAndLists();
  });

  // Big Font (Bada Akshar) & Dark Mode Toggles
  $("#big-font-toggle")?.addEventListener("click", () => {
    const on = document.documentElement.classList.toggle("big-font-mode");
    showToast(on ? "Larger text enabled" : "Standard text size enabled");
  });
  const dmBtn = $("#dark-mode-toggle");
  if (dmBtn) dmBtn.textContent = document.documentElement.classList.contains("dark-mode") ? "Light" : "Dark";
  dmBtn?.addEventListener("click", () => {
    const on = document.documentElement.classList.toggle("dark-mode");
    localStorage.setItem("carewell_dark_mode", on ? "true" : "false");
    dmBtn.textContent = on ? "Light" : "Dark";
    showToast(on ? "Dark Mode ON" : "Light Mode ON");
  });

  // Smart Symptom-to-Doctor Triage chips
  document.querySelectorAll("[data-triage-query]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const q = chip.dataset.triageQuery || "";
      const label = chip.dataset.triageLabel || "Doctor";
      const searchEl = $("#doctor-search");
      if (searchEl) {
        searchEl.value = q;
        searchEl.dispatchEvent(new Event("input", { bubbles: true }));
      }
      showToast(q ? `Recommended: ${label} specialists filtered below` : "Showing all aroclin doctors");
    });
  });

  // White-label clinic demo switcher
  const applyDemoClinic = (rawName) => {
    const clean = (rawName || "").trim();
    if (!clean) {
      showToast("Please enter your clinic name.");
      $("#demo-clinic-name")?.focus();
      return;
    }
    updateHeaderBrand(clean);
    document.title = `${clean} · Camp, Pune`;
    const kickerEl = $("#hero-kicker");
    if (kickerEl) kickerEl.textContent = `${clean} · OPD Monday to Saturday`;
    localStorage.setItem("carewell_whitelabel_name", clean);
    showToast(`Preview updated for ${clean}.`);
  };
  const savedClinicName = localStorage.getItem("carewell_whitelabel_name");
  if (savedClinicName) {
    updateHeaderBrand(savedClinicName);
    document.title = `${savedClinicName} · Camp, Pune`;
    const inputEl = $("#demo-clinic-name");
    if (inputEl) inputEl.value = savedClinicName;
  }
  $("#demo-clinic-apply")?.addEventListener("click", () => {
    applyDemoClinic($("#demo-clinic-name")?.value);
  });
  $("#demo-clinic-name")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyDemoClinic(e.target.value);
    }
  });

  // Language Toggle (Hinglish / English)
  const langToggle = $("#lang-toggle");
  if (langToggle) {
    // Start in English while retaining language choices saved with the current preference key.
    let currentLang = localStorage.getItem("carewell_lang_v2") || "en";
    const applyLang = (lang) => {
      langToggle.textContent = lang === "en" ? "HI" : "EN";
      const isEn = lang === "en";
      $("#hero-title").textContent = isEn ? "Healthcare on time," : "Sehat ka plan,";
      $("#hero-emphasis").textContent = isEn ? "without the waiting room." : "bina waiting ke chakkar.";
      $("#hero-body").textContent = isEn
        ? "From general consultations to cardiology, choose a doctor and reserve an appointment at a time that works for you."
        : "General consultation se cardiology tak, apne doctor ko chunein aur apne suvidha ke samay par appointment book karein.";
      $("#hero-primary").textContent = isEn ? "Book Appointment" : "Appointment book karein";
      $("#hero-secondary").textContent = isEn ? "View Doctors" : "Doctors dekhein";
      const h2Services = document.querySelector("#services h2");
      if (h2Services) h2Services.textContent = isEn ? "How can we help you?" : "Hum aapki kaise madad kar sakte hain?";
      const h2Doctors = document.querySelector("#doctors h2");
      if (h2Doctors) h2Doctors.textContent = isEn ? "Choose Your Doctor" : "Apne doctor ko chunein";
      const h2Queue = document.querySelector("#queue h2");
      if (h2Queue) h2Queue.textContent = isEn ? "Live OPD Token Status" : "Live OPD token ki sthiti";
      const h2Bookings = document.querySelector("#bookings h2");
      if (h2Bookings) h2Bookings.textContent = isEn ? "Your Appointments" : "Aapki appointments";
      const h2Steps = document.querySelector("#steps h2");
      if (h2Steps) h2Steps.textContent = isEn ? "Three simple steps, then visit." : "Teen aasan kadam, phir clinic aayein.";
      const h2Stories = document.querySelector("#stories h2");
      if (h2Stories) h2Stories.textContent = isEn ? "What our patients say." : "Hamare patients kya kehte hain.";
      const h2Faq = document.querySelector("#faq h2");
      if (h2Faq) h2Faq.textContent = isEn ? "Everything you need to know" : "Aapke sabhi zaroori sawaal";
      const h2Visit = document.querySelector("#visit h2");
      if (h2Visit) h2Visit.textContent = isEn ? "Where is the clinic?" : "Clinic kahan hai?";
      const opdLabel = document.querySelector("#home aside p.text-sm.font-semibold");
      if (opdLabel) opdLabel.textContent = isEn ? "Today's OPD" : "Aaj ki OPD";
      const opdBtn = document.querySelector("#home aside button[data-open-booking]");
      if (opdBtn) opdBtn.textContent = isEn ? "Book a Slot at This Clinic" : "Yahan appointment book karein";
      document.querySelectorAll("#service-grid button[data-jump-specialty]").forEach((b) => {
        b.innerHTML = isEn ? `Meet Our Doctors <span class="icon icon-arrow-right"></span>` : `Hamare doctors se milein <span class="icon icon-arrow-right"></span>`;
      });
    };
    applyLang(currentLang);
    langToggle.addEventListener("click", () => {
      currentLang = currentLang === "en" ? "hi" : "en";
      localStorage.setItem("carewell_lang_v2", currentLang);
      applyLang(currentLang);
      showToast(currentLang === "en" ? "Language switched to English" : "Language switched to Hinglish");
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !$("#booking-modal").classList.contains("hidden")) closeBooking();
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth >= 768) closeMenu();
  });
}

function renderPricing() {
  const grid = $("#pricing-grid");
  if (!grid || !Array.isArray(CareWellData.pricing)) return;
  grid.innerHTML = CareWellData.pricing.map((tier) => `
    <article class="ux-card-hover flex h-full flex-col rounded-3xl p-6 sm:p-7 ${
      tier.highlight
        ? "border-2 border-tealbrand bg-mint/40 shadow-md relative"
        : "border border-sky-100 bg-white shadow-xs"
    }">
      ${tier.highlight ? `<span class="inline-flex self-start rounded-full bg-tealbrand px-3 py-1 text-[11px] font-bold text-white mb-3">Most Popular</span>` : ""}
      <h3 class="font-display text-2xl font-semibold text-slate-950">${escapeHtml(tier.plan)}</h3>
      <p class="mt-1 text-xs text-slate-500">${escapeHtml(tier.subtitle || "")}</p>
      <div class="mt-4 flex items-baseline gap-1">
        <span class="font-display text-4xl font-bold text-slate-950">${formatInr(tier.price)}</span>
        <span class="text-xs font-medium text-slate-500">/ ${escapeHtml(tier.period)}</span>
      </div>
      <ul class="mt-6 flex-1 space-y-2.5 text-sm text-slate-700">
        ${tier.features.map((feat) => `
          <li class="flex items-start gap-2">
            <span class="icon icon-check icon-sm text-tealbrand mt-0.5 shrink-0"></span>
            <span>${escapeHtml(feat)}</span>
          </li>`).join("")}
      </ul>
      <button type="button" data-open-booking class="mt-6 inline-flex h-12 w-full items-center justify-center rounded-full text-sm font-bold transition ${
        tier.highlight
          ? "bg-tealbrand text-white hover:bg-[#083D54] shadow-sm"
          : "border border-sky-200 bg-white text-tealbrand hover:bg-mint"
      }">
        Start 3-Day Setup
      </button>
    </article>
  `).join("");
}

function renderOwnerStories() {
  const grid = $("#owner-stories-grid");
  if (!grid || !Array.isArray(CareWellData.ownerTestimonials)) return;
  grid.innerHTML = CareWellData.ownerTestimonials.map((item) => `
    <article class="ux-card-hover flex flex-col justify-between rounded-3xl border border-sky-100 bg-white p-6 sm:p-7 shadow-sm">
      <div>
        <div class="flex items-center justify-between gap-3 mb-4">
          <div class="flex items-center gap-3">
            <div class="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-tealbrand font-display text-lg font-bold text-white shadow-2xs">
              ${escapeHtml(item.avatar)}
            </div>
            <div>
              <h3 class="font-display text-lg font-semibold text-slate-950">${escapeHtml(item.name)}</h3>
              <p class="text-xs font-medium text-slate-500">${escapeHtml(item.clinic)}</p>
            </div>
          </div>
          <span class="icon icon-quote icon-lg text-sky-200 shrink-0"></span>
        </div>
        <p class="text-sm sm:text-base leading-relaxed text-slate-700">"${escapeHtml(item.quote)}"</p>
      </div>
      <div class="mt-5 pt-4 border-t border-sky-100 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span class="inline-flex items-center gap-1.5 rounded-full bg-mint border border-sky-200 px-3 py-1 font-bold text-tealbrand">
          <span class="icon icon-trending-up icon-xs"></span>
          ${escapeHtml(item.stat)}
        </span>
        <span class="font-semibold text-slate-500">${escapeHtml(item.beforeAfter || "")}</span>
      </div>
    </article>
  `).join("");
}

async function hydratePublicLiveState() {
  try {
    const [docsRes, qRes] = await Promise.all([
      fetch("/api/doctors", { cache: "no-store" }),
      fetch("/api/queue-sync", { cache: "no-store" })
    ]);
    if (docsRes.ok) {
      const serverDoctors = await docsRes.json();
      if (Array.isArray(serverDoctors) && serverDoctors.length > 0) {
        const localById = new Map(CareWellData.doctors.map((d) => [d.id, d]));
        CareWellData.doctors = serverDoctors.map((sd) => {
          const existing = localById.get(sd.id) || {};
          return {
            ...existing,
            ...sd,
            fee: Number(sd.fee ?? sd.fees ?? existing.fee ?? 500),
            fees: Number(sd.fees ?? sd.fee ?? existing.fee ?? 500),
            qualifications: sd.qualifications || existing.qualifications || "MBBS",
            location: sd.location || existing.location || "Camp, Pune",
            experienceYears: sd.experienceYears ?? existing.experienceYears ?? 5,
            bio: sd.bio || existing.bio || `${sd.specialty || "OPD"} specialist consultation.`,
            gender: sd.gender || existing.gender || "Female"
          };
        });
        renderHero();
        renderFilters();
        renderDoctors();
        const prevSelected = $("#patient-doctor")?.value || "";
        fillDoctorSelect(prevSelected);
        renderClinicStatus();
      }
    }
    if (qRes.ok) {
      const qData = await qRes.json();
      const token = Number(qData?.queueState?.currentToken || 0);
      const strip = $("#hero-urgency-strip");
      if (strip && token > 0) {
        strip.textContent = `Clinic OPD Mon–Sat · Currently serving token #${token} · Instant digital booking`;
      }
    }
  } catch (_) {}
}

function init() {
  seedAppointments();
  renderNav();
  renderHero();
  renderServices();
  renderPackages();
  renderFilters();
  renderDoctors();
  renderSteps();
  renderStories();
  renderFaqs();
  renderAppointments();
  renderVisit();
  renderPricing();
  renderOwnerStories();
  renderFooter();
  renderClinicStatus();
  fillDoctorSelect("");
  bindEvents();
  refreshIcons();
  initMotionAnd3D();
  hydratePublicLiveState();
}

function initMotionAnd3D() {
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sections = document.querySelectorAll("main section");
  sections.forEach((sec, idx) => {
    if (idx > 0) sec.classList.add("reveal-up");
  });

  if (!reduced && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08 });
    document.querySelectorAll(".reveal-up").forEach((el) => observer.observe(el));
  } else {
    document.querySelectorAll(".reveal-up").forEach((el) => el.classList.add("is-visible"));
  }

  // Global Crash Alert Monitor
  window.addEventListener("error", (ev) => {
    fetch("/api/monitoring/crash", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: ev.message, file: ev.filename, line: ev.lineno })
    }).catch(() => {});
  });

  const heroCard = $("#hero-opd-card");
  if (heroCard && !reduced && window.matchMedia("(pointer: fine)").matches) {
    heroCard.addEventListener("mousemove", (e) => {
      const rect = heroCard.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width - 0.5;
      const y = (e.clientY - rect.top) / rect.height - 0.5;
      heroCard.style.transform = `perspective(1000px) rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg) translateY(-4px)`;
    });
    heroCard.addEventListener("mouseleave", () => {
      heroCard.style.transform = "";
    });
  }
}

document.addEventListener("DOMContentLoaded", init);
