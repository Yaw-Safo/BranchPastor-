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
import { CHURCH_SERVICES } from "./churchOptions.js";

const FINANCE_ROLES = new Set(["super_admin", "church_admin"]);
const WRITE_ROLES = new Set([
  "super_admin",
  "church_admin",
  "education_coordinator",
  "data_entry_officer",
]);
const EVENT_MARKS = ["present", "absent", "excused"];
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

function localDate() {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${today.getFullYear()}-${month}-${day}`;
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
  const [transaction, setTransaction] = useState({
    type: "welfare_contribution",
    amount: "",
    date: localDate(),
    memberId: "",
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
  const sortedFinance = useMemo(
    () => [...financialRecords].sort((a, b) => b.date.localeCompare(a.date)),
    [financialRecords],
  );

  const financeTotals = useMemo(() => financialRecords.reduce((totals, record) => {
    const transactionType = getTransactionType(record.type);
    if (transactionType?.direction === "income") totals.income += record.amountPesewas || 0;
    if (transactionType?.direction === "expense") totals.expenses += record.amountPesewas || 0;
    return totals;
  }, { income: 0, expenses: 0 }), [financialRecords]);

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
    setSaving(true);
    setFormError("");
    setNotice("");
    try {
      const selectedMember = memberById.get(transaction.memberId);
      await setDoc(doc(collection(db, "financial_transactions")), {
        type: transaction.type,
        amountPesewas: Math.round(amount * 100),
        date: transaction.date,
        description: transaction.description.trim(),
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
        <div className="management-grid">
          <section className="panel management-form-panel">
            <ManagementHeading icon={CalendarCheck2} title="Record attendance" detail="Choose a service or activity, then mark each member." />
            {canManageChurchRecords ? (
              <form className="management-form" onSubmit={saveAttendance}>
                <div className="form-grid two">
                  <Field label="Service or event" required>
                    <select ref={serviceNameInput} value={eventName} onChange={(e) => setEventName(e.target.value)} required>
                      <option value="">Select a service</option>
                      {CHURCH_SERVICES.map((service) => <option key={service}>{service}</option>)}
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
            <ManagementHeading icon={CalendarCheck2} title="Recent gatherings" detail="Attendance records update member performance." />
            {loading ? <div className="table-state">Loading attendance…</div> :
              sortedEvents.length ? (
                <div className="history-list">
                  {sortedEvents.slice(0, 12).map((record) => {
                    const statuses = Object.values(record.memberMarks || {});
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
              ) : <SectionEmpty>No attendance events have been recorded.</SectionEmpty>}
          </section>
        </div>
      )}

      {financeTab && (
        <div className="management-grid">
          <section className="panel management-form-panel">
            <ManagementHeading icon={HandCoins} title="Record financial activity" detail="Amounts are recorded in Ghana cedis (GHS)." />
            <div className="finance-summary">
              <div><span>Money in</span><strong>{displayMoney(financeTotals.income)}</strong></div>
              <div><span>Money out</span><strong>{displayMoney(financeTotals.expenses)}</strong></div>
              <div><span>Balance</span><strong>{displayMoney(financeTotals.income - financeTotals.expenses)}</strong></div>
            </div>
            <form className="management-form" onSubmit={saveTransaction}>
              <div className="form-grid two">
                <Field label="Activity type" required>
                  <select value={transaction.type} onChange={(e) => setTransaction((current) => ({ ...current, type: e.target.value }))}>
                    {TRANSACTION_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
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
            <ManagementHeading icon={CircleDollarSign} title="Financial register" detail="Welfare, dues, income, and expenditure" />
            {loading ? <div className="table-state">Loading financial records…</div> :
              sortedFinance.length ? (
                <div className="finance-record-list">
                  {sortedFinance.slice(0, 20).map((record) => {
                    const type = getTransactionType(record.type);
                    const outgoing = type?.direction === "expense";
                    return (
                      <article className="history-row" key={record.id}>
                        <div className={`history-icon ${outgoing ? "expense-icon" : "income-icon"}`}><HandCoins size={16} /></div>
                        <div className="history-details"><strong>{type?.label || "Financial activity"}</strong><span>{record.date} · {record.memberName || record.description}</span></div>
                        <span className={`finance-amount ${outgoing ? "amount-out" : "amount-in"}`}>{outgoing ? "−" : "+"}{displayMoney(record.amountPesewas)}</span>
                      </article>
                    );
                  })}
                </div>
              ) : <SectionEmpty>No financial activities have been recorded.</SectionEmpty>}
          </section>
        </div>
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
