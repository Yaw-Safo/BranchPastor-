import { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Briefcase,
  BookOpen,
  CalendarCheck2,
  ChevronDown,
  CircleHelp,
  CircleDollarSign,
  Cake,
  Download,
  Eye,
  FileText,
  CalendarDays,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Plus,
  Phone,
  Printer,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  UserPlus,
  UserRoundX,
  Wrench,
  X,
} from "lucide-react";
import { auth } from "./firebase";
import ChurchManagement from "./ChurchManagement.jsx";
import VisitorsPage from "./VisitorsPage.jsx";
import ChurchSettingsPage from "./ChurchSettingsPage.jsx";
import ReportsPage from "./ReportsPage.jsx";
import { DEFAULT_CHURCH_SETTINGS, normalizeChurchSettings } from "./churchSettings.js";

const CATEGORIES = [
  "Sabbath school",
  "Yoka",
  "Main Stream",
];
const SABBATH_SCHOOL_CLASSES = [
  "Safo class",
  "Rhoda class",
  "Samuel class",
];
const POSITION_OPTIONS = [
  "Secretary",
  "Pastor",
  "Financial Secretary",
  "Treasurer",
  "Temple Affair",
  "Organizer",
  "Men Leader",
  "Women Leader",
  "Youth Leader",
  "Men/Women Leader",
];
const MEMBER_STATUSES = [
  { field: "isStudent", label: "Student" },
  { field: "isWorker", label: "Worker" },
  { field: "isApprentice", label: "Apprentice" },
];
const WRITABLE_ROLES = new Set([
  "super_admin",
  "church_admin",
  "education_coordinator",
  "data_entry_officer",
]);
const FINANCE_ROLES = new Set(["super_admin", "church_admin"]);
const ROLE_LABELS = {
  super_admin: "Super administrator",
  church_admin: "Church administrator",
  education_coordinator: "Membership coordinator",
  data_entry_officer: "Data entry officer",
  read_only: "Read-only user",
};
const TEAM_ROLES = [
  { value: "super_admin", label: "Super administrator", detail: "Full system and account access" },
  { value: "church_admin", label: "Church administrator", detail: "Manage membership and church operations" },
  { value: "education_coordinator", label: "Membership coordinator", detail: "Manage member and attendance records" },
  { value: "data_entry_officer", label: "Data entry officer", detail: "Register members and enter attendance" },
  { value: "read_only", label: "Read-only user", detail: "View permitted records and reports" },
];

function getAge(dateOfBirth) {
  if (!dateOfBirth) return null;
  const birthDate = new Date(`${dateOfBirth}T00:00:00`);
  if (Number.isNaN(birthDate.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const beforeBirthday =
    today.getMonth() < birthDate.getMonth() ||
    (today.getMonth() === birthDate.getMonth() &&
      today.getDate() < birthDate.getDate());
  if (beforeBirthday) age -= 1;
  return age >= 0 ? age : null;
}

function getAgeGroup(age) {
  if (age >= 4 && age <= 16) return "Sabbath school";
  if (age >= 17 && age <= 29) return "Yoka";
  if (age >= 30) return "Main Stream";
  return "";
}

function getMemberGroup(member) {
  const ageGroup = getAgeGroup(getAge(member.dateOfBirth));
  if (ageGroup) return ageGroup;
  if (SABBATH_SCHOOL_CLASSES.includes(member.category)) return "Sabbath school";
  if (member.category === "Mainstream church") return "Main Stream";
  return CATEGORIES.includes(member.category) ? member.category : "";
}

function getMemberSabbathClass(member) {
  if (SABBATH_SCHOOL_CLASSES.includes(member.sabbathClass)) return member.sabbathClass;
  return SABBATH_SCHOOL_CLASSES.includes(member.category) ? member.category : "";
}

function parseLocalDate(dateString) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString || "");
  if (!parts) return null;
  const date = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  if (
    date.getFullYear() !== Number(parts[1]) ||
    date.getMonth() !== Number(parts[2]) - 1 ||
    date.getDate() !== Number(parts[3])
  ) return null;
  return date;
}

function daysBetween(start, end) {
  const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.max(0, Math.floor((endDay - startDay) / 86400000));
}

function getAbsenteeRows(members, attendanceEvents) {
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const pastEvents = attendanceEvents
    .filter((event) => event.date <= todayKey && parseLocalDate(event.date))
    .sort((left, right) => left.date.localeCompare(right.date));

  return members.flatMap((member) => {
    let lastAttendedDate = "";
    let firstCurrentAbsenceDate = "";
    let consecutiveAbsences = 0;

    for (const event of pastEvents) {
      const mark = event.memberMarks?.[member.id];
      if (mark === "present" || mark === "excused") {
        consecutiveAbsences = 0;
        firstCurrentAbsenceDate = "";
        if (mark === "present") lastAttendedDate = event.date;
      } else if (mark === "absent") {
        if (consecutiveAbsences === 0) firstCurrentAbsenceDate = event.date;
        consecutiveAbsences += 1;
      }
    }

    if (!consecutiveAbsences) return [];
    const absenceStart = parseLocalDate(firstCurrentAbsenceDate);
    if (!absenceStart) return [];

    return [{
      member,
      lastAttendedDate,
      consecutiveAbsences,
      daysAbsent: daysBetween(absenceStart, today),
    }];
  }).sort((left, right) =>
    right.daysAbsent - left.daysAbsent ||
    right.consecutiveAbsences - left.consecutiveAbsences,
  );
}

function absenteeRisk(daysAbsent) {
  if (daysAbsent >= 90) return { label: "Critical", className: "risk-critical" };
  if (daysAbsent >= 30) return { label: "High", className: "risk-high" };
  if (daysAbsent >= 14) return { label: "Watch", className: "risk-watch" };
  return { label: "Recent", className: "risk-recent" };
}

function formatServiceDate(dateString) {
  const date = parseLocalDate(dateString);
  return date
    ? new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", year: "numeric" }).format(date)
    : "Never";
}

function getMemberJoinDate(member) {
  return parseLocalDate(member.membershipDate);
}

function getMemberCreatedDate(member) {
  const createdAt = member.createdAt;
  const createdDate = typeof createdAt?.toDate === "function"
    ? createdAt.toDate()
    : Number.isFinite(createdAt?.seconds)
      ? new Date(createdAt.seconds * 1000)
      : null;
  return createdDate instanceof Date && !Number.isNaN(createdDate.getTime())
    ? new Date(createdDate.getFullYear(), createdDate.getMonth(), createdDate.getDate())
    : null;
}

function getMemberAttendance(memberId, attendanceEvents) {
  const markedEvents = attendanceEvents.filter((event) =>
    ["present", "absent", "excused"].includes(event.memberMarks?.[memberId]),
  );
  const attendedEvents = markedEvents.filter((event) =>
    event.memberMarks[memberId] === "present",
  );
  const lastAttendedEvent = attendedEvents.reduce((latest, event) =>
    !latest || event.date > latest.date ? event : latest, null);
  return {
    percentage: markedEvents.length
      ? Math.round((attendedEvents.length / markedEvents.length) * 100)
      : null,
    attended: attendedEvents.length,
    recorded: markedEvents.length,
    lastAttendedDate: lastAttendedEvent?.date || "",
  };
}

function exportMembersCsv(members) {
  const columns = [
    ["Member ID", (member) => member.memberId],
    ["Name", memberName],
    ["Gender", (member) => member.gender],
    ["Date of birth", (member) => member.dateOfBirth],
    ["Age", (member) => getAge(member.dateOfBirth) ?? ""],
    ["Phone", (member) => member.phone],
    ["Email", (member) => member.email],
    ["Church group", getMemberGroup],
    ["Sabbath school class", getMemberSabbathClass],
    ["Membership status", (member) => member.membershipStatus || "Not recorded"],
    ["Baptism status", (member) => member.baptismStatus || "Not recorded"],
    ["Branch", (member) => member.branch],
    ["Department", (member) => member.department],
    ["Community", (member) => member.community],
  ];
  const rows = [
    columns.map(([heading]) => heading),
    ...members.map((member) => columns.map(([, value]) => value(member) ?? "")),
  ];
  const csv = rows.map((row) => row.map((value) =>
    `"${String(value).replace(/"/g, '""')}"`,
  ).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `branchpastor-members-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function memberName(member) {
  return [member.firstName, member.middleName, member.surname]
    .filter(Boolean)
    .join(" ");
}

function initials(member) {
  return [member.firstName, member.surname]
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function categoryClass(category) {
  return {
    "Sabbath school": "category-samuel",
    "Yoka": "category-rhoda",
    "Main Stream": "category-mainstream",
  }[category] || "category-legacy";
}

function sixMonthRange() {
  const current = new Date();
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(current.getFullYear(), current.getMonth() - 5 + index, 1);
    return {
      key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
      label: new Intl.DateTimeFormat("en-GH", { month: "short" }).format(date),
    };
  });
}

function getNextBirthday(member, today = new Date()) {
  if (!member.dateOfBirth) return null;
  const [, monthText, dayText] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(member.dateOfBirth) || [];
  if (!monthText || !dayText) return null;
  const month = Number(monthText);
  const day = Number(dayText);
  let year = today.getFullYear();
  let next = new Date(year, month - 1, day);
  if (next.getMonth() !== month - 1) next = new Date(year, month, 0);
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (next < todayStart) {
    year += 1;
    next = new Date(year, month - 1, day);
    if (next.getMonth() !== month - 1) next = new Date(year, month, 0);
  }
  const daysUntil = Math.round((next - todayStart) / 86400000);
  const birthYear = Number(member.dateOfBirth.slice(0, 4));
  return { date: next, daysUntil, age: year - birthYear };
}

function formatGhs(pesewas) {
  return new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency: "GHS",
    maximumFractionDigits: 0,
  }).format((pesewas || 0) / 100);
}

function printMemberIdCard() {
  const clearPrintMode = () => document.body.classList.remove("print-id-card-only");
  document.body.classList.add("print-id-card-only");
  window.addEventListener("afterprint", clearPrintMode, { once: true });
  window.print();
}

function LoginScreen({ onLogin, error, busy }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  function submit(event) {
    event.preventDefault();
    onLogin(email.trim(), password);
  }

  return (
    <main className="login-page">
      <div className="login-decoration decoration-one" />
      <div className="login-decoration decoration-two" />
      <section className="login-card">
        <div className="brand-lockup">
          <div className="brand-mark"><BookOpen size={22} /></div>
          <div>
            <strong>BranchPastor</strong>
            <span>CHURCH MANAGEMENT</span>
          </div>
        </div>
        <div className="login-intro">
          <span className="eyebrow">WELCOME BACK</span>
          <h1>Growing brighter, together.</h1>
          <p>Sign in to manage your church community.</p>
        </div>
        <form className="login-form" onSubmit={submit}>
          <label htmlFor="login-email">Email address</label>
          <input
            id="login-email"
            autoComplete="username"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@church.org"
            required
          />
          <div className="label-row">
            <label htmlFor="login-password">Password</label>
            <span>Contact your administrator if you need help</span>
          </div>
          <input
            id="login-password"
            autoComplete="current-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Enter your password"
            required
          />
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-primary login-submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <div className="login-footnote">
          <ShieldCheck size={16} />
          <span>Your members’ information is protected.</span>
        </div>
      </section>
      <p className="login-caption">A little support can change a whole future.</p>
    </main>
  );
}

function StatCard({ label, value, note, icon: Icon, tone }) {
  return (
    <article className={`stat-card stat-card-${tone}`}>
      <div className={`stat-icon ${tone}`}><Icon size={19} /></div>
      <span className="stat-label">{label}</span>
      <div className="stat-value">{value}</div>
      <span className="stat-note">{note}</span>
    </article>
  );
}

function FinancialOverviewChart({ data, canView, loading }) {
  const maxAmount = Math.max(
    1,
    ...data.flatMap((month) => [month.income, month.expenses]),
  );

  return (
    <article className="panel dashboard-chart-panel">
      <div className="panel-heading">
        <div><h2>Financial overview</h2><p>Monthly income and expenses · last 6 months</p></div>
        <CircleDollarSign size={17} className="chart-heading-icon" />
      </div>
      {!canView ? (
        <div className="chart-empty">Financial details are restricted to church administrators.</div>
      ) : loading ? (
        <div className="chart-empty">Loading financial activity…</div>
      ) : (
        <>
          <div className="chart-legend">
            <span><i className="legend-income" /> Income</span>
            <span><i className="legend-expenses" /> Expenses</span>
          </div>
          <div className="bar-chart" role="img" aria-label="Monthly income and expenses for the last six months">
            {data.map((month) => (
              <div className="bar-chart-column" key={month.key}>
                <div className="bar-chart-bars">
                  <span
                    className="finance-bar income-bar"
                    style={{ height: `${month.income ? Math.max(3, (month.income / maxAmount) * 100) : 0}%` }}
                    title={`${month.label} income ${formatGhs(month.income)}`}
                  />
                  <span
                    className="finance-bar expenses-bar"
                    style={{ height: `${month.expenses ? Math.max(3, (month.expenses / maxAmount) * 100) : 0}%` }}
                    title={`${month.label} expenses ${formatGhs(month.expenses)}`}
                  />
                </div>
                <span className="bar-chart-label">{month.label}</span>
              </div>
            ))}
          </div>
          {!data.some((month) => month.income || month.expenses) && (
            <p className="chart-note">No financial activity recorded in this period.</p>
          )}
        </>
      )}
    </article>
  );
}

function AttendanceTrendChart({ data, loading }) {
  const hasAttendance = data.some((month) => month.marked > 0);
  return (
    <article className="panel dashboard-chart-panel">
      <div className="panel-heading">
        <div><h2>Member attendance trends</h2><p>Present marks as a share of recorded attendance · last 6 months</p></div>
        <TrendingUp size={17} className="chart-heading-icon" />
      </div>
      {loading ? (
        <div className="chart-empty">Loading attendance…</div>
      ) : (
        <>
          <div className="attendance-chart" role="img" aria-label="Monthly member attendance percentages for the last six months">
            {data.map((month) => (
              <div className="attendance-chart-column" key={month.key}>
                <span className="attendance-value">{month.marked ? `${month.percentage}%` : "—"}</span>
                <div className="attendance-bar-track">
                  <span style={{ height: `${month.marked ? month.percentage : 0}%` }} />
                </div>
                <span className="bar-chart-label">{month.label}</span>
              </div>
            ))}
          </div>
          {!hasAttendance && <p className="chart-note">Record a service to start tracking attendance.</p>}
        </>
      )}
    </article>
  );
}

function UpcomingBirthdaysPanel({ birthdays, loading }) {
  return (
    <article className="panel birthday-panel">
      <div className="panel-heading">
        <div><h2>Upcoming members’ birthdays</h2><p>Coming up in the next 30 days</p></div>
        <Cake size={17} className="chart-heading-icon" />
      </div>
      {loading ? (
        <div className="table-state">Loading member birthdays…</div>
      ) : birthdays.length ? (
        <div className="birthday-list">
          {birthdays.map(({ member, birthday }) => (
            <div className="birthday-row" key={member.id}>
              <div className="birthday-avatar">{initials(member) || <Cake size={14} />}</div>
              <div className="birthday-member">
                <strong>{memberName(member) || "Church member"}</strong>
                <span>{birthday.date.toLocaleDateString("en-GH", { day: "numeric", month: "short" })} · turning {birthday.age}</span>
              </div>
              <span className="birthday-countdown">
                {birthday.daysUntil === 0 ? "Today" : birthday.daysUntil === 1 ? "Tomorrow" : `In ${birthday.daysUntil} days`}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="chart-empty birthday-empty">No member birthdays in the next 30 days.</div>
      )}
    </article>
  );
}

function AbsenteeMonitoring({ members, attendanceEvents, loading, canExport, onViewMember }) {
  const [search, setSearch] = useState("");
  const absenteeRows = useMemo(
    () => getAbsenteeRows(members, attendanceEvents),
    [members, attendanceEvents],
  );
  const query = search.trim().toLocaleLowerCase();
  const filteredRows = absenteeRows.filter(({ member }) =>
    [
      member.memberId,
      memberName(member),
      member.community,
      member.phone,
      getMemberGroup(member),
    ].some((value) => String(value || "").toLocaleLowerCase().includes(query)),
  );
  const counts = {
    twoWeeks: absenteeRows.filter((row) => row.daysAbsent >= 14 && row.daysAbsent < 30).length,
    oneMonth: absenteeRows.filter((row) => row.daysAbsent >= 30 && row.daysAbsent < 90).length,
    threeMonths: absenteeRows.filter((row) => row.daysAbsent >= 90).length,
  };
  const countValue = (count) => loading ? "…" : count;

  function exportCsv() {
    const quote = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["Member ID", "Member", "Group", "Contact", "Last attended", "Days absent", "Consecutive absences", "Risk"],
      ...filteredRows.map(({ member, lastAttendedDate, daysAbsent, consecutiveAbsences }) => [
        member.memberId,
        memberName(member),
        getMemberGroup(member),
        member.phone,
        lastAttendedDate ? formatServiceDate(lastAttendedDate) : "Never",
        daysAbsent,
        consecutiveAbsences,
        absenteeRisk(daysAbsent).label,
      ]),
    ];
    const csv = `\uFEFF${lines.map((line) => line.map(quote).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `church-absentee-monitoring-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <section className="panel absentee-panel">
      <header className="absentee-heading">
        <div className="absentee-title">
          <div className="absentee-heading-icon"><UserRoundX size={19} /></div>
          <div>
            <h2>Absentee monitoring</h2>
            <p>Consecutive unexcused service absences · risk tiers start at 14, 30, and 90 days.</p>
          </div>
        </div>
        <div className="absentee-counts" aria-label="Absence duration counts">
          <div><strong>{countValue(counts.twoWeeks)}</strong><span>2 WEEKS</span></div>
          <div><strong>{countValue(counts.oneMonth)}</strong><span>1 MONTH</span></div>
          <div><strong>{countValue(counts.threeMonths)}</strong><span>3 MONTHS +</span></div>
        </div>
      </header>
      <div className="absentee-toolbar">
        <div className="absentee-tools">
          {canExport && (
            <>
              <button className="absentee-tool-button" onClick={exportCsv}><Download size={14} /> Export CSV</button>
              <button className="absentee-tool-button" onClick={() => window.print()}><Printer size={14} /> Print / Save PDF</button>
            </>
          )}
        </div>
        <label className="absentee-search">
          <span className="sr-only">Search absentee records</span>
          <Search size={15} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search members…" />
        </label>
      </div>
      {loading ? (
        <div className="table-state">Loading attendance and member records…</div>
      ) : filteredRows.length ? (
        <div className="table-scroll">
          <table className="absentee-table">
            <thead><tr><th>MEMBER</th><th>GROUP</th><th>CONTACT</th><th>LAST ATTENDED</th><th>DAYS ABSENT</th><th>MISSED SERVICES</th><th>RISK</th><th>ACTION</th></tr></thead>
            <tbody>
              {filteredRows.map(({ member, lastAttendedDate, daysAbsent, consecutiveAbsences }) => {
                const risk = absenteeRisk(daysAbsent);
                const phone = String(member.phone || "").replace(/[^\d+]/g, "");
                return (
                  <tr key={member.id}>
                    <td><strong>{memberName(member) || "Unnamed member"}</strong><span>{member.memberId || "ID pending"}</span></td>
                    <td>{getMemberGroup(member) || "Unassigned"}</td>
                    <td>{member.phone || "Not provided"}</td>
                    <td>{formatServiceDate(lastAttendedDate)}</td>
                    <td><strong>{daysAbsent}</strong> days</td>
                    <td>{consecutiveAbsences} {consecutiveAbsences === 1 ? "service" : "services"}</td>
                    <td><span className={`absentee-risk ${risk.className}`}>{risk.label}</span></td>
                    <td>
                      <div className="absentee-row-actions">
                        {phone && canExport && <a className="absentee-action" href={`tel:${phone}`} aria-label={`Call ${memberName(member)}`} title="Call member"><Phone size={15} /></a>}
                        <button className="absentee-action" onClick={() => onViewMember(member)} aria-label={`View ${memberName(member)} in membership`} title="View member"><Eye size={15} /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="absentee-footer"><span>{filteredRows.length} {filteredRows.length === 1 ? "member" : "members"} with a current absence streak</span><span>Present or excused marks reset the streak.</span></div>
        </div>
      ) : (
        <div className="absentee-empty">
          <div className="absentee-empty-icon"><UserRoundX size={21} /></div>
          <strong>{search ? "No matching absentee records" : "No current absence streaks"}</strong>
          <p>{search ? "Try a different name, member ID, group, or phone number." : "Absence monitoring appears after service records include absent marks."}</p>
        </div>
      )}
    </section>
  );
}

function MemberForm({ onClose, onSave, saving, error, departments = [] }) {
  const [form, setForm] = useState({
    firstName: "",
    middleName: "",
    surname: "",
    gender: "",
    dateOfBirth: "",
    sabbathClass: "",
    isStudent: false,
    isWorker: false,
    isApprentice: false,
    phone: "",
    email: "",
    community: "",
    branch: "",
    department: "",
    category: "",
    position: "",
    otherPosition: "",
    program: "",
    educationLevel: "",
    maritalStatus: "",
    employmentStatus: "",
    occupation: "",
    churchStatus: "",
    membershipDate: "",
    membershipStatus: "Active",
    baptismStatus: "",
    fatherName: "",
    fatherPhone: "",
    motherName: "",
    motherPhone: "",
    nextOfKinName: "",
    nextOfKinRelationship: "",
    nextOfKinPhone: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
  });
  const age = getAge(form.dateOfBirth);
  const automaticGroup = getAgeGroup(age);
  const selectedGroup = automaticGroup || (age !== null && age < 4 ? form.category : "");
  const hasEducationLevel = Boolean(form.educationLevel && form.educationLevel !== "None");

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function submit(event) {
    event.preventDefault();
    onSave(form);
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        className="member-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="member-form-title"
      >
        <header className="modal-header">
          <div>
            <span className="eyebrow">MEMBER REGISTER</span>
            <h2 id="member-form-title">Add a church member</h2>
            <p>Record contact and church membership details.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </header>
        <form className="member-form" onSubmit={submit}>
          <div className="form-section-title"><span>01</span> Personal details</div>
          <div className="form-grid three">
            <Field label="First name" required>
              <input value={form.firstName} onChange={(e) => update("firstName", e.target.value)} required />
            </Field>
            <Field label="Middle name">
              <input value={form.middleName} onChange={(e) => update("middleName", e.target.value)} />
            </Field>
            <Field label="Surname" required>
              <input value={form.surname} onChange={(e) => update("surname", e.target.value)} required />
            </Field>
          </div>
          <div className="form-grid three">
            <Field label="Gender" required>
              <select value={form.gender} onChange={(e) => update("gender", e.target.value)} required>
                <option value="">Select</option>
                <option>Female</option>
                <option>Male</option>
                <option>Prefer not to say</option>
              </select>
            </Field>
            <Field label="Date of birth" required>
              <input type="date" value={form.dateOfBirth} onChange={(e) => update("dateOfBirth", e.target.value)} required />
            </Field>
            <Field label="Church group">
              {automaticGroup ? (
                <input value={automaticGroup} readOnly aria-label="Automatically assigned church group" />
              ) : age !== null && age < 4 ? (
                <select value={form.category} onChange={(e) => update("category", e.target.value)}>
                  <option value="">Leave unassigned</option>
                  {CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                </select>
              ) : (
                <input value="Enter date of birth to assign a group" readOnly />
              )}
            </Field>
          </div>
          {selectedGroup === "Sabbath school" && (
            <div className="form-grid two">
              <Field label="Sabbath school class" required>
                <select value={form.sabbathClass} onChange={(e) => update("sabbathClass", e.target.value)} required>
                  <option value="">Select a class</option>
                  {SABBATH_SCHOOL_CLASSES.map((className) => <option key={className}>{className}</option>)}
                </select>
              </Field>
            </div>
          )}
          <div className="form-grid three">
            <Field label="Phone number">
              <input type="tel" value={form.phone} onChange={(e) => update("phone", e.target.value)} placeholder="+233" />
            </Field>
            <Field label="Email address">
              <input type="email" value={form.email} onChange={(e) => update("email", e.target.value)} />
            </Field>
            <Field label="Community / town">
              <input value={form.community} onChange={(e) => update("community", e.target.value)} />
            </Field>
          </div>

          <div className="form-section-title"><span>02</span> Church membership</div>
          <div className="form-grid two">
            <Field label="Church branch / congregation">
              <input value={form.branch} onChange={(e) => update("branch", e.target.value)} />
            </Field>
            <Field label="Department or fellowship">
              <input list="church-department-options" value={form.department} onChange={(e) => update("department", e.target.value)} />
              <datalist id="church-department-options">{departments.map((department) => <option key={department} value={department} />)}</datalist>
            </Field>
          </div>
          <div className="form-grid two">
            <Field label="Membership date">
              <input type="date" value={form.membershipDate} onChange={(e) => update("membershipDate", e.target.value)} />
            </Field>
            <Field label="Membership status" required>
              <select value={form.membershipStatus} onChange={(e) => update("membershipStatus", e.target.value)} required>
                {["Active", "Inactive", "Left"].map((status) => <option key={status}>{status}</option>)}
              </select>
            </Field>
            <Field label="Baptism status">
              <select value={form.baptismStatus} onChange={(e) => update("baptismStatus", e.target.value)}>
                <option value="">Not recorded</option>
                <option>Baptized</option>
                <option>Not baptized</option>
              </select>
            </Field>
          </div>
          <div className="form-section-title"><span>03</span> Family and emergency contacts</div>
          <p className="form-hint">These details are stored separately and are limited to authorized membership officers.</p>
          <div className="form-grid two">
            <Field label="Father’s name">
              <input value={form.fatherName} maxLength={120} onChange={(e) => update("fatherName", e.target.value)} />
            </Field>
            <Field label="Father’s phone">
              <input type="tel" value={form.fatherPhone} maxLength={30} onChange={(e) => update("fatherPhone", e.target.value)} />
            </Field>
            <Field label="Mother’s name">
              <input value={form.motherName} maxLength={120} onChange={(e) => update("motherName", e.target.value)} />
            </Field>
            <Field label="Mother’s phone">
              <input type="tel" value={form.motherPhone} maxLength={30} onChange={(e) => update("motherPhone", e.target.value)} />
            </Field>
            <Field label="Next of kin">
              <input value={form.nextOfKinName} maxLength={120} onChange={(e) => update("nextOfKinName", e.target.value)} />
            </Field>
            <Field label="Relationship">
              <input value={form.nextOfKinRelationship} maxLength={80} onChange={(e) => update("nextOfKinRelationship", e.target.value)} />
            </Field>
            <Field label="Next of kin phone">
              <input type="tel" value={form.nextOfKinPhone} maxLength={30} onChange={(e) => update("nextOfKinPhone", e.target.value)} />
            </Field>
            <Field label="Emergency contact name">
              <input value={form.emergencyContactName} maxLength={120} onChange={(e) => update("emergencyContactName", e.target.value)} />
            </Field>
            <Field label="Emergency contact phone">
              <input type="tel" value={form.emergencyContactPhone} maxLength={30} onChange={(e) => update("emergencyContactPhone", e.target.value)} />
            </Field>
          </div>
          <div className="form-section-title"><span>04</span> Additional information</div>
          <div className="form-grid two">
            <Field label="Position">
              <select value={form.position} onChange={(e) => update("position", e.target.value)}>
                <option value="">Select a position</option>
                {POSITION_OPTIONS.map((position) => <option key={position}>{position}</option>)}
                <option value="Other">Other</option>
              </select>
            </Field>
            <Field label="Educational level">
              <select value={form.educationLevel} onChange={(e) => {
                const educationLevel = e.target.value;
                setForm((current) => ({
                  ...current,
                  educationLevel,
                  program: educationLevel && educationLevel !== "None" ? current.program : "",
                }));
              }}>
                <option value="">Select a level</option>
                {["None", "Basic", "SHS", "Tertiary", "Vocational", "Post Tertiary"].map((level) => <option key={level}>{level}</option>)}
              </select>
            </Field>
          </div>
          {hasEducationLevel && (
            <div className="form-grid two">
              <Field label="Program">
                <input value={form.program} maxLength={120} onChange={(e) => update("program", e.target.value)} />
              </Field>
            </div>
          )}
          {form.position === "Other" && (
            <div className="form-grid two">
              <Field label="Other position">
                <input value={form.otherPosition} maxLength={100} onChange={(e) => update("otherPosition", e.target.value)} />
              </Field>
            </div>
          )}
          <div className="form-grid three">
            <Field label="Marital status">
              <select value={form.maritalStatus} onChange={(e) => update("maritalStatus", e.target.value)}>
                <option value="">Select a status</option>
                {["Single", "Married", "Divorced"].map((status) => <option key={status}>{status}</option>)}
              </select>
            </Field>
            <Field label="Employment">
              <select value={form.employmentStatus} onChange={(e) => update("employmentStatus", e.target.value)}>
                <option value="">Select employment status</option>
                {["Unemployed", "Employed", "Self Employed"].map((status) => <option key={status}>{status}</option>)}
              </select>
            </Field>
            <Field label="Occupation">
              <input value={form.occupation} maxLength={120} onChange={(e) => update("occupation", e.target.value)} />
            </Field>
          </div>
          <div className="form-grid two">
            <Field label="Church status">
              <select value={form.churchStatus} onChange={(e) => update("churchStatus", e.target.value)}>
                <option value="">Select a status</option>
                <option>Member</option>
                <option>Non-member</option>
              </select>
            </Field>
          </div>
          <div className="form-section-title"><span>05</span> Member tags</div>
          <fieldset className="member-status-fieldset">
            <legend>Select all that apply</legend>
            <div className="member-status-options">
              {MEMBER_STATUSES.map(({ field, label }) => (
                <label className="member-status-option" key={field}>
                  <input
                    type="checkbox"
                    checked={form[field]}
                    onChange={(event) => update(field, event.target.checked)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {error && <p className="form-error" role="alert">{error}</p>}
          <footer className="modal-footer">
            <button type="button" className="button button-quiet" onClick={onClose}>Cancel</button>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? "Saving member…" : "Save member"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

function MemberBreakdownPanel({ title, description, items, total }) {
  const maxValue = Math.max(1, ...items.map((item) => item.value));
  return (
    <article className="panel member-breakdown-panel">
      <div className="panel-heading">
        <div><h2>{title}</h2><p>{description}</p></div>
      </div>
      {items.length ? (
        <div className="member-breakdown-list">
          {items.map((item) => (
            <div className="member-breakdown-item" key={item.label}>
              <div className="member-breakdown-label"><span>{item.label}</span><strong>{item.value}</strong></div>
              <div className="member-breakdown-track">
                <span style={{ width: `${Math.max(3, (item.value / maxValue) * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : <div className="member-breakdown-empty">No records yet.</div>}
      <div className="member-breakdown-footer">{total} {total === 1 ? "member" : "members"} in register</div>
    </article>
  );
}

function MemberHighlightsPanel({ title, description, members, dateLabel, attendanceEvents, onOpenProfile }) {
  return (
    <article className="panel member-highlights-panel">
      <div className="panel-heading">
        <div><h2>{title}</h2><p>{description}</p></div>
      </div>
      {members.length ? (
        <div className="member-highlights-list">
          {members.map(({ member, date }) => {
            const attendance = getMemberAttendance(member.id, attendanceEvents);
            return (
              <button className="member-highlight-row" key={member.id} onClick={() => onOpenProfile(member)}>
                <span className={`member-avatar ${member.gender === "Female" ? "avatar-rose" : "avatar-green"}`}>{initials(member) || "?"}</span>
                <span className="member-highlight-info">
                  <strong>{memberName(member) || "Unnamed member"}</strong>
                  <small>{dateLabel} {new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", year: "numeric" }).format(date)}</small>
                </span>
                <span className="member-highlight-attendance">
                  <strong>{attendance.percentage === null ? "—" : `${attendance.percentage}%`}</strong>
                  <small>{attendance.recorded ? `${attendance.attended}/${attendance.recorded} services` : "No attendance yet"}</small>
                </span>
              </button>
            );
          })}
        </div>
      ) : <div className="member-breakdown-empty">Membership dates are not recorded yet.</div>}
    </article>
  );
}

function MembershipOverview({ analytics, attendanceEvents, loading, onOpenProfile }) {
  const statsLoading = loading ? "…" : null;
  return (
    <section className="membership-overview" aria-label="Membership overview">
      <div className="membership-overview-heading">
        <div><h2>Membership overview</h2><p>Live church membership and participation insights</p></div>
        <span className="live-tag"><span /> LIVE</span>
      </div>
      <div className="membership-stat-grid membership-overview-stats">
        <StatCard label="Total members" value={statsLoading || analytics.total} note="Registered in your church" icon={Users} tone="blue" />
        <StatCard label="Active members" value={statsLoading || analytics.active} note={`${analytics.membershipNotRecorded} status not recorded`} icon={Activity} tone="green" />
        <StatCard label="Inactive / left" value={statsLoading || analytics.inactiveOrLeft} note="Recorded inactive or left" icon={Users} tone="amber" />
        <StatCard label="Baptized" value={statsLoading || analytics.baptized} note={`${analytics.notBaptized} not baptized · ${analytics.baptismNotRecorded} not recorded`} icon={ShieldCheck} tone="purple" />
      </div>
      <div className="membership-insights-grid">
        <MemberBreakdownPanel title="Church groups" description="Members by church group" items={analytics.groups} total={analytics.total} />
        <MemberBreakdownPanel title="Marital status" description="Distribution of recorded statuses" items={analytics.maritalStatus} total={analytics.total} />
        <MemberBreakdownPanel title="Employment" description="Distribution of recorded statuses" items={analytics.employment} total={analytics.total} />
        <MemberBreakdownPanel title="Departments" description="Largest departments or fellowships" items={analytics.departments} total={analytics.total} />
      </div>
      <div className="member-highlights-grid">
        <MemberHighlightsPanel
          title="Longest-serving members"
          description="Earliest recorded membership dates"
          members={analytics.longestServing}
          dateLabel="Member since"
          attendanceEvents={attendanceEvents}
          onOpenProfile={onOpenProfile}
        />
        <MemberHighlightsPanel
          title="Recently added members"
          description="Latest member records"
          members={analytics.recentlyAdded}
          dateLabel="Added"
          attendanceEvents={attendanceEvents}
          onOpenProfile={onOpenProfile}
        />
      </div>
    </section>
  );
}

function ProfileField({ label, value, href }) {
  return (
    <div className="profile-detail">
      <span>{label}</span>
      <strong>{href && value ? <a href={href}>{value}</a> : value || "Not recorded"}</strong>
    </div>
  );
}

function MemberProfileDialog({
  member,
  privateContacts,
  privateContactsLoading,
  privateContactsError,
  attendanceEvents,
  canEdit,
  updating,
  error,
  notice,
  savingContacts,
  onClose,
  onUpdateMemberStatus,
  onSavePrivateContacts,
}) {
  const age = getAge(member.dateOfBirth);
  const attendance = getMemberAttendance(member.id, attendanceEvents);
  const joinedDate = getMemberJoinDate(member);
  const [editingContacts, setEditingContacts] = useState(false);
  const [contactsDraft, setContactsDraft] = useState({});
  useEffect(() => {
    setContactsDraft({
      fatherName: privateContacts?.fatherName || "",
      fatherPhone: privateContacts?.fatherPhone || "",
      motherName: privateContacts?.motherName || "",
      motherPhone: privateContacts?.motherPhone || "",
      nextOfKinName: privateContacts?.nextOfKinName || "",
      nextOfKinRelationship: privateContacts?.nextOfKinRelationship || "",
      nextOfKinPhone: privateContacts?.nextOfKinPhone || "",
      emergencyContactName: privateContacts?.emergencyContactName || "",
      emergencyContactPhone: privateContacts?.emergencyContactPhone || "",
    });
  }, [member.id, privateContacts]);
  const joinedDateLabel = joinedDate
    ? new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", year: "numeric" }).format(joinedDate)
    : "";
  const privateContactFields = [
    { field: "fatherName", label: "Father’s name" },
    { field: "fatherPhone", label: "Father’s phone", type: "tel" },
    { field: "motherName", label: "Mother’s name" },
    { field: "motherPhone", label: "Mother’s phone", type: "tel" },
    { field: "nextOfKinName", label: "Next of kin" },
    { field: "nextOfKinRelationship", label: "Relationship" },
    { field: "nextOfKinPhone", label: "Next of kin phone", type: "tel" },
    { field: "emergencyContactName", label: "Emergency contact name" },
    { field: "emergencyContactPhone", label: "Emergency contact phone", type: "tel" },
  ];

  async function savePrivateContacts(event) {
    event.preventDefault();
    if (await onSavePrivateContacts(member.id, contactsDraft)) setEditingContacts(false);
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="member-profile-dialog" role="dialog" aria-modal="true" aria-labelledby="member-profile-title">
        <header className="modal-header">
          <div>
            <span className="eyebrow">MEMBER PROFILE</span>
            <h2 id="member-profile-title">{memberName(member) || "Church member"}</h2>
            <p>{member.memberId || "Member ID not recorded"}</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close member profile"><X size={20} /></button>
        </header>
        {error && <div className="notice-error" role="alert">{error}</div>}
        {notice && <div className="team-success" role="status">{notice}</div>}
        <div className="member-profile-summary">
          <div className={`member-profile-avatar ${member.gender === "Female" ? "avatar-rose" : "avatar-green"}`}>{initials(member) || "?"}</div>
          <div><strong>{getMemberGroup(member) || "Group not assigned"}</strong><span>{member.gender || "Gender not recorded"}{age !== null ? ` · ${age} years` : ""}</span></div>
          <div className="member-profile-actions">
            {member.phone && <a className="button button-quiet" href={`tel:${member.phone}`}><Phone size={15} /> Call</a>}
            {member.email && <a className="button button-quiet" href={`mailto:${member.email}`}>Email</a>}
            {canEdit && <button className="button button-quiet" onClick={printMemberIdCard}><Printer size={15} /> Print ID card</button>}
          </div>
        </div>
        <article className="member-id-card" aria-label={`ID card preview for ${memberName(member)}`}>
          <div className="member-id-card-brand"><strong>BRANCHPASTOR</strong><span>CHURCH MEMBER</span></div>
          <div className="member-id-card-person">
            <div className="member-id-card-avatar">{initials(member) || "?"}</div>
            <div><strong>{memberName(member) || "Church member"}</strong><span>{getMemberGroup(member) || "Group not assigned"}</span></div>
          </div>
          <div className="member-id-card-details">
            <span><small>MEMBER ID</small><strong>{member.memberId || "ID not recorded"}</strong></span>
            {getMemberSabbathClass(member) && <span><small>SABBATH CLASS</small><strong>{getMemberSabbathClass(member)}</strong></span>}
            {member.branch && <span><small>BRANCH</small><strong>{member.branch}</strong></span>}
            {member.department && <span><small>DEPARTMENT</small><strong>{member.department}</strong></span>}
          </div>
          <div className="member-id-card-footer">Membership status: {member.membershipStatus || "Not recorded"}</div>
        </article>
        <div className="member-profile-content">
          <section className="member-profile-section">
            <h3>Personal information</h3>
            <div className="profile-detail-grid">
              <ProfileField label="Phone" value={member.phone} href={member.phone ? `tel:${member.phone}` : ""} />
              <ProfileField label="Email" value={member.email} href={member.email ? `mailto:${member.email}` : ""} />
              <ProfileField label="Date of birth" value={member.dateOfBirth ? formatServiceDate(member.dateOfBirth) : ""} />
              <ProfileField label="Community / town" value={member.community} />
              <ProfileField label="Marital status" value={member.maritalStatus} />
              <ProfileField label="Occupation" value={member.occupation} />
            </div>
          </section>
          <section className="member-profile-section">
            <h3>Church information</h3>
            <div className="profile-detail-grid">
              <ProfileField label="Church group" value={getMemberGroup(member)} />
              <ProfileField label="Sabbath school class" value={getMemberSabbathClass(member)} />
              <ProfileField label="Branch / congregation" value={member.branch} />
              <ProfileField label="Department / fellowship" value={member.department} />
              <ProfileField label="Position" value={member.position} />
              <ProfileField label="Membership date" value={joinedDateLabel} />
              <ProfileField label="Church status" value={member.churchStatus} />
              <ProfileField label="Education" value={[member.educationLevel, member.program].filter(Boolean).join(" · ")} />
            </div>
          </section>
          <section className="member-profile-section">
            <h3>Family and emergency contacts</h3>
            {!canEdit ? (
              <p className="profile-private-note">Private contact details are limited to authorized membership officers.</p>
            ) : privateContactsLoading ? (
              <div className="table-state">Loading private contact details…</div>
            ) : editingContacts ? (
              <form className="private-contact-form" onSubmit={savePrivateContacts}>
                {privateContactFields.map(({ field, label, type }) => (
                  <label className="profile-contact-field" key={field}>
                    <span>{label}</span>
                    <input
                      type={type || "text"}
                      maxLength={type === "tel" ? 30 : field === "nextOfKinRelationship" ? 80 : 120}
                      value={contactsDraft[field] || ""}
                      onChange={(event) => setContactsDraft((current) => ({ ...current, [field]: event.target.value }))}
                    />
                  </label>
                ))}
                <div className="profile-contact-actions">
                  <button type="button" className="button button-quiet" onClick={() => setEditingContacts(false)}>Cancel</button>
                  <button className="button button-primary" disabled={savingContacts}>{savingContacts ? "Saving…" : "Save contacts"}</button>
                </div>
              </form>
            ) : (
              <>
                <div className="profile-detail-grid">
                  <ProfileField label="Father" value={privateContacts?.fatherName} />
                  <ProfileField label="Father’s phone" value={privateContacts?.fatherPhone} href={privateContacts?.fatherPhone ? `tel:${privateContacts.fatherPhone}` : ""} />
                  <ProfileField label="Mother" value={privateContacts?.motherName} />
                  <ProfileField label="Mother’s phone" value={privateContacts?.motherPhone} href={privateContacts?.motherPhone ? `tel:${privateContacts.motherPhone}` : ""} />
                  <ProfileField label="Next of kin" value={privateContacts?.nextOfKinName} />
                  <ProfileField label="Relationship" value={privateContacts?.nextOfKinRelationship} />
                  <ProfileField label="Next of kin phone" value={privateContacts?.nextOfKinPhone} href={privateContacts?.nextOfKinPhone ? `tel:${privateContacts.nextOfKinPhone}` : ""} />
                  <ProfileField label="Emergency contact" value={privateContacts?.emergencyContactName} />
                  <ProfileField label="Emergency phone" value={privateContacts?.emergencyContactPhone} href={privateContacts?.emergencyContactPhone ? `tel:${privateContacts.emergencyContactPhone}` : ""} />
                </div>
                <button className="text-button profile-edit-contacts" onClick={() => setEditingContacts(true)}>Edit family contacts</button>
              </>
            )}
            {privateContactsError && <p className="form-error" role="alert">{privateContactsError}</p>}
          </section>
          <section className="member-profile-section">
            <h3>Engagement</h3>
            <div className="member-engagement-summary">
              <div><strong>{attendance.percentage === null ? "—" : `${attendance.percentage}%`}</strong><span>Attendance</span></div>
              <div><strong>{attendance.attended}</strong><span>Services attended</span></div>
              <div><strong>{formatServiceDate(attendance.lastAttendedDate)}</strong><span>Last attended</span></div>
            </div>
            <div className="member-profile-statuses">
              <label>
                <span>Membership status</span>
                <select
                  value={member.membershipStatus || ""}
                  disabled={!canEdit || updating}
                  onChange={(event) => onUpdateMemberStatus(member.id, "membershipStatus", event.target.value)}
                >
                  <option value="">Not recorded</option>
                  {["Active", "Inactive", "Left"].map((status) => <option key={status}>{status}</option>)}
                </select>
              </label>
              <label>
                <span>Baptism status</span>
                <select
                  value={member.baptismStatus || ""}
                  disabled={!canEdit || updating}
                  onChange={(event) => onUpdateMemberStatus(member.id, "baptismStatus", event.target.value)}
                >
                  <option value="">Not recorded</option>
                  <option>Baptized</option>
                  <option>Not baptized</option>
                </select>
              </label>
            </div>
          </section>
        </div>
      </section>
    </div>
  );
}

function Field({ label, required, children }) {
  return (
    <label className="field">
      <span>{label}{required && <b> *</b>}</span>
      {children}
    </label>
  );
}

function TeamManagement({
  members,
  loading,
  currentUserId,
  onCreate,
  onResendInvite,
  busy,
  busyUid,
  notice,
  error,
}) {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("church_admin");
  const [confirmSuperAdmin, setConfirmSuperAdmin] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const created = await onCreate({ displayName, email, role });
    if (created) {
      setDisplayName("");
      setEmail("");
      setRole("church_admin");
      setConfirmSuperAdmin(false);
    }
  }

  return (
    <>
      <section className="welcome-row members-welcome">
        <div>
          <span className="eyebrow"><ShieldCheck size={13} /> ADMINISTRATOR SETTINGS</span>
          <h1>Manage users</h1>
          <p>Invite trusted officers and choose what they can access.</p>
        </div>
      </section>
      <section className="panel team-create-panel">
        <div className="panel-heading">
          <div><h2>Add a team member</h2><p>We’ll email them a secure link to set their password.</p></div>
          <div className="team-heading-icon"><UserPlus size={18} /></div>
        </div>
        <form className="team-create-form" onSubmit={submit}>
          <div className="form-grid three">
            <Field label="Full name" required>
              <input
                autoComplete="name"
                maxLength={100}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                required
              />
            </Field>
            <Field label="Email address" required>
              <input
                autoComplete="email"
                type="email"
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </Field>
            <Field label="Access role" required>
              <select value={role} onChange={(event) => {
                setRole(event.target.value);
                setConfirmSuperAdmin(false);
              }}>
                {TEAM_ROLES.map((teamRole) => (
                  <option value={teamRole.value} key={teamRole.value}>{teamRole.label}</option>
                ))}
              </select>
            </Field>
          </div>
          <p className="role-help">{TEAM_ROLES.find((teamRole) => teamRole.value === role)?.detail}</p>
          {role === "super_admin" && (
            <label className="consent-check team-confirm">
              <input
                type="checkbox"
                checked={confirmSuperAdmin}
                onChange={(event) => setConfirmSuperAdmin(event.target.checked)}
                required
              />
              <span>This person will have full access to member information and user permissions.</span>
            </label>
          )}
          {error && <p className="form-error team-feedback" role="alert">{error}</p>}
          {notice && <p className="team-success" role="status">{notice}</p>}
          <div className="team-form-actions">
            <button
              className="button button-primary"
              disabled={busy || (role === "super_admin" && !confirmSuperAdmin)}
            >
              <UserPlus size={15} /> {busy ? "Creating account…" : "Create account & send invite"}
            </button>
          </div>
        </form>
      </section>

      <section className="panel team-list-panel">
        <div className="panel-heading team-list-heading">
          <div><h2>Church team</h2><p>People with access to this workspace</p></div>
          <span className="school-total">{members.length} {members.length === 1 ? "account" : "accounts"}</span>
        </div>
        {loading ? (
          <div className="table-state">Loading team accounts…</div>
        ) : members.length === 0 ? (
          <EmptyState title="No team profiles found" detail="Refresh this page or ask another Super Administrator to check account access." />
        ) : (
          <div className="team-list">
            {[...members]
              .sort((left, right) => (left.displayName || "").localeCompare(right.displayName || ""))
              .map((member) => (
                <article className="team-member-row" key={member.id}>
                  <div className="team-member-avatar">{(member.displayName || member.email || "?")[0].toUpperCase()}</div>
                  <div className="team-member-details">
                    <strong>{member.displayName || "Unnamed team member"}{member.id === currentUserId && <span className="you-tag">YOU</span>}</strong>
                    <span>{member.email || "Email not on profile"}</span>
                  </div>
                  <span className={`role-pill ${member.role === "super_admin" ? "role-pill-admin" : ""}`}>{ROLE_LABELS[member.role] || member.role}</span>
                  {member.email && (
                    <button
                      className="button button-quiet resend-button"
                      disabled={busyUid === member.id}
                      onClick={() => onResendInvite(member.id, member.email)}
                    >
                      {busyUid === member.id ? "Sending…" : "Send password link"}
                    </button>
                  )}
                </article>
              ))}
          </div>
        )}
      </section>
    </>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [db, setDb] = useState(null);
  const [dbLoading, setDbLoading] = useState(false);
  const [profile, setProfile] = useState(null);
  const [churchSettings, setChurchSettings] = useState(DEFAULT_CHURCH_SETTINGS);
  const [settingsError, setSettingsError] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [visitorRecords, setVisitorRecords] = useState([]);
  const [visitorsLoading, setVisitorsLoading] = useState(true);
  const [financialRecords, setFinancialRecords] = useState([]);
  const [financialLoading, setFinancialLoading] = useState(true);
  const [attendanceEvents, setAttendanceEvents] = useState([]);
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [dataError, setDataError] = useState("");
  const [activePage, setActivePage] = useState("Dashboard");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All categories");
  const [ageFilter, setAgeFilter] = useState("all");
  const [genderFilter, setGenderFilter] = useState("all");
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [teamMembers, setTeamMembers] = useState([]);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamBusyUid, setTeamBusyUid] = useState("");
  const [teamError, setTeamError] = useState("");
  const [teamNotice, setTeamNotice] = useState("");
  const [updatingMemberId, setUpdatingMemberId] = useState("");
  const [memberNotice, setMemberNotice] = useState("");
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [privateMemberContacts, setPrivateMemberContacts] = useState(null);
  const [privateContactsLoading, setPrivateContactsLoading] = useState(false);
  const [privateContactsError, setPrivateContactsError] = useState("");
  const [focusService, setFocusService] = useState(0);

  useEffect(() => onAuthStateChanged(auth, (nextUser) => {
    setUser(nextUser);
    setProfile(null);
    setSelectedMemberId("");
    setAuthLoading(false);
    setAuthError("");
  }), []);

  useEffect(() => {
    if (!user) {
      setDb(null);
      setDbLoading(false);
      return undefined;
    }
    let active = true;
    setDbLoading(true);
    import("./firestore.js")
      .then(({ db: firestore }) => {
        if (active) {
          setDb(firestore);
          setDbLoading(false);
        }
      })
      .catch((error) => {
        if (active) {
          setDataError(`Could not initialize church records: ${error.message}`);
          setDbLoading(false);
        }
      });
    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    if (!user || !db) return undefined;
    setAuthError("");
    let active = true;
    return onSnapshot(
      doc(db, "users", user.uid),
      (ownProfile) => {
        if (!active) return;
        setProfile(ownProfile.exists()
          ? { id: ownProfile.id, ...ownProfile.data() }
          : null);
      },
      (error) => {
        if (active) {
          setDataError(`Could not load your account permissions: ${error.message}`);
        }
      },
    );
  }, [user, db]);

  useEffect(() => {
    if (!user || !db) {
      setChurchSettings(DEFAULT_CHURCH_SETTINGS);
      setSettingsError("");
      return undefined;
    }
    return onSnapshot(
      doc(db, "church_settings", "main"),
      (snapshot) => {
        setChurchSettings(normalizeChurchSettings(snapshot.exists() ? snapshot.data() : null));
        setSettingsError("");
      },
      (error) => setSettingsError(`Could not load church settings: ${error.message}`),
    );
  }, [user, db]);

  useEffect(() => {
    if (!user || !profile || !db) return undefined;
    setMembersLoading(true);
    setDataError("");
    return onSnapshot(
      collection(db, "members"),
      (snapshot) => {
        setMembers(snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })));
        setMembersLoading(false);
      },
      (error) => {
        setDataError(`Could not load member records: ${error.message}`);
        setMembersLoading(false);
      },
    );
  }, [user, profile, db]);

  useEffect(() => {
    if (!user || !profile || !db) return undefined;
    const unsubscribers = [];
    const subscribe = (collectionName, update, label, setLoading) => {
      setLoading(true);
      unsubscribers.push(onSnapshot(
        collection(db, collectionName),
        (snapshot) => {
          update(snapshot.docs.map((document) => ({
            id: document.id,
            ...document.data(),
          })));
          setLoading(false);
        },
        (error) => {
          setDataError(`Could not load ${label}: ${error.message}`);
          setLoading(false);
        },
      ));
    };
    subscribe("visitors", setVisitorRecords, "visitor records", setVisitorsLoading);
    subscribe("attendance_events", setAttendanceEvents, "attendance trends", setAttendanceLoading);
    if (FINANCE_ROLES.has(profile.role)) {
      subscribe("financial_transactions", setFinancialRecords, "financial overview", setFinancialLoading);
    } else {
      setFinancialRecords([]);
      setFinancialLoading(false);
    }
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [user, profile?.role, db]);

  useEffect(() => {
    if (!user || profile?.role !== "super_admin" || !db || activePage !== "Manage users") {
      setTeamMembers([]);
      return undefined;
    }
    setTeamLoading(true);
    setTeamError("");
    return onSnapshot(
      collection(db, "users"),
      (snapshot) => {
        setTeamMembers(snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })));
        setTeamLoading(false);
      },
      (error) => {
        setTeamError(`Could not load team accounts: ${error.message}`);
        setTeamLoading(false);
      },
    );
  }, [user, profile?.role, db, activePage]);

  const canEdit = WRITABLE_ROLES.has(profile?.role);
  useEffect(() => {
    if (!db || !selectedMemberId || !canEdit) {
      setPrivateMemberContacts(null);
      setPrivateContactsLoading(false);
      setPrivateContactsError("");
      return undefined;
    }
    setPrivateContactsLoading(true);
    setPrivateContactsError("");
    return onSnapshot(
      doc(db, "member_private_contacts", selectedMemberId),
      (snapshot) => {
        setPrivateMemberContacts(snapshot.exists() ? snapshot.data() : null);
        setPrivateContactsLoading(false);
      },
      (error) => {
        setPrivateContactsError(`Could not load private contact details: ${error.message}`);
        setPrivateContactsLoading(false);
      },
    );
  }, [db, selectedMemberId, canEdit]);
  const canManageChurchRecords = [
    "super_admin",
    "church_admin",
    "education_coordinator",
    "data_entry_officer",
  ].includes(profile?.role);
  const canManageFinances = FINANCE_ROLES.has(profile?.role);
  const reportLoading = membersLoading || attendanceLoading || visitorsLoading || (canManageFinances && financialLoading);
  const filteredMembers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return members.filter((member) => {
      const age = getAge(member.dateOfBirth);
      const matchesCategory =
        categoryFilter === "All categories" ||
        getMemberGroup(member) === categoryFilter ||
        member.category === categoryFilter;
      const matchesAge =
        ageFilter === "all" ||
        (age !== null && (
          (ageFilter === "children" && age >= 1 && age <= 17) ||
          (ageFilter === "youth" && age >= 18 && age <= 30)
        ));
      const matchesGender =
        genderFilter === "all" ||
        (genderFilter === "men" && member.gender === "Male") ||
        (genderFilter === "women" && member.gender === "Female");
      const searchValues = [
        member.memberId,
        memberName(member),
        member.community,
        member.branch,
        member.department,
        member.gender,
        member.phone,
        member.email,
        member.membershipStatus,
        member.baptismStatus,
      ];
      return matchesCategory && matchesAge && matchesGender &&
        (!query || searchValues.some((value) =>
          String(value || "").toLocaleLowerCase().includes(query),
        ));
    });
  }, [members, search, categoryFilter, ageFilter, genderFilter]);
  const memberStatusTotals = useMemo(() => ({
    students: members.filter((member) => member.isStudent === true).length,
    workers: members.filter((member) => member.isWorker === true).length,
    apprentices: members.filter((member) => member.isApprentice === true).length,
  }), [members]);
  const membershipAnalytics = useMemo(() => {
    const groupItems = CATEGORIES.map((category) => ({
      label: category,
      value: members.filter((member) => getMemberGroup(member) === category).length,
    }));
    const unassigned = members.filter((member) => !getMemberGroup(member)).length;
    if (unassigned) groupItems.push({ label: "Unassigned", value: unassigned });
    const distributions = (field, values) => values.map((value) => ({
      label: value,
      value: members.filter((member) => member[field] === value).length,
    })).filter((item) => item.value);
    const departments = new Map();
    for (const member of members) {
      const department = member.department?.trim();
      if (department) departments.set(department, (departments.get(department) || 0) + 1);
    }
    const joinedMembers = members
      .map((member) => ({ member, date: getMemberJoinDate(member) }))
      .filter(({ date }) => date);
    const recentlyAdded = members
      .map((member) => ({ member, date: getMemberCreatedDate(member) }))
      .filter(({ date }) => date);
    return {
      total: members.length,
      active: members.filter((member) => member.membershipStatus === "Active").length,
      inactiveOrLeft: members.filter((member) =>
        ["Inactive", "Left"].includes(member.membershipStatus),
      ).length,
      membershipNotRecorded: members.filter((member) =>
        !["Active", "Inactive", "Left"].includes(member.membershipStatus),
      ).length,
      baptized: members.filter((member) => member.baptismStatus === "Baptized").length,
      notBaptized: members.filter((member) => member.baptismStatus === "Not baptized").length,
      baptismNotRecorded: members.filter((member) =>
        !["Baptized", "Not baptized"].includes(member.baptismStatus),
      ).length,
      groups: groupItems,
      maritalStatus: distributions("maritalStatus", ["Single", "Married", "Divorced"]),
      employment: distributions("employmentStatus", ["Employed", "Self Employed", "Unemployed"]),
      departments: [...departments]
        .map(([label, value]) => ({ label, value }))
        .sort((left, right) => right.value - left.value || left.label.localeCompare(right.label))
        .slice(0, 6),
      longestServing: [...joinedMembers]
        .sort((left, right) => left.date - right.date)
        .slice(0, 5),
      recentlyAdded: [...recentlyAdded]
        .sort((left, right) => right.date - left.date)
        .slice(0, 5),
    };
  }, [members]);
  const selectedMember = members.find((member) => member.id === selectedMemberId) || null;
  const legacyCategories = useMemo(
    () => [...new Set(members
      .filter((member) => member.category && !getMemberGroup(member))
      .map((member) => member.category))],
    [members],
  );
  const legacyGroupCount = members.filter(
    (member) => member.category && !getMemberGroup(member),
  ).length;

  const dashboardAnalytics = useMemo(() => {
    const months = sixMonthRange();
    const financeByMonth = new Map(months.map((month) => [month.key, {
      ...month,
      income: 0,
      expenses: 0,
    }]));
    let totalIncome = 0;
    let totalExpenses = 0;
    for (const record of financialRecords) {
      const month = financeByMonth.get(record.date?.slice(0, 7));
      const amount = Number.isFinite(record.amountPesewas) ? record.amountPesewas : 0;
      const incoming = ["welfare_contribution", "membership_dues", "dues_payment", "other_income"].includes(record.type);
      if (incoming) totalIncome += amount;
      else totalExpenses += amount;
      if (month) month[incoming ? "income" : "expenses"] += amount;
    }
    const attendanceByMonth = new Map(months.map((month) => [month.key, {
      ...month,
      present: 0,
      marked: 0,
    }]));
    for (const event of attendanceEvents) {
      const month = attendanceByMonth.get(event.date?.slice(0, 7));
      if (!month) continue;
      for (const status of Object.values(event.memberMarks || {})) {
        if (["present", "absent", "excused"].includes(status)) month.marked += 1;
        if (status === "present") month.present += 1;
      }
    }
    const birthdays = members
      .map((member) => ({ member, birthday: getNextBirthday(member) }))
      .filter(({ birthday }) => birthday && birthday.daysUntil <= 30)
      .sort((left, right) => left.birthday.daysUntil - right.birthday.daysUntil);
    return {
      totalIncome,
      totalExpenses,
      financeByMonth: [...financeByMonth.values()],
      attendanceByMonth: [...attendanceByMonth.values()].map((month) => ({
        ...month,
        percentage: month.marked ? Math.round((month.present / month.marked) * 100) : 0,
      })),
      birthdays,
    };
  }, [financialRecords, attendanceEvents, members]);

  async function handleLogin(email, password) {
    setAuthBusy(true);
    setAuthError("");
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      setAuthError(error.code === "auth/invalid-credential"
        ? "That email and password combination was not recognised."
        : error.message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSaveMember(form) {
    const age = getAge(form.dateOfBirth);
    if (age === null) {
      setFormError("Enter a valid date of birth that is not in the future.");
      return;
    }
    const category = getAgeGroup(age) || (age < 4 ? form.category : "");
    const sabbathClass = category === "Sabbath school" ? form.sabbathClass : "";
    if (category === "Sabbath school" && !sabbathClass) {
      setFormError("Select a Sabbath school class for this member.");
      return;
    }
    const duplicate = members.find((member) =>
      member.firstName?.trim().toLocaleLowerCase() === form.firstName.trim().toLocaleLowerCase() &&
      member.surname?.trim().toLocaleLowerCase() === form.surname.trim().toLocaleLowerCase() &&
      member.dateOfBirth === form.dateOfBirth &&
      Boolean(form.dateOfBirth),
    );
    if (duplicate) {
      setFormError(`A possible matching record already exists (${duplicate.memberId}). Check the register before adding another.`);
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const memberRef = doc(collection(db, "members"));
      const memberId = `BP-${new Date().getFullYear()}-${memberRef.id.slice(0, 6).toUpperCase()}`;
      const memberData = {
        memberId,
        firstName: form.firstName.trim(),
        middleName: form.middleName.trim(),
        surname: form.surname.trim(),
        gender: form.gender,
        dateOfBirth: form.dateOfBirth,
        category,
        sabbathClass,
        isStudent: form.isStudent,
        isWorker: form.isWorker,
        isApprentice: form.isApprentice,
        phone: form.phone.trim(),
        email: form.email.trim(),
        community: form.community.trim(),
        branch: form.branch.trim(),
        department: form.department.trim(),
        position: form.position === "Other" ? form.otherPosition.trim() : form.position,
        program: form.educationLevel && form.educationLevel !== "None" ? form.program.trim() : "",
        educationLevel: form.educationLevel,
        maritalStatus: form.maritalStatus,
        employmentStatus: form.employmentStatus,
        occupation: form.occupation.trim(),
        churchStatus: form.churchStatus,
        membershipDate: form.membershipDate || null,
        membershipStatus: form.membershipStatus,
        baptismStatus: form.baptismStatus,
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      };
      const privateContacts = {
        fatherName: form.fatherName.trim(),
        fatherPhone: form.fatherPhone.trim(),
        motherName: form.motherName.trim(),
        motherPhone: form.motherPhone.trim(),
        nextOfKinName: form.nextOfKinName.trim(),
        nextOfKinRelationship: form.nextOfKinRelationship.trim(),
        nextOfKinPhone: form.nextOfKinPhone.trim(),
        emergencyContactName: form.emergencyContactName.trim(),
        emergencyContactPhone: form.emergencyContactPhone.trim(),
      };
      const batch = writeBatch(db);
      batch.set(memberRef, memberData);
      if (Object.values(privateContacts).some(Boolean)) {
        batch.set(doc(db, "member_private_contacts", memberRef.id), {
          ...privateContacts,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
      }
      await batch.commit();
      setShowForm(false);
    } catch (error) {
      const message = error.code === "permission-denied"
        ? "Firestore blocked this save. Publish the latest firestore.rules and confirm your account has permission to manage members."
        : error.message;
      setFormError(`Could not save this member: ${message}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleAssignGroup(memberId, category) {
    setUpdatingMemberId(memberId);
    setMemberNotice("");
    setDataError("");
    try {
      const member = members.find((record) => record.id === memberId);
      await updateDoc(doc(db, "members", memberId), {
        category,
        sabbathClass: category === "Sabbath school" ? getMemberSabbathClass(member || {}) : "",
      });
      setMemberNotice("Church group updated.");
    } catch (error) {
      setDataError(`Could not update this member's church group: ${error.message}`);
    } finally {
      setUpdatingMemberId("");
    }
  }

  async function handleAssignSabbathClass(memberId, sabbathClass) {
    setUpdatingMemberId(memberId);
    setMemberNotice("");
    setDataError("");
    try {
      await updateDoc(doc(db, "members", memberId), { sabbathClass });
      setMemberNotice("Sabbath school class updated.");
    } catch (error) {
      setDataError(`Could not update Sabbath school class: ${error.message}`);
    } finally {
      setUpdatingMemberId("");
    }
  }

  async function handleUpdateMemberStatus(memberId, field, value) {
    setUpdatingMemberId(memberId);
    setMemberNotice("");
    setDataError("");
    try {
      await updateDoc(doc(db, "members", memberId), { [field]: value });
      setMemberNotice(field === "membershipStatus"
        ? "Membership status updated."
        : field === "baptismStatus"
          ? "Baptism status updated."
          : "Member status updated.");
    } catch (error) {
      setDataError(`Could not update member status: ${error.message}`);
    } finally {
      setUpdatingMemberId("");
    }
  }

  async function handleSavePrivateContacts(memberId, contacts) {
    setUpdatingMemberId(memberId);
    setMemberNotice("");
    setDataError("");
    try {
      await setDoc(doc(db, "member_private_contacts", memberId), {
        ...contacts,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }, { merge: true });
      setMemberNotice("Family and emergency contacts updated.");
      return true;
    } catch (error) {
      setDataError(`Could not save private contact details: ${error.message}`);
      return false;
    } finally {
      setUpdatingMemberId("");
    }
  }

  function handleViewMember(member) {
    setSearch(member.memberId || memberName(member));
    setCategoryFilter("All categories");
    setAgeFilter("all");
    setGenderFilter("all");
    setActivePage("Membership");
  }

  function handleOpenMemberProfile(member) {
    setMemberNotice("");
    setDataError("");
    setSelectedMemberId(member.id);
  }

  async function handleCreateTeamMember(account) {
    setTeamBusy(true);
    setTeamError("");
    setTeamNotice("");
    try {
      const { createTeamUser, sendTeamPasswordReset } = await import("./team.js");
      const created = await createTeamUser({
        displayName: account.displayName.trim(),
        email: account.email.trim(),
        role: account.role,
      });
      try {
        await sendTeamPasswordReset(created.email);
        setTeamNotice(`Account created. A password setup link was sent to ${created.email}.`);
      } catch (error) {
        setTeamNotice(`Account created for ${created.email}, but the password link could not be sent (${error.message}). Use “Send password link” below to retry.`);
      }
      return true;
    } catch (error) {
      const message = error.code === "functions/already-exists"
        ? "An account with this email address already exists."
        : error.code === "functions/permission-denied"
          ? "Only a Super Administrator can create team accounts."
          : error.message;
      setTeamError(`Could not create team account: ${message}`);
      return false;
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleResendTeamInvite(uid, email) {
    setTeamBusyUid(uid);
    setTeamError("");
    setTeamNotice("");
    try {
      const { sendTeamPasswordReset } = await import("./team.js");
      await sendTeamPasswordReset(email);
      setTeamNotice(`Password setup link sent to ${email}.`);
    } catch (error) {
      setTeamError(`Could not send a password setup link to ${email}: ${error.message}`);
    } finally {
      setTeamBusyUid("");
    }
  }

  async function handleSignOut() {
    try {
      await signOut(auth);
      setMembers([]);
      setVisitorRecords([]);
      setFinancialRecords([]);
      setAttendanceEvents([]);
      setActivePage("Dashboard");
    } catch (error) {
      setAuthError(`Could not sign out: ${error.message}`);
    }
  }

  if (authLoading) {
    return <main className="loading-screen"><div className="loading-mark"><BookOpen size={22} /></div><span>Preparing your workspace…</span></main>;
  }
  if (!user) {
    return <LoginScreen onLogin={handleLogin} error={authError} busy={authBusy} />;
  }
  if (dbLoading) {
    return <main className="loading-screen"><div className="loading-mark"><BookOpen size={22} /></div><span>Preparing your workspace…</span></main>;
  }
  if (!profile) {
    return (
      <main className="access-page">
        <div className="access-card">
          <div className="brand-mark"><ShieldCheck size={22} /></div>
          <h1>Account access pending</h1>
          <p>You are signed in, but an administrator has not assigned your system role yet. For the protection of member information, access is limited until your account is approved.</p>
          {dataError && <p className="form-error" role="alert">{dataError}</p>}
          <button className="button button-primary" onClick={handleSignOut}>Sign out</button>
        </div>
      </main>
    );
  }

  return (
    <div className="app-shell">
      {sidebarOpen && <button className="mobile-backdrop" aria-label="Close menu" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand-lockup sidebar-brand">
          <div className="brand-mark"><BookOpen size={21} /></div>
          <div><strong>BranchPastor</strong><span>CHURCH MANAGEMENT</span></div>
          <button className="icon-button mobile-close" onClick={() => setSidebarOpen(false)} aria-label="Close menu"><X size={19} /></button>
        </div>
        <div className="church-switcher">
          <div className="church-avatar">O</div>
          <div><strong>Obuasi Church</strong><span>Church office</span></div>
          <ChevronDown size={16} />
        </div>
        <span className="nav-heading">MAIN MENU</span>
        <nav className="main-nav" aria-label="Main navigation">
          <button className={activePage === "Dashboard" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Dashboard"); setSidebarOpen(false); }}>
            <LayoutDashboard size={18} /><span>Dashboard</span>
          </button>
          <button className={activePage === "Membership" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Membership"); setSidebarOpen(false); }}>
            <Users size={18} /><span>Membership</span><span className="nav-count">{members.length}</span>
          </button>
          <button className={activePage === "Attendance" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Attendance"); setSidebarOpen(false); }}>
            <CalendarCheck2 size={18} /><span>Attendance</span>
          </button>
          {["super_admin", "church_admin"].includes(profile.role) && (
            <button className={activePage === "Finance" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Finance"); setSidebarOpen(false); }}>
              <CircleDollarSign size={18} /><span>Finance</span>
            </button>
          )}
          <button className={activePage === "Visitors" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Visitors"); setSidebarOpen(false); }}>
            <Users size={18} /><span>Visitors</span>
          </button>
          <button className={activePage === "SMS portal" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("SMS portal"); setSidebarOpen(false); }}>
            <MessageCircle size={18} /><span>SMS portal</span>
          </button>
          <button className={activePage === "Reports" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Reports"); setSidebarOpen(false); }}>
            <FileText size={18} /><span>Reports</span>
          </button>
          <button className={activePage === "Settings" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Settings"); setSidebarOpen(false); }}>
            <Settings size={18} /><span>Settings</span>
          </button>
          {profile.role === "super_admin" && (
            <button className={activePage === "Manage users" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Manage users"); setSidebarOpen(false); }}>
              <UserPlus size={18} /><span>Manage users</span>
            </button>
          )}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card"><div className="help-card-icon"><CircleHelp size={17} /></div><div><strong>Need a hand?</strong><span>Ask your church administrator</span></div></div>
          <div className="user-card">
            <div className="user-avatar">{(profile.displayName || user.email || "U")[0].toUpperCase()}</div>
            <div className="user-detail"><strong>{profile.displayName || user.email}</strong><span>{ROLE_LABELS[profile.role] || "Team member"}</span></div>
            <button className="icon-button signout-button" onClick={handleSignOut} title="Sign out" aria-label="Sign out"><LogOut size={17} /></button>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setSidebarOpen(true)} aria-label="Open menu"><Menu size={21} /></button>
          <div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>{activePage}</strong></div>
          <div className="topbar-right">
            <span className="secure-label"><ShieldCheck size={15} /> Secure workspace</span>
            <div className="topbar-divider" />
            <span className="topbar-date">{new Intl.DateTimeFormat("en-GH", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date())}</span>
            <div className="topbar-avatar">{(profile.displayName || user.email || "U")[0].toUpperCase()}</div>
          </div>
        </header>

        <div className="page-wrap">
          {dataError && <div className="notice-error" role="alert">{dataError}</div>}
          {activePage === "Manage users" && profile.role === "super_admin" ? (
            <TeamManagement
              members={teamMembers}
              loading={teamLoading}
              currentUserId={user.uid}
              onCreate={handleCreateTeamMember}
              onResendInvite={handleResendTeamInvite}
              busy={teamBusy}
              busyUid={teamBusyUid}
              notice={teamNotice}
              error={teamError}
            />
          ) : ["Attendance", "Finance"].includes(activePage) ? (
            <ChurchManagement
              db={db}
              user={user}
              profile={profile}
              members={members}
              settings={churchSettings}
              section={activePage}
              focusService={focusService}
            />
          ) : activePage === "Reports" ? (
            <ReportsPage
              db={db}
              profile={profile}
              members={members}
              attendanceEvents={attendanceEvents}
              financialRecords={financialRecords}
              visitorRecords={visitorRecords}
              loading={reportLoading}
              canViewFinance={canManageFinances}
            />
          ) : activePage === "Visitors" ? (
            <VisitorsPage db={db} user={user} profile={profile} settings={churchSettings} />
          ) : activePage === "Settings" ? (
            <ChurchSettingsPage db={db} user={user} profile={profile} settings={churchSettings} settingsError={settingsError} />
          ) : activePage === "SMS portal" ? (
            <ModuleStatusPage page={activePage} />
          ) : activePage === "Dashboard" ? (
            <>
              <section className="welcome-row">
                <div>
                  <span className="eyebrow"><Sparkles size={13} /> YOUR CHURCH COMMUNITY</span>
                  <h1>Good day{profile.displayName ? `, ${profile.displayName.split(" ")[0]}` : ""} <span className="wave">✦</span></h1>
                  <p>Here’s what’s happening across your church community.</p>
                </div>
                {canEdit && <button className="button button-primary" onClick={() => { setFormError(""); setShowForm(true); }}><Plus size={17} /> Add a member</button>}
              </section>
              <section className="quick-actions-section" aria-label="Dashboard quick actions">
                <div className="quick-actions-heading">
                  <div><h2>Quick actions</h2><p>Pick up where your ministry needs you.</p></div>
                </div>
                <div className="quick-actions-grid">
                  <button
                    className="quick-action-card quick-action-card-green"
                    onClick={() => { setFormError(""); setShowForm(true); }}
                    disabled={!canEdit}
                    title={!canEdit ? "Your role cannot add members" : undefined}
                  >
                    <span className="quick-action-icon quick-action-green"><Plus size={18} /></span>
                    <span><strong>Add Member</strong><small>Register someone new</small></span>
                    <ArrowUpRight size={15} className="quick-action-arrow" />
                  </button>
                  <button
                    className="quick-action-card quick-action-card-amber"
                    onClick={() => setActivePage("Finance")}
                    disabled={!canManageFinances}
                    title={!canManageFinances ? "Finance access is limited to church administrators" : undefined}
                  >
                    <span className="quick-action-icon quick-action-amber"><CircleDollarSign size={18} /></span>
                    <span><strong>Record Finance</strong><small>Welfare, dues, income or expense</small></span>
                    <ArrowUpRight size={15} className="quick-action-arrow" />
                  </button>
                  <button
                    className="quick-action-card quick-action-card-blue"
                    onClick={() => { setFocusService((current) => current + 1); setActivePage("Attendance"); }}
                    disabled={!canManageChurchRecords}
                    title={!canManageChurchRecords ? "Your role cannot record attendance" : undefined}
                  >
                    <span className="quick-action-icon quick-action-blue"><CalendarCheck2 size={18} /></span>
                    <span><strong>New Service</strong><small>Start an attendance record</small></span>
                    <ArrowUpRight size={15} className="quick-action-arrow" />
                  </button>
                  <button
                    className="quick-action-card quick-action-card-purple"
                    onClick={() => setActivePage("SMS portal")}
                  >
                    <span className="quick-action-icon quick-action-purple"><MessageCircle size={18} /></span>
                    <span><strong>Send SMS</strong><small>Open the SMS portal</small></span>
                    <ArrowUpRight size={15} className="quick-action-arrow" />
                  </button>
                </div>
              </section>
              <section className="stat-grid" aria-label="Church statistics">
                <StatCard label="Total members" value={membersLoading ? "…" : members.length} note="Registered in your church" icon={Users} tone="green" />
                <StatCard label="Total visitors" value={visitorsLoading ? "…" : visitorRecords.length} note="All recorded visitors" icon={Users} tone="blue" />
                <StatCard
                  label="Total income"
                  value={canManageFinances ? (financialLoading ? "…" : formatGhs(dashboardAnalytics.totalIncome)) : "Private"}
                  note={canManageFinances ? "All recorded income" : "Finance access restricted"}
                  icon={CircleDollarSign}
                  tone="green"
                />
                <StatCard
                  label="Total expenses"
                  value={canManageFinances ? (financialLoading ? "…" : formatGhs(dashboardAnalytics.totalExpenses)) : "Private"}
                  note={canManageFinances ? "All recorded expenses" : "Finance access restricted"}
                  icon={CircleDollarSign}
                  tone="amber"
                />
              </section>

              <section className="overview-grid">
                <FinancialOverviewChart
                  data={dashboardAnalytics.financeByMonth}
                  canView={canManageFinances}
                  loading={financialLoading}
                />
                <AttendanceTrendChart data={dashboardAnalytics.attendanceByMonth} loading={attendanceLoading} />
              </section>

              <section className="overview-grid dashboard-lower-grid">
                <UpcomingBirthdaysPanel birthdays={dashboardAnalytics.birthdays} loading={membersLoading} />
                <article className="panel schools-panel">
                  <div className="panel-heading">
                    <div><h2>Recent visitors</h2><p>People who have joined a service</p></div>
                    <button className="text-button" onClick={() => setActivePage("Visitors")}>View visitors <ArrowUpRight size={15} /></button>
                  </div>
                  {visitorsLoading ? (
                    <div className="table-state">Loading visitors…</div>
                  ) : visitorRecords.length ? (
                    <div className="school-list">
                      {[...visitorRecords].sort((a, b) => (b.visitDate || "").localeCompare(a.visitDate || "")).slice(0, 5).map((visitor) => (
                        <div className="visitor-row" key={visitor.id}>
                          <div className="school-monogram mono-0">{(visitor.firstName || "?")[0].toUpperCase()}</div>
                          <div className="school-info"><strong>{[visitor.firstName, visitor.surname].filter(Boolean).join(" ")}</strong><span>{visitor.visitDate || "Visit date not recorded"}{visitor.community ? ` · ${visitor.community}` : ""}</span></div>
                        </div>
                      ))}
                    </div>
                  ) : <EmptyState title="No visitors recorded yet" detail="Visitor details will appear here after they are added." />}
                </article>
              </section>

              <AbsenteeMonitoring
                members={members}
                attendanceEvents={attendanceEvents}
                loading={membersLoading || attendanceLoading}
                canExport={canEdit}
                onViewMember={handleViewMember}
              />

              <section className="panel register-panel">
                <div className="panel-heading register-heading">
                  <div><h2>Recently added members</h2><p>Welcome to our newest church members</p></div>
                  <button className="text-button" onClick={() => setActivePage("Membership")}>View membership <ArrowUpRight size={15} /></button>
                </div>
                <MemberTable
                  members={[...members].sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)).slice(0, 5)}
                  loading={membersLoading}
                  compact
                  canEdit={canEdit}
                  onOpenProfile={handleOpenMemberProfile}
                  onAssignGroup={handleAssignGroup}
                  onAssignSabbathClass={handleAssignSabbathClass}
                  onUpdateMemberStatus={handleUpdateMemberStatus}
                />
              </section>
            </>
          ) : (
            <>
              <section className="welcome-row members-welcome">
                <div>
                  <span className="eyebrow">YOUR CHURCH COMMUNITY</span>
                  <h1>Membership register</h1>
                  <p>Manage church members, contact information, and church groups.</p>
                </div>
                {canEdit && <button className="button button-primary" onClick={() => { setFormError(""); setShowForm(true); }}><Plus size={17} /> Add a member</button>}
              </section>
              {legacyGroupCount > 0 && activePage === "Membership" && (
                <div className="notice-warning">
                  {legacyGroupCount} existing {legacyGroupCount === 1 ? "member has" : "members have"} an older group category. Their records are preserved; assign each member a current church group below.
                </div>
              )}
              {memberNotice && <div className="team-success member-notice" role="status">{memberNotice}</div>}
              <MembershipOverview
                analytics={membershipAnalytics}
                attendanceEvents={attendanceEvents}
                loading={membersLoading}
                onOpenProfile={handleOpenMemberProfile}
              />
              <section className="membership-stat-grid" aria-label="Member status totals">
                <StatCard label="Total students" value={membersLoading ? "…" : memberStatusTotals.students} note="Members marked as students" icon={BookOpen} tone="blue" />
                <StatCard label="Total workers" value={membersLoading ? "…" : memberStatusTotals.workers} note="Members marked as workers" icon={Briefcase} tone="green" />
                <StatCard label="Total apprentices" value={membersLoading ? "…" : memberStatusTotals.apprentices} note="Members marked as apprentices" icon={Wrench} tone="amber" />
              </section>
              <section className="panel members-panel">
                <div className="directory-print-heading">
                  <strong>BranchPastor · Church member directory</strong>
                  <span>Printed {new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "long", year: "numeric" }).format(new Date())}</span>
                </div>
                <div className="member-toolbar">
                  <div className="search-box"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, branch, community…" aria-label="Search members" /></div>
                  <label className="filter-select"><span className="sr-only">Filter by church group</span><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option>All categories</option>{CATEGORIES.map((category) => <option key={category}>{category}</option>)}{legacyCategories.map((category) => <option key={category} value={category}>Needs group: {category}</option>)}</select><ChevronDown size={15} /></label>
                  <label className="filter-select"><span className="sr-only">Filter by age group</span><select value={ageFilter} onChange={(event) => setAgeFilter(event.target.value)}><option value="all">All age groups</option><option value="children">Children (1–17)</option><option value="youth">Youth (18–30)</option></select><ChevronDown size={15} /></label>
                  <label className="filter-select"><span className="sr-only">Filter by gender</span><select value={genderFilter} onChange={(event) => setGenderFilter(event.target.value)}><option value="all">All genders</option><option value="men">Men</option><option value="women">Women</option></select><ChevronDown size={15} /></label>
                  <span className="result-count">{filteredMembers.length} {filteredMembers.length === 1 ? "member" : "members"}</span>
                  {canEdit && (
                    <div className="directory-actions">
                      <button className="button button-quiet directory-action" onClick={() => exportMembersCsv(filteredMembers)} disabled={membersLoading || !filteredMembers.length}><Download size={14} /> Export CSV</button>
                      <button className="button button-quiet directory-action" onClick={() => window.print()} disabled={membersLoading || !filteredMembers.length}><Printer size={14} /> Print / PDF</button>
                    </div>
                  )}
                </div>
                <MemberTable
                  members={filteredMembers}
                  loading={membersLoading}
                  canEdit={canEdit}
                  onOpenProfile={handleOpenMemberProfile}
                  onAssignGroup={handleAssignGroup}
                  onAssignSabbathClass={handleAssignSabbathClass}
                  onUpdateMemberStatus={handleUpdateMemberStatus}
                  updatingMemberId={updatingMemberId}
                />
              </section>
            </>
          )}
          <footer className="page-footer"><span>Made with care for your church community</span><span>BranchPastor <i>·</i> Church management</span></footer>
        </div>
      </main>
      {showForm && <MemberForm onClose={() => setShowForm(false)} onSave={handleSaveMember} saving={saving} error={formError} departments={churchSettings.departments} />}
      {selectedMember && ["Dashboard", "Membership"].includes(activePage) && (
        <MemberProfileDialog
          member={selectedMember}
          privateContacts={privateMemberContacts}
          privateContactsLoading={privateContactsLoading}
          privateContactsError={privateContactsError}
          attendanceEvents={attendanceEvents}
          canEdit={canEdit}
          updating={updatingMemberId === selectedMember.id}
          error={dataError}
          notice={memberNotice}
          savingContacts={updatingMemberId === selectedMember.id}
          onClose={() => setSelectedMemberId("")}
          onUpdateMemberStatus={handleUpdateMemberStatus}
          onSavePrivateContacts={handleSavePrivateContacts}
        />
      )}
    </div>
  );
}

function EmptyState({ title, detail }) {
  return <div className="empty-state"><div className="empty-icon"><Users size={20} /></div><strong>{title}</strong><p>{detail}</p></div>;
}

function ModuleStatusPage({ page }) {
  const details = {
    "SMS portal": {
      icon: MessageCircle,
      eyebrow: "CHURCH COMMUNICATIONS",
      title: "SMS portal",
      description: "Bulk messaging is not connected yet. No messages will be sent until an SMS provider and consent-aware recipient workflow are configured.",
    },
  }[page];
  const Icon = details.icon;

  return (
    <>
      <section className="welcome-row members-welcome">
        <div>
          <span className="eyebrow">{details.eyebrow}</span>
          <h1>{details.title}</h1>
          <p>Church workspace</p>
        </div>
      </section>
      <section className="panel module-status-panel">
        <div className="management-heading-icon"><Icon size={20} /></div>
        <h2>{details.title} module</h2>
        <p>{details.description}</p>
        <span className="module-status-tag">Not set up yet</span>
      </section>
    </>
  );
}

function MemberTable({
  members,
  loading,
  compact = false,
  canEdit = false,
  onAssignGroup,
  onAssignSabbathClass,
  onUpdateMemberStatus,
  onOpenProfile,
  updatingMemberId = "",
}) {
  if (loading) return <div className="table-state">Loading member records…</div>;
  if (!members.length) {
    return <EmptyState title="A new beginning" detail="Once you register church members, their details will appear here." />;
  }
  return (
    <div className="table-scroll">
      <table className={compact ? "member-table compact-table" : "member-table"}>
        <thead><tr><th>MEMBER</th><th>MEMBER TAGS</th><th>MEMBERSHIP</th><th>CHURCH GROUP</th><th>SABBATH CLASS</th><th className="member-extra-column">POSITION</th><th className="member-extra-column">PROGRAM</th><th className="member-extra-column">EDUCATION LEVEL</th><th className="member-extra-column">MARITAL STATUS</th><th className="member-extra-column">EMPLOYMENT</th><th className="member-extra-column">OCCUPATION</th><th className="member-extra-column">CHURCH STATUS</th><th>BRANCH / DEPARTMENT</th><th>COMMUNITY</th><th>AGE</th></tr></thead>
        <tbody>
          {members.map((member) => (
            <tr key={member.id}>
              <td><div className="member-cell"><div className={`member-avatar ${member.gender === "Female" ? "avatar-rose" : "avatar-green"}`}>{initials(member) || "?"}</div><div><button type="button" className="member-name-button" onClick={() => onOpenProfile(member)}>{memberName(member) || "Unnamed member"}</button><span>{member.memberId || "ID pending"}</span></div></div></td>
              <td>
                {canEdit && !compact ? (
                  <div className="member-status-inline">
                    {MEMBER_STATUSES.map(({ field, label }) => (
                      <label key={field}>
                        <input
                          type="checkbox"
                          checked={member[field] === true}
                          disabled={updatingMemberId === member.id}
                          aria-label={`${label} status for ${memberName(member)}`}
                          onChange={(event) => onUpdateMemberStatus(member.id, field, event.target.checked)}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <div className="member-status-pills">
                    {MEMBER_STATUSES.filter(({ field }) => member[field] === true).map(({ field, label }) => (
                      <span className="member-status-pill" key={field}>{label}</span>
                    ))}
                    {!MEMBER_STATUSES.some(({ field }) => member[field] === true) && <span>Not recorded</span>}
                  </div>
                )}
              </td>
              <td><span className={`membership-standing ${member.membershipStatus ? `standing-${member.membershipStatus.toLocaleLowerCase()}` : "standing-unknown"}`}>{member.membershipStatus || "Not recorded"}</span></td>
              <td>
                {canEdit && !compact && !getMemberGroup(member) ? (
                  <select
                    className="group-assignment-select"
                    aria-label={`Assign church group for ${memberName(member)}`}
                    value={member.category || ""}
                    disabled={updatingMemberId === member.id}
                    onChange={(event) => onAssignGroup(member.id, event.target.value)}
                  >
                    <option value={member.category || ""}>{member.category ? `Needs group: ${member.category}` : "Unassigned — choose a group"}</option>
                    {CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                ) : (
                  <span className={`category-pill ${categoryClass(getMemberGroup(member))}`}>
                    {getMemberGroup(member) || "Unassigned"}
                  </span>
                )}
              </td>
              <td>
                {getMemberGroup(member) === "Sabbath school" ? (
                  canEdit && !compact ? (
                    <select
                      className="group-assignment-select"
                      aria-label={`Assign Sabbath school class for ${memberName(member)}`}
                      value={getMemberSabbathClass(member)}
                      disabled={updatingMemberId === member.id}
                      onChange={(event) => onAssignSabbathClass(member.id, event.target.value)}
                    >
                      <option value="">Select class</option>
                      {SABBATH_SCHOOL_CLASSES.map((className) => <option key={className}>{className}</option>)}
                    </select>
                  ) : getMemberSabbathClass(member) || "Class not selected"
                ) : "—"}
              </td>
              <td className="member-extra-column">{member.position || "—"}</td>
              <td className="member-extra-column">{member.educationLevel && member.educationLevel !== "None" ? member.program || "—" : "—"}</td>
              <td className="member-extra-column">{member.educationLevel || "—"}</td>
              <td className="member-extra-column">{member.maritalStatus || "—"}</td>
              <td className="member-extra-column">{member.employmentStatus || "—"}</td>
              <td className="member-extra-column">{member.occupation || "—"}</td>
              <td className="member-extra-column">{member.churchStatus || "—"}</td>
              <td><div className="school-cell"><strong>{member.branch || "Church branch not recorded"}</strong><span>{member.department || "No department recorded"}</span></div></td>
              <td className="community-cell">{member.community || "—"}</td>
              <td className="age-cell">{getAge(member.dateOfBirth) ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!compact && <div className="table-footer"><span>Showing {members.length} {members.length === 1 ? "member" : "members"}</span><span><ArrowDownRight size={14} /> Changes update automatically</span></div>}
    </div>
  );
}
