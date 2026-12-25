import { useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import {
  Activity,
  CalendarCheck2,
  CircleDollarSign,
  HandCoins,
  Plus,
  TrendingUp,
} from "lucide-react";
import { DEFAULT_CHURCH_SETTINGS } from "./churchSettings.js";

const FINANCE_ROLES = new Set(["super_admin", "church_admin"]);
const WRITE_ROLES = new Set([
  "super_admin",
  "church_admin",
  "education_coordinator",
  "data_entry_officer",
]);
const EVENT_MARKS = ["present", "absent", "excused"];
const FINANCE_PAYMENT_METHODS = ["Cash", "Mobile money", "Bank transfer", "Other"];
const TRANSACTION_TYPES = [
  { value: "welfare_contribution", label: "Welfare contribution", direction: "income" },
  { value: "membership_dues", label: "Membership dues", direction: "income" },
  { value: "dues_payment", label: "Dues payment", direction: "income" },
  { value: "other_income", label: "Other income", direction: "income" },
  { value: "expense", label: "Other expense", direction: "expense" },
];
const LEGACY_TRANSACTION_TYPES = [
  { value: "welfare_support", label: "Welfare support paid", direction: "expense" },
];
const formatter = new Intl.NumberFormat("en-GH", {
  style: "currency",
  currency: "GHS",
  minimumFractionDigits: 2,
});

function getTransactionType(type) {
  return TRANSACTION_TYPES.find((item) => item.value === type) ||
    LEGACY_TRANSACTION_TYPES.find((item) => item.value === type);
}

function getFinanceCategoryLabel(record) {
  return record.category || getTransactionType(record.type)?.label || "Other activity";
}

function localDate() {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${today.getFullYear()}-${month}-${day}`;
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function getDateRange(period, customFrom, customTo) {
  if (period === "custom") {
    return {
      from: customFrom,
      to: customTo,
      valid: Boolean(customFrom && customTo && customFrom <= customTo),
    };
  }
  const today = new Date();
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const to = new Date(from);
  if (period === "week") {
    from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
    to.setTime(from.getTime());
    to.setDate(from.getDate() + 6);
  } else if (period === "year") {
    from.setMonth(0, 1);
    to.setFullYear(from.getFullYear(), 11, 31);
  } else {
    from.setDate(1);
    to.setMonth(to.getMonth() + 1, 0);
  }
  return { from: dateKey(from), to: dateKey(to), valid: true };
}

function displayDate(dateString) {
  if (!dateString) return "—";
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

function shiftDate(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

function displayMoney(pesewas) {
  return formatter.format((pesewas || 0) / 100);
}

function getMemberName(member) {
  return [member.firstName, member.middleName, member.surname]
    .filter(Boolean)
    .join(" ");
}

function Field({ label, required, children }) {
  return (
    <label className="field">
      <span>{label}{required && <b> *</b>}</span>
      {children}
    </label>
  );
}

function SectionEmpty({ children }) {
  return <div className="management-empty">{children}</div>;
}

export default function ChurchManagement({
  db,
  user,
  profile,
  members,
  settings = DEFAULT_CHURCH_SETTINGS,
  section,
  focusService = 0,
}) {
  const [attendanceEvents, setAttendanceEvents] = useState([]);
  const [financialRecords, setFinancialRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [recordsError, setRecordsError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [eventName, setEventName] = useState("");
  const [eventDate, setEventDate] = useState(localDate);
  const [marks, setMarks] = useState({});
  const [attendancePeriod, setAttendancePeriod] = useState("month");
  const [customAttendanceFrom, setCustomAttendanceFrom] = useState(() => `${localDate().slice(0, 8)}01`);
  const [customAttendanceTo, setCustomAttendanceTo] = useState(localDate);
  const [attendanceService, setAttendanceService] = useState("All services");
  const [financePeriod, setFinancePeriod] = useState("month");
  const [customFinanceFrom, setCustomFinanceFrom] = useState(() => `${localDate().slice(0, 8)}01`);
  const [customFinanceTo, setCustomFinanceTo] = useState(localDate);
  const [financeCategory, setFinanceCategory] = useState("All categories");
  const [transaction, setTransaction] = useState({
    type: "welfare_contribution",
    amount: "",
    date: localDate(),
    memberId: "",
    categoryId: "welfare_contribution",
    paymentMethod: "Cash",
    description: "",
  });
  const serviceNameInput = useRef(null);

  const canManageChurchRecords = WRITE_ROLES.has(profile?.role);
  const canManageFinances = FINANCE_ROLES.has(profile?.role);
  const initialTab = section === "Finance"
    ? "Finances"
    : section === "Reports"
      ? "Performance"
      : "Attendance";
  const activeTab = initialTab;

  useEffect(() => {
    if (section === "Attendance" && focusService > 0) {
      serviceNameInput.current?.focus();
    }
  }, [section, focusService]);

  useEffect(() => {
    if (!db || !user) return undefined;
    setLoading(true);
    setRecordsError("");
    const unsubscribers = [];
    const errors = [];
    const addCollectionListener = (name, setter) => {
      unsubscribers.push(onSnapshot(
        collection(db, name),
        (snapshot) => {
          setter(snapshot.docs.map((record) => ({
            id: record.id,
            ...record.data(),
          })));
          setLoading(false);
        },
        (error) => {
          errors.push(`${name}: ${error.message}`);
          setRecordsError(`Could not load church records: ${errors.join("; ")}`);
          setLoading(false);
        },
      ));
    };

    addCollectionListener("attendance_events", setAttendanceEvents);
    if (canManageFinances) {
      addCollectionListener("financial_transactions", setFinancialRecords);
    }
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [db, user, canManageFinances]);

  const memberById = useMemo(
    () => new Map(members.map((member) => [member.id, member])),
    [members],
  );
  const sortedEvents = useMemo(
    () => [...attendanceEvents].sort((a, b) => b.date.localeCompare(a.date)),
    [attendanceEvents],
  );
  const attendanceDateRange = useMemo(
    () => getDateRange(attendancePeriod, customAttendanceFrom, customAttendanceTo),
    [attendancePeriod, customAttendanceFrom, customAttendanceTo],
  );
  const attendanceServiceOptions = useMemo(
    () => [...new Set([...settings.services, ...attendanceEvents.map((event) => event.eventName).filter(Boolean)])],
    [settings.services, attendanceEvents],
  );
  const filteredAttendanceEvents = useMemo(() => sortedEvents.filter((event) =>
    attendanceDateRange.valid &&
    event.date >= attendanceDateRange.from &&
    event.date <= attendanceDateRange.to &&
    (attendanceService === "All services" || event.eventName === attendanceService),
  ), [sortedEvents, attendanceDateRange, attendanceService]);
  const attendanceAnalytics = useMemo(() => {
    const totals = filteredAttendanceEvents.reduce((result, record) => {
      for (const status of Object.values(record.memberMarks || {})) {
        if (!EVENT_MARKS.includes(status)) continue;
        result.marked += 1;
        if (status === "present") result.present += 1;
        if (status === "absent") result.absent += 1;
        if (status === "excused") result.excused += 1;
      }
      return result;
    }, { present: 0, absent: 0, excused: 0, marked: 0 });
    return {
      ...totals,
      sessions: filteredAttendanceEvents.length,
      averagePresent: filteredAttendanceEvents.length
        ? Math.round(totals.present / filteredAttendanceEvents.length)
        : 0,
      attendanceRate: totals.marked
        ? Math.round((totals.present / totals.marked) * 100)
        : 0,
    };
  }, [filteredAttendanceEvents]);
  const sortedFinance = useMemo(
    () => [...financialRecords].sort((a, b) => b.date.localeCompare(a.date)),
    [financialRecords],
  );

  const financeDateRange = useMemo(
    () => getDateRange(financePeriod, customFinanceFrom, customFinanceTo),
    [financePeriod, customFinanceFrom, customFinanceTo],
  );
  const previousFinanceDateRange = useMemo(() => {
    if (!financeDateRange.valid) return { from: "", to: "" };
    const days = Math.round((Date.parse(`${financeDateRange.to}T00:00:00Z`) - Date.parse(`${financeDateRange.from}T00:00:00Z`)) / 86400000) + 1;
    const to = shiftDate(financeDateRange.from, -1);
    return { from: shiftDate(to, -(days - 1)), to };
  }, [financeDateRange]);
  const financeCategoryOptions = useMemo(
    () => [...new Set([
      ...settings.financeCategories.map((category) => category.label),
      ...financialRecords.map(getFinanceCategoryLabel),
    ])].sort(),
    [settings.financeCategories, financialRecords],
  );
  const filteredFinance = useMemo(() => sortedFinance.filter((record) =>
    financeDateRange.valid &&
    record.date >= financeDateRange.from &&
    record.date <= financeDateRange.to &&
    (financeCategory === "All categories" || getFinanceCategoryLabel(record) === financeCategory),
  ), [sortedFinance, financeDateRange, financeCategory]);
  const previousFinanceRecords = useMemo(() => financialRecords.filter((record) =>
    record.date >= previousFinanceDateRange.from &&
    record.date <= previousFinanceDateRange.to &&
    (financeCategory === "All categories" || getFinanceCategoryLabel(record) === financeCategory),
  ), [financialRecords, previousFinanceDateRange, financeCategory]);
  const financeAnalytics = useMemo(() => {
    const summarize = (records) => records.reduce((totals, record) => {
      const type = getTransactionType(record.type);
      if (type?.direction === "income") totals.income += record.amountPesewas || 0;
      if (type?.direction === "expense") totals.expenses += record.amountPesewas || 0;
      return totals;
    }, { income: 0, expenses: 0 });
    const totals = summarize(filteredFinance);
    const previous = summarize(previousFinanceRecords);
    const categories = new Map();
    const paymentMethods = new Map();
    const memberActivity = new Map();
    for (const record of filteredFinance) {
      const label = getFinanceCategoryLabel(record);
      categories.set(label, (categories.get(label) || 0) + (record.amountPesewas || 0));
      const paymentMethod = record.paymentMethod || "Not specified";
      paymentMethods.set(paymentMethod, (paymentMethods.get(paymentMethod) || 0) + (record.amountPesewas || 0));
      const memberName = record.memberName || "Unlinked transactions";
      memberActivity.set(memberName, (memberActivity.get(memberName) || 0) + (record.amountPesewas || 0));
    }
    return {
      ...totals,
      balance: totals.income - totals.expenses,
      previousIncome: previous.income,
      incomeGrowth: previous.income
        ? Math.round(((totals.income - previous.income) / previous.income) * 100)
        : null,
      categories: [...categories].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount),
      paymentMethods: [...paymentMethods].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount),
      memberActivity: [...memberActivity].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount).slice(0, 5),
    };
  }, [filteredFinance, previousFinanceRecords]);

  const performance = useMemo(() => members.map((member) => {
    const present = attendanceEvents.reduce((count, event) =>
      count + (event.memberMarks?.[member.id] === "present" ? 1 : 0), 0);
    const recorded = attendanceEvents.reduce((count, event) =>
      count + (EVENT_MARKS.includes(event.memberMarks?.[member.id]) ? 1 : 0), 0);
    return {
      member,
      attendancePercent: recorded ? Math.round((present / recorded) * 100) : null,
      eventsRecorded: recorded,
    };
  }).sort((a, b) => (a.member.surname || "").localeCompare(b.member.surname || "")), [
    members,
    attendanceEvents,
  ]);

  async function saveAttendance(event) {
    event.preventDefault();
    const cleanName = eventName.trim();
    if (!cleanName || !eventDate) {
      setFormError("Enter an event name and date.");
      return;
    }
    if (!members.length) {
      setFormError("Add members before recording attendance.");
      return;
    }
    const unmarked = members.filter((member) => !EVENT_MARKS.includes(marks[member.id]));
    if (unmarked.length) {
      setFormError(`Mark attendance for every member. ${unmarked.length} still need a status.`);
      return;
    }
    if (attendanceEvents.some((record) =>
      record.date === eventDate &&
      record.eventName?.trim().toLocaleLowerCase() === cleanName.toLocaleLowerCase(),
    )) {
      setFormError("An attendance event with this name and date is already recorded.");
      return;
    }
    setSaving(true);
    setFormError("");
    setNotice("");
    try {
      const eventRef = doc(collection(db, "attendance_events"));
      await setDoc(eventRef, {
        eventName: cleanName,
        date: eventDate,
        memberMarks: Object.fromEntries(members.map((member) => [member.id, marks[member.id]])),
        recordedBy: user.uid,
        createdAt: serverTimestamp(),
      });
      setAttendanceEvents((existing) => [{
        id: eventRef.id,
        eventName: cleanName,
        date: eventDate,
        memberMarks: { ...marks },
        recordedBy: user.uid,
      }, ...existing]);
      setEventName("");
      setMarks({});
      setNotice(`Attendance recorded for ${members.length} members.`);
    } catch (error) {
      setFormError(`Could not record attendance: ${error.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function saveTransaction(event) {
    event.preventDefault();
    const amount = Number(transaction.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
      setFormError("Enter an amount greater than 0 and no more than GHS 100,000,000.");
      return;
    }
    if (!transaction.description.trim() || !transaction.date) {
      setFormError("Enter a description and transaction date.");
      return;
    }
    const selectedCategory = settings.financeCategories.find((category) => category.id === transaction.categoryId) || settings.financeCategories[0];
    if (!selectedCategory) {
      setFormError("Choose an available finance category in church settings.");
      return;
    }
    setSaving(true);
    setFormError("");
    setNotice("");
    try {
      const selectedMember = memberById.get(transaction.memberId);
      await setDoc(doc(collection(db, "financial_transactions")), {
        type: selectedCategory.direction === "expense" ? "expense" : selectedCategory.transactionType,
        category: selectedCategory.label,
        categoryId: selectedCategory.id,
        amountPesewas: Math.round(amount * 100),
        date: transaction.date,
        description: transaction.description.trim(),
        paymentMethod: transaction.paymentMethod,
        memberId: selectedMember?.id || null,
        memberName: selectedMember ? getMemberName(selectedMember) : null,
        recordedBy: user.uid,
        createdAt: serverTimestamp(),
      });
      setTransaction((current) => ({
        ...current,
        amount: "",
        description: "",
        memberId: "",
      }));
      setNotice("Financial activity recorded.");
    } catch (error) {
      setFormError(`Could not record financial activity: ${error.message}`);
    } finally {
      setSaving(false);
    }
  }

  const financeTab = activeTab === "Finances" && canManageFinances;
  const sectionTitle = section === "Finance"
    ? "Finance"
    : section === "Reports"
      ? "Reports & performance"
      : "Attendance";
  return (
    <section className="church-management">
      <div className="welcome-row members-welcome">
        <div>
          <span className="eyebrow"><Activity size={13} /> CHURCH OPERATIONS</span>
          <h1>{sectionTitle}</h1>
          <p>{section === "Reports"
            ? "Review member attendance and participation."
            : section === "Finance"
              ? "Record welfare, dues, other income, and expenses in GHS."
              : "Record services and activities, then review member attendance."}</p>
        </div>
      </div>
      {recordsError && <div className="notice-error" role="alert">{recordsError}</div>}
      {activeTab === "Attendance" && (
        <>
        <section className="panel attendance-analytics-panel">
          <div className="attendance-analytics-heading">
            <div><h2>Attendance analytics</h2><p>Measure attendance by period and service.</p></div>
            <label className="attendance-service-select">
              <span>Service</span>
              <select value={attendanceService} onChange={(event) => setAttendanceService(event.target.value)}>
                <option>All services</option>
                {attendanceServiceOptions.map((service) => <option key={service}>{service}</option>)}
              </select>
            </label>
          </div>
          <div className="attendance-range-controls">
            <div className="attendance-period-buttons" aria-label="Attendance reporting period">
              {[["week", "This week"], ["month", "This month"], ["year", "This year"], ["custom", "Custom"]].map(([period, label]) => (
                <button
                  key={period}
                  className={attendancePeriod === period ? "attendance-period-button attendance-period-active" : "attendance-period-button"}
                  onClick={() => setAttendancePeriod(period)}
                  aria-pressed={attendancePeriod === period}
                >
                  {label}
                </button>
              ))}
            </div>
            {attendancePeriod === "custom" && (
              <div className="attendance-custom-range">
                <label>From<input type="date" value={customAttendanceFrom} onChange={(event) => setCustomAttendanceFrom(event.target.value)} /></label>
                <label>To<input type="date" value={customAttendanceTo} onChange={(event) => setCustomAttendanceTo(event.target.value)} /></label>
              </div>
            )}
            <span className="attendance-range-label">
              {attendanceDateRange.valid
                ? `${displayDate(attendanceDateRange.from)} – ${displayDate(attendanceDateRange.to)}`
                : "Choose a valid date range"}
            </span>
          </div>
          {attendanceDateRange.valid ? (
            <div className="attendance-summary-grid">
              <div><strong>{loading ? "…" : attendanceAnalytics.averagePresent}</strong><span>Average present per service</span></div>
              <div><strong>{loading ? "…" : `${attendanceAnalytics.attendanceRate}%`}</strong><span>Attendance rate</span></div>
              <div><strong>{loading ? "…" : attendanceAnalytics.present}</strong><span>Present marks</span></div>
              <div><strong>{loading ? "…" : attendanceAnalytics.absent}</strong><span>Absent marks</span></div>
            </div>
          ) : <p className="attendance-range-error">The start date must be on or before the end date.</p>}
          <div className="attendance-analytics-footer">
            <span>{loading ? "Loading sessions…" : `${attendanceAnalytics.sessions} ${attendanceAnalytics.sessions === 1 ? "session" : "sessions"} in this period`}</span>
            <span>{attendanceAnalytics.excused} excused marks</span>
          </div>
        </section>
        <div className="management-grid">
          <section className="panel management-form-panel">
            <ManagementHeading icon={CalendarCheck2} title="Record attendance" detail="Choose a service or activity, then mark each member." />
            {canManageChurchRecords ? (
              <form className="management-form" onSubmit={saveAttendance}>
                <div className="form-grid two">
                  <Field label="Service or event" required>
                    <select ref={serviceNameInput} value={eventName} onChange={(e) => setEventName(e.target.value)} required>
                      <option value="">Select a service</option>
                      {settings.services.map((service) => <option key={service}>{service}</option>)}
                    </select>
                  </Field>
                  <Field label="Date" required>
                    <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} required />
                  </Field>
                </div>
                <div className="roster-heading"><strong>Member roll</strong><span>{members.length} members</span></div>
                {members.length ? (
                  <div className="attendance-roster">
                    {members.map((member) => (
                      <label className="attendance-member" key={member.id}>
                        <span>{getMemberName(member) || "Unnamed member"}<small>{member.category || "Group not assigned"}</small></span>
                        <select
                          aria-label={`Attendance status for ${getMemberName(member)}`}
                          value={marks[member.id] || ""}
                          onChange={(e) => setMarks((current) => ({ ...current, [member.id]: e.target.value }))}
                          required
                        >
                          <option value="">Choose status</option>
                          <option value="present">Present</option>
                          <option value="absent">Absent</option>
                          <option value="excused">Excused</option>
                        </select>
                      </label>
                    ))}
                  </div>
                ) : <SectionEmpty>Add members before recording attendance.</SectionEmpty>}
                <FormFeedback error={formError} notice={notice} />
                <div className="team-form-actions">
                  <button className="button button-primary" disabled={saving || !members.length}>
                    <Plus size={15} /> {saving ? "Saving attendance…" : "Save attendance"}
                  </button>
                </div>
              </form>
            ) : <SectionEmpty>Your role can view attendance but cannot record it.</SectionEmpty>}
          </section>
          <section className="panel management-history-panel">
            <ManagementHeading icon={CalendarCheck2} title="Attendance sessions" detail="Sessions matching the selected period and service." />
            {loading ? <div className="table-state">Loading attendance…</div> :
              filteredAttendanceEvents.length ? (
                <div className="history-list">
                  {filteredAttendanceEvents.slice(0, 12).map((record) => {
                    const statuses = Object.values(record.memberMarks || {}).filter((status) => EVENT_MARKS.includes(status));
                    const present = statuses.filter((status) => status === "present").length;
                    return (
                      <article className="history-row" key={record.id}>
                        <div className="history-icon attendance-icon"><CalendarCheck2 size={16} /></div>
                        <div className="history-details"><strong>{record.eventName}</strong><span>{record.date} · {present} of {statuses.length} present</span></div>
                        <span className="history-number">{statuses.length ? `${Math.round((present / statuses.length) * 100)}%` : "—"}</span>
                      </article>
                    );
                  })}
                </div>
              ) : <SectionEmpty>{attendanceEvents.length ? "No sessions match these filters." : "No attendance events have been recorded."}</SectionEmpty>}
          </section>
        </div>
        </>
      )}

      {financeTab && (
        <>
        <section className="panel finance-analytics-panel">
          <ManagementHeading icon={TrendingUp} title="Financial overview" detail="Analyze income, expenses, payment methods, and member-linked activity." />
          <div className="finance-filter-controls">
            <div className="attendance-period-buttons" aria-label="Financial reporting period">
              {[["week", "This week"], ["month", "This month"], ["year", "This year"], ["custom", "Custom"]].map(([period, label]) => (
                <button
                  key={period}
                  className={financePeriod === period ? "attendance-period-button attendance-period-active" : "attendance-period-button"}
                  onClick={() => setFinancePeriod(period)}
                  aria-pressed={financePeriod === period}
                >
                  {label}
                </button>
              ))}
            </div>
            {financePeriod === "custom" && (
              <div className="attendance-custom-range">
                <label>From<input type="date" value={customFinanceFrom} onChange={(event) => setCustomFinanceFrom(event.target.value)} /></label>
                <label>To<input type="date" value={customFinanceTo} onChange={(event) => setCustomFinanceTo(event.target.value)} /></label>
              </div>
            )}
            <select value={financeCategory} onChange={(event) => setFinanceCategory(event.target.value)} aria-label="Filter financial records by category">
              <option>All categories</option>
              {financeCategoryOptions.map((category) => <option key={category}>{category}</option>)}
            </select>
            <span className="attendance-range-label">
              {financeDateRange.valid
                ? `${displayDate(financeDateRange.from)} – ${displayDate(financeDateRange.to)}`
                : "Choose a valid date range"}
            </span>
          </div>
          {financeDateRange.valid ? (
            <>
              <div className="finance-insight-cards">
                <div><span>Income</span><strong>{loading ? "…" : displayMoney(financeAnalytics.income)}</strong></div>
                <div><span>Expenses</span><strong>{loading ? "…" : displayMoney(financeAnalytics.expenses)}</strong></div>
                <div><span>Net balance</span><strong>{loading ? "…" : displayMoney(financeAnalytics.balance)}</strong></div>
                <div><span>Income vs previous period</span><strong>{loading ? "…" : financeAnalytics.incomeGrowth === null ? (financeAnalytics.income ? "New activity" : "—") : `${financeAnalytics.incomeGrowth > 0 ? "+" : ""}${financeAnalytics.incomeGrowth}%`}</strong></div>
              </div>
              <div className="finance-breakdown-grid">
                <div className="finance-breakdown">
                  <h3>Activity categories</h3>
                  {financeAnalytics.categories.length ? financeAnalytics.categories.map((item) => (
                    <div className="finance-breakdown-row" key={item.label}>
                      <div><span>{item.label}</span><strong>{displayMoney(item.amount)}</strong></div>
                      <i><b style={{ width: `${Math.max(5, Math.round((item.amount / Math.max(...financeAnalytics.categories.map((category) => category.amount), 1)) * 100))}%` }} /></i>
                    </div>
                  )) : <p className="finance-breakdown-empty">No activity in this period.</p>}
                </div>
                <div className="finance-breakdown">
                  <h3>Payment methods</h3>
                  {financeAnalytics.paymentMethods.length ? financeAnalytics.paymentMethods.map((item) => (
                    <div className="finance-breakdown-row finance-simple-row" key={item.label}>
                      <span>{item.label}</span><strong>{displayMoney(item.amount)}</strong>
                    </div>
                  )) : <p className="finance-breakdown-empty">No activity in this period.</p>}
                  <h3 className="finance-secondary-heading">Member-linked activity</h3>
                  {financeAnalytics.memberActivity.length ? financeAnalytics.memberActivity.map((item) => (
                    <div className="finance-breakdown-row finance-simple-row" key={item.label}>
                      <span>{item.label}</span><strong>{displayMoney(item.amount)}</strong>
                    </div>
                  )) : <p className="finance-breakdown-empty">No linked activity in this period.</p>}
                </div>
              </div>
            </>
          ) : <p className="attendance-range-error">The start date must be on or before the end date.</p>}
          <div className="attendance-analytics-footer">
            <span>{loading ? "Loading transactions…" : `${filteredFinance.length} ${filteredFinance.length === 1 ? "transaction" : "transactions"} in this period`}</span>
            <span>Growth compares income with the immediately preceding period.</span>
          </div>
        </section>
        <div className="management-grid">
          <section className="panel management-form-panel">
            <ManagementHeading icon={HandCoins} title="Record financial activity" detail="Amounts are recorded in Ghana cedis (GHS)." />
            <form className="management-form" onSubmit={saveTransaction}>
              <div className="form-grid two">
                <Field label="Activity category" required>
                  <select value={settings.financeCategories.some((category) => category.id === transaction.categoryId) ? transaction.categoryId : settings.financeCategories[0]?.id || ""} onChange={(e) => setTransaction((current) => ({ ...current, categoryId: e.target.value }))} required>
                    {settings.financeCategories.map((category) => <option key={category.id} value={category.id}>{category.label} · {category.direction}</option>)}
                  </select>
                </Field>
                <Field label="Amount (GHS)" required>
                  <input type="number" min="0.01" max="100000000" step="0.01" value={transaction.amount} onChange={(e) => setTransaction((current) => ({ ...current, amount: e.target.value }))} required />
                </Field>
              </div>
              <div className="form-grid two">
                <Field label="Date" required>
                  <input type="date" value={transaction.date} onChange={(e) => setTransaction((current) => ({ ...current, date: e.target.value }))} required />
                </Field>
                <Field label="Payment method" required>
                  <select value={transaction.paymentMethod} onChange={(e) => setTransaction((current) => ({ ...current, paymentMethod: e.target.value }))}>
                    {FINANCE_PAYMENT_METHODS.map((method) => <option key={method}>{method}</option>)}
                  </select>
                </Field>
              </div>
              <div className="form-grid two">
                <Field label="Related member">
                  <select value={transaction.memberId} onChange={(e) => setTransaction((current) => ({ ...current, memberId: e.target.value }))}>
                    <option value="">Not linked to a member</option>
                    {members.map((member) => <option key={member.id} value={member.id}>{getMemberName(member)}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Description / reference" required>
                <input value={transaction.description} onChange={(e) => setTransaction((current) => ({ ...current, description: e.target.value }))} maxLength={240} placeholder="Add a clear description" required />
              </Field>
              <p className="form-hint">Financial entries are kept as a record and cannot be edited or removed from this screen. Check the details before saving.</p>
              <FormFeedback error={formError} notice={notice} />
              <div className="team-form-actions">
                <button className="button button-primary" disabled={saving}><Plus size={15} /> {saving ? "Saving transaction…" : "Save activity"}</button>
              </div>
            </form>
          </section>
          <section className="panel management-history-panel">
            <ManagementHeading icon={CircleDollarSign} title="Financial register" detail="Transactions matching the selected period and category" />
            {loading ? <div className="table-state">Loading financial records…</div> :
              filteredFinance.length ? (
                <div className="finance-record-list">
                  {filteredFinance.slice(0, 20).map((record) => {
                    const type = getTransactionType(record.type);
                    const outgoing = type?.direction === "expense";
                    return (
                      <article className="history-row" key={record.id}>
                        <div className={`history-icon ${outgoing ? "expense-icon" : "income-icon"}`}><HandCoins size={16} /></div>
                        <div className="history-details"><strong>{record.category || type?.label || "Financial activity"}</strong><span>{record.date} · {record.paymentMethod || "Not specified"} · {record.memberName || record.description}</span></div>
                        <span className={`finance-amount ${outgoing ? "amount-out" : "amount-in"}`}>{outgoing ? "−" : "+"}{displayMoney(record.amountPesewas)}</span>
                      </article>
                    );
                  })}
                </div>
              ) : <SectionEmpty>{financialRecords.length ? "No transactions match these filters." : "No financial activities have been recorded."}</SectionEmpty>}
          </section>
        </div>
        </>
      )}

      {activeTab === "Performance" && (
        <section className="panel performance-panel">
          <ManagementHeading icon={TrendingUp} title="Member attendance" detail="Compare each member's recorded attendance." />
          {loading ? <div className="table-state">Loading performance data…</div> :
            members.length ? (
              <div className="table-scroll">
                <table className="member-table performance-table">
                  <thead><tr><th>MEMBER</th><th>CHURCH GROUP</th><th>ATTENDANCE</th><th>EVENTS RECORDED</th></tr></thead>
                  <tbody>
                    {performance.map(({ member, attendancePercent, eventsRecorded }) => (
                      <tr key={member.id}>
                        <td><div className="performance-member"><strong>{getMemberName(member) || "Unnamed member"}</strong><span>{member.memberId}</span></div></td>
                        <td>{member.category || "Group not assigned"}</td>
                        <td>{attendancePercent === null ? "No attendance" : `${attendancePercent}%`}</td>
                        <td>{eventsRecorded}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <SectionEmpty>Add members and record service attendance to track participation.</SectionEmpty>}
        </section>
      )}

      {section === "Finance" && !canManageFinances && <SectionEmpty>Finance records are limited to Super Administrators and Church Administrators.</SectionEmpty>}
    </section>
  );
}

function ManagementHeading({ icon: Icon, title, detail }) {
  return (
    <div className="panel-heading management-heading">
      <div className="management-title-wrap">
        <div className="management-heading-icon"><Icon size={17} /></div>
        <div><h2>{title}</h2><p>{detail}</p></div>
      </div>
    </div>
  );
}

function FormFeedback({ error, notice }) {
  return (
    <>
      {error && <p className="form-error team-feedback" role="alert">{error}</p>}
      {notice && <p className="team-success" role="status">{notice}</p>}
    </>
  );
}
