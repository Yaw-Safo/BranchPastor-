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
  CalendarDays,
  CircleDollarSign,
  HandCoins,
  Plus,
  Search,
  TrendingUp,
} from "lucide-react";
import { DEFAULT_CHURCH_SETTINGS } from "./churchSettings.js";
import {
  accessCollection,
  isBranchProfile,
  isNationalProfile,
  isRegionalProfile,
  withWorkspace,
} from "./workspace.js";

const FINANCE_ROLES = new Set(["super_admin", "church_admin"]);
const WRITE_ROLES = new Set([
  "super_admin",
  "church_admin",
  "education_coordinator",
  "data_entry_officer",
]);
const EVENT_MARKS = ["present", "late", "absent", "excused"];
const ATTENDANCE_STATUSES = [
  { value: "present", label: "Present" },
  { value: "late", label: "Late" },
  { value: "absent", label: "Absent" },
  { value: "excused", label: "Excused" },
];
const MINISTRIES = ["Children", "Men", "Teens", "Women", "Youth"];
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

function getMemberAge(member) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(member.dateOfBirth || "");
  if (!parts) return null;
  const birthDate = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  if (
    birthDate.getFullYear() !== Number(parts[1]) ||
    birthDate.getMonth() !== Number(parts[2]) - 1 ||
    birthDate.getDate() !== Number(parts[3])
  ) return null;
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  if (
    today.getMonth() < birthDate.getMonth() ||
    (today.getMonth() === birthDate.getMonth() && today.getDate() < birthDate.getDate())
  ) age -= 1;
  return age >= 0 ? age : null;
}

function matchesMinistry(member, ministry) {
  if (!ministry) return true;
  const age = getMemberAge(member);
  if (ministry === "Children") return age !== null && age >= 1 && age <= 17;
  if (ministry === "Teens") return age !== null && age >= 13 && age <= 19;
  if (ministry === "Youth") return age !== null && age >= 18 && age <= 30;
  if (ministry === "Men") return member.gender === "Male" && age !== null && age >= 18;
  if (ministry === "Women") return member.gender === "Female" && age !== null && age >= 18;
  return true;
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
  workspaceId = "",
  members,
  branches = [],
  branchesLoading = false,
  settings = DEFAULT_CHURCH_SETTINGS,
  section,
  focusService = 0,
}) {
  const [attendanceEvents, setAttendanceEvents] = useState([]);
  const [regionalBranchEvents, setRegionalBranchEvents] = useState([]);
  const [financialRecords, setFinancialRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [recordsError, setRecordsError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [eventName, setEventName] = useState("");
  const [eventDate, setEventDate] = useState(localDate);
  const [marks, setMarks] = useState({});
  const [branchEventName, setBranchEventName] = useState("");
  const [branchEventDate, setBranchEventDate] = useState(localDate);
  const [branchMarks, setBranchMarks] = useState({});
  const [attendanceSearch, setAttendanceSearch] = useState("");
  const [attendanceMinistry, setAttendanceMinistry] = useState("");
  const [attendanceSpecialGroup, setAttendanceSpecialGroup] = useState("");
  const [attendancePeriod, setAttendancePeriod] = useState("month");
  const [customAttendanceFrom, setCustomAttendanceFrom] = useState(() => `${localDate().slice(0, 8)}01`);
  const [customAttendanceTo, setCustomAttendanceTo] = useState(localDate);
  const [attendanceService, setAttendanceService] = useState("All services");
  const [financePeriod, setFinancePeriod] = useState("month");
  const [customFinanceFrom, setCustomFinanceFrom] = useState(() => `${localDate().slice(0, 8)}01`);
  const [customFinanceTo, setCustomFinanceTo] = useState(localDate);
  const [financeCategory, setFinanceCategory] = useState("All categories");
  const [financeBranch, setFinanceBranch] = useState("");
  const [transaction, setTransaction] = useState({
    type: "welfare_contribution",
    amount: "",
    date: localDate(),
    memberId: "",
    branchId: "",
    categoryId: "welfare_contribution",
    paymentMethod: "Cash",
    description: "",
  });
  const serviceNameInput = useRef(null);
  const regionalEventNameInput = useRef(null);

  const canManageFinances = FINANCE_ROLES.has(profile?.role);
  const branchScoped = isBranchProfile(profile);
  const regionalFinance = isRegionalProfile(profile);
  const nationalAccess = isNationalProfile(profile);
  const canManageAttendance = branchScoped && WRITE_ROLES.has(profile?.role);
  const canManageRegionalBranchAttendance = regionalFinance && WRITE_ROLES.has(profile?.role);
  const initialTab = section === "Finance"
    ? "Finances"
    : section === "Reports"
      ? "Performance"
      : "Attendance";
  const activeTab = initialTab;

  useEffect(() => {
    if (section === "Attendance" && focusService > 0) {
      (canManageRegionalBranchAttendance ? regionalEventNameInput : serviceNameInput).current?.focus();
    }
  }, [section, focusService, canManageRegionalBranchAttendance]);

  useEffect(() => {
    if (!db || !user) return undefined;
    setLoading(true);
    setRecordsError("");
    const unsubscribers = [];
    const errors = [];
    const addCollectionListener = (name, setter) => {
      const collectionOptions = {
        ...(branchScoped && ["visitors", "attendance_events", "financial_transactions"].includes(name)
          ? { branchField: "branch" }
          : {}),
        ...(regionalFinance && name === "financial_transactions"
          ? { memberlessOnly: true }
          : {}),
        ...(regionalFinance && name === "regional_branch_events"
          ? { regionField: "region" }
          : {}),
      };
      unsubscribers.push(onSnapshot(
        accessCollection(db, name, profile, collectionOptions),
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
    if (regionalFinance || nationalAccess) {
      addCollectionListener("regional_branch_events", setRegionalBranchEvents);
    }
    if (canManageFinances) {
      addCollectionListener("financial_transactions", setFinancialRecords);
    }
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [db, user, profile, canManageFinances, workspaceId, branchScoped, regionalFinance, nationalAccess]);

  const memberById = useMemo(
    () => new Map(members.map((member) => [member.id, member])),
    [members],
  );
  const attendanceRosterMembers = useMemo(
    () => members.filter((member) => member.membershipStatus !== "Left")
      .sort((left, right) => getMemberName(left).localeCompare(getMemberName(right))),
    [members],
  );
  const attendanceSpecialGroups = useMemo(
    () => [...new Set(attendanceRosterMembers.map((member) => member.specialGroup).filter(Boolean))].sort(),
    [attendanceRosterMembers],
  );
  const visibleAttendanceMembers = useMemo(() => {
    const query = attendanceSearch.trim().toLocaleLowerCase();
    return attendanceRosterMembers.filter((member) =>
      (!query || `${getMemberName(member)} ${member.memberId || ""}`.toLocaleLowerCase().includes(query)) &&
      matchesMinistry(member, attendanceMinistry) &&
      (!attendanceSpecialGroup || member.specialGroup === attendanceSpecialGroup),
    );
  }, [attendanceRosterMembers, attendanceSearch, attendanceMinistry, attendanceSpecialGroup]);
  const sortedEvents = useMemo(
    () => [...attendanceEvents].sort((a, b) => b.date.localeCompare(a.date)),
    [attendanceEvents],
  );
  const sortedRegionalBranchEvents = useMemo(
    () => [...regionalBranchEvents].sort((left, right) => (right.date || "").localeCompare(left.date || "")),
    [regionalBranchEvents],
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
        if (status === "late") result.late += 1;
        if (status === "absent") result.absent += 1;
        if (status === "excused") result.excused += 1;
      }
      return result;
    }, { present: 0, late: 0, absent: 0, excused: 0, marked: 0 });
    return {
      ...totals,
      sessions: filteredAttendanceEvents.length,
      averagePresent: filteredAttendanceEvents.length
        ? Math.round((totals.present + totals.late) / filteredAttendanceEvents.length)
        : 0,
      attendanceRate: totals.marked
        ? Math.round(((totals.present + totals.late) / totals.marked) * 100)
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
    (financeCategory === "All categories" || getFinanceCategoryLabel(record) === financeCategory) &&
    (!regionalFinance || !financeBranch || record.branch === financeBranch),
  ), [sortedFinance, financeDateRange, financeCategory, regionalFinance, financeBranch]);
  const previousFinanceRecords = useMemo(() => financialRecords.filter((record) =>
    record.date >= previousFinanceDateRange.from &&
    record.date <= previousFinanceDateRange.to &&
    (financeCategory === "All categories" || getFinanceCategoryLabel(record) === financeCategory) &&
    (!regionalFinance || !financeBranch || record.branch === financeBranch),
  ), [financialRecords, previousFinanceDateRange, financeCategory, regionalFinance, financeBranch]);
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
    const branchActivity = new Map();
    for (const record of filteredFinance) {
      const label = getFinanceCategoryLabel(record);
      categories.set(label, (categories.get(label) || 0) + (record.amountPesewas || 0));
      const paymentMethod = record.paymentMethod || "Not specified";
      paymentMethods.set(paymentMethod, (paymentMethods.get(paymentMethod) || 0) + (record.amountPesewas || 0));
      const memberName = record.memberName || "Unlinked transactions";
      memberActivity.set(memberName, (memberActivity.get(memberName) || 0) + (record.amountPesewas || 0));
      if (record.branch) {
        branchActivity.set(record.branch, (branchActivity.get(record.branch) || 0) + (record.amountPesewas || 0));
      }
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
      branchActivity: [...branchActivity].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount),
    };
  }, [filteredFinance, previousFinanceRecords]);

  const performance = useMemo(() => members.map((member) => {
    const attended = attendanceEvents.reduce((count, event) =>
      count + (["present", "late"].includes(event.memberMarks?.[member.id]) ? 1 : 0), 0);
    const recorded = attendanceEvents.reduce((count, event) =>
      count + (EVENT_MARKS.includes(event.memberMarks?.[member.id]) ? 1 : 0), 0);
    return {
      member,
      attendancePercent: recorded ? Math.round((attended / recorded) * 100) : null,
      eventsRecorded: recorded,
    };
  }).sort((a, b) => (a.member.surname || "").localeCompare(b.member.surname || "")), [
    members,
    attendanceEvents,
  ]);

  async function saveAttendance(event) {
    event.preventDefault();
    if (!canManageAttendance) {
      setFormError("Only Branch access can record member attendance.");
      return;
    }

    const cleanName = eventName.trim();
    if (!cleanName || !eventDate) {
      setFormError("Enter an event name and date.");
      return;
    }
    if (!attendanceRosterMembers.length) {
      setFormError("Add members before recording attendance.");
      return;
    }
    const unmarked = attendanceRosterMembers.filter((member) => !EVENT_MARKS.includes(marks[member.id]));
    if (unmarked.length) {
      setFormError(`Mark attendance for every member not marked Left. ${unmarked.length} still need a status. Use the filters to find them.`);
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
      await setDoc(eventRef, withWorkspace(workspaceId, {
        ...(branchScoped ? { branch: profile.branch || "" } : {}),
        eventName: cleanName,
        date: eventDate,
        memberMarks: Object.fromEntries(attendanceRosterMembers.map((member) => [member.id, marks[member.id]])),
        recordedBy: user.uid,
        createdAt: serverTimestamp(),
      }));
      setAttendanceEvents((existing) => [{
        id: eventRef.id,
        eventName: cleanName,
        date: eventDate,
        memberMarks: Object.fromEntries(attendanceRosterMembers.map((member) => [member.id, marks[member.id]])),
        recordedBy: user.uid,
      }, ...existing]);
      setEventName("");
      setMarks({});
      setNotice(`Attendance recorded for ${attendanceRosterMembers.length} members.`);
    } catch (error) {
      setFormError(`Could not record attendance: ${error.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function saveRegionalBranchAttendance(event) {
    event.preventDefault();
    if (!branchEventName.trim() || !branchEventDate) {
      setFormError("Enter an event name and date.");
      return;
    }
    if (!branches.length) {
      setFormError("Add registered branches before recording regional attendance.");
      return;
    }
    if (branches.length > 500) {
      setFormError("A Regional event can include up to 500 branches.");
      return;
    }
    const unmarkedBranch = branches.find((branch) => !branchMarks[branch.id]);
    if (unmarkedBranch) {
      setFormError(`Select an attendance status for ${unmarkedBranch.name}.`);
      return;
    }
    setSaving(true);
    setFormError("");
    setNotice("");
    try {
      const eventReference = doc(collection(db, "regional_branch_events"));
      await setDoc(eventReference, withWorkspace(workspaceId, {
        region: profile.region || "",
        eventName: branchEventName.trim(),
        date: branchEventDate,
        branchAttendance: Object.fromEntries(branches.map((branch) => [
          branch.id,
          {
            branchId: branch.id,
            branch: branch.name,
            status: branchMarks[branch.id],
          },
        ])),
        recordedBy: user.uid,
        createdAt: serverTimestamp(),
      }));
      setBranchEventName("");
      setBranchEventDate(localDate());
      setBranchMarks({});
      setNotice("Regional branch attendance saved.");
    } catch (saveError) {
      setFormError(`Could not save Regional branch attendance: ${saveError.message}`);
    } finally {
      setSaving(false);
    }
  }

  function markVisibleMembers(status) {
    setMarks((current) => ({
      ...current,
      ...Object.fromEntries(visibleAttendanceMembers.map((member) => [member.id, status])),
    }));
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
    const selectedBranch = regionalFinance
      ? branches.find((branch) => branch.id === transaction.branchId)
      : null;
    if (regionalFinance && !selectedBranch) {
      setFormError("Choose a registered branch for this financial record.");
      return;
    }
    setSaving(true);
    setFormError("");
    setNotice("");
    try {
      const selectedMember = regionalFinance ? null : memberById.get(transaction.memberId);
      await setDoc(doc(collection(db, "financial_transactions")), withWorkspace(workspaceId, {
        ...(regionalFinance
          ? { branch: selectedBranch.name, branchId: selectedBranch.id }
          : {}),
        ...(branchScoped ? { branch: profile.branch || "" } : {}),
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
      }));
      setTransaction((current) => ({
        ...current,
        amount: "",
        description: "",
        memberId: "",
        branchId: "",
      }));
      setNotice(regionalFinance
        ? `Financial activity recorded for ${selectedBranch.name}.`
        : "Financial activity recorded.");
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
      : regionalFinance
        ? "Branch attendance"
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
              : canManageAttendance
                ? "Record services and meetings for members in your branch."
                : regionalFinance
                  ? "Create Regional events and record participation for each branch, not individual members."
                  : "Review attendance activity across your access scope. Branch teams record member attendance."}</p>
        </div>
      </div>
      {recordsError && <div className="notice-error" role="alert">{recordsError}</div>}
      {activeTab === "Attendance" && (
        <>
        {(regionalFinance || nationalAccess) && (
          <section className="regional-branch-attendance">
            <section className="panel management-form-panel">
              <ManagementHeading
                icon={CalendarDays}
                title={regionalFinance ? "Record branch participation" : "Regional branch participation"}
                detail={regionalFinance
                  ? "Create a Regional meeting or service, then record each branch’s participation."
                  : "Review Regional events and branch participation across the church network."}
              />
              {canManageRegionalBranchAttendance ? (
                <form className="management-form" onSubmit={saveRegionalBranchAttendance}>
                  <div className="form-grid two">
                    <Field label="Regional event" required>
                      <input
                        ref={regionalEventNameInput}
                        value={branchEventName}
                        maxLength={100}
                        placeholder="e.g. Regional quarterly meeting"
                        onChange={(event) => setBranchEventName(event.target.value)}
                        required
                      />
                    </Field>
                    <Field label="Date" required>
                      <input type="date" value={branchEventDate} onChange={(event) => setBranchEventDate(event.target.value)} required />
                    </Field>
                  </div>
                  {branches.length ? (
                    <div className="regional-branch-rollcall">
                      <div className="roster-heading">
                        <strong>Branch roll call</strong>
                        <span>{branches.length} registered {branches.length === 1 ? "branch" : "branches"}</span>
                      </div>
                      {branches.map((branch) => (
                        <label className="regional-branch-rollcall-row" key={branch.id}>
                          <span><strong>{branch.name}</strong><small>{branch.region || profile.region}</small></span>
                          <select
                            value={branchMarks[branch.id] || ""}
                            aria-label={`Participation for ${branch.name}`}
                            onChange={(event) => setBranchMarks((current) => ({
                              ...current,
                              [branch.id]: event.target.value,
                            }))}
                            required
                          >
                            <option value="">Select status</option>
                            <option value="attended">Attended</option>
                            <option value="absent">Did not attend</option>
                            <option value="excused">Apology</option>
                          </select>
                        </label>
                      ))}
                    </div>
                  ) : <SectionEmpty>{branchesLoading ? "Loading registered branches…" : "No registered branches are available for this Regional workspace."}</SectionEmpty>}
                  <FormFeedback error={formError} notice={notice} />
                  <div className="team-form-actions">
                    <button className="button button-primary" disabled={saving || branchesLoading || !branches.length}>
                      <Plus size={15} /> {saving ? "Saving branch attendance…" : "Save branch attendance"}
                    </button>
                  </div>
                </form>
              ) : <SectionEmpty>{nationalAccess
                ? "National access can review Regional branch participation but cannot record events here."
                : "Your Regional role can review branch participation but cannot record events."}</SectionEmpty>}
            </section>
            <section className="panel management-history-panel">
              <ManagementHeading
                icon={CalendarCheck2}
                title="Regional attendance history"
                detail={`${regionalBranchEvents.length} recorded Regional ${regionalBranchEvents.length === 1 ? "event" : "events"}`}
              />
              {loading ? <div className="table-state">Loading Regional attendance…</div> :
                sortedRegionalBranchEvents.length ? (
                  <div className="history-list">
                    {sortedRegionalBranchEvents.slice(0, 20).map((record) => {
                      const branchRecords = Object.values(record.branchAttendance || {});
                      const attended = branchRecords.filter((attendance) => attendance.status === "attended").length;
                      return (
                        <article className="regional-attendance-event" key={record.id}>
                          <div className="history-row">
                            <div className="history-icon attendance-icon"><CalendarCheck2 size={16} /></div>
                            <div className="history-details">
                              <strong>{record.eventName}</strong>
                              <span>{record.date} · {record.region || profile.region || "Regional event"} · {attended} of {branchRecords.length} branches attended</span>
                            </div>
                          </div>
                          {branchRecords.length > 0 && (
                            <div className="regional-attendance-branch-list">
                              {branchRecords.map((attendance) => (
                                <span className={`regional-attendance-status regional-attendance-${attendance.status}`} key={attendance.branchId}>
                                  {attendance.branch}: {attendance.status === "attended" ? "Attended" : attendance.status === "absent" ? "Did not attend" : "Apology"}
                                </span>
                              ))}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                ) : <SectionEmpty>No Regional branch attendance has been recorded yet.</SectionEmpty>}
            </section>
          </section>
        )}
        {!regionalFinance && (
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
              <div><strong>{loading ? "…" : attendanceAnalytics.averagePresent}</strong><span>Average present / late per service</span></div>
              <div className="attendance-rate-card">
                <strong>{loading ? "…" : `${attendanceAnalytics.attendanceRate}%`}</strong>
                <span>Attendance rate</span>
                <i className="attendance-rate-meter" aria-hidden="true">
                  <b style={{ width: `${loading ? 0 : Math.max(0, Math.min(100, attendanceAnalytics.attendanceRate))}%` }} />
                </i>
              </div>
              <div><strong>{loading ? "…" : attendanceAnalytics.present}</strong><span>Present marks</span></div>
              <div><strong>{loading ? "…" : attendanceAnalytics.absent}</strong><span>Absent marks</span></div>
            </div>
          ) : <p className="attendance-range-error">The start date must be on or before the end date.</p>}
          <div className="attendance-analytics-footer">
            <span>{loading ? "Loading sessions…" : `${attendanceAnalytics.sessions} ${attendanceAnalytics.sessions === 1 ? "session" : "sessions"} in this period`}</span>
            <span>{attendanceAnalytics.late} late · {attendanceAnalytics.excused} excused marks</span>
          </div>
        </section>
        <div className="management-grid">
          <section className="panel management-form-panel attendance-register-panel">
            <ManagementHeading icon={CalendarCheck2} title="Record attendance" detail="Choose a service or activity, then mark each member." />
            {canManageAttendance ? (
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
                <div className="attendance-register-toolbar">
                  <label className="attendance-register-search">
                    <Search size={16} />
                    <input
                      type="search"
                      value={attendanceSearch}
                      onChange={(event) => setAttendanceSearch(event.target.value)}
                      placeholder="Search name or ID…"
                      aria-label="Search attendance members by name or member ID"
                    />
                  </label>
                  <label className="attendance-register-filter">
                    <span className="sr-only">Filter by ministry</span>
                    <select value={attendanceMinistry} onChange={(event) => setAttendanceMinistry(event.target.value)}>
                      <option value="">All Ministries</option>
                      {MINISTRIES.map((ministry) => <option key={ministry}>{ministry}</option>)}
                    </select>
                  </label>
                  <label className="attendance-register-filter">
                    <span className="sr-only">Filter by special group</span>
                    <select value={attendanceSpecialGroup} onChange={(event) => setAttendanceSpecialGroup(event.target.value)}>
                      <option value="">All Special Groups</option>
                      {attendanceSpecialGroups.map((group) => <option key={group}>{group}</option>)}
                    </select>
                  </label>
                  <div className="attendance-bulk-actions">
                    <button
                      type="button"
                      className="attendance-bulk-button attendance-bulk-present"
                      disabled={!visibleAttendanceMembers.length}
                      onClick={() => markVisibleMembers("present")}
                    >
                      Mark visible present
                    </button>
                    <button
                      type="button"
                      className="attendance-bulk-button attendance-bulk-absent"
                      disabled={!visibleAttendanceMembers.length}
                      onClick={() => markVisibleMembers("absent")}
                    >
                      Mark visible absent
                    </button>
                  </div>
                </div>
                <div className="roster-heading">
                  <strong>Mark register</strong>
                  <span>Showing {visibleAttendanceMembers.length} of {attendanceRosterMembers.length} members</span>
                </div>
                {attendanceRosterMembers.length ? visibleAttendanceMembers.length ? (
                  <div className="attendance-roster">
                    <table className="attendance-register-table">
                      <thead>
                        <tr>
                          <th>MEMBER INFO</th>
                          {ATTENDANCE_STATUSES.map((status) => <th key={status.value}>{status.label.toUpperCase()}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {visibleAttendanceMembers.map((member) => (
                          <tr key={member.id}>
                            <td>
                              <div className="attendance-register-member">
                                <div className={`member-avatar ${member.gender === "Female" ? "avatar-rose" : "avatar-green"}`}>
                                  {getMemberName(member).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?"}
                                </div>
                                <span>
                                  <strong>{getMemberName(member) || "Unnamed member"}</strong>
                                  <small>{member.memberId || "ID not recorded"}</small>
                                </span>
                              </div>
                            </td>
                            {ATTENDANCE_STATUSES.map((status) => (
                              <td className={`attendance-status-cell attendance-status-cell-${status.value}`} key={status.value}>
                                <label className={`attendance-radio attendance-radio-${status.value}`}>
                                  <input
                                    type="radio"
                                    name={`attendance-${member.id}`}
                                    value={status.value}
                                    checked={marks[member.id] === status.value}
                                    aria-label={`${status.label} for ${getMemberName(member)}`}
                                    onChange={() => setMarks((current) => ({ ...current, [member.id]: status.value }))}
                                  />
                                  <span />
                                </label>
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <SectionEmpty>No members match these filters.</SectionEmpty> :
                  <SectionEmpty>No current members are available for attendance.</SectionEmpty>}
                <FormFeedback error={formError} notice={notice} />
                <div className="team-form-actions">
                  <button className="button button-primary" disabled={saving || !attendanceRosterMembers.length}>
                    <Plus size={15} /> {saving ? "Saving attendance…" : "Save attendance"}
                  </button>
                </div>
              </form>
            ) : <SectionEmpty>Only authorized Branch accounts can record attendance. You can review sessions in your access scope.</SectionEmpty>}
          </section>
          <section className="panel management-history-panel attendance-history-panel">
            <ManagementHeading icon={CalendarCheck2} title="Attendance sessions" detail="Sessions matching the selected period and service." />
            {loading ? <div className="table-state">Loading attendance…</div> :
              filteredAttendanceEvents.length ? (
                <div className="history-list">
                  {filteredAttendanceEvents.slice(0, 12).map((record) => {
                    const statuses = Object.values(record.memberMarks || {}).filter((status) => EVENT_MARKS.includes(status));
                    const present = statuses.filter((status) => status === "present").length;
                    const late = statuses.filter((status) => status === "late").length;
                    return (
                      <article className="history-row" key={record.id}>
                        <div className="history-icon attendance-icon"><CalendarCheck2 size={16} /></div>
                        <div className="history-details"><strong>{record.eventName}</strong><span>{record.date} · {present} present, {late} late of {statuses.length}</span></div>
                        <span className="history-number">{statuses.length ? `${Math.round(((present + late) / statuses.length) * 100)}%` : "—"}</span>
                      </article>
                    );
                  })}
                </div>
              ) : <SectionEmpty>{attendanceEvents.length ? "No sessions match these filters." : "No attendance events have been recorded."}</SectionEmpty>}
          </section>
        </div>
          </>
        )}
        </>
      )}

      {financeTab && (
        <>
        <section className="panel finance-analytics-panel">
          <ManagementHeading
            icon={TrendingUp}
            title={regionalFinance ? "Branch financial overview" : "Financial overview"}
            detail={regionalFinance
              ? "Analyze branch income, expenses, and payment methods without member-linked records."
              : "Analyze income, expenses, payment methods, and member-linked activity."}
          />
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
            {regionalFinance && (
              <select value={financeBranch} onChange={(event) => setFinanceBranch(event.target.value)} aria-label="Filter financial records by branch">
                <option value="">All branches</option>
                {branches.map((branch) => <option key={branch.id} value={branch.name}>{branch.name}</option>)}
              </select>
            )}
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
                  {regionalFinance ? (
                    <>
                      <h3 className="finance-secondary-heading">Branch activity</h3>
                      {financeAnalytics.branchActivity.length ? financeAnalytics.branchActivity.map((item) => (
                        <div className="finance-breakdown-row finance-simple-row" key={item.label}>
                          <span>{item.label}</span><strong>{displayMoney(item.amount)}</strong>
                        </div>
                      )) : <p className="finance-breakdown-empty">No branch activity in this period.</p>}
                    </>
                  ) : (
                    <>
                      <h3 className="finance-secondary-heading">Member-linked activity</h3>
                      {financeAnalytics.memberActivity.length ? financeAnalytics.memberActivity.map((item) => (
                        <div className="finance-breakdown-row finance-simple-row" key={item.label}>
                          <span>{item.label}</span><strong>{displayMoney(item.amount)}</strong>
                        </div>
                      )) : <p className="finance-breakdown-empty">No linked activity in this period.</p>}
                    </>
                  )}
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
            <ManagementHeading
              icon={HandCoins}
              title={regionalFinance ? "Record branch financial activity" : "Record financial activity"}
              detail={regionalFinance
                ? "Choose a branch. Member-linked financial entries are handled by Branch teams."
                : "Amounts are recorded in Ghana cedis (GHS)."}
            />
            <form className="management-form" onSubmit={saveTransaction}>
              {regionalFinance && (
                <Field label="Branch" required>
                  <select value={transaction.branchId} onChange={(event) => setTransaction((current) => ({ ...current, branchId: event.target.value }))} required>
                    <option value="">Choose a branch</option>
                    {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                  </select>
                </Field>
              )}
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
              {!regionalFinance && (
                <div className="form-grid two">
                  <Field label="Related member">
                    <select value={transaction.memberId} onChange={(e) => setTransaction((current) => ({ ...current, memberId: e.target.value }))}>
                      <option value="">Not linked to a member</option>
                      {members.map((member) => <option key={member.id} value={member.id}>{getMemberName(member)}</option>)}
                    </select>
                  </Field>
                </div>
              )}
              <Field label="Description / reference" required>
                <input value={transaction.description} onChange={(e) => setTransaction((current) => ({ ...current, description: e.target.value }))} maxLength={240} placeholder="Add a clear description" required />
              </Field>
              <p className="form-hint">Financial entries are kept as a record and cannot be edited or removed from this screen. Check the details before saving.</p>
              <FormFeedback error={formError} notice={notice} />
              <div className="team-form-actions">
                <button className="button button-primary" disabled={saving || (regionalFinance && !branches.length)}><Plus size={15} /> {saving ? "Saving transaction…" : "Save activity"}</button>
              </div>
            </form>
          </section>
          <section className="panel management-history-panel">
            <ManagementHeading
              icon={CircleDollarSign}
              title={regionalFinance ? "Branch financial register" : "Financial register"}
              detail="Transactions matching the selected period, category, and access scope"
            />
            {loading ? <div className="table-state">Loading financial records…</div> :
              filteredFinance.length ? (
                <div className="finance-record-list">
                  {filteredFinance.slice(0, 20).map((record) => {
                    const type = getTransactionType(record.type);
                    const outgoing = type?.direction === "expense";
                    return (
                      <article className="history-row" key={record.id}>
                        <div className={`history-icon ${outgoing ? "expense-icon" : "income-icon"}`}><HandCoins size={16} /></div>
                        <div className="history-details">
                          <strong>{record.category || type?.label || "Financial activity"}</strong>
                          <span>{record.date} · {record.paymentMethod || "Not specified"} · {regionalFinance ? record.branch || record.description : record.memberName || record.description}</span>
                        </div>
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
