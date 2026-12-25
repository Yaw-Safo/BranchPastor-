import { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "firebase/auth";
import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  Building2,
  BookOpen,
  CalendarCheck2,
  ChevronDown,
  CircleHelp,
  CircleDollarSign,
  Cake,
  Download,
  Eye,
  EyeOff,
  FileText,
  HandCoins,
  CalendarDays,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Plus,
  Pencil,
  Phone,
  Printer,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trash2,
  Users,
  UserPlus,
  UserRound,
  UserRoundX,
  Wrench,
  X,
} from "lucide-react";
import { auth } from "./firebase";
import ChurchManagement from "./ChurchManagement.jsx";
import VisitorsPage, { BranchVisitAlerts } from "./VisitorsPage.jsx";
import ChurchSettingsPage from "./ChurchSettingsPage.jsx";
import ReportsPage from "./ReportsPage.jsx";
import BranchesPage from "./BranchesPage.jsx";
import FundraisingPage from "./FundraisingPage.jsx";
import SelectMenu from "./SelectMenu.jsx";
import { DEFAULT_CHURCH_SETTINGS, normalizeChurchSettings } from "./churchSettings.js";
import {
  ACCESS_LEVELS,
  GHANA_REGIONS,
  accessCollection,
  accessLevelMeta,
  memberMatchesBranch,
  normalizeAccessLevel,
  normalizeName,
  regionWorkspaceName,
  withWorkspace,
  workspaceCollection,
  workspaceSettingsId,
} from "./workspace.js";
import { getMembershipActivityStatus } from "../functions/membershipActivity.js";

const CATEGORIES = [
  "Sabbath school",
  "YoKA",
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
const MISSING_FILTER_VALUE = "__not_recorded__";
const NO_MEMBER_TAGS_FILTER_VALUE = "__no_tags__";
const EMPTY_MEMBER_FILTERS = {
  membershipStatus: "",
  ageGroup: "",
  ageBracket: "",
  churchAffiliation: "",
  sabbathClass: "",
  duesGroup: "",
  groupLeader: "",
  position: "",
  program: "",
  educationLevel: "",
  maritalStatus: "",
  employmentStatus: "",
  occupation: "",
  churchStatus: "",
  branch: "",
  department: "",
  community: "",
  gender: "",
  memberTag: "",
  ageMin: "",
  ageMax: "",
};
const MEMBER_DIRECTORY_FILTER_FIELDS = [
  { key: "membershipStatus", label: "Membership" },
  { key: "ageGroup", label: "Age group" },
  { key: "ageBracket", label: "Age bracket" },
  { key: "churchAffiliation", label: "Church affiliation" },
  { key: "sabbathClass", label: "Sabbath class" },
  { key: "duesGroup", label: "Dues group" },
  { key: "groupLeader", label: "Group leader" },
  { key: "position", label: "Position" },
  { key: "program", label: "Program" },
  { key: "educationLevel", label: "Education level" },
  { key: "maritalStatus", label: "Marital status" },
  { key: "employmentStatus", label: "Employment" },
  { key: "occupation", label: "Occupation" },
  { key: "churchStatus", label: "Church status" },
  { key: "branch", label: "Branch" },
  { key: "department", label: "Department" },
  { key: "community", label: "Community" },
  { key: "gender", label: "Gender" },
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
  { value: "super_admin", label: "Super administrator", detail: "Full administration within the assigned access scope" },
  { value: "church_admin", label: "Church administrator", detail: "Manage church operations permitted at this access level" },
  { value: "education_coordinator", label: "Membership coordinator", detail: "Maintain assigned records and services within this access level" },
  { value: "data_entry_officer", label: "Data entry officer", detail: "Enter permitted information within the assigned workspace" },
  { value: "read_only", label: "Read-only user", detail: "View permitted records and reports" },
];
const SIGNUP_ACCESS_LEVELS = ACCESS_LEVELS.filter((level) => level.value !== "national");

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
  if (age >= 4 && age <= 14) return "Sabbath school";
  if (age >= 15 && age <= 35) return "YoKA";
  if (age >= 36) return "Main Stream";
  return "";
}

function getMemberGroup(member) {
  const ageGroup = getAgeGroup(getAge(member.dateOfBirth));
  if (ageGroup) return ageGroup;
  if (SABBATH_SCHOOL_CLASSES.includes(member.category)) return "Sabbath school";
  if (member.category === "Mainstream church") return "Main Stream";
  if (member.category?.toLocaleLowerCase() === "yoka") return "YoKA";
  return CATEGORIES.includes(member.category) ? member.category : "";
}

function getMemberAffiliation(member) {
  const age = getAge(member.dateOfBirth);
  if (age >= 15 && age <= 35) {
    if (["Sabbath school", "Main Stream"].includes(member.churchAffiliation)) {
      return member.churchAffiliation;
    }
    if (SABBATH_SCHOOL_CLASSES.includes(member.sabbathClass)) return "Sabbath school";
    if (member.category === "Mainstream church" || member.category === "Main Stream") return "Main Stream";
    return "";
  }
  const group = getMemberGroup(member);
  return group === "Sabbath school" || group === "Main Stream" ? group : "";
}

function isMainStreamMember(member) {
  return getMemberGroup(member) === "Main Stream" || getMemberAffiliation(member) === "Main Stream";
}

function getMemberDuesGroup(member, duesGroups = []) {
  return duesGroups.find((group) => group.id === member.duesGroupId) || null;
}

function getMemberDirectoryFilterValue(member, field, duesGroups) {
  switch (field) {
    case "membershipStatus":
      return member.membershipStatus || "";
    case "ageGroup":
      return getMemberGroup(member) || member.category || "";
    case "ageBracket": {
      const age = getAge(member.dateOfBirth);
      if (age >= 1 && age <= 14) return "children";
      if (age >= 15 && age <= 35) return "youth";
      if (age >= 36) return "mainstream";
      return "";
    }
    case "churchAffiliation":
      return getMemberAffiliation(member);
    case "sabbathClass":
      return getMemberSabbathClass(member);
    case "duesGroup":
      return getMemberDuesGroup(member, duesGroups)?.id || "";
    case "groupLeader":
      return getMemberDuesGroup(member, duesGroups)?.leader || "";
    case "position":
    case "program":
    case "educationLevel":
    case "maritalStatus":
    case "employmentStatus":
    case "occupation":
    case "churchStatus":
    case "branch":
    case "department":
    case "community":
    case "gender":
      return member[field] || "";
    default:
      return "";
  }
}

function getMemberDirectoryFilterOptions(members, field, duesGroups) {
  if (field === "ageBracket") {
    return [
      { value: "children", label: "Children (1–14)" },
      { value: "youth", label: "YoKA (15–35)" },
      { value: "mainstream", label: "Main Stream (36+)" },
      { value: MISSING_FILTER_VALUE, label: "Not recorded" },
    ];
  }
  let values = members
    .map((member) => getMemberDirectoryFilterValue(member, field, duesGroups))
    .filter(Boolean);
  if (field === "ageGroup") values = [...values, ...CATEGORIES];
  if (field === "duesGroup") values = [...values, ...duesGroups.map((group) => group.id)];
  if (field === "groupLeader") values = [...values, ...duesGroups.map((group) => group.leader)];
  const uniqueValues = [...new Set(values)].sort((left, right) => left.localeCompare(right));
  return [
    ...uniqueValues.map((value) => ({
      value: field === "duesGroup" ? duesGroups.find((group) => group.id === value)?.id || value : value,
      label: field === "duesGroup" ? duesGroups.find((group) => group.id === value)?.name || "Previously assigned group" : value,
    })),
    { value: MISSING_FILTER_VALUE, label: "Not recorded" },
  ];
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

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function getMemberFinanceDateRange(period, selectedDay, customFrom, customTo) {
  if (period === "all") return { from: "", to: "", valid: true };
  if (period === "day") {
    return { from: selectedDay, to: selectedDay, valid: Boolean(parseLocalDate(selectedDay)) };
  }
  if (period === "custom") {
    return {
      from: customFrom,
      to: customTo,
      valid: Boolean(parseLocalDate(customFrom) && parseLocalDate(customTo) && customFrom <= customTo),
    };
  }
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  if (period === "week") {
    from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
    to.setTime(from.getTime());
    to.setDate(from.getDate() + 6);
  } else {
    from.setDate(1);
    to.setMonth(to.getMonth() + 1, 0);
  }
  return { from: localDateKey(from), to: localDateKey(to), valid: true };
}

function memberFinanceCategory(record) {
  const knownCategories = {
    welfare_contribution: "Welfare contribution",
    membership_dues: "Membership dues",
    dues_payment: "Dues payment",
    other_income: "Other income",
    expense: "Other expense",
    welfare_support: "Welfare support paid",
  };
  return record.category || knownCategories[record.type] || "Other activity";
}

function isMemberFinanceExpense(record) {
  return ["expense", "welfare_support"].includes(record.type);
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
      if (mark === "present" || mark === "late" || mark === "excused") {
        consecutiveAbsences = 0;
        firstCurrentAbsenceDate = "";
        if (mark === "present" || mark === "late") lastAttendedDate = event.date;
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
  const today = new Date();
  const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const windowStart = new Date(today.getFullYear(), today.getMonth() - 6, 1);
  windowStart.setDate(Math.min(
    today.getDate(),
    new Date(windowStart.getFullYear(), windowStart.getMonth() + 1, 0).getDate(),
  ));
  const markedEvents = attendanceEvents.filter((event) => {
    const serviceDate = parseLocalDate(event.date);
    return serviceDate &&
      serviceDate >= windowStart &&
      serviceDate <= todayDate &&
      ["present", "late", "absent", "excused"].includes(event.memberMarks?.[memberId]);
  });
  const attendedEvents = markedEvents.filter((event) =>
    ["present", "late"].includes(event.memberMarks[memberId]),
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

function combineParentLivingStatuses(fatherLiving, motherLiving, legacyStatus = "") {
  if (fatherLiving === "Yes" && motherLiving === "Yes") return "Yes";
  if (fatherLiving === "No" || motherLiving === "No") return "No";
  return legacyStatus === "No" ? "No" : "";
}

function getParentLivingStatus(contacts, parent) {
  const field = `${parent}Living`;
  if (contacts && Object.prototype.hasOwnProperty.call(contacts, field)) {
    return contacts[field] || "";
  }
  return contacts?.parentsLiving === "Yes" ? "Yes" : "";
}

function parentLivingLabel(status, legacyStatus) {
  if (status === "Yes") return "Living";
  if (status === "No") return "Not living";
  if (legacyStatus === "Yes") return "Living";
  return "Not recorded";
}

function ChildRecordsEditor({ children, onChange }) {
  function updateChild(index, field, value) {
    onChange(children.map((child, childIndex) =>
      childIndex === index ? { ...child, [field]: value } : child,
    ));
  }

  return (
    <div className="child-records-editor">
      {children.map((child, index) => (
        <div className="child-record-row" key={index}>
          <label className="field">
            <span>Child name <b>*</b></span>
            <input
              value={child.name}
              maxLength={120}
              required
              onChange={(event) => updateChild(index, "name", event.target.value)}
            />
          </label>
          <label className="field">
            <span>Date of birth <b>*</b></span>
            <input
              type="date"
              value={child.dateOfBirth}
              required
              onChange={(event) => updateChild(index, "dateOfBirth", event.target.value)}
            />
          </label>
          <label className="field">
            <span>Gender <b>*</b></span>
            <select
              value={child.gender}
              required
              onChange={(event) => updateChild(index, "gender", event.target.value)}
            >
              <option value="">Select</option>
              <option>Female</option>
              <option>Male</option>
              <option>Prefer not to say</option>
            </select>
          </label>
          <label className="field">
            <span>Contact number</span>
            <input
              type="tel"
              value={child.phone}
              maxLength={30}
              onChange={(event) => updateChild(index, "phone", event.target.value)}
            />
          </label>
          <button
            type="button"
            className="button button-quiet child-remove-button"
            onClick={() => onChange(children.filter((_, childIndex) => childIndex !== index))}
            aria-label={`Remove child ${index + 1}`}
          >
            <X size={15} /> Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button button-quiet child-add-button"
        disabled={children.length >= 10}
        onClick={() => onChange([...children, { name: "", dateOfBirth: "", gender: "", phone: "" }])}
      >
        <Plus size={15} /> Add child
      </button>
    </div>
  );
}

function exportMembersCsv(members, duesGroups) {
  const columns = [
    ["Member ID", (member) => member.memberId],
    ["Name", memberName],
    ["Gender", (member) => member.gender],
    ["Date of birth", (member) => member.dateOfBirth],
    ["Age", (member) => getAge(member.dateOfBirth) ?? ""],
    ["Phone", (member) => member.phone],
    ["Email", (member) => member.email],
    ["Age group", getMemberGroup],
    ["Church affiliation", getMemberAffiliation],
    ["Sabbath school class", getMemberSabbathClass],
    ["Dues group", (member) => getMemberDuesGroup(member, duesGroups)?.name || ""],
    ["Group leader", (member) => getMemberDuesGroup(member, duesGroups)?.leader || ""],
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
  link.download = `kamog-members-${new Date().toISOString().slice(0, 10)}.csv`;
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
    "YoKA": "category-rhoda",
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

function formatGhsAmount(pesewas) {
  return new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency: "GHS",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format((pesewas || 0) / 100);
}

function printMemberIdCard() {
  const clearPrintMode = () => document.body.classList.remove("print-id-card-only");
  document.body.classList.add("print-id-card-only");
  window.addEventListener("afterprint", clearPrintMode, { once: true });
  window.print();
}

function LoginScreen({ onLogin, onSignup, onResetPassword, onClearError, error, notice, busy }) {
  const [mode, setMode] = useState("login");
  const [showPassword, setShowPassword] = useState(false);
  const [showcaseRegionIndex, setShowcaseRegionIndex] = useState(0);
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [signupForm, setSignupForm] = useState({
    displayName: "",
    accessLevel: "regional",
    region: "",
    branch: "",
    workspaceName: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [localError, setLocalError] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const isSignup = mode === "signup";
  const formError = localError || error;
  const isBranchSignup = signupForm.accessLevel === "branch";
  const signupAccessOptions = SIGNUP_ACCESS_LEVELS.map((level) => ({
    value: level.value,
    label: level.label,
    description: level.detail,
  }));
  const regionOptions = GHANA_REGIONS.map((region) => ({ value: region, label: region }));
  useEffect(() => {
    if (isSignup && signupForm.region) return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const timer = window.setInterval(() => {
      setShowcaseRegionIndex((current) => (current + 1) % GHANA_REGIONS.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [isSignup, signupForm.region]);
  const previewRegion = isSignup && signupForm.region
    ? signupForm.region
    : GHANA_REGIONS[showcaseRegionIndex];
  const previewRegionIndex = Math.max(0, GHANA_REGIONS.indexOf(previewRegion));
  const previewMembers = 184 + previewRegionIndex * 27;
  const previewAttendance = 78 + (previewRegionIndex * 7) % 17;
  const previewGrowth = 9 + previewRegionIndex * 2;
  const previewBars = Array.from(
    { length: 6 },
    (_, index) => 34 + ((previewRegionIndex * 19 + index * 13) % 55),
  );
  const previewRegionName = previewRegion === "Outside Ghana"
    ? "Outside Ghana"
    : `${previewRegion} Region`;

  function switchMode(nextMode) {
    setMode(nextMode);
    setLocalError("");
    setShowPassword(false);
    onClearError?.();
  }

  function updateSignup(field, value) {
    setSignupForm((current) => {
      const next = { ...current, [field]: value };
      if (field === "region") {
        const previousAutoName = current.region ? regionWorkspaceName(current.region) : "";
        if (!current.workspaceName || current.workspaceName === previousAutoName) {
          next.workspaceName = regionWorkspaceName(value);
        }
      }
      if (field === "accessLevel" && value === "branch" && current.region) {
        next.workspaceName = regionWorkspaceName(current.region);
      }
      return next;
    });
  }

  async function requestPasswordReset() {
    setResetBusy(true);
    try {
      await onResetPassword?.(loginForm.email);
    } finally {
      setResetBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    setLocalError("");
    if (!isSignup) {
      onLogin(loginForm.email.trim(), loginForm.password);
      return;
    }
    if (!signupForm.region) {
      setLocalError("Choose your region to create the workspace.");
      return;
    }
    if (!["regional", "branch"].includes(signupForm.accessLevel)) {
      setLocalError("Choose Regional or Branch access.");
      return;
    }
    if (signupForm.displayName.trim().length < 2) {
      setLocalError("Enter your full name.");
      return;
    }
    if (signupForm.accessLevel === "branch" && signupForm.branch.trim().length < 2) {
      setLocalError("Enter the branch you are managing.");
      return;
    }
    if (signupForm.accessLevel !== "branch" && signupForm.workspaceName.trim().length < 3) {
      setLocalError("Enter a workspace name with at least 3 characters.");
      return;
    }
    if (signupForm.password.length < 8) {
      setLocalError("Choose a password with at least 8 characters.");
      return;
    }
    if (signupForm.password !== signupForm.confirmPassword) {
      setLocalError("The passwords do not match.");
      return;
    }
    onSignup({
      accessLevel: signupForm.accessLevel,
      region: signupForm.region,
      branch: signupForm.accessLevel === "branch" ? signupForm.branch.trim() : "",
      workspaceName: signupForm.accessLevel === "branch"
        ? regionWorkspaceName(signupForm.region)
        : signupForm.workspaceName.trim(),
      displayName: signupForm.displayName.trim(),
      email: signupForm.email.trim(),
      password: signupForm.password,
    });
  }

  return (
    <main className="login-page">
      <div className="login-scenery" aria-hidden="true" />
      <div className="login-stage">
        <section className={`login-auth-card${isSignup ? " login-auth-card-signup" : ""}`}>
          <div className="login-form-pane">
            <div className="login-card">
              <div className="login-brand-row">
                <div className="login-brand-lockup">
                  <img className="login-logo" src="/Logo.png" alt="KAMOG church management emblem" />
                  <div>
                    <strong>KAMOG</strong>
                    <span>CHURCH MANAGEMENT</span>
                  </div>
                </div>
                <span className="login-secure-badge"><ShieldCheck size={13} aria-hidden="true" /> Secure workspace</span>
              </div>

              <div className="login-intro">
                <span className="login-kicker"><Sparkles size={12} aria-hidden="true" /> {isSignup ? "START A REGIONAL WORKSPACE" : "WELCOME BACK"}</span>
                <h1>{isSignup ? "Create your workspace" : "Log in"}</h1>
                <p>
                  {isSignup
                    ? "Choose your region and set up the administrator account for your workspace."
                    : "Sign in to continue managing your church community."}
                </p>
              </div>

              <div className="login-tabs" role="tablist" aria-label="Account access">
                <button
                  type="button"
                  role="tab"
                  aria-selected={!isSignup}
                  className={`login-tab${!isSignup ? " login-tab-active" : ""}`}
                  onClick={() => switchMode("login")}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isSignup}
                  className={`login-tab${isSignup ? " login-tab-active" : ""}`}
                  onClick={() => switchMode("signup")}
                >
                  Create workspace
                </button>
              </div>

            {formError && (
              <div className="login-error" role="alert">
                <AlertCircle size={16} />
                <span>{formError}</span>
              </div>
            )}
            {notice && (
              <div className="login-notice" role="status">
                <ShieldCheck size={15} />
                <span>{notice}</span>
              </div>
            )}

            <form className="login-form" onSubmit={submit}>
              {isSignup ? (
                <>
                  <div className="login-field-grid">
                    <label className="login-field">
                      <span>Your full name</span>
                      <div className="login-input-wrap">
                        <UserRound size={16} aria-hidden="true" />
                        <input
                          autoComplete="name"
                          maxLength={100}
                          value={signupForm.displayName}
                          onChange={(event) => updateSignup("displayName", event.target.value)}
                          placeholder="e.g. Kwame Mensah"
                          required
                        />
                      </div>
                    </label>
                    <label className="login-field">
                      <span>Email address</span>
                      <div className="login-input-wrap">
                        <Mail size={16} aria-hidden="true" />
                        <input
                          autoComplete="email"
                          type="email"
                          maxLength={254}
                          value={signupForm.email}
                          onChange={(event) => updateSignup("email", event.target.value)}
                          placeholder="you@kamog.org"
                          required
                        />
                      </div>
                    </label>
                  </div>
                  <div className="login-field-grid">
                    <label className="login-field">
                      <span>Access level</span>
                      <div className="login-input-wrap login-select-wrap">
                        <ShieldCheck size={16} aria-hidden="true" />
                        <SelectMenu
                          bare
                          className="login-select-menu"
                          ariaLabel="Access level"
                          value={signupForm.accessLevel}
                          onChange={(value) => updateSignup("accessLevel", value)}
                          options={signupAccessOptions}
                          placeholder="Select access"
                        />
                      </div>
                    </label>
                    <label className="login-field">
                      <span>Region</span>
                      <div className="login-input-wrap login-select-wrap">
                        <MapPin size={16} aria-hidden="true" />
                        <SelectMenu
                          bare
                          searchable
                          className="login-select-menu"
                          ariaLabel="Region"
                          value={signupForm.region}
                          onChange={(value) => updateSignup("region", value)}
                          options={regionOptions}
                          placeholder="Select region"
                          searchPlaceholder="Search regions…"
                        />
                      </div>
                    </label>
                  </div>
                  {isBranchSignup ? (
                    <div className="login-field-grid">
                      <label className="login-field">
                        <span>Branch name</span>
                        <div className="login-input-wrap">
                          <Building2 size={16} aria-hidden="true" />
                          <input
                            maxLength={120}
                            value={signupForm.branch}
                            onChange={(event) => updateSignup("branch", event.target.value)}
                            placeholder="e.g. Kumasi Central"
                            required
                          />
                        </div>
                      </label>
                      <label className="login-field">
                        <span>Regional workspace</span>
                        <div className="login-input-wrap login-input-readonly">
                          <Building2 size={16} aria-hidden="true" />
                          <input
                            readOnly
                            tabIndex={-1}
                            value={signupForm.region ? regionWorkspaceName(signupForm.region) : "Choose a region first"}
                            aria-label="Regional workspace"
                          />
                        </div>
                      </label>
                    </div>
                  ) : (
                    <label className="login-field">
                      <span>Workspace name</span>
                      <div className="login-input-wrap">
                        <Building2 size={16} aria-hidden="true" />
                        <input
                          maxLength={100}
                          value={signupForm.workspaceName}
                          onChange={(event) => updateSignup("workspaceName", event.target.value)}
                          placeholder="e.g. Ashanti Region Workspace"
                          required
                        />
                      </div>
                    </label>
                  )}
                  <div className="login-field-grid">
                    <label className="login-field">
                      <span>Password</span>
                      <div className="login-input-wrap">
                        <Lock size={16} aria-hidden="true" />
                        <input
                          autoComplete="new-password"
                          type={showPassword ? "text" : "password"}
                          minLength={8}
                          value={signupForm.password}
                          onChange={(event) => updateSignup("password", event.target.value)}
                          placeholder="At least 8 characters"
                          required
                        />
                        <button
                          type="button"
                          className="login-eye"
                          onClick={() => setShowPassword((current) => !current)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </label>
                    <label className="login-field">
                      <span>Confirm password</span>
                      <div className="login-input-wrap">
                        <Lock size={16} aria-hidden="true" />
                        <input
                          autoComplete="new-password"
                          type={showPassword ? "text" : "password"}
                          minLength={8}
                          value={signupForm.confirmPassword}
                          onChange={(event) => updateSignup("confirmPassword", event.target.value)}
                          placeholder="Repeat password"
                          required
                        />
                      </div>
                    </label>
                  </div>
                  <p className="login-hint">
                    <ShieldCheck size={13} aria-hidden="true" />
                    {isBranchSignup
                      ? "Branch access is limited to this branch and requires approval from a Regional or National Super Administrator."
                      : "Regional workspace access is granted after approval from a National Super Administrator."}
                  </p>
                </>
              ) : (
                <>
                  <label className="login-field">
                    <span>Email address</span>
                    <div className="login-input-wrap">
                      <Mail size={16} aria-hidden="true" />
                      <input
                        id="login-email"
                        autoComplete="username"
                        type="email"
                        value={loginForm.email}
                        onChange={(event) => setLoginForm((current) => ({ ...current, email: event.target.value }))}
                        placeholder="you@kamog.org"
                        required
                      />
                    </div>
                  </label>
                  <label className="login-field">
                    <span>Password</span>
                    <div className="login-input-wrap">
                      <Lock size={16} aria-hidden="true" />
                      <input
                        id="login-password"
                        autoComplete="current-password"
                        type={showPassword ? "text" : "password"}
                        value={loginForm.password}
                        onChange={(event) => setLoginForm((current) => ({ ...current, password: event.target.value }))}
                        placeholder="Enter your password"
                        required
                      />
                      <button
                        type="button"
                        className="login-eye"
                        onClick={() => setShowPassword((current) => !current)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </label>
                  <p className="login-hint">
                    <ShieldCheck size={13} aria-hidden="true" />
                    Contact your workspace administrator if you need help signing in.
                  </p>
                </>
              )}

              <button className="button button-primary login-submit" type="submit" disabled={busy}>
                {busy ? (
                  <>
                    <Loader2 className="login-spin" size={16} aria-hidden="true" />
                    {isSignup ? "Creating workspace…" : "Signing in…"}
                  </>
                ) : (
                  <>
                    {isSignup ? "Create my workspace" : "Sign in"}
                    <ArrowRight size={16} aria-hidden="true" />
                  </>
                )}
              </button>
              {!isSignup && (
                <button
                  type="button"
                  className="login-forgot"
                  onClick={requestPasswordReset}
                  disabled={busy || resetBusy}
                >
                  {resetBusy ? "Sending reset link…" : "Forgot login or password?"}
                </button>
              )}
            </form>

            <p className="login-switch">
              {isSignup ? "Already have a workspace?" : "Leading a new region?"}{" "}
              <button
                type="button"
                className="login-link"
                onClick={() => switchMode(isSignup ? "login" : "signup")}
              >
                {isSignup ? "Sign in instead" : "Create a workspace"}
              </button>
            </p>

            <div className="login-footnote">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>Protected member information. Authorized workspace users only.</span>
            </div>
            </div>
          </div>

          <aside className="login-art-pane" aria-hidden="true">
            <svg className="login-art-wave" viewBox="0 0 140 720" preserveAspectRatio="none">
              <path d="M140 0 C 78 104 128 208 70 316 C 16 420 96 542 38 720 L 0 720 L 0 0 Z" fill="#ffffff" />
            </svg>
            <div className="login-art-copy">
              <span className="login-art-kicker">KAMOG · CHURCH MANAGEMENT</span>
              <h2>Every region, one secure home.</h2>
              <p>Members, attendance, finance and visitor follow-up in a workspace built for your team.</p>
              <div className="login-art-chips">
                {["Greater Accra", "Ashanti", "Central", "Volta"].map((region) => (
                  <span key={region}>{region}</span>
                ))}
                <span>+{GHANA_REGIONS.length - 4} more</span>
              </div>
            </div>
            <div className="login-art-feature">
              <span className="login-art-feature-icon"><ShieldCheck size={16} /></span>
              <div>
                <strong>Private by design</strong>
                <small>Each region workspace is isolated and role-protected.</small>
              </div>
            </div>
          </aside>
        </section>

        <aside className="login-preview" aria-hidden="true">
          <div className="login-preview-card" key={previewRegion}>
            <div className="login-preview-head">
              <img src="/Logo.png" alt="" />
              <div><strong>{previewRegionName}</strong><span>Workspace overview</span></div>
              <span className="login-preview-live"><i /> Live</span>
            </div>
            <div className="login-preview-stats">
              <div><span>Members</span><strong>{previewMembers}</strong><small>+{previewGrowth} this month</small></div>
              <div><span>Attendance</span><strong>{previewAttendance}%</strong><small>Last service</small></div>
            </div>
            <div className="login-preview-chart">
              {previewBars.map((height, index) => (
                <span key={index} style={{ height: `${height}%` }} />
              ))}
            </div>
            <div className="login-preview-list">
              <div><i className="login-preview-dot" /> Sunday service recorded</div>
              <div><i className="login-preview-dot login-preview-dot-amber" /> Welfare report ready</div>
            </div>
          </div>
          <div className="login-preview-note">
            <ShieldCheck size={14} />
            <span>Private regional workspaces</span>
          </div>
        </aside>
      </div>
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
  const totalIncome = data.reduce((sum, month) => sum + month.income, 0);
  const totalExpenses = data.reduce((sum, month) => sum + month.expenses, 0);
  const netBalance = totalIncome - totalExpenses;

  return (
    <article className="panel dashboard-chart-panel chart-panel-modern">
      <div className="panel-heading chart-panel-heading">
        <div className="chart-heading-copy">
          <span className="chart-heading-badge chart-heading-green"><CircleDollarSign size={18} /></span>
          <div><h2>Financial overview</h2><p>Monthly income and expenses · last 6 months</p></div>
        </div>
        <div className="chart-legend">
          <span><i className="legend-income" /> Income</span>
          <span><i className="legend-expenses" /> Expenses</span>
        </div>
      </div>
      {!canView ? (
        <div className="chart-empty">Financial details are restricted to church administrators.</div>
      ) : loading ? (
        <div className="chart-empty">Loading financial activity…</div>
      ) : (
        <>
          <div className="chart-summary-row">
            <div className="chart-summary-chip chart-summary-green">
              <span>Total income</span>
              <strong>{formatGhs(totalIncome)}</strong>
            </div>
            <div className="chart-summary-chip chart-summary-amber">
              <span>Total expenses</span>
              <strong>{formatGhs(totalExpenses)}</strong>
            </div>
            <div className={`chart-summary-chip ${netBalance >= 0 ? "chart-summary-blue" : "chart-summary-red"}`}>
              <span>Net balance</span>
              <strong>{formatGhs(netBalance)}</strong>
            </div>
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
  const recordedMonths = data.filter((month) => month.marked > 0);
  const averageRate = recordedMonths.length
    ? Math.round(recordedMonths.reduce((sum, month) => sum + month.percentage, 0) / recordedMonths.length)
    : 0;
  return (
    <article className="panel dashboard-chart-panel chart-panel-modern">
      <div className="panel-heading chart-panel-heading">
        <div className="chart-heading-copy">
          <span className="chart-heading-badge chart-heading-blue"><TrendingUp size={18} /></span>
          <div><h2>Member attendance trends</h2><p>Present marks as a share of recorded attendance · last 6 months</p></div>
        </div>
        <span className="chart-rate-pill">{hasAttendance ? `${averageRate}% average` : "No data yet"}</span>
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
                  <span style={{ height: `${month.marked ? Math.max(4, month.percentage) : 0}%` }} />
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
            <thead><tr><th>MEMBER</th><th>AGE GROUP</th><th>CONTACT</th><th>LAST ATTENDED</th><th>DAYS ABSENT</th><th>MISSED SERVICES</th><th>RISK</th><th>ACTION</th></tr></thead>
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

function MemberForm({
  onClose,
  onSave,
  saving,
  error,
  departments = [],
  duesGroups = [],
  member = null,
  privateContacts = null,
  profile = null,
  branches = [],
}) {
  const isBranchMember = profile ? normalizeAccessLevel(profile) === "branch" : false;
  const [form, setForm] = useState(() => {
    const initialForm = {
      firstName: "",
      middleName: "",
      surname: "",
      gender: "",
      dateOfBirth: "",
      sabbathClass: "",
      churchAffiliation: "",
      duesGroupId: "",
      isStudent: false,
      isWorker: false,
      isApprentice: false,
      phone: "",
      email: "",
      community: "",
      placeOfBirth: "",
      homeTown: "",
      region: "",
      residentialAddress: "",
      branch: isBranchMember ? profile?.branch || "" : "",
      department: "",
      specialGroup: "",
      category: "",
      position: "",
      otherPosition: "",
      program: "",
      educationLevel: "",
      maritalStatus: "",
      employmentStatus: "",
      occupation: "",
      baptismDate: "",
      baptismPlace: "",
      baptizedBy: "",
      isTransferring: false,
      previousChurchName: "",
      previousChurchLocation: "",
      churchStatus: "",
      membershipDate: "",
      membershipStatus: member?.membershipStatus || "Inactive",
      baptismStatus: "",
      fatherName: "",
      fatherPhone: "",
      fatherReligion: "",
      fatherOccupation: "",
      fatherLiving: "",
      motherName: "",
      motherPhone: "",
      motherReligion: "",
      motherOccupation: "",
      motherLiving: "",
      parentsLiving: "",
      nextOfKinName: "",
      nextOfKinRelationship: "",
      nextOfKinPhone: "",
      emergencyContactName: "",
      emergencyContactPhone: "",
      hasChildren: false,
      children: [],
    };
    if (member) {
      const memberFields = [
        "firstName", "middleName", "surname", "gender", "dateOfBirth", "sabbathClass",
        "churchAffiliation",
        "duesGroupId",
        "isStudent", "isWorker", "isApprentice", "phone", "email", "community",
        "placeOfBirth", "homeTown", "region", "residentialAddress", "branch",
        "department", "specialGroup", "category", "position", "program",
        "educationLevel", "maritalStatus", "employmentStatus", "occupation",
        "baptismDate", "baptismPlace", "baptizedBy", "isTransferring",
        "previousChurchName", "previousChurchLocation", "churchStatus",
        "membershipDate", "membershipStatus", "baptismStatus",
      ];
      for (const field of memberFields) {
        if (member[field] !== undefined && member[field] !== null) {
          initialForm[field] = member[field];
        }
      }
      const age = getAge(member.dateOfBirth);
      if (!initialForm.churchAffiliation && age >= 15 && age <= 35) {
        if (getMemberSabbathClass(member)) initialForm.churchAffiliation = "Sabbath school";
        else if (member.category === "Mainstream church" || member.category === "Main Stream") {
          initialForm.churchAffiliation = "Main Stream";
        }
      }
      if (isBranchMember) initialForm.branch = profile?.branch || initialForm.branch;
      initialForm.membershipDate = member.membershipDate || "";
      initialForm.fatherName = privateContacts?.fatherName || "";
      initialForm.fatherPhone = privateContacts?.fatherPhone || "";
      initialForm.fatherReligion = privateContacts?.fatherReligion || "";
      initialForm.fatherOccupation = privateContacts?.fatherOccupation || "";
      initialForm.fatherLiving = getParentLivingStatus(privateContacts, "father");
      initialForm.motherName = privateContacts?.motherName || "";
      initialForm.motherPhone = privateContacts?.motherPhone || "";
      initialForm.motherReligion = privateContacts?.motherReligion || "";
      initialForm.motherOccupation = privateContacts?.motherOccupation || "";
      initialForm.motherLiving = getParentLivingStatus(privateContacts, "mother");
      initialForm.parentsLiving = privateContacts?.parentsLiving || "";
      initialForm.nextOfKinName = privateContacts?.nextOfKinName || "";
      initialForm.nextOfKinRelationship = privateContacts?.nextOfKinRelationship || "";
      initialForm.nextOfKinPhone = privateContacts?.nextOfKinPhone || "";
      initialForm.emergencyContactName = privateContacts?.emergencyContactName || "";
      initialForm.emergencyContactPhone = privateContacts?.emergencyContactPhone || "";
      initialForm.hasChildren = privateContacts?.hasChildren === true;
      initialForm.children = Array.isArray(privateContacts?.children)
        ? privateContacts.children.map((child) => ({
          name: child.name || "",
          dateOfBirth: child.dateOfBirth || "",
          gender: child.gender || "",
          phone: child.phone || "",
        }))
        : [];
    }
    return initialForm;
  });
  const age = getAge(form.dateOfBirth);
  const automaticGroup = getAgeGroup(age);
  const selectedGroup = automaticGroup || (age !== null && age < 4 ? form.category : "");
  const yokaAffiliation = form.churchAffiliation ||
    (SABBATH_SCHOOL_CLASSES.includes(form.sabbathClass) ? "Sabbath school" : "");
  const selectedDuesGroup = getMemberDuesGroup(form, duesGroups);
  const branchOptions = useMemo(() => {
    const regionsByName = new Map();
    for (const branch of branches) {
      if (!branch?.name) continue;
      if (!regionsByName.has(branch.name)) regionsByName.set(branch.name, branch.region || "");
    }
    if (form.branch && !regionsByName.has(form.branch)) regionsByName.set(form.branch, "Current branch");
    return [...regionsByName.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([name, region]) => ({ value: name, label: name, description: region }));
  }, [branches, form.branch]);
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
            <h2 id="member-form-title">{member ? "Edit church member" : "Add a church member"}</h2>
            <p>{member ? "Update this member’s contact and church membership details." : "Record contact and church membership details."}</p>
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
              <output className="member-age-preview" aria-live="polite">
                {age === null ? "Age will appear after you enter a valid date." : `${age} ${age === 1 ? "year" : "years"} old`}
              </output>
            </Field>
            <Field label="Age group">
              {automaticGroup ? (
                <input value={automaticGroup} readOnly aria-label="Automatically assigned age group" />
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
          {automaticGroup === "YoKA" && (
            <div className="form-grid two">
              <Field label="Church affiliation (optional)">
                <select
                  value={yokaAffiliation}
                  onChange={(event) => setForm((current) => ({
                    ...current,
                    churchAffiliation: event.target.value,
                    sabbathClass: event.target.value === "Sabbath school" ? current.sabbathClass : "",
                  }))}
                >
                  <option value="">No additional affiliation</option>
                  <option value="Sabbath school">Sabbath school class</option>
                  <option value="Main Stream">Main Stream</option>
                </select>
              </Field>
              {yokaAffiliation === "Sabbath school" && (
                <Field label="Sabbath school class" required>
                  <select value={form.sabbathClass} onChange={(event) => update("sabbathClass", event.target.value)} required>
                    <option value="">Select a class</option>
                    {SABBATH_SCHOOL_CLASSES.map((className) => <option key={className}>{className}</option>)}
                  </select>
                </Field>
              )}
            </div>
          )}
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
          <div className="form-grid three">
            <Field label="Place of birth">
              <input value={form.placeOfBirth} maxLength={120} onChange={(e) => update("placeOfBirth", e.target.value)} />
            </Field>
            <Field label="Home town">
              <input value={form.homeTown} maxLength={120} onChange={(e) => update("homeTown", e.target.value)} />
            </Field>
            <Field label="Region">
              <input value={form.region} maxLength={120} onChange={(e) => update("region", e.target.value)} />
            </Field>
          </div>
          <div className="form-grid two">
            <Field label="Residential address">
              <input value={form.residentialAddress} maxLength={250} onChange={(e) => update("residentialAddress", e.target.value)} />
            </Field>
          </div>

          <div className="form-section-title"><span>02</span> Church membership</div>
          <div className="form-grid two">
            <Field label="Church branch / congregation">
              {isBranchMember ? (
                <input value={profile?.branch || ""} readOnly aria-label="Assigned branch" />
              ) : branchOptions.length ? (
                <SelectMenu
                  value={form.branch}
                  onChange={(value) => update("branch", value)}
                  options={branchOptions}
                  ariaLabel="Church branch or congregation"
                  placeholder="Select branch"
                  searchable
                  searchPlaceholder="Search branches…"
                />
              ) : (
                <input
                  value={form.branch}
                  maxLength={120}
                  onChange={(e) => update("branch", e.target.value)}
                  placeholder="Enter branch name"
                />
              )}
            </Field>
            <Field label="Department or fellowship">
              <input list="church-department-options" value={form.department} onChange={(e) => update("department", e.target.value)} />
              <datalist id="church-department-options">{departments.map((department) => <option key={department} value={department} />)}</datalist>
            </Field>
          </div>
          <div className="form-grid two">
            <Field label="Dues group">
              <select value={form.duesGroupId} onChange={(event) => update("duesGroupId", event.target.value)}>
                <option value="">No dues group</option>
                {form.duesGroupId && !duesGroups.some((group) => group.id === form.duesGroupId) && (
                  <option value={form.duesGroupId}>Previously assigned group</option>
                )}
                {duesGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              </select>
            </Field>
            <Field label="Group leader">
              <input
                readOnly
                value={selectedDuesGroup?.leader || (form.duesGroupId ? "Leader not configured" : "Select a dues group")}
                aria-label="Dues group leader"
              />
            </Field>
          </div>
          <div className="form-grid two">
            <Field label="Membership date">
              <input type="date" value={form.membershipDate} onChange={(e) => update("membershipDate", e.target.value)} />
            </Field>
            <Field label="Membership status" required>
              <select value={form.membershipStatus} onChange={(e) => update("membershipStatus", e.target.value)} required>
                {form.membershipStatus !== "Left" ? (
                  <option value={form.membershipStatus}>
                    {form.membershipStatus} (activity-based)
                  </option>
                ) : (
                  <>
                    <option value="Left">Left (manual)</option>
                    {member?.activityBasedStatus && (
                      <option value={member.activityBasedStatus}>
                        Restore {member.activityBasedStatus} (activity-based)
                      </option>
                    )}
                  </>
                )}
                {form.membershipStatus !== "Left" && <option value="Left">Left (manual)</option>}
              </select>
              <small>Active or Inactive is calculated from attendance and contributions over the last 3 months.</small>
            </Field>
            <Field label="Baptism status">
              <select value={form.baptismStatus} onChange={(e) => update("baptismStatus", e.target.value)}>
                <option value="">Not recorded</option>
                <option>Baptized</option>
                <option>Not baptized</option>
              </select>
            </Field>
            <Field label="Special group">
              <select value={form.specialGroup} onChange={(e) => update("specialGroup", e.target.value)}>
                <option value="">None</option>
                {form.specialGroup && !departments.includes(form.specialGroup) && <option>{form.specialGroup}</option>}
                {departments.map((department) => <option key={department}>{department}</option>)}
              </select>
            </Field>
          </div>
          {form.baptismStatus === "Baptized" && (
            <div className="form-grid three">
              <Field label="Date of baptism">
                <input type="date" value={form.baptismDate} onChange={(e) => update("baptismDate", e.target.value)} />
              </Field>
              <Field label="Place of baptism">
                <input value={form.baptismPlace} maxLength={120} onChange={(e) => update("baptismPlace", e.target.value)} />
              </Field>
              <Field label="Baptized by">
                <input value={form.baptizedBy} maxLength={120} onChange={(e) => update("baptizedBy", e.target.value)} />
              </Field>
            </div>
          )}
          <div className="form-grid two">
            <label className="member-status-option transfer-toggle">
              <input
                type="checkbox"
                checked={form.isTransferring}
                onChange={(event) => update("isTransferring", event.target.checked)}
              />
              <span>Transferring from another church</span>
            </label>
            {form.isTransferring && (
              <>
                <Field label="Previous church">
                  <input value={form.previousChurchName} maxLength={160} onChange={(e) => update("previousChurchName", e.target.value)} />
                </Field>
                <Field label="Previous church location">
                  <input value={form.previousChurchLocation} maxLength={160} onChange={(e) => update("previousChurchLocation", e.target.value)} />
                </Field>
              </>
            )}
          </div>
          <div className="form-section-title"><span>03</span> Family and relationships</div>
          <p className="form-hint">These details are stored separately and are limited to authorized membership officers.</p>
          <fieldset className="member-status-fieldset parent-living-fieldset">
            <legend>Are the parents living?</legend>
            <div className="parent-living-grid">
              <ParentLivingCheckbox
                parent="Father"
                value={form.fatherLiving}
                onChange={(value) => update("fatherLiving", value)}
              />
              <ParentLivingCheckbox
                parent="Mother"
                value={form.motherLiving}
                onChange={(value) => update("motherLiving", value)}
              />
            </div>
            <p className="form-hint">Mark each parent separately, or leave the status unrecorded.</p>
          </fieldset>
          <div className="profile-parent-grid registration-parent-grid">
            <section className="profile-parent-card profile-parent-card--father">
              <h4>Father’s details</h4>
              <div className="form-grid two">
                <Field label="Father’s name">
                  <input value={form.fatherName} maxLength={120} onChange={(e) => update("fatherName", e.target.value)} />
                </Field>
                <Field label="Religion">
                  <input value={form.fatherReligion} maxLength={80} onChange={(e) => update("fatherReligion", e.target.value)} />
                </Field>
                <Field label="Occupation">
                  <input value={form.fatherOccupation} maxLength={120} onChange={(e) => update("fatherOccupation", e.target.value)} />
                </Field>
                <Field label="Contact number">
                  <input type="tel" value={form.fatherPhone} maxLength={30} onChange={(e) => update("fatherPhone", e.target.value)} />
                </Field>
              </div>
            </section>
            <section className="profile-parent-card profile-parent-card--mother">
              <h4>Mother’s details</h4>
              <div className="form-grid two">
                <Field label="Mother’s name">
                  <input value={form.motherName} maxLength={120} onChange={(e) => update("motherName", e.target.value)} />
                </Field>
                <Field label="Religion">
                  <input value={form.motherReligion} maxLength={80} onChange={(e) => update("motherReligion", e.target.value)} />
                </Field>
                <Field label="Occupation">
                  <input value={form.motherOccupation} maxLength={120} onChange={(e) => update("motherOccupation", e.target.value)} />
                </Field>
                <Field label="Contact number">
                  <input type="tel" value={form.motherPhone} maxLength={30} onChange={(e) => update("motherPhone", e.target.value)} />
                </Field>
              </div>
            </section>
          </div>
          <div className="form-grid two">
            <Field label="Next of kin">
              <input value={form.nextOfKinName} maxLength={120} onChange={(e) => update("nextOfKinName", e.target.value)} />
            </Field>
            <Field label="Relationship">
              <input value={form.nextOfKinRelationship} maxLength={80} onChange={(e) => update("nextOfKinRelationship", e.target.value)} />
            </Field>
            <Field label="Next of kin phone">
              <input type="tel" value={form.nextOfKinPhone} maxLength={30} onChange={(e) => update("nextOfKinPhone", e.target.value)} />
            </Field>
          </div>
          <div className="form-section-title"><span>04</span> Children information</div>
          <fieldset className="member-status-fieldset">
            <legend>Does this member have children?</legend>
            <label className="member-status-option">
              <input
                type="checkbox"
                checked={form.hasChildren}
                onChange={(event) => update("hasChildren", event.target.checked)}
              />
              <span>Yes, add child records</span>
            </label>
          </fieldset>
          {form.hasChildren && (
            <ChildRecordsEditor
              children={form.children}
              onChange={(children) => update("children", children)}
            />
          )}
          <div className="form-section-title"><span>05</span> Emergency contact</div>
          <div className="form-grid two">
            <Field label="Contact name">
              <input value={form.emergencyContactName} maxLength={120} onChange={(e) => update("emergencyContactName", e.target.value)} />
            </Field>
            <Field label="Contact phone">
              <input type="tel" value={form.emergencyContactPhone} maxLength={30} onChange={(e) => update("emergencyContactPhone", e.target.value)} />
            </Field>
          </div>
          <div className="form-section-title"><span>06</span> Additional information</div>
          <div className="form-grid two">
            <Field label="Position">
              <select value={form.position} onChange={(e) => update("position", e.target.value)}>
                <option value="">Select a position</option>
                {form.position && !POSITION_OPTIONS.includes(form.position) && form.position !== "Other" && <option>{form.position}</option>}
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
          <div className="form-section-title"><span>07</span> Member tags</div>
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
              {saving ? (member ? "Updating member…" : "Saving member…") : (member ? "Update member" : "Save member")}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

function MemberBreakdownPanel({ title, description, items, total, variant = "bars" }) {
  const maxValue = Math.max(1, ...items.map((item) => item.value));
  return (
    <article className={`panel member-breakdown-panel${variant === "tiles" ? " member-breakdown-panel--tiles" : ""}`}>
      <div className="panel-heading">
        <div><h2>{title}</h2><p>{description}</p></div>
      </div>
      {variant === "tiles" && items.length ? (
        <div className="member-breakdown-tiles">
          {items.map((item) => (
            <div className="member-breakdown-tile" key={item.label}>
              <strong>{item.value}</strong>
              <span>{item.label}</span>
              <small>{total ? `${Math.round((item.value / total) * 100)}%` : "0%"}</small>
            </div>
          ))}
        </div>
      ) : items.length ? (
        <div className="member-breakdown-list">
          {items.map((item) => (
            <div className="member-breakdown-item" key={item.label}>
              <div className="member-breakdown-label"><span>{item.label}</span><strong>{item.value}</strong></div>
              <div className="member-breakdown-track">
                <span style={{ width: `${item.value ? Math.max(3, (item.value / maxValue) * 100) : 0}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : <div className="member-breakdown-empty">No records yet.</div>}
      <div className="member-breakdown-footer">{total} {total === 1 ? "member" : "members"} in register</div>
    </article>
  );
}

function DepartmentBreakdownPanel({ items }) {
  return (
    <article className="panel member-department-panel">
      <div className="member-department-heading">
        <div>
          <span>CHURCH DEPARTMENTS</span>
          <h2>Department breakdown</h2>
          <p>Members across the largest departments and fellowships</p>
        </div>
        <span className="member-department-count">{items.length} {items.length === 1 ? "department" : "departments"}</span>
      </div>
      {items.length ? (
        <div className="member-department-tiles">
          {items.map((item, index) => (
            <div className={`member-department-tile member-department-tile-${index % 4}`} key={item.label}>
              <strong>{item.value}</strong>
              <span>{item.label}</span>
              <small>{item.value === 1 ? "member" : "members"}</small>
            </div>
          ))}
        </div>
      ) : (
        <div className="member-breakdown-empty">Department totals appear after members are assigned to a department.</div>
      )}
    </article>
  );
}

function BaptismStatusPanel({ analytics, loading }) {
  const baptism = analytics.mainStreamBaptism;
  const percentage = baptism.total
    ? Math.round((baptism.baptized / baptism.total) * 100)
    : 0;
  return (
    <article className="panel member-breakdown-panel member-baptism-panel">
      <div className="panel-heading">
        <div><h2>Baptism status</h2><p>Main Stream members only</p></div>
      </div>
      {loading ? (
        <div className="member-breakdown-empty">Loading baptism register…</div>
      ) : baptism.total ? (
        <>
          <div className="member-baptism-counts">
            <div><strong>{baptism.baptized}</strong><span>Baptized</span></div>
            <div><strong>{baptism.notBaptized}</strong><span>Not baptized</span></div>
          </div>
          <div className="member-baptism-progress" role="progressbar" aria-label="Main Stream members baptized" aria-valuemin="0" aria-valuemax="100" aria-valuenow={percentage}>
            <span style={{ width: `${percentage}%` }} />
          </div>
          <p className="member-baptism-summary">{percentage}% of {baptism.total} Main Stream members are baptized</p>
          {baptism.notRecorded > 0 && (
            <p className="member-baptism-unrecorded">{baptism.notRecorded} baptism {baptism.notRecorded === 1 ? "status" : "statuses"} not recorded</p>
          )}
        </>
      ) : (
        <div className="member-breakdown-empty">No Main Stream members to include in the baptism register.</div>
      )}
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
        <div className="membership-overview-title">
          <span className="membership-overview-icon"><Users size={18} /></span>
          <div><h2>Membership dashboard</h2><p>Overview of church growth and demographics</p></div>
        </div>
        <span className="live-tag"><span /> LIVE</span>
      </div>
      <div className="membership-stat-grid membership-overview-stats">
        <StatCard label="Total members" value={statsLoading || analytics.total} note="Registered in your church" icon={Users} tone="blue" />
        <StatCard label="Active members" value={statsLoading || analytics.active} note="40% attendance and a linked contribution in 3 months" icon={Activity} tone="green" />
        <StatCard label="Inactive / left" value={statsLoading || analytics.inactiveOrLeft} note="Below the activity rule or manually marked Left" icon={UserRoundX} tone="red" />
      </div>
      <div className="membership-insights-grid">
        <MemberBreakdownPanel title="Age groups" description="Members by age bracket" items={analytics.groups} total={analytics.total} />
        <MemberBreakdownPanel title="Marital status" description="Main Stream members only" items={analytics.maritalStatus} total={analytics.mainStreamTotal} variant="tiles" />
        <MemberBreakdownPanel title="Employment" description="Distribution of recorded statuses" items={analytics.employment} total={analytics.total} />
        <BaptismStatusPanel analytics={analytics} loading={loading} />
        <DepartmentBreakdownPanel items={analytics.departments} />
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
  duesGroups = [],
  privateContacts,
  privateContactsLoading,
  privateContactsError,
  attendanceEvents,
  financialRecords = [],
  financialLoading,
  financeCategories = [],
  financialTarget,
  financialTargetLoading,
  savingFinancialTargets,
  canManageFinances,
  canViewFinancialHistory,
  canEdit,
  updating,
  error,
  notice,
  savingContacts,
  onClose,
  onUpdateMemberStatus,
  onSavePrivateContacts,
  onSaveFinancialTargets,
}) {
  const age = getAge(member.dateOfBirth);
  const duesGroup = getMemberDuesGroup(member, duesGroups);
  const attendance = getMemberAttendance(member.id, attendanceEvents);
  const joinedDate = getMemberJoinDate(member);
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const [financePeriod, setFinancePeriod] = useState("all");
  const [financeDay, setFinanceDay] = useState(() => localDateKey(new Date()));
  const [financeFrom, setFinanceFrom] = useState(() => `${localDateKey(new Date()).slice(0, 7)}-01`);
  const [financeTo, setFinanceTo] = useState(() => localDateKey(new Date()));
  const [financeCategory, setFinanceCategory] = useState("All categories");
  const [targetMonth, setTargetMonth] = useState(() => localDateKey(new Date()).slice(0, 7));
  const [financialTargetDraft, setFinancialTargetDraft] = useState({});
  const [financialTargetError, setFinancialTargetError] = useState("");
  const [editingContacts, setEditingContacts] = useState(false);
  const [contactsDraft, setContactsDraft] = useState({});
  const [contactValidationError, setContactValidationError] = useState("");
  useEffect(() => {
    const currentDate = localDateKey(new Date());
    setFinancePeriod("all");
    setFinanceDay(currentDate);
    setFinanceFrom(`${currentDate.slice(0, 7)}-01`);
    setFinanceTo(currentDate);
    setFinanceCategory("All categories");
    setTargetMonth(currentDate.slice(0, 7));
  }, [member.id]);
  useEffect(() => {
    const savedTargets = financialTarget?.categoryTargets || {};
    setFinancialTargetDraft(Object.fromEntries(
      Object.entries(savedTargets)
        .filter(([, amount]) => Number.isSafeInteger(amount) && amount > 0)
        .map(([categoryId, amount]) => [categoryId, (amount / 100).toFixed(2)]),
    ));
    setFinancialTargetError("");
  }, [member.id, financialTarget]);
  useEffect(() => {
    setContactsDraft({
      fatherName: privateContacts?.fatherName || "",
      fatherPhone: privateContacts?.fatherPhone || "",
      fatherReligion: privateContacts?.fatherReligion || "",
      fatherOccupation: privateContacts?.fatherOccupation || "",
      motherName: privateContacts?.motherName || "",
      motherPhone: privateContacts?.motherPhone || "",
      motherReligion: privateContacts?.motherReligion || "",
      motherOccupation: privateContacts?.motherOccupation || "",
      fatherLiving: getParentLivingStatus(privateContacts, "father"),
      motherLiving: getParentLivingStatus(privateContacts, "mother"),
      parentsLiving: privateContacts?.parentsLiving || "",
      nextOfKinName: privateContacts?.nextOfKinName || "",
      nextOfKinRelationship: privateContacts?.nextOfKinRelationship || "",
      nextOfKinPhone: privateContacts?.nextOfKinPhone || "",
      emergencyContactName: privateContacts?.emergencyContactName || "",
      emergencyContactPhone: privateContacts?.emergencyContactPhone || "",
      hasChildren: privateContacts?.hasChildren === true,
      children: Array.isArray(privateContacts?.children)
        ? privateContacts.children.map((child) => ({
          name: child.name || "",
          dateOfBirth: child.dateOfBirth || "",
          gender: child.gender || "",
          phone: child.phone || "",
        }))
        : [],
    });
    setContactValidationError("");
  }, [member.id, privateContacts]);
  const joinedDateLabel = joinedDate
    ? new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", year: "numeric" }).format(joinedDate)
    : "";
  const linkedFinanceRecords = useMemo(
    () => financialRecords
      .filter((record) => record.memberId === member.id)
      .sort((left, right) => String(right.date || "").localeCompare(String(left.date || ""))),
    [financialRecords, member.id],
  );
  const memberFinanceCategories = useMemo(
    () => [...new Set(linkedFinanceRecords.map(memberFinanceCategory))].sort(),
    [linkedFinanceRecords],
  );
  const financeDateRange = useMemo(
    () => getMemberFinanceDateRange(financePeriod, financeDay, financeFrom, financeTo),
    [financePeriod, financeDay, financeFrom, financeTo],
  );
  const filteredMemberFinance = useMemo(
    () => linkedFinanceRecords.filter((record) =>
      financeDateRange.valid &&
      (!financeDateRange.from || record.date >= financeDateRange.from) &&
      (!financeDateRange.to || record.date <= financeDateRange.to) &&
      (financeCategory === "All categories" || memberFinanceCategory(record) === financeCategory),
    ),
    [linkedFinanceRecords, financeDateRange, financeCategory],
  );
  const memberFinanceTotals = useMemo(() => {
    const totals = { giving: 0, tithes: 0, byCategory: new Map() };
    for (const record of filteredMemberFinance) {
      if (isMemberFinanceExpense(record)) continue;
      const amount = Number.isFinite(record.amountPesewas) ? record.amountPesewas : 0;
      const category = memberFinanceCategory(record);
      totals.giving += amount;
      if (/tithe/i.test(category) || /tithe/i.test(record.type || "")) totals.tithes += amount;
      totals.byCategory.set(category, (totals.byCategory.get(category) || 0) + amount);
    }
    return {
      ...totals,
      categories: [...totals.byCategory]
        .map(([label, amount]) => ({ label, amount }))
        .sort((left, right) => right.amount - left.amount),
    };
  }, [filteredMemberFinance]);
  const monthlyTargetRows = useMemo(() => financeCategories.map((category) => {
    const targetAmountPesewas = financialTarget?.categoryTargets?.[category.id];
    const actualAmountPesewas = linkedFinanceRecords
      .filter((record) =>
        record.date?.startsWith(`${targetMonth}-`) &&
        (record.categoryId === category.id ||
          (!record.categoryId && record.category === category.label)),
      )
      .reduce((total, record) =>
        total + (Number.isFinite(record.amountPesewas) ? record.amountPesewas : 0), 0);
    return {
      ...category,
      targetAmountPesewas: Number.isSafeInteger(targetAmountPesewas) && targetAmountPesewas > 0
        ? targetAmountPesewas
        : 0,
      actualAmountPesewas,
    };
  }), [financeCategories, financialTarget, linkedFinanceRecords, targetMonth]);
  async function saveMonthlyTargets() {
    const categoryTargets = {};
    for (const category of financeCategories) {
      const value = financialTargetDraft[category.id]?.trim() || "";
      if (!value) {
        delete categoryTargets[category.id];
        continue;
      }
      const amountGhs = Number(value);
      if (!Number.isFinite(amountGhs) || amountGhs <= 0) {
        setFinancialTargetError("Enter a positive target amount or leave the field blank.");
        return;
      }
      const amountPesewas = Math.round(amountGhs * 100);
      if (!Number.isSafeInteger(amountPesewas) || amountPesewas <= 0) {
        setFinancialTargetError("Enter a valid target amount in GHS.");
        return;
      }
      categoryTargets[category.id] = amountPesewas;
    }
    setFinancialTargetError("");
    await onSaveFinancialTargets(categoryTargets);
  }
  const privateContactFields = [
    { field: "fatherName", label: "Father’s name", maxLength: 120 },
    { field: "fatherReligion", label: "Father’s religion", maxLength: 80 },
    { field: "fatherOccupation", label: "Father’s occupation", maxLength: 120 },
    { field: "fatherPhone", label: "Father’s phone", type: "tel", maxLength: 30 },
    { field: "motherName", label: "Mother’s name", maxLength: 120 },
    { field: "motherReligion", label: "Mother’s religion", maxLength: 80 },
    { field: "motherOccupation", label: "Mother’s occupation", maxLength: 120 },
    { field: "motherPhone", label: "Mother’s phone", type: "tel", maxLength: 30 },
    { field: "nextOfKinName", label: "Next of kin", maxLength: 120 },
    { field: "nextOfKinRelationship", label: "Relationship", maxLength: 80 },
    { field: "nextOfKinPhone", label: "Next of kin phone", type: "tel", maxLength: 30 },
    { field: "emergencyContactName", label: "Emergency contact name", maxLength: 120 },
    { field: "emergencyContactPhone", label: "Emergency contact phone", type: "tel", maxLength: 30 },
  ];

  async function savePrivateContacts(event) {
    event.preventDefault();
    if (
      contactsDraft.hasChildren &&
      (!contactsDraft.children.length ||
        contactsDraft.children.some((child) =>
          !child.name.trim() ||
          getAge(child.dateOfBirth) === null ||
          !["Female", "Male", "Prefer not to say"].includes(child.gender),
        ))
    ) {
      setContactValidationError("Complete the name, valid date of birth, and gender for each child.");
      return;
    }
    setContactValidationError("");
    if (await onSavePrivateContacts(member.id, contactsDraft)) setEditingContacts(false);
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="member-profile-dialog" role="dialog" aria-modal="true" aria-labelledby="member-profile-title">
        <header className="member-profile-hero">
          <div className={`member-profile-avatar ${member.gender === "Female" ? "avatar-rose" : "avatar-green"}`}>
            {initials(member) || "?"}
          </div>
          <div className="member-profile-identity">
            <span className="eyebrow">MEMBERS OVERVIEW</span>
            <h2 id="member-profile-title">{memberName(member) || "Church member"}</h2>
            <div className="member-profile-meta">
              <span>{member.memberId || "Member ID not recorded"}</span>
              {age !== null && <span>{age} years</span>}
              <span className="member-profile-status-pill">{member.membershipStatus || "Status not recorded"}</span>
            </div>
          </div>
          <div className="member-profile-actions">
            {member.phone && <a className="button button-quiet" href={`tel:${member.phone}`}><Phone size={15} /> Call</a>}
            {member.email && <a className="button button-quiet" href={`mailto:${member.email}`}><Mail size={15} /> Email</a>}
            {canEdit && <button className="button button-quiet" onClick={printMemberIdCard}><Printer size={15} /> Print ID card</button>}
            <button className="icon-button" onClick={onClose} aria-label="Close member profile"><X size={20} /></button>
          </div>
        </header>
        {error && <div className="notice-error" role="alert">{error}</div>}
        {notice && <div className="team-success" role="status">{notice}</div>}
        <article className="member-id-card" aria-label={`ID card preview for ${memberName(member)}`}>
          <div className="member-id-card-brand"><strong>KAMOG</strong><span>CHURCH MEMBER</span></div>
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
              <ProfileField label="Gender" value={member.gender} />
              <ProfileField label="Date of birth" value={member.dateOfBirth ? formatServiceDate(member.dateOfBirth) : ""} />
              <ProfileField label="Occupation" value={member.occupation} />
              <ProfileField label="Job status" value={member.employmentStatus} />
              <ProfileField label="Place of birth" value={member.placeOfBirth} />
              <ProfileField label="Home town" value={member.homeTown} />
              <ProfileField label="Region" value={member.region} />
              <ProfileField label="Community / town" value={member.community} />
              <ProfileField label="Residential address" value={member.residentialAddress} />
              <ProfileField label="Education" value={[member.educationLevel, member.program].filter(Boolean).join(" · ")} />
            </div>
          </section>
          <section className="member-profile-section member-profile-section--engagement">
            <h3>Engagement</h3>
            <div className="member-engagement-visual">
              <div
                className="member-attendance-ring"
                style={{ "--attendance-percent": `${attendance.percentage ?? 0}%` }}
                aria-label={`Attendance: ${attendance.percentage === null ? "not recorded" : `${attendance.percentage}%`}`}
              >
                <strong>{attendance.percentage === null ? "—" : `${attendance.percentage}%`}</strong>
                <span>ATTENDANCE</span>
              </div>
              <span className="member-engagement-period">Based on last 6 months</span>
            </div>
            <div className="member-engagement-stats">
              <ProfileField
                label="Last seen"
                value={attendance.lastAttendedDate === todayKey
                  ? "Today"
                  : attendance.lastAttendedDate
                    ? formatServiceDate(attendance.lastAttendedDate)
                    : ""}
              />
              <ProfileField
                label="Services attended"
                value={attendance.recorded ? `${attendance.attended} / ${attendance.recorded}` : "Not recorded"}
              />
            </div>
            <div className="member-profile-statuses">
              <label>
                <span>Membership status</span>
                <select
                  value={member.membershipStatus || member.activityBasedStatus || "Inactive"}
                  disabled={!canEdit || updating}
                  onChange={(event) => onUpdateMemberStatus(member.id, "membershipStatus", event.target.value)}
                >
                  {member.membershipStatus === "Left" ? (
                    <>
                      <option value="Left">Left (manual)</option>
                      {member.activityBasedStatus && (
                        <option value={member.activityBasedStatus}>
                          Restore {member.activityBasedStatus} (activity-based)
                        </option>
                      )}
                    </>
                  ) : (
                    <>
                      <option value={member.membershipStatus || member.activityBasedStatus || "Inactive"}>
                        {member.membershipStatus || member.activityBasedStatus || "Inactive"} (activity-based)
                      </option>
                      <option value="Left">Left (manual)</option>
                    </>
                  )}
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
          <section className="member-profile-section member-profile-section--family">
            <h3>Family &amp; relationships</h3>
            {!canEdit ? (
              <p className="profile-private-note">Private contact details are limited to authorized membership officers.</p>
            ) : privateContactsLoading ? (
              <div className="table-state">Loading private contact details…</div>
            ) : editingContacts ? (
              <form className="private-contact-form" onSubmit={savePrivateContacts}>
                <fieldset className="member-status-fieldset parent-living-fieldset profile-parent-living-fieldset">
                  <legend>Are the parents living?</legend>
                  <div className="parent-living-grid">
                    <ParentLivingCheckbox
                      parent="Father"
                      value={contactsDraft.fatherLiving}
                      onChange={(value) => setContactsDraft((current) => ({ ...current, fatherLiving: value }))}
                    />
                    <ParentLivingCheckbox
                      parent="Mother"
                      value={contactsDraft.motherLiving}
                      onChange={(value) => setContactsDraft((current) => ({ ...current, motherLiving: value }))}
                    />
                  </div>
                  <p className="form-hint">Mark each parent separately, or leave the status unrecorded.</p>
                </fieldset>
                {privateContactFields.map(({ field, label, type, maxLength }) => (
                  <label className="profile-contact-field" key={field}>
                    <span>{label}</span>
                    <input
                      type={type || "text"}
                      maxLength={maxLength}
                      value={contactsDraft[field] || ""}
                      onChange={(event) => setContactsDraft((current) => ({ ...current, [field]: event.target.value }))}
                    />
                  </label>
                ))}
                <label className="member-status-option">
                  <input
                    type="checkbox"
                    checked={contactsDraft.hasChildren}
                    onChange={(event) => setContactsDraft((current) => ({
                      ...current,
                      hasChildren: event.target.checked,
                      children: event.target.checked ? current.children : [],
                    }))}
                  />
                  <span>Has children</span>
                </label>
                {contactsDraft.hasChildren && (
                  <ChildRecordsEditor
                    children={contactsDraft.children}
                    onChange={(children) => setContactsDraft((current) => ({ ...current, children }))}
                  />
                )}
                {contactValidationError && <p className="form-error" role="alert">{contactValidationError}</p>}
                <div className="profile-contact-actions">
                  <button type="button" className="button button-quiet" onClick={() => setEditingContacts(false)}>Cancel</button>
                  <button className="button button-primary" disabled={savingContacts}>{savingContacts ? "Saving…" : "Save contacts"}</button>
                </div>
              </form>
            ) : (
              <>
                <div className="profile-detail-grid">
                  <ProfileField
                    label="Father living"
                    value={parentLivingLabel(getParentLivingStatus(privateContacts, "father"), privateContacts?.parentsLiving)}
                  />
                  <ProfileField
                    label="Mother living"
                    value={parentLivingLabel(getParentLivingStatus(privateContacts, "mother"), privateContacts?.parentsLiving)}
                  />
                </div>
                {privateContacts?.parentsLiving === "No" &&
                  !privateContacts?.fatherLiving && !privateContacts?.motherLiving && (
                    <p className="profile-private-note">An older record indicates that not both parents were living; individual statuses have not been recorded.</p>
                  )}
                <div className="profile-parent-grid">
                  <section className="profile-parent-card profile-parent-card--father">
                    <h4>Father’s details</h4>
                    <div className="profile-detail-grid">
                      <ProfileField label="Name" value={privateContacts?.fatherName} />
                      <ProfileField label="Religion" value={privateContacts?.fatherReligion} />
                      <ProfileField label="Occupation" value={privateContacts?.fatherOccupation} />
                      <ProfileField label="Contact number" value={privateContacts?.fatherPhone} href={privateContacts?.fatherPhone ? `tel:${privateContacts.fatherPhone}` : ""} />
                    </div>
                  </section>
                  <section className="profile-parent-card profile-parent-card--mother">
                    <h4>Mother’s details</h4>
                    <div className="profile-detail-grid">
                      <ProfileField label="Name" value={privateContacts?.motherName} />
                      <ProfileField label="Religion" value={privateContacts?.motherReligion} />
                      <ProfileField label="Occupation" value={privateContacts?.motherOccupation} />
                      <ProfileField label="Contact number" value={privateContacts?.motherPhone} href={privateContacts?.motherPhone ? `tel:${privateContacts.motherPhone}` : ""} />
                    </div>
                  </section>
                </div>
                <div className="profile-detail-grid">
                  <ProfileField label="Marital status" value={member.maritalStatus} />
                  <ProfileField label="Next of kin" value={privateContacts?.nextOfKinName} />
                  <ProfileField label="Relationship" value={privateContacts?.nextOfKinRelationship} />
                  <ProfileField label="Next of kin phone" value={privateContacts?.nextOfKinPhone} href={privateContacts?.nextOfKinPhone ? `tel:${privateContacts.nextOfKinPhone}` : ""} />
                </div>
                {privateContacts?.hasChildren && privateContacts.children?.length > 0 ? (
                  <div className="child-profile-list" aria-label="Children">
                    {privateContacts.children.map((child, index) => (
                      <div className="child-profile-row" key={`${child.name}-${index}`}>
                        <strong>{child.name || "Unnamed child"}</strong>
                        <span>{child.dateOfBirth ? formatServiceDate(child.dateOfBirth) : "Date of birth not recorded"}</span>
                        <span>{child.gender || "Gender not recorded"}</span>
                        <span>{child.phone || "Contact not recorded"}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="profile-private-note">No child records have been added.</p>
                )}
                <button className="text-button profile-edit-contacts" onClick={() => setEditingContacts(true)}>Edit family contacts</button>
              </>
            )}
            {privateContactsError && <p className="form-error" role="alert">{privateContactsError}</p>}
          </section>
          <section className="member-profile-section member-profile-section--emergency">
            <h3>Emergency information</h3>
            {!canEdit ? (
              <p className="profile-private-note">Emergency contact details are limited to authorized membership officers.</p>
            ) : privateContactsLoading ? (
              <div className="table-state">Loading private contact details…</div>
            ) : editingContacts ? (
              <p className="profile-private-note">Update these details in the Family &amp; relationships section.</p>
            ) : (
              <div className="profile-detail-grid">
                <ProfileField label="Contact name" value={privateContacts?.emergencyContactName} />
                <ProfileField
                  label="Contact phone"
                  value={privateContacts?.emergencyContactPhone}
                  href={privateContacts?.emergencyContactPhone ? `tel:${privateContacts.emergencyContactPhone}` : ""}
                />
              </div>
            )}
          </section>
          <section className="member-profile-section member-profile-section--wide">
            <h3>Church information</h3>
            <div className="profile-detail-grid">
              <ProfileField label="Age group" value={getMemberGroup(member)} />
              <ProfileField label="Church affiliation" value={getMemberAffiliation(member)} />
              <ProfileField label="Sabbath school class" value={getMemberSabbathClass(member)} />
              <ProfileField label="Dues group" value={duesGroup?.name} />
              <ProfileField label="Group leader" value={duesGroup?.leader} />
              <ProfileField label="Special group" value={member.specialGroup} />
              <ProfileField label="Branch / congregation" value={member.branch} />
              <ProfileField label="Department / fellowship" value={member.department} />
              <ProfileField label="Position" value={member.position} />
              <ProfileField label="Membership date" value={joinedDateLabel} />
              <ProfileField label="Church status" value={member.churchStatus} />
              <ProfileField label="Transferring" value={member.isTransferring ? "Yes" : "No"} />
              <ProfileField label="Previous church" value={member.previousChurchName} />
              <ProfileField label="Previous church location" value={member.previousChurchLocation} />
              <ProfileField label="Date of baptism" value={member.baptismDate ? formatServiceDate(member.baptismDate) : ""} />
              <ProfileField label="Place of baptism" value={member.baptismPlace} />
              <ProfileField label="Baptized by" value={member.baptizedBy} />
            </div>
          </section>
          {canViewFinancialHistory && (
            <section className="member-profile-section member-profile-section--wide member-financial-history">
              <div className="member-finance-heading">
                <div>
                  <h3><CircleDollarSign size={16} /> Financial history</h3>
                  <p>Payments and financial activity recorded for this member.</p>
                </div>
                <span className="member-finance-range">
                  {financeDateRange.valid
                    ? financePeriod === "all"
                      ? "All time"
                      : `${formatServiceDate(financeDateRange.from)}${financeDateRange.from === financeDateRange.to ? "" : ` – ${formatServiceDate(financeDateRange.to)}`}`
                    : "Choose a valid date range"}
                </span>
              </div>
              <div className="member-finance-filters">
                <label>
                  <span>Period</span>
                  <select value={financePeriod} onChange={(event) => setFinancePeriod(event.target.value)}>
                    <option value="all">All time</option>
                    <option value="week">This week</option>
                    <option value="month">This month</option>
                    <option value="day">Specific day</option>
                    <option value="custom">Custom range</option>
                  </select>
                </label>
                {financePeriod === "day" && (
                  <label>
                    <span>Payment date</span>
                    <input type="date" value={financeDay} onChange={(event) => setFinanceDay(event.target.value)} />
                  </label>
                )}
                {financePeriod === "custom" && (
                  <>
                    <label>
                      <span>From</span>
                      <input type="date" value={financeFrom} onChange={(event) => setFinanceFrom(event.target.value)} />
                    </label>
                    <label>
                      <span>To</span>
                      <input type="date" value={financeTo} onChange={(event) => setFinanceTo(event.target.value)} />
                    </label>
                  </>
                )}
                <label>
                  <span>Category</span>
                  <select value={financeCategory} onChange={(event) => setFinanceCategory(event.target.value)}>
                    <option>All categories</option>
                    {memberFinanceCategories.map((category) => <option key={category}>{category}</option>)}
                  </select>
                </label>
              </div>
              {canManageFinances && (
                <section className="member-financial-targets" aria-label="Monthly member amount targets">
                <div className="member-financial-targets-heading">
                  <div>
                    <h4>Monthly amount targets</h4>
                    <p>Set a target for this member in each finance category.</p>
                  </div>
                  <label>
                    <span>Progress month</span>
                    <input type="month" value={targetMonth} onChange={(event) => setTargetMonth(event.target.value)} />
                  </label>
                </div>
                {financialTargetLoading ? (
                  <div className="table-state">Loading member targets…</div>
                ) : monthlyTargetRows.length ? (
                  <div className="member-financial-target-list">
                    {monthlyTargetRows.map((category) => {
                      const progress = category.targetAmountPesewas
                        ? Math.round((category.actualAmountPesewas / category.targetAmountPesewas) * 100)
                        : 0;
                      return (
                        <article className="member-financial-target-row" key={category.id}>
                          <div className="member-financial-target-detail">
                            <strong>{category.label}</strong>
                            <small>
                              {formatGhsAmount(category.actualAmountPesewas)} recorded
                              {category.targetAmountPesewas
                                ? ` of ${formatGhsAmount(category.targetAmountPesewas)}`
                                : " · No target set"}
                            </small>
                            {category.targetAmountPesewas > 0 && (
                              <div
                                className="member-financial-target-progress"
                                role="progressbar"
                                aria-label={`${category.label} target progress`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.min(100, progress)}
                              >
                                <i style={{ width: `${Math.min(100, progress)}%` }} />
                              </div>
                            )}
                          </div>
                          <label className="member-financial-target-input">
                            <span>Target (GHS)</span>
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              inputMode="decimal"
                              value={financialTargetDraft[category.id] || ""}
                              onChange={(event) => {
                                setFinancialTargetDraft((current) => ({
                                  ...current,
                                  [category.id]: event.target.value,
                                }));
                              }}
                              aria-label={`${category.label} monthly target in GHS`}
                            />
                          </label>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <p className="member-financial-target-empty">Add finance categories in Settings to set member targets.</p>
                )}
                {financialTargetError && <p className="form-error" role="alert">{financialTargetError}</p>}
                <button
                  type="button"
                  className="button button-primary member-financial-target-save"
                  onClick={saveMonthlyTargets}
                  disabled={financialTargetLoading || savingFinancialTargets || !monthlyTargetRows.length}
                >
                  {savingFinancialTargets ? "Saving targets…" : "Save monthly targets"}
                </button>
                </section>
              )}
              {financeDateRange.valid ? (
                <>
                  <div className="member-finance-summary">
                    <article>
                      <span>Total giving</span>
                      <strong>{financialLoading ? "…" : formatGhsAmount(memberFinanceTotals.giving)}</strong>
                    </article>
                    <article>
                      <span>Total tithes</span>
                      <strong>{financialLoading ? "…" : formatGhsAmount(memberFinanceTotals.tithes)}</strong>
                    </article>
                    <article>
                      <span>Transactions</span>
                      <strong>{financialLoading ? "…" : filteredMemberFinance.length}</strong>
                    </article>
                  </div>
                  <div className="member-finance-category-breakdown">
                    <h4>Giving by category</h4>
                    {memberFinanceTotals.categories.length ? (
                      <div>
                        {memberFinanceTotals.categories.map(({ label, amount }) => (
                          <span key={label}><strong>{label}</strong><b>{formatGhsAmount(amount)}</b></span>
                        ))}
                      </div>
                    ) : <p>No giving recorded for this period.</p>}
                  </div>
                  <div className="member-finance-transactions">
                    <h4>Recent transactions</h4>
                    {financialLoading ? (
                      <div className="table-state">Loading financial activity…</div>
                    ) : linkedFinanceRecords.length === 0 ? (
                      <p>No financial records are linked to this member. Select this member in the Finance activity form when recording a payment.</p>
                    ) : filteredMemberFinance.length === 0 ? (
                      <p>No transactions match the selected period and category.</p>
                    ) : (
                      <div>
                        {filteredMemberFinance.slice(0, 20).map((record) => {
                          const expense = isMemberFinanceExpense(record);
                          return (
                            <article key={record.id}>
                              <span className={`member-finance-transaction-icon ${expense ? "member-finance-expense" : "member-finance-income"}`}>
                                <CircleDollarSign size={15} />
                              </span>
                              <span className="member-finance-transaction-detail">
                                <strong>{memberFinanceCategory(record)}</strong>
                                <small>{record.description || "No description"} · {record.paymentMethod || "Payment method not recorded"}</small>
                              </span>
                              <span className="member-finance-transaction-date">{record.date ? formatServiceDate(record.date) : "Date not recorded"}</span>
                              <strong className={expense ? "member-finance-amount-expense" : "member-finance-amount-income"}>
                                {expense ? "−" : "+"}{formatGhsAmount(Number.isFinite(record.amountPesewas) ? record.amountPesewas : 0)}
                              </strong>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              ) : <p className="attendance-range-error">The start date must be on or before the end date.</p>}
            </section>
          )}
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

function ParentLivingCheckbox({ parent, value = "", onChange }) {
  return (
    <div className="parent-living-control">
      <label className="member-status-option">
        <input
          type="checkbox"
          checked={value === "Yes"}
          onChange={(event) => onChange(event.target.checked ? "Yes" : "No")}
        />
        <span>{parent} is living</span>
      </label>
      <span className="parent-living-status">
        {value === "Yes" ? "Living" : value === "No" ? "Not living" : "Not recorded"}
      </span>
      <div className="parent-living-actions">
        {value !== "No" && (
          <button type="button" className="text-button" onClick={() => onChange("No")}>
            Mark not living
          </button>
        )}
        {value && (
          <button type="button" className="text-button" onClick={() => onChange("")}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

function TeamManagement({
  profile,
  branches = [],
  members,
  accessRequests = [],
  accessRequestsLoading,
  accessRequestsError,
  accessRequestBusyUid,
  accessRequestNotice,
  onApproveAccessRequest,
  loading,
  currentUserId,
  onCreate,
  onResendInvite,
  busy,
  busyUid,
  notice,
  error,
}) {
  const callerAccessLevel = normalizeAccessLevel(profile);
  const isNationalCaller = callerAccessLevel === "national";
  const availableAccessLevels = isNationalCaller
    ? ACCESS_LEVELS.filter((level) => level.value === "regional")
    : ACCESS_LEVELS.filter((level) => level.value === "branch");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("church_admin");
  const [accessLevel, setAccessLevel] = useState(isNationalCaller ? "regional" : "branch");
  const [region, setRegion] = useState(isNationalCaller ? "" : profile?.region || "");
  const [branch, setBranch] = useState("");
  const [confirmSuperAdmin, setConfirmSuperAdmin] = useState(false);
  const [localError, setLocalError] = useState("");
  const needsRegion = accessLevel !== "national";
  const needsBranch = accessLevel === "branch";
  const regionOptions = GHANA_REGIONS.map((item) => ({ value: item, label: item }));
  const accessOptions = availableAccessLevels.map((level) => ({
    value: level.value,
    label: level.label,
    description: level.detail,
  }));
  const roleOptions = TEAM_ROLES.map((teamRole) => ({
    value: teamRole.value,
    label: teamRole.label,
    description: teamRole.detail,
  }));
  const branchOptions = useMemo(
    () => branches
      .filter((item) => !needsRegion || normalizeName(item.region) === normalizeName(region))
      .map((item) => ({
        value: item.name,
        label: item.name,
        description: item.leader ? `Leader: ${item.leader}` : item.region || "Registered branch",
      }))
      .sort((left, right) => left.label.localeCompare(right.label)),
    [branches, needsRegion, region],
  );

  async function submit(event) {
    event.preventDefault();
    setLocalError("");
    if (needsRegion && !region) {
      setLocalError("Choose the region this account will manage.");
      return;
    }
    if (needsBranch && branch.trim().length < 2) {
      setLocalError("Choose a registered branch in the selected region.");
      return;
    }
    const created = await onCreate({
      displayName,
      email,
      role,
      accessLevel,
      region: needsRegion ? region : "",
      branch: needsBranch ? branch.trim() : "",
    });
    if (created) {
      setDisplayName("");
      setEmail("");
      setRole("church_admin");
      setAccessLevel(isNationalCaller ? "regional" : "branch");
      setRegion(isNationalCaller ? "" : profile?.region || "");
      setBranch("");
      setConfirmSuperAdmin(false);
      setLocalError("");
    }
  }

  const scopeDescription = accessLevel === "national"
    ? "across the national network"
    : accessLevel === "regional"
      ? `across ${region || "this region"}`
      : `for ${branch || "this branch"}${region ? `, ${region}` : ""}`;

  return (
    <>
      <section className="welcome-row members-welcome">
        <div>
          <span className="eyebrow"><ShieldCheck size={13} /> ACCESS &amp; PERMISSIONS</span>
          <h1>{isNationalCaller ? "Manage regional access" : "Manage branch access"}</h1>
          <p>{isNationalCaller
            ? "Approve Regional access and manage the administrators responsible for regional workspaces."
            : `Approve Branch access and manage administrators for branches in ${profile?.region || "your region"}.`}</p>
        </div>
        <span className={`access-level-pill access-level-${callerAccessLevel}`}>
          <ShieldCheck size={14} /> {accessLevelMeta(profile).label}
        </span>
      </section>
      <section className="panel team-list-panel">
        <div className="panel-heading team-list-heading">
          <div>
            <h2>Access requests</h2>
            <p>
              {isNationalCaller
                ? "Approve Regional access requests."
                : `Review Branch access requests for ${profile?.region || "your region"}.`}
            </p>
          </div>
          <span className="school-total">
            {accessRequestsLoading ? "Loading…" : `${accessRequests.length} pending`}
          </span>
        </div>
        {accessRequestsError && <p className="form-error team-feedback" role="alert">{accessRequestsError}</p>}
        {accessRequestNotice && <p className="team-success" role="status">{accessRequestNotice}</p>}
        {accessRequestsLoading ? (
          <div className="table-state">Loading access requests…</div>
        ) : accessRequests.length === 0 ? (
          <EmptyState title="No access requests pending" detail="New sign-up requests that match your approval scope will appear here." />
        ) : (
          <div className="team-list">
            {accessRequests.map((accessRequest) => (
              <article className="team-member-row" key={accessRequest.id}>
                <div className="team-member-avatar">{(accessRequest.displayName || accessRequest.email || "?")[0].toUpperCase()}</div>
                <div className="team-member-details">
                  <strong>{accessRequest.displayName || "Unnamed applicant"}</strong>
                  <span>
                    {accessRequest.email}
                    {" · "}
                    {accessRequest.accessLevel === "regional"
                      ? `${accessRequest.region} Regional access`
                      : `${accessRequest.branch} · ${accessRequest.region}`}
                  </span>
                </div>
                <span className={`access-level-pill access-level-${accessRequest.accessLevel}`}>
                  {accessLevelMeta(accessRequest).shortLabel}
                </span>
                <button
                  type="button"
                  className="button button-primary resend-button"
                  disabled={Boolean(accessRequestBusyUid)}
                  onClick={() => onApproveAccessRequest(accessRequest.id)}
                >
                  {accessRequestBusyUid === accessRequest.id ? "Approving…" : "Approve access"}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
      <section className="panel team-create-panel">
        <div className="panel-heading">
          <div>
            <h2>{isNationalCaller ? "Add a Regional administrator" : "Add a Branch administrator"}</h2>
            <p>We will email them a secure link to set their password.</p>
          </div>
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
            <Field label="System role" required>
              <SelectMenu
                value={role}
                onChange={(value) => {
                  setRole(value);
                  setConfirmSuperAdmin(false);
                }}
                options={roleOptions}
                ariaLabel="System role"
                placeholder="Choose role"
              />
            </Field>
          </div>
          <div className="form-grid three team-scope-grid">
            <Field label="Access category" required>
              <SelectMenu
                value={accessLevel}
                onChange={(value) => {
                  setAccessLevel(value);
                  setLocalError("");
                }}
                options={accessOptions}
                ariaLabel="Access category"
                placeholder="Choose access"
                searchable={false}
                disabled={availableAccessLevels.length === 1}
              />
            </Field>
            {needsRegion ? (
              <Field label="Region" required>
                <SelectMenu
                  value={region}
                  onChange={(value) => {
                    setRegion(value);
                    setBranch("");
                    setLocalError("");
                  }}
                  options={regionOptions}
                  ariaLabel="Region"
                  placeholder="Select region"
                  searchable
                  searchPlaceholder="Search regions…"
                  disabled={!isNationalCaller}
                />
              </Field>
            ) : (
              <Field label="Scope">
                <input readOnly value="All 9 regions and branches" aria-label="National scope" />
              </Field>
            )}
            {needsBranch ? (
              <Field label="Branch" required>
                {branchOptions.length ? (
                  <SelectMenu
                    value={branch}
                    onChange={setBranch}
                    options={branchOptions}
                    ariaLabel="Branch"
                    placeholder="Select branch"
                    searchable
                    searchPlaceholder="Search branches…"
                  />
                ) : (
                  <p className="form-hint">Register a branch before assigning Branch access.</p>
                )}
              </Field>
            ) : needsRegion ? (
              <Field label="Scope">
                <input
                  readOnly
                  value={accessLevel === "regional" ? "All branches in this region" : "National network"}
                  aria-label="Access scope"
                />
              </Field>
            ) : null}
          </div>
          <p className="role-help">
            {TEAM_ROLES.find((teamRole) => teamRole.value === role)?.detail}
            {branchOptions.length === 0 && needsBranch
              ? " No branches are registered for this region yet—add one from Manage branches first."
              : ""}
          </p>
          {role === "super_admin" && (
            <label className="consent-check team-confirm">
              <input
                type="checkbox"
                checked={confirmSuperAdmin}
                onChange={(event) => setConfirmSuperAdmin(event.target.checked)}
                required
              />
              <span>This person will have full administration permissions {scopeDescription}.</span>
            </label>
          )}
          {localError && <p className="form-error team-feedback" role="alert">{localError}</p>}
          {error && <p className="form-error team-feedback" role="alert">{error}</p>}
          {notice && <p className="team-success" role="status">{notice}</p>}
          <div className="team-form-actions">
            <button
              className="button button-primary"
              disabled={busy || (needsBranch && branchOptions.length === 0) || (role === "super_admin" && !confirmSuperAdmin)}
            >
              <UserPlus size={15} /> {busy ? "Creating account…" : "Create account & send invite"}
            </button>
          </div>
        </form>
      </section>

      <section className="panel team-list-panel">
        <div className="panel-heading team-list-heading">
          <div>
            <h2>Church team</h2>
            <p>{isNationalCaller
              ? "Regional administrators responsible for church workspaces"
              : `Branch administrators and team members in ${profile?.region || "your region"}`}</p>
          </div>
          <span className="school-total">{members.length} {members.length === 1 ? "account" : "accounts"}</span>
        </div>
        {loading ? (
          <div className="table-state">Loading team accounts…</div>
        ) : members.length === 0 ? (
          <EmptyState title="No team profiles found" detail="Add a team member above or ask a National Administrator to check access." />
        ) : (
          <div className="team-list">
            {[...members]
              .sort((left, right) => (left.displayName || "").localeCompare(right.displayName || ""))
              .map((member) => {
                const memberAccessLevel = normalizeAccessLevel(member);
                const memberAccessMeta = accessLevelMeta(member);
                const scope = memberAccessLevel === "national"
                  ? "All regions"
                  : memberAccessLevel === "regional"
                    ? member.region || "Region not set"
                    : [member.branch, member.region].filter(Boolean).join(", ") || "Branch not set";
                return (
                  <article className="team-member-row" key={member.id}>
                    <div className="team-member-avatar">{(member.displayName || member.email || "?")[0].toUpperCase()}</div>
                    <div className="team-member-details">
                      <strong>{member.displayName || "Unnamed team member"}{member.id === currentUserId && <span className="you-tag">YOU</span>}</strong>
                      <span>{member.email || "Email not on profile"}{scope ? ` · ${scope}` : ""}</span>
                    </div>
                    <span className={`access-level-pill access-level-${memberAccessLevel}`}>{memberAccessMeta.shortLabel}</span>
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
                );
              })}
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
  const [authNotice, setAuthNotice] = useState("");
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersReady, setMembersReady] = useState(false);
  const [visitorRecords, setVisitorRecords] = useState([]);
  const [visitorsLoading, setVisitorsLoading] = useState(true);
  const [financialRecords, setFinancialRecords] = useState([]);
  const [financialLoading, setFinancialLoading] = useState(true);
  const [attendanceEvents, setAttendanceEvents] = useState([]);
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [activityRecordsReady, setActivityRecordsReady] = useState(false);
  const [dataError, setDataError] = useState("");
  const [activePage, setActivePage] = useState("Dashboard");
  const [search, setSearch] = useState("");
  const [memberFilters, setMemberFilters] = useState(EMPTY_MEMBER_FILTERS);
  const [regionalBranchWorkspace, setRegionalBranchWorkspace] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [editingMember, setEditingMember] = useState(null);
  const [editingPrivateContacts, setEditingPrivateContacts] = useState(null);
  const [loadingEditMemberId, setLoadingEditMemberId] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [teamMembers, setTeamMembers] = useState([]);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamBusyUid, setTeamBusyUid] = useState("");
  const [teamError, setTeamError] = useState("");
  const [teamNotice, setTeamNotice] = useState("");
  const [accessRequests, setAccessRequests] = useState([]);
  const [accessRequestsLoading, setAccessRequestsLoading] = useState(false);
  const [accessRequestsError, setAccessRequestsError] = useState("");
  const [accessRequestBusyUid, setAccessRequestBusyUid] = useState("");
  const [accessRequestNotice, setAccessRequestNotice] = useState("");
  const [ownAccessRequest, setOwnAccessRequest] = useState(null);
  const [updatingMemberId, setUpdatingMemberId] = useState("");
  const [memberNotice, setMemberNotice] = useState("");
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [privateMemberContacts, setPrivateMemberContacts] = useState(null);
  const [privateContactsLoading, setPrivateContactsLoading] = useState(false);
  const [privateContactsError, setPrivateContactsError] = useState("");
  const [memberFinancialTarget, setMemberFinancialTarget] = useState(null);
  const [memberFinancialTargetLoading, setMemberFinancialTargetLoading] = useState(false);
  const [savingFinancialTargets, setSavingFinancialTargets] = useState(false);
  const [focusService, setFocusService] = useState(0);
  const [activityDateKey, setActivityDateKey] = useState(() => localDateKey(new Date()));
  const [branches, setBranches] = useState([]);
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [branchesError, setBranchesError] = useState("");
  const [workspaces, setWorkspaces] = useState([]);
  const [workspacesError, setWorkspacesError] = useState("");
  const accessLevel = profile ? normalizeAccessLevel(profile) : "regional";
  const isNationalAccess = accessLevel === "national";
  const isRegionalAccess = accessLevel === "regional";
  const isBranchAccess = accessLevel === "branch";
  const canManageUsers = profile?.role === "super_admin" && !isBranchAccess;
  const accessMeta = profile ? accessLevelMeta(profile) : ACCESS_LEVELS[1];

  useEffect(() => onAuthStateChanged(auth, (nextUser) => {
    setUser(nextUser);
    setProfile(null);
    setProfileLoaded(false);
    setSelectedMemberId("");
    setRegionalBranchWorkspace("");
    setAuthLoading(false);
    setAuthError("");
    setAuthNotice("");
  }), []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const today = localDateKey(new Date());
      setActivityDateKey((current) => current === today ? current : today);
    }, 60 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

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
        setProfileLoaded(true);
        setProfile(ownProfile.exists()
          ? { id: ownProfile.id, ...ownProfile.data() }
          : null);
      },
      (error) => {
        if (active) {
          setProfileLoaded(true);
          setDataError(`Could not load your account permissions: ${error.message}`);
        }
      },
    );
  }, [user, db]);

  useEffect(() => {
    if (!user || !db || profile) {
      setOwnAccessRequest(null);
      return undefined;
    }
    return onSnapshot(
      doc(db, "access_requests", user.uid),
      (snapshot) => setOwnAccessRequest(snapshot.exists()
        ? { id: snapshot.id, ...snapshot.data() }
        : null),
      (error) => setDataError(`Could not load your access request: ${error.message}`),
    );
  }, [user, db, profile]);

  useEffect(() => {
    if (!user || !db || !profile) {
      setChurchSettings(DEFAULT_CHURCH_SETTINGS);
      setSettingsError("");
      return undefined;
    }
    return onSnapshot(
      doc(db, "church_settings", workspaceSettingsId(profile.workspaceId)),
      (snapshot) => {
        setChurchSettings(normalizeChurchSettings(snapshot.exists() ? snapshot.data() : null));
        setSettingsError("");
      },
      (error) => setSettingsError(`Could not load church settings: ${error.message}`),
    );
  }, [user, db, profile]);

  useEffect(() => {
    if (!user || !profile || !db) {
      setMembers([]);
      setMembersReady(false);
      setMembersLoading(false);
      return undefined;
    }
    setMembersLoading(true);
    setMembersReady(false);
    setDataError("");
    return onSnapshot(
      accessCollection(db, "members", profile, { branchField: "branch" }),
      (snapshot) => {
        const records = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        }));
        setMembers(isBranchAccess ? records.filter((member) => memberMatchesBranch(member, profile)) : records);
        setMembersLoading(false);
        setMembersReady(true);
      },
      (error) => {
        setDataError(`Could not load member records: ${error.message}`);
        setMembersLoading(false);
        setMembersReady(false);
      },
    );
  }, [user, profile, db, isBranchAccess]);

  useEffect(() => {
    if (!user || !profile || !db) {
      setBranches([]);
      setBranchesLoading(false);
      setBranchesError("");
      return undefined;
    }
    setBranchesLoading(true);
    setBranchesError("");
    const branchQuery = isBranchAccess
      ? accessCollection(db, "branches", profile, { branchField: "name" })
      : accessCollection(db, "branches", profile);
    return onSnapshot(
      branchQuery,
      (snapshot) => {
        const records = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        }));
        setBranches(records);
        setBranchesLoading(false);
      },
      (error) => {
        setBranchesError(`Could not load branch records: ${error.message}`);
        setBranchesLoading(false);
      },
    );
  }, [user, profile, db, isBranchAccess]);

  useEffect(() => {
    if (!user || !profile || !db || !isNationalAccess) {
      setWorkspaces([]);
      setWorkspacesError("");
      return undefined;
    }
    setWorkspacesError("");
    return onSnapshot(
      collection(db, "workspaces"),
      (snapshot) => {
        setWorkspaces(snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })));
      },
      (error) => setWorkspacesError(`Could not load regional workspaces: ${error.message}`),
    );
  }, [user, profile, db, isNationalAccess]);

  useEffect(() => {
    if (!user || !profile || !db) {
      setActivityRecordsReady(false);
      return undefined;
    }
    setActivityRecordsReady(false);
    const unsubscribers = [];
    const readiness = {
      attendance: false,
      finance: !FINANCE_ROLES.has(profile.role),
    };
    const updateReadiness = () => {
      setActivityRecordsReady(readiness.attendance && readiness.finance);
    };
    const subscribe = (collectionName, update, label, setLoading, readyKey) => {
      setLoading(true);
      unsubscribers.push(onSnapshot(
        accessCollection(
          db,
          collectionName,
          profile,
          {
            ...(isBranchAccess && ["visitors", "attendance_events", "financial_transactions"].includes(collectionName)
              ? { branchField: "branch" }
              : {}),
            ...(isRegionalAccess && collectionName === "financial_transactions"
              ? { memberlessOnly: true }
              : {}),
          },
        ),
        (snapshot) => {
          update(snapshot.docs.map((document) => ({
            id: document.id,
            ...document.data(),
          })));
          setLoading(false);
          if (readyKey) {
            readiness[readyKey] = true;
            updateReadiness();
          }
        },
        (error) => {
          setDataError(`Could not load ${label}: ${error.message}`);
          setLoading(false);
          if (readyKey) {
            readiness[readyKey] = false;
            updateReadiness();
          }
        },
      ));
    };
    subscribe("visitors", setVisitorRecords, "visitor records", setVisitorsLoading);
    subscribe("attendance_events", setAttendanceEvents, "attendance trends", setAttendanceLoading, "attendance");
    if (FINANCE_ROLES.has(profile.role)) {
      readiness.attendance = false;
      subscribe("financial_transactions", setFinancialRecords, "financial overview", setFinancialLoading, "finance");
    } else {
      setFinancialRecords([]);
      setFinancialLoading(false);
    }
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [user, profile, db, isBranchAccess, isRegionalAccess]);

  const workspaceId = profile?.workspaceId || "";
  const showAccessRequests = ["Dashboard", "Manage users"].includes(activePage);

  useEffect(() => {
    if (!user || profile?.role !== "super_admin" || isBranchAccess || !db || activePage !== "Manage users") {
      setTeamMembers([]);
      return undefined;
    }
    setTeamLoading(true);
    setTeamError("");
    return onSnapshot(
      accessCollection(db, "users", profile),
      (snapshot) => {
        const directReportLevel = isNationalAccess ? "regional" : "branch";
        setTeamMembers(snapshot.docs
          .map((document) => ({
            id: document.id,
            ...document.data(),
          }))
          .filter((member) => normalizeAccessLevel(member) === directReportLevel));
        setTeamLoading(false);
      },
      (error) => {
        setTeamError(`Could not load team accounts: ${error.message}`);
        setTeamLoading(false);
      },
    );
  }, [user, profile, db, activePage, isBranchAccess, isNationalAccess]);

  useEffect(() => {
    if (!user || !canManageUsers || !db || !showAccessRequests) {
      setAccessRequests([]);
      setAccessRequestsLoading(false);
      setAccessRequestsError("");
      return undefined;
    }
    setAccessRequestsLoading(true);
    setAccessRequestsError("");
    const requests = collection(db, "access_requests");
    const requestsQuery = isNationalAccess
      ? query(
        requests,
        where("accessLevel", "==", "regional"),
        where("status", "==", "PENDING"),
      )
      : query(
        requests,
        where("accessLevel", "==", "branch"),
        where("region", "==", profile.region || ""),
      );
    return onSnapshot(
      requestsQuery,
      (snapshot) => {
        setAccessRequests(snapshot.docs
          .map((document) => ({ id: document.id, ...document.data() }))
          .filter((accessRequest) => accessRequest.status === "PENDING"));
        setAccessRequestsLoading(false);
      },
      (error) => {
        setAccessRequestsError(`Could not load access requests: ${error.message}`);
        setAccessRequestsLoading(false);
      },
    );
  }, [user, profile, db, activePage, canManageUsers, isNationalAccess, showAccessRequests]);

  const canEdit = isBranchAccess && WRITABLE_ROLES.has(profile?.role);
  const canDeleteMembers = isBranchAccess && profile?.role === "super_admin";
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
  useEffect(() => {
    if (!db || !selectedMemberId || isBranchAccess || isRegionalAccess || !FINANCE_ROLES.has(profile?.role)) {
      setMemberFinancialTarget(null);
      setMemberFinancialTargetLoading(false);
      return undefined;
    }
    setMemberFinancialTarget(null);
    setMemberFinancialTargetLoading(true);
    return onSnapshot(
      doc(db, "member_financial_targets", selectedMemberId),
      (snapshot) => {
        setMemberFinancialTarget(snapshot.exists() ? snapshot.data() : null);
        setMemberFinancialTargetLoading(false);
      },
      (error) => {
        setDataError(`Could not load this member’s financial targets: ${error.message}`);
        setMemberFinancialTargetLoading(false);
      },
    );
  }, [db, selectedMemberId, profile?.role, isBranchAccess, isRegionalAccess]);
  const canManageChurchRecords = [
    "super_admin",
    "church_admin",
    "education_coordinator",
    "data_entry_officer",
  ].includes(profile?.role);
  const canManageAttendance = isBranchAccess && canManageChurchRecords;
  const canManageFinances = FINANCE_ROLES.has(profile?.role) && !isBranchAccess;
  const canViewFinancialRecords = FINANCE_ROLES.has(profile?.role);
  const canManageMemberFinancialTargets = canManageFinances && !isRegionalAccess;
  useEffect(() => {
    if (!profile) return;
    if (isBranchAccess && ![
      "Dashboard",
      "Membership",
      "Regions & branches",
      "Attendance",
      "Finance",
      "Fundraising",
      "Visitors",
      "SMS portal",
      "Reports",
      "Settings",
    ].includes(activePage)) {
      setActivePage("Dashboard");
      setRegionalBranchWorkspace("");
    } else if (activePage === "Manage users" && !canManageUsers) {
      setActivePage("Dashboard");
    }
  }, [profile, isBranchAccess, activePage, canManageUsers]);
  const canCalculateMembershipActivity =
    canViewFinancialRecords && isBranchAccess && membersReady && activityRecordsReady;
  const membersWithActivityStatus = useMemo(() => {
    if (!canCalculateMembershipActivity) return members;
    return members.map((member) => {
      const activityBasedStatus = getMembershipActivityStatus(
        member.id,
        attendanceEvents,
        financialRecords,
        churchSettings.financeCategories,
        activityDateKey,
      );
      return {
        ...member,
        activityBasedStatus,
        membershipStatus: member.membershipStatus === "Left"
          ? "Left"
          : activityBasedStatus,
      };
    });
  }, [
    canCalculateMembershipActivity,
    members,
    attendanceEvents,
    financialRecords,
    churchSettings.financeCategories,
    activityDateKey,
  ]);
  useEffect(() => {
    if (!canCalculateMembershipActivity || !db || !members.length) return;
    const statusUpdates = membersWithActivityStatus.flatMap((member, index) =>
      members[index].membershipStatus === "Left" ||
      members[index].membershipStatus === member.membershipStatus
        ? []
        : [{ id: member.id, membershipStatus: member.membershipStatus }],
    );
    if (!statusUpdates.length) return;
    const syncActivityStatuses = async () => {
      try {
        for (let offset = 0; offset < statusUpdates.length; offset += 450) {
          const batch = writeBatch(db);
          for (const update of statusUpdates.slice(offset, offset + 450)) {
            batch.update(doc(db, "members", update.id), {
              membershipStatus: update.membershipStatus,
            });
          }
          await batch.commit();
        }
      } catch (error) {
        setDataError(`Could not update activity-based membership statuses: ${error.message}`);
      }
    };
    void syncActivityStatuses();
  }, [canCalculateMembershipActivity, db, members, membersWithActivityStatus]);
  const reportLoading = membersLoading || attendanceLoading || visitorsLoading || (canViewFinancialRecords && financialLoading);
  const visibleMembers = useMemo(() => {
    if (!isRegionalAccess) return membersWithActivityStatus;
    if (!regionalBranchWorkspace) return [];
    const selectedBranch = normalizeName(regionalBranchWorkspace);
    return membersWithActivityStatus.filter((member) => normalizeName(member.branch) === selectedBranch);
  }, [isRegionalAccess, membersWithActivityStatus, regionalBranchWorkspace]);
  const filteredMembers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const minimumAge = memberFilters.ageMin === "" ? null : Number(memberFilters.ageMin);
    const maximumAge = memberFilters.ageMax === "" ? null : Number(memberFilters.ageMax);
    const validAgeRange = minimumAge === null || maximumAge === null || minimumAge <= maximumAge;
    return visibleMembers.filter((member) => {
      const age = getAge(member.dateOfBirth);
      const matchesFields = MEMBER_DIRECTORY_FILTER_FIELDS.every(({ key }) => {
        const selectedValue = memberFilters[key];
        if (!selectedValue) return true;
        const value = getMemberDirectoryFilterValue(member, key, churchSettings.duesGroups);
        return selectedValue === MISSING_FILTER_VALUE
          ? !value
          : value === selectedValue;
      });
      const matchesTag = !memberFilters.memberTag ||
        (memberFilters.memberTag === NO_MEMBER_TAGS_FILTER_VALUE
          ? !MEMBER_STATUSES.some(({ field }) => member[field] === true)
          : member[memberFilters.memberTag] === true);
      const matchesAgeRange = validAgeRange &&
        (minimumAge === null || (age !== null && age >= minimumAge)) &&
        (maximumAge === null || (age !== null && age <= maximumAge));
      const searchValues = [
        member.memberId,
        memberName(member),
        member.community,
        member.branch,
        member.department,
        member.gender,
        getMemberGroup(member),
        getMemberAffiliation(member),
        getMemberSabbathClass(member),
        getMemberDuesGroup(member, churchSettings.duesGroups)?.name,
        getMemberDuesGroup(member, churchSettings.duesGroups)?.leader,
        member.position,
        member.program,
        member.educationLevel,
        member.maritalStatus,
        member.employmentStatus,
        member.occupation,
        member.churchStatus,
        member.phone,
        member.email,
        member.membershipStatus,
        member.baptismStatus,
      ];
      return matchesFields && matchesTag && matchesAgeRange &&
        (!query || searchValues.some((value) =>
          String(value || "").toLocaleLowerCase().includes(query),
        ));
    });
  }, [visibleMembers, search, memberFilters, churchSettings.duesGroups]);
  const activeMemberFilterCount = Object.values(memberFilters).filter(Boolean).length;
  const memberStatusTotals = useMemo(() => ({
    students: visibleMembers.filter((member) => member.isStudent === true).length,
    workers: visibleMembers.filter((member) => member.isWorker === true).length,
    apprentices: visibleMembers.filter((member) => member.isApprentice === true).length,
  }), [visibleMembers]);
  const membershipAnalytics = useMemo(() => {
    const mainStreamMembers = visibleMembers.filter(isMainStreamMember);
    const mainStreamBaptized = mainStreamMembers.filter((member) => member.baptismStatus === "Baptized").length;
    const mainStreamNotBaptized = mainStreamMembers.filter((member) => member.baptismStatus === "Not baptized").length;
    const groupItems = CATEGORIES.map((category) => ({
      label: category,
      value: visibleMembers.filter((member) => getMemberGroup(member) === category).length,
    }));
    const unassigned = visibleMembers.filter((member) => !getMemberGroup(member)).length;
    if (unassigned) groupItems.push({ label: "Unassigned", value: unassigned });
    const distributions = (field, values, source = visibleMembers, includeZero = false) => values.map((value) => ({
      label: value,
      value: source.filter((member) => member[field] === value).length,
    })).filter((item) => includeZero || item.value);
    const departments = new Map();
    for (const member of visibleMembers) {
      const department = member.department?.trim();
      if (department) departments.set(department, (departments.get(department) || 0) + 1);
    }
    const joinedMembers = visibleMembers
      .map((member) => ({ member, date: getMemberJoinDate(member) }))
      .filter(({ date }) => date);
    const recentlyAdded = visibleMembers
      .map((member) => ({ member, date: getMemberCreatedDate(member) }))
      .filter(({ date }) => date);
    return {
      total: visibleMembers.length,
      active: visibleMembers.filter((member) => member.membershipStatus === "Active").length,
      inactiveOrLeft: visibleMembers.filter((member) =>
        ["Inactive", "Left"].includes(member.membershipStatus),
      ).length,
      membershipNotRecorded: visibleMembers.filter((member) =>
        !["Active", "Inactive", "Left"].includes(member.membershipStatus),
      ).length,
      mainStreamBaptism: {
        total: mainStreamMembers.length,
        baptized: mainStreamBaptized,
        notBaptized: mainStreamNotBaptized,
        notRecorded: mainStreamMembers.length - mainStreamBaptized - mainStreamNotBaptized,
      },
      mainStreamTotal: mainStreamMembers.length,
      groups: groupItems,
      maritalStatus: distributions("maritalStatus", ["Single", "Married", "Divorced"], mainStreamMembers, true),
      employment: distributions("employmentStatus", ["Employed", "Self Employed", "Unemployed"], membersWithActivityStatus, true),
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
  }, [visibleMembers]);
  const selectedMember = visibleMembers.find((member) => member.id === selectedMemberId) || null;
  const legacyCategories = useMemo(
    () => [...new Set(visibleMembers
      .filter((member) => member.category && !getMemberGroup(member))
      .map((member) => member.category))],
    [visibleMembers],
  );
  const legacyGroupCount = visibleMembers.filter(
    (member) => member.category && !getMemberGroup(member),
  ).length;
  const memberDirectoryFilterOptions = useMemo(
    () => Object.fromEntries(MEMBER_DIRECTORY_FILTER_FIELDS.map(({ key }) => [
      key,
      getMemberDirectoryFilterOptions(visibleMembers, key, churchSettings.duesGroups),
    ])),
    [visibleMembers, churchSettings.duesGroups],
  );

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
        if (["present", "late", "absent", "excused"].includes(status)) month.marked += 1;
        if (status === "present" || status === "late") month.present += 1;
      }
    }
    const birthdays = visibleMembers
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
  }, [financialRecords, attendanceEvents, visibleMembers]);

  async function handleLogin(email, password) {
    setAuthBusy(true);
    setAuthError("");
    setAuthNotice("");
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      const message = error.code === "auth/invalid-credential"
        ? "That email and password combination was not recognised."
        : error.code === "auth/too-many-requests"
          ? "Too many attempts. Wait a moment and try again."
          : error.message;
      setAuthError(message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleResetPassword(email) {
    const target = (email || "").trim().toLowerCase();
    if (!target) {
      setAuthNotice("");
      setAuthError("Enter your email address above, then request a reset link.");
      return;
    }
    setAuthError("");
    setAuthNotice("");
    try {
      await sendPasswordResetEmail(auth, target);
      setAuthNotice(`Password reset link sent to ${target}. Check your inbox.`);
    } catch (error) {
      const message = error.code === "auth/user-not-found"
        ? "No account was found for that email address."
        : error.code === "auth/invalid-email"
          ? "Enter a valid email address."
          : error.code === "auth/too-many-requests"
            ? "Too many attempts. Wait a moment and try again."
            : error.message || "Could not send the reset link. Please try again.";
      setAuthError(message);
    }
  }

  async function handleSignup({ accessLevel, region, branch, workspaceName, displayName, email, password }) {
    setAuthBusy(true);
    setAuthError("");
    setAuthNotice("");
    let createdUser = null;
    try {
      const normalizedAccess = accessLevel === "branch" ? "branch" : "regional";
      const cleanedRegion = region.trim();
      const cleanedBranch = normalizedAccess === "branch" ? branch.trim() : "";
      if (!cleanedRegion) throw new Error("Choose your region.");
      if (normalizedAccess === "branch" && cleanedBranch.length < 2) {
        throw new Error("Enter the branch you are managing.");
      }
      const normalizedEmail = email.trim().toLowerCase();
      const credential = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
      createdUser = credential.user;
      await updateProfile(createdUser, { displayName: displayName.trim() });

      const { db: firestore } = await import("./firestore.js");
      const uid = createdUser.uid;
      const now = serverTimestamp();
      await setDoc(doc(firestore, "access_requests", uid), {
        displayName: displayName.trim(),
        email: normalizedEmail,
        accessLevel: normalizedAccess,
        region: cleanedRegion,
        branch: cleanedBranch,
        workspaceName: normalizedAccess === "regional" ? workspaceName.trim() : "",
        status: "PENDING",
        createdAt: now,
      });
    } catch (error) {
      if (createdUser) {
        try {
          await deleteUser(createdUser);
        } catch (cleanupError) {
          console.error("[signup] Could not roll back the Auth account.", cleanupError);
          try { await signOut(auth); } catch { /* ignore */ }
        }
      }
      const message = error.code === "auth/email-already-in-use"
        ? "An account already exists with this email address. Sign in instead."
        : error.code === "auth/invalid-email"
          ? "Enter a valid email address."
          : error.code === "auth/weak-password"
            ? "Choose a password with at least 8 characters."
            : error.code === "auth/operation-not-allowed"
              ? "Email sign-up is not enabled for this Firebase project. Enable Email/Password in Firebase Authentication."
              : error.code === "auth/network-request-failed"
                ? "Unable to reach Firebase. Check your connection and try again."
                : error.message || "Could not create your workspace. Please try again.";
      setAuthError(message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleEditMember(member) {
    if (!canEdit) return;
    setLoadingEditMemberId(member.id);
    setDataError("");
    setMemberNotice("");
    try {
      const contactsSnapshot = await getDoc(doc(db, "member_private_contacts", member.id));
      setEditingMember(member);
      setEditingPrivateContacts(contactsSnapshot.exists() ? contactsSnapshot.data() : null);
      setFormError("");
      setShowForm(true);
    } catch (error) {
      const detail = error.code === "permission-denied"
        ? "Firestore denied access to this member’s private details. Publish the latest firestore.rules and confirm your account can manage members."
        : error.message;
      setDataError(`Could not open this member for editing: ${detail}`);
    } finally {
      setLoadingEditMemberId("");
    }
  }

  async function handleDeleteMember(member) {
    if (!canDeleteMembers) return;
    const name = memberName(member) || "this member";
    if (!window.confirm(`Permanently delete ${name} and their private contact details? Historical attendance records will remain.`)) {
      return;
    }
    setUpdatingMemberId(member.id);
    setDataError("");
    setMemberNotice("");
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, "members", member.id));
      batch.delete(doc(db, "member_private_contacts", member.id));
      await batch.commit();
      setMemberNotice(`${name} was deleted. Historical attendance records were kept.`);
      if (selectedMemberId === member.id) setSelectedMemberId("");
    } catch (error) {
      const detail = error.code === "permission-denied"
        ? "Firestore denied this deletion. Only a Super Administrator can delete members; confirm your role and published rules."
        : error.message;
      setDataError(`Could not delete member: ${detail}`);
    } finally {
      setUpdatingMemberId("");
    }
  }

  async function handleSaveMember(form, member = null) {
    if (!canEdit) {
      setFormError("Only Branch access can add or edit member records. Regional access manages branches; National access manages Regional access.");
      return;
    }
    const age = getAge(form.dateOfBirth);
    if (age === null) {
      setFormError("Enter a valid date of birth that is not in the future.");
      return;
    }
    if (
      form.hasChildren &&
      (!form.children.length ||
        form.children.some((child) =>
          !child.name.trim() ||
          getAge(child.dateOfBirth) === null ||
          !["Female", "Male", "Prefer not to say"].includes(child.gender),
        ))
    ) {
      setFormError("Complete the name, valid date of birth, and gender for each child.");
      return;
    }
    const category = getAgeGroup(age) || (age < 4 ? form.category : "");
    const churchAffiliation = category === "YoKA"
      ? form.churchAffiliation || (SABBATH_SCHOOL_CLASSES.includes(form.sabbathClass) ? "Sabbath school" : "")
      : "";
    const sabbathClass = category === "Sabbath school" || (category === "YoKA" && churchAffiliation === "Sabbath school")
      ? form.sabbathClass
      : "";
    if (
      (category === "Sabbath school" || (category === "YoKA" && churchAffiliation === "Sabbath school")) &&
      !sabbathClass
    ) {
      setFormError("Select a Sabbath school class for this member.");
      return;
    }
    const resolvedBranch = isBranchAccess
      ? (profile?.branch || "").trim()
      : form.branch.trim();
    if (!resolvedBranch) {
      setFormError("Choose or enter the church branch for this member.");
      return;
    }
    const branchRecord = branches.find((item) => normalizeName(item.name) === normalizeName(resolvedBranch));
    const memberWorkspaceId = isNationalAccess
      ? branchRecord?.workspaceId || member?.workspaceId || workspaceId || ""
      : workspaceId;
    const duplicate = members.find((record) =>
      record.id !== member?.id &&
      record.firstName?.trim().toLocaleLowerCase() === form.firstName.trim().toLocaleLowerCase() &&
      record.surname?.trim().toLocaleLowerCase() === form.surname.trim().toLocaleLowerCase() &&
      record.dateOfBirth === form.dateOfBirth &&
      Boolean(form.dateOfBirth),
    );
    if (duplicate) {
      setFormError(`A possible matching record already exists (${duplicate.memberId}). Check the register before adding another.`);
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const memberRef = member
        ? doc(db, "members", member.id)
        : doc(collection(db, "members"));
      const memberId = member?.memberId || `BP-${new Date().getFullYear()}-${memberRef.id.slice(0, 6).toUpperCase()}`;
      const memberData = withWorkspace(memberWorkspaceId, {
        memberId,
        firstName: form.firstName.trim(),
        middleName: form.middleName.trim(),
        surname: form.surname.trim(),
        gender: form.gender,
        dateOfBirth: form.dateOfBirth,
        placeOfBirth: form.placeOfBirth.trim(),
        homeTown: form.homeTown.trim(),
        region: form.region.trim(),
        residentialAddress: form.residentialAddress.trim(),
        category,
        churchAffiliation,
        duesGroupId: form.duesGroupId || "",
        sabbathClass,
        isStudent: form.isStudent,
        isWorker: form.isWorker,
        isApprentice: form.isApprentice,
        phone: form.phone.trim(),
        email: form.email.trim(),
        community: form.community.trim(),
        branch: resolvedBranch,
        department: form.department.trim(),
        specialGroup: form.specialGroup,
        position: form.position === "Other" ? form.otherPosition.trim() : form.position,
        program: form.educationLevel && form.educationLevel !== "None" ? form.program.trim() : "",
        educationLevel: form.educationLevel,
        maritalStatus: form.maritalStatus,
        employmentStatus: form.employmentStatus,
        occupation: form.occupation.trim(),
        baptismDate: form.baptismDate || "",
        baptismPlace: form.baptismPlace.trim(),
        baptizedBy: form.baptizedBy.trim(),
        isTransferring: form.isTransferring,
        previousChurchName: form.isTransferring ? form.previousChurchName.trim() : "",
        previousChurchLocation: form.isTransferring ? form.previousChurchLocation.trim() : "",
        churchStatus: form.churchStatus,
        membershipDate: form.membershipDate || null,
        membershipStatus: form.membershipStatus,
        baptismStatus: form.baptismStatus,
      });
      const privateContacts = {
        fatherName: form.fatherName.trim(),
        fatherPhone: form.fatherPhone.trim(),
        fatherReligion: form.fatherReligion.trim(),
        fatherOccupation: form.fatherOccupation.trim(),
        fatherLiving: form.fatherLiving,
        motherName: form.motherName.trim(),
        motherPhone: form.motherPhone.trim(),
        motherReligion: form.motherReligion.trim(),
        motherOccupation: form.motherOccupation.trim(),
        motherLiving: form.motherLiving,
        parentsLiving: combineParentLivingStatuses(form.fatherLiving, form.motherLiving, form.parentsLiving),
        nextOfKinName: form.nextOfKinName.trim(),
        nextOfKinRelationship: form.nextOfKinRelationship.trim(),
        nextOfKinPhone: form.nextOfKinPhone.trim(),
        emergencyContactName: form.emergencyContactName.trim(),
        emergencyContactPhone: form.emergencyContactPhone.trim(),
        hasChildren: form.hasChildren,
        children: form.hasChildren
          ? form.children.map((child) => ({
            name: child.name.trim(),
            dateOfBirth: child.dateOfBirth,
            gender: child.gender,
            phone: child.phone.trim(),
          }))
          : [],
      };
      const batch = writeBatch(db);
      if (member) {
        batch.update(memberRef, memberData);
      } else {
        batch.set(memberRef, {
          ...memberData,
          createdAt: serverTimestamp(),
          createdBy: user.uid,
        });
      }
      const hasPrivateContacts = Object.entries(privateContacts).some(([field, value]) =>
        field === "children" ? value.length > 0 : Boolean(value),
      );
      if (member || hasPrivateContacts) {
        batch.set(doc(db, "member_private_contacts", memberRef.id), withWorkspace(memberWorkspaceId, {
          ...privateContacts,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        }));
      }
      await batch.commit();
      setShowForm(false);
      setEditingMember(null);
      setEditingPrivateContacts(null);
      setMemberNotice(member ? "Member details updated." : "");
    } catch (error) {
      const message = error.code === "permission-denied"
        ? "Firestore blocked this save. Publish the latest firestore.rules and confirm your account has permission to manage members."
        : error.message;
      setFormError(`Could not ${member ? "update" : "save"} this member: ${message}`);
    } finally {
      setSaving(false);
    }
  }

  function handleOpenNewMemberForm() {
    setEditingMember(null);
    setEditingPrivateContacts(null);
    setFormError("");
    setDataError("");
    setShowForm(true);
  }

  function handleCloseMemberForm() {
    if (saving) return;
    setEditingMember(null);
    setEditingPrivateContacts(null);
    setShowForm(false);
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
        churchAffiliation: "",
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
      const detail = error.code === "permission-denied"
        ? "Firestore denied this update. Publish the latest firestore.rules and confirm your account can manage members."
        : error.message;
      setDataError(`Could not update member status: ${detail}`);
    } finally {
      setUpdatingMemberId("");
    }
  }

  async function handleSavePrivateContacts(memberId, contacts) {
    if (!canEdit) return false;
    setUpdatingMemberId(memberId);
    setMemberNotice("");
    setDataError("");
    try {
      await setDoc(doc(db, "member_private_contacts", memberId), withWorkspace(workspaceId, {
        ...contacts,
        fatherLiving: contacts.fatherLiving || "",
        motherLiving: contacts.motherLiving || "",
        parentsLiving: combineParentLivingStatuses(
          contacts.fatherLiving,
          contacts.motherLiving,
          contacts.parentsLiving,
        ),
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }), { merge: true });
      setMemberNotice("Family and emergency contacts updated.");
      return true;
    } catch (error) {
      const detail = error.code === "permission-denied"
        ? "Firestore denied this write. Publish the latest firestore.rules and confirm your account can manage members."
        : error.message;
      setDataError(`Could not save private contact details: ${detail}`);
      return false;
    } finally {
      setUpdatingMemberId("");
    }
  }

  async function handleSaveMemberFinancialTargets(categoryTargets) {
    if (!canManageMemberFinancialTargets || !selectedMemberId || !user || !db) return false;
    setSavingFinancialTargets(true);
    setDataError("");
    setMemberNotice("");
    try {
      await setDoc(doc(db, "member_financial_targets", selectedMemberId), withWorkspace(workspaceId, {
        memberId: selectedMemberId,
        categoryTargets,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }));
      setMemberNotice("Monthly financial targets saved.");
      return true;
    } catch (error) {
      const detail = error.code === "permission-denied"
        ? "Publish the latest firestore.rules and confirm your account can manage finances."
        : error.message;
      setDataError(`Could not save member financial targets: ${detail}`);
      return false;
    } finally {
      setSavingFinancialTargets(false);
    }
  }

  function handleViewMember(member) {
    setSearch(member.memberId || memberName(member));
    setMemberFilters({ ...EMPTY_MEMBER_FILTERS });
    setActivePage("Membership");
  }

  function handleOpenBranchMembers(branchName) {
    setSearch("");
    setMemberFilters({ ...EMPTY_MEMBER_FILTERS, branch: branchName || "" });
    if (isRegionalAccess) setRegionalBranchWorkspace(branchName || "");
    setSelectedMemberId("");
    setActivePage("Membership");
    setSidebarOpen(false);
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
        accessLevel: account.accessLevel,
        region: account.region,
        branch: account.branch,
      });
      try {
        await sendTeamPasswordReset(created.email);
        setTeamNotice(`Account created. A password setup link was sent to ${created.email}.`);
      } catch (error) {
        setTeamNotice(`Account created for ${created.email}, but the password link could not be sent (${error.message}). Use “Send password link” below to retry.`);
      }
      return true;
    } catch (error) {
      const genericInternalError =
        error.code === "functions/internal" &&
        (!error.message || /^internal(?:\s*\[\d+\])?$/i.test(error.message.trim()));
      const message = error.code === "functions/already-exists"
        ? "An account with this email address already exists."
        : error.code === "functions/permission-denied"
          ? "Your access level cannot create this account. National administrators can create Regional accounts; Regional administrators can create Branch accounts in their region."
          : genericInternalError
            ? "The team-account service failed. Confirm createTeamUser is deployed in us-central1 and check its Cloud Function logs."
            : error.message;
      setTeamError(`Could not create team account: ${message}`);
      return false;
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleApproveAccessRequest(requestId) {
    setAccessRequestBusyUid(requestId);
    setAccessRequestsError("");
    setAccessRequestNotice("");
    try {
      const { approveAccessRequest } = await import("./team.js");
      await approveAccessRequest(requestId);
      setAccessRequestNotice("Access request approved. The new administrator can now sign in.");
    } catch (error) {
      setAccessRequestsError(`Could not approve this access request: ${error.message}`);
    } finally {
      setAccessRequestBusyUid("");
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
      setAuthNotice("");
    } catch (error) {
      setAuthError(`Could not sign out: ${error.message}`);
    }
  }

  if (authLoading) {
    return <main className="loading-screen"><div className="loading-mark"><img className="brand-logo-img" src="/Logo.png" alt="" /></div><span>Preparing your workspace…</span></main>;
  }
  if (!user) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        onSignup={handleSignup}
        onResetPassword={handleResetPassword}
        onClearError={() => { setAuthError(""); setAuthNotice(""); }}
        error={authError}
        notice={authNotice}
        busy={authBusy}
      />
    );
  }
  if (dbLoading || (authBusy && !profile) || (user && !profile && !profileLoaded)) {
    return <main className="loading-screen"><div className="loading-mark"><img className="brand-logo-img" src="/Logo.png" alt="" /></div><span>Preparing your workspace…</span></main>;
  }
  if (!profile) {
    return (
      <main className="access-page">
        <div className="access-card">
          <div className="brand-mark"><img className="brand-logo-img" src="/Logo.png" alt="" /></div>
          <h1>{ownAccessRequest?.status === "PENDING" ? "Approval request submitted" : "Account access pending"}</h1>
          <p>
            {ownAccessRequest?.status === "PENDING"
              ? ownAccessRequest.accessLevel === "regional"
                ? `Your Regional access request for ${ownAccessRequest.region} is waiting for approval from a National Super Administrator.`
              : `Your Branch access request for ${ownAccessRequest.branch}, ${ownAccessRequest.region} is waiting for approval from a Regional Super Administrator for your region.`
              : "You are signed in, but an administrator has not assigned your system role yet. For the protection of member information, access is limited until your account is approved."}
          </p>
          {dataError && <p className="form-error" role="alert">{dataError}</p>}
          <button className="button button-primary" onClick={handleSignOut}>Sign out</button>
        </div>
      </main>
    );
  }

  const workspaceName = isNationalAccess
    ? "KAMOG National Office"
    : isBranchAccess
      ? profile.branch || "My branch"
      : profile.workspaceName || (profile.region ? `${profile.region} Region` : "KAMOG Church");
  const workspaceLabel = isNationalAccess
    ? "National oversight · All regions"
    : isBranchAccess
      ? `${profile.region || "Region"} · Branch workspace`
      : profile.region ? `${profile.region} · Manage branches` : "Regional workspace";

  return (
    <div className="app-shell">
      {sidebarOpen && <button className="mobile-backdrop" aria-label="Close menu" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand-lockup sidebar-brand">
          <div className="brand-mark"><img className="brand-logo-img" src="/Logo.png" alt="" /></div>
          <div><strong>KAMOG</strong><span>CHURCH MANAGEMENT</span></div>
          <button className="icon-button mobile-close" onClick={() => setSidebarOpen(false)} aria-label="Close menu"><X size={19} /></button>
        </div>
        <div className="church-switcher">
          <div className="church-avatar">{(workspaceName || "K")[0].toUpperCase()}</div>
          <div><strong>{workspaceName}</strong><span>{workspaceLabel}</span></div>
          <ChevronDown size={16} />
        </div>
        <span className="nav-heading">OVERVIEW</span>
        <nav className="main-nav" aria-label="Main navigation">
          <button className={activePage === "Dashboard" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Dashboard"); setSidebarOpen(false); }}>
            <LayoutDashboard size={18} /><span>Dashboard</span>
          </button>
          <span className="nav-heading nav-heading-spaced">CHURCH LIFE</span>
          {isRegionalAccess ? (
            <button
              className={["Regions & branches", "Membership"].includes(activePage) ? "nav-item active" : "nav-item"}
              onClick={() => { setActivePage("Regions & branches"); setSidebarOpen(false); }}
            >
              <Building2 size={18} /><span>Branches</span><span className="nav-count">{branchesLoading ? "…" : branches.length}</span>
            </button>
          ) : (
            <>
              <button className={activePage === "Membership" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Membership"); setSidebarOpen(false); }}>
                <Users size={18} /><span>Membership</span><span className="nav-count">{members.length}</span>
              </button>
              <button className={activePage === "Regions & branches" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Regions & branches"); setSidebarOpen(false); }}>
                <Building2 size={18} /><span>{isNationalAccess ? "Regional overview" : "My branch"}</span>
              </button>
            </>
          )}
          <button className={activePage === "Attendance" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Attendance"); setSidebarOpen(false); }}>
            <CalendarCheck2 size={18} /><span>Attendance</span>
          </button>
          {(isBranchAccess || ["super_admin", "church_admin"].includes(profile.role)) && (
            <button className={activePage === "Finance" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Finance"); setSidebarOpen(false); }}>
              <CircleDollarSign size={18} /><span>Finance</span>
            </button>
          )}
          <span className="nav-heading nav-heading-spaced">STEWARDSHIP</span>
          <button className={activePage === "Fundraising" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Fundraising"); setSidebarOpen(false); }}>
            <HandCoins size={18} /><span>Fundraising</span>
          </button>
          <span className="nav-heading nav-heading-spaced">COMMUNICATION & INSIGHTS</span>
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
          {!isBranchAccess && <span className="nav-heading nav-heading-spaced">{isNationalAccess ? "REGIONAL ADMINISTRATION" : "BRANCH ADMINISTRATION"}</span>}
          {canManageUsers && (
            <button className={activePage === "Manage users" ? "nav-item active" : "nav-item"} onClick={() => { setActivePage("Manage users"); setSidebarOpen(false); }}>
              <UserPlus size={18} /><span>{isNationalAccess ? "Regional access" : "Branch access"}</span>
              {isRegionalAccess && <span className="nav-count">{accessRequestsLoading ? "…" : accessRequests.length}</span>}
            </button>
          )}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card"><div className="help-card-icon"><CircleHelp size={17} /></div><div><strong>Need a hand?</strong><span>{isBranchAccess ? "Ask your regional administrator" : "Ask your national administrator"}</span></div></div>
          <div className="user-card">
            <div className="user-avatar">{(profile.displayName || user.email || "U")[0].toUpperCase()}</div>
            <div className="user-detail"><strong>{profile.displayName || user.email}</strong><span>{accessMeta.shortLabel} · {ROLE_LABELS[profile.role] || "Team member"}</span></div>
            <button className="icon-button signout-button" onClick={handleSignOut} title="Sign out" aria-label="Sign out"><LogOut size={17} /></button>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setSidebarOpen(true)} aria-label="Open menu"><Menu size={21} /></button>
          <div className="breadcrumbs"><span>{accessMeta.shortLabel} access</span><span className="crumb-slash">/</span><strong>{activePage}</strong></div>
          <div className="topbar-right">
            <span className="secure-label"><ShieldCheck size={15} /> Secure workspace</span>
            <div className="topbar-divider" />
            <span className="topbar-date">{new Intl.DateTimeFormat("en-GH", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date())}</span>
            <div className="topbar-avatar">{(profile.displayName || user.email || "U")[0].toUpperCase()}</div>
          </div>
        </header>

        <div className={`page-wrap ${activePage === "Dashboard" ? "dashboard-page" : ""}`}>
          {dataError && <div className="notice-error" role="alert">{dataError}</div>}
          {activePage === "Fundraising" ? (
            <FundraisingPage
              db={db}
              user={user}
              profile={profile}
              workspaceId={workspaceId}
              members={membersWithActivityStatus}
              membersLoading={membersLoading}
              settings={churchSettings}
              workspaces={workspaces}
              workspacesError={workspacesError}
              branches={branches}
              branchesLoading={branchesLoading}
              regionalBranchWorkspace={regionalBranchWorkspace}
              canManageFinances={canManageFinances}
            />
          ) : activePage === "Regions & branches" ? (
            <BranchesPage
              db={db}
              user={user}
              profile={profile}
              workspaceId={workspaceId}
              branches={branches}
              members={membersWithActivityStatus}
              workspaces={workspaces}
              loading={branchesLoading || membersLoading}
              error={branchesError || workspacesError}
              onOpenBranchMembers={handleOpenBranchMembers}
            />
          ) : activePage === "Manage users" && canManageUsers ? (
            <TeamManagement
              profile={profile}
              branches={branches}
              members={teamMembers}
              accessRequests={accessRequests}
              accessRequestsLoading={accessRequestsLoading}
              accessRequestsError={accessRequestsError}
              accessRequestBusyUid={accessRequestBusyUid}
              accessRequestNotice={accessRequestNotice}
              onApproveAccessRequest={handleApproveAccessRequest}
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
              workspaceId={workspaceId}
              members={visibleMembers}
              branches={branches}
              branchesLoading={branchesLoading}
              settings={churchSettings}
              section={activePage}
              focusService={focusService}
            />
          ) : activePage === "Reports" ? (
            <ReportsPage
              db={db}
              profile={profile}
              workspaceId={workspaceId}
              settings={churchSettings}
              members={visibleMembers}
              attendanceEvents={attendanceEvents}
              financialRecords={financialRecords}
              visitorRecords={visitorRecords}
              loading={reportLoading}
              canViewFinance={canViewFinancialRecords}
            />
          ) : activePage === "Visitors" ? (
            <VisitorsPage
              db={db}
              user={user}
              profile={profile}
              workspaceId={workspaceId}
              settings={churchSettings}
              branches={branches}
              branchesLoading={branchesLoading}
              branchesError={branchesError}
            />
          ) : activePage === "Settings" ? (
            <ChurchSettingsPage db={db} user={user} profile={profile} workspaceId={workspaceId} settings={churchSettings} settingsError={settingsError} />
          ) : activePage === "SMS portal" ? (
            <ModuleStatusPage page={activePage} />
          ) : activePage === "Dashboard" ? (
            <>
              <section className="welcome-row">
                <div>
                  <span className="eyebrow"><Sparkles size={13} /> {isNationalAccess ? "NATIONAL OVERSIGHT" : isBranchAccess ? "BRANCH COMMUNITY" : "REGIONAL OFFICE"}</span>
                  <h1>Good day{profile.displayName ? `, ${profile.displayName.split(" ")[0]}` : ""} <span className="wave">✦</span></h1>
                  <p>{isNationalAccess
                    ? "Oversee Regional access and monitor ministry activity across all regions."
                    : isBranchAccess
                      ? `Manage members and ministry activity in ${profile.branch || "your branch"}.`
                      : `Manage branches and support their ministry activity across ${profile.region || "your region"}.`}</p>
                </div>
                {canEdit && <button className="button button-primary" onClick={handleOpenNewMemberForm}><Plus size={17} /> Add a member</button>}
              </section>
              {isRegionalAccess && canManageUsers && accessRequestsError && (
                  <div className="notice-error" role="alert">{accessRequestsError}</div>
              )}
              <section className="quick-actions-section" aria-label="Dashboard quick actions">
                <div className="quick-actions-heading">
                  <div><h2>Quick actions</h2><p>Pick up where your ministry needs you.</p></div>
                </div>
                <div className="quick-actions-grid">
                  {isRegionalAccess ? (
                    <>
                      <button className="quick-action-card quick-action-card-blue" onClick={() => setActivePage("Regions & branches")}>
                        <span className="quick-action-icon quick-action-blue"><Building2 size={18} /></span>
                        <span><strong>Branches</strong><small>Manage branches in {profile.region || "your region"}</small></span>
                        <ArrowUpRight size={15} className="quick-action-arrow" />
                      </button>
                      <button
                        className="quick-action-card quick-action-card-blue"
                        onClick={() => { setFocusService((current) => current + 1); setActivePage("Attendance"); }}
                        disabled={!canManageChurchRecords}
                        title={!canManageChurchRecords ? "Your role cannot record branch attendance" : undefined}
                      >
                        <span className="quick-action-icon quick-action-blue"><CalendarCheck2 size={18} /></span>
                        <span><strong>Branch attendance</strong><small>Record participation at Regional events</small></span>
                        <ArrowUpRight size={15} className="quick-action-arrow" />
                      </button>
                      <button
                        className="quick-action-card quick-action-card-yellow"
                        onClick={() => setActivePage("Visitors")}
                        disabled={!canManageChurchRecords}
                        title={!canManageChurchRecords ? "Your role cannot schedule branch visits" : undefined}
                      >
                        <span className="quick-action-icon quick-action-yellow"><CalendarDays size={18} /></span>
                        <span><strong>Schedule branch visit</strong><small>Alert a Branch workspace in-app</small></span>
                        <ArrowUpRight size={15} className="quick-action-arrow" />
                      </button>
                      {canManageUsers && (
                        <button className="quick-action-card quick-action-card-red" onClick={() => setActivePage("Manage users")}>
                          <span className="quick-action-icon quick-action-red"><UserPlus size={18} /></span>
                          <span><strong>Branch access requests</strong><small>{accessRequestsLoading ? "Checking requests…" : `${accessRequests.length} pending approval${accessRequests.length === 1 ? "" : "s"}`}</small></span>
                          <ArrowUpRight size={15} className="quick-action-arrow" />
                        </button>
                      )}
                      <button
                        className="quick-action-card quick-action-card-amber"
                        onClick={() => setActivePage("Finance")}
                        disabled={!canViewFinancialRecords}
                        title={!canViewFinancialRecords ? "Finance access is limited to church administrators" : undefined}
                      >
                        <span className="quick-action-icon quick-action-amber"><CircleDollarSign size={18} /></span>
                        <span><strong>Branch finances</strong><small>Record income or expenses by branch</small></span>
                        <ArrowUpRight size={15} className="quick-action-arrow" />
                      </button>
                      <button className="quick-action-card quick-action-card-red" onClick={() => setActivePage("Fundraising")}>
                        <span className="quick-action-icon quick-action-red"><HandCoins size={18} /></span>
                        <span><strong>Fundraising</strong><small>Set regional campaigns and branch targets</small></span>
                        <ArrowUpRight size={15} className="quick-action-arrow" />
                      </button>
                    </>
                  ) : (
                    <>
                  <button
                    className="quick-action-card quick-action-card-blue"
                    onClick={isNationalAccess
                      ? () => setActivePage("Manage users")
                      : isRegionalAccess
                        ? () => setActivePage("Regions & branches")
                        : handleOpenNewMemberForm}
                    disabled={isNationalAccess ? !canManageUsers : isRegionalAccess ? !canManageChurchRecords : !canEdit}
                    title={isNationalAccess && !canManageUsers
                      ? "Regional access management is limited to National Super Administrators"
                      : isBranchAccess && !canEdit
                        ? "Your role cannot add members"
                        : undefined}
                  >
                    <span className="quick-action-icon quick-action-blue">{isBranchAccess ? <Plus size={18} /> : isNationalAccess ? <UserPlus size={18} /> : <Building2 size={18} />}</span>
                    <span>
                      <strong>{isNationalAccess ? "Manage regional access" : isRegionalAccess ? "Manage branches" : "Add member"}</strong>
                      <small>{isNationalAccess ? "Approve and support Regional teams" : isRegionalAccess ? `Add branches in ${profile.region || "your region"}` : "Register someone new"}</small>
                    </span>
                    <ArrowUpRight size={15} className="quick-action-arrow" />
                  </button>
                  <button
                      className="quick-action-card quick-action-card-amber"
                      onClick={() => setActivePage("Finance")}
                      disabled={!canViewFinancialRecords}
                      title={!canViewFinancialRecords ? "Finance access is limited to church administrators" : undefined}
                    >
                      <span className="quick-action-icon quick-action-amber"><CircleDollarSign size={18} /></span>
                      <span>
                        <strong>{isRegionalAccess ? "Record branch finances" : "Record Finance"}</strong>
                        <small>{isRegionalAccess ? "Assign income or expenses to a branch" : "Welfare, dues, income or expense"}</small>
                      </span>
                      <ArrowUpRight size={15} className="quick-action-arrow" />
                    </button>
                  <button
                      className="quick-action-card quick-action-card-blue"
                      onClick={() => { setFocusService((current) => current + 1); setActivePage("Attendance"); }}
                      disabled={!canManageAttendance}
                      title={!canManageAttendance ? isBranchAccess
                        ? "Your role cannot record attendance"
                        : "Only Branch accounts can record attendance" : undefined}
                    >
                      <span className="quick-action-icon quick-action-blue"><CalendarCheck2 size={18} /></span>
                      <span><strong>New Service</strong><small>Start an attendance record</small></span>
                      <ArrowUpRight size={15} className="quick-action-arrow" />
                    </button>
                  <button
                      className="quick-action-card quick-action-card-red"
                      onClick={() => setActivePage("SMS portal")}
                    >
                      <span className="quick-action-icon quick-action-red"><MessageCircle size={18} /></span>
                      <span><strong>Send SMS</strong><small>Open the SMS portal</small></span>
                      <ArrowUpRight size={15} className="quick-action-arrow" />
                    </button>
                  <button
                    className="quick-action-card quick-action-card-yellow"
                    onClick={() => setActivePage("Regions & branches")}
                  >
                    <span className="quick-action-icon quick-action-yellow"><Building2 size={18} /></span>
                    <span>
                      <strong>{isNationalAccess ? "Regional overview" : isBranchAccess ? "My branch" : "Manage branches"}</strong>
                      <small>{isNationalAccess ? "Monitor activity across regions" : isBranchAccess ? "Open your branch workspace" : "Organize branches in your region"}</small>
                    </span>
                    <ArrowUpRight size={15} className="quick-action-arrow" />
                  </button>
                  <button
                    className="quick-action-card quick-action-card-red"
                    onClick={() => setActivePage("Fundraising")}
                  >
                    <span className="quick-action-icon quick-action-red"><HandCoins size={18} /></span>
                    <span><strong>Fundraising</strong><small>View group targets and contributions</small></span>
                    <ArrowUpRight size={15} className="quick-action-arrow" />
                  </button>
                    </>
                  )}
                </div>
              </section>
              <section className="stat-grid" aria-label="Church statistics">
                <StatCard
                  label={isRegionalAccess ? "Managed branches" : "Total members"}
                  value={isRegionalAccess ? (branchesLoading ? "…" : branches.length) : (membersLoading ? "…" : members.length)}
                  note={isRegionalAccess ? "Registered in your region" : "Registered in your church"}
                  icon={isRegionalAccess ? Building2 : Users}
                  tone="blue"
                />
                <StatCard label="Total visitors" value={visitorsLoading ? "…" : visitorRecords.length} note="All recorded visitors" icon={Users} tone="red" />
                <StatCard
                    label="Total income"
                    value={canViewFinancialRecords ? (financialLoading ? "…" : formatGhs(dashboardAnalytics.totalIncome)) : "Private"}
                    note={canViewFinancialRecords ? "Recorded in your access scope" : "Finance access restricted"}
                    icon={CircleDollarSign}
                    tone="amber"
                  />
                <StatCard
                    label="Total expenses"
                    value={canViewFinancialRecords ? (financialLoading ? "…" : formatGhs(dashboardAnalytics.totalExpenses)) : "Private"}
                    note={canViewFinancialRecords ? "Recorded in your access scope" : "Finance access restricted"}
                    icon={CircleDollarSign}
                    tone="red"
                  />
              </section>

              <section className={`overview-grid${isRegionalAccess ? " regional-dashboard-overview-grid" : ""}`}>
                  <FinancialOverviewChart
                    data={dashboardAnalytics.financeByMonth}
                    canView={canViewFinancialRecords}
                    loading={financialLoading}
                  />
                    {!isRegionalAccess && <AttendanceTrendChart data={dashboardAnalytics.attendanceByMonth} loading={attendanceLoading} />}
                </section>

              <section className={`overview-grid dashboard-lower-grid${isRegionalAccess ? " regional-dashboard-lower-grid" : ""}`}>
                  {!isRegionalAccess && <UpcomingBirthdaysPanel birthdays={dashboardAnalytics.birthdays} loading={membersLoading} />}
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
                {isBranchAccess && <BranchVisitAlerts db={db} user={user} profile={profile} workspaceId={workspaceId} />}
              </section>

              {!isRegionalAccess && (
                <AbsenteeMonitoring
                  members={visibleMembers}
                  attendanceEvents={attendanceEvents}
                  loading={membersLoading || attendanceLoading}
                  canExport={canEdit}
                  onViewMember={handleViewMember}
                  />
              )}

              {!isRegionalAccess && <section className="panel register-panel">
                <div className="panel-heading register-heading">
                  <div><h2>Recently added members</h2><p>Welcome to our newest church members</p></div>
                  <button className="text-button" onClick={() => setActivePage("Membership")}>View membership <ArrowUpRight size={15} /></button>
                </div>
                <MemberTable
                  members={[...visibleMembers].sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)).slice(0, 5)}
                  duesGroups={churchSettings.duesGroups}
                  loading={membersLoading || (canViewFinancialRecords && !activityRecordsReady)}
                  compact
                  canEdit={canEdit}
                  onOpenProfile={handleOpenMemberProfile}
                  onAssignGroup={handleAssignGroup}
                  onAssignSabbathClass={handleAssignSabbathClass}
                  onUpdateMemberStatus={handleUpdateMemberStatus}
                />
              </section>}
            </>
          ) : (
            <>
              <section className="welcome-row members-welcome">
                <div>
                  <span className="eyebrow">{isNationalAccess ? "NATIONAL MEMBERSHIP OVERSIGHT" : isRegionalAccess ? "BRANCH MEMBERSHIP WORKSPACE" : "YOUR CHURCH COMMUNITY"}</span>
                  <h1>{isRegionalAccess
                    ? regionalBranchWorkspace
                      ? `${regionalBranchWorkspace} members`
                      : "Choose a branch workspace"
                    : "Membership register"}</h1>
                  <p>{isRegionalAccess
                    ? regionalBranchWorkspace
                      ? "Read-only branch membership view. Branch administrators manage member records."
                      : "Regional access manages branches. Open a branch workspace to view its members."
                    : isNationalAccess
                      ? "Read-only network register. Branch administrators manage member records."
                      : "Manage church members, age groups, and church affiliations."}</p>
                </div>
                {canEdit && <button className="button button-primary" onClick={handleOpenNewMemberForm}><Plus size={17} /> Add a member</button>}
                {isRegionalAccess && (
                  <button className="button button-quiet" onClick={() => setActivePage("Regions & branches")}>
                    {regionalBranchWorkspace ? "Switch branch" : "Choose a branch"}
                  </button>
                )}
              </section>
              {isRegionalAccess && !regionalBranchWorkspace && (
                <div className="notice-warning" role="status">
                  Regional accounts manage branches, not member records. Select Members on a branch to view that branch’s membership register.
                </div>
              )}
              {legacyGroupCount > 0 && activePage === "Membership" && (
                <div className="notice-warning">
                  {legacyGroupCount} existing {legacyGroupCount === 1 ? "member has" : "members have"} an older group category. Their records are preserved; assign each member a current church group below.
                </div>
              )}
              {memberNotice && <div className="team-success member-notice" role="status">{memberNotice}</div>}
              {(!isRegionalAccess || regionalBranchWorkspace) && (
                <>
              <MembershipOverview
                analytics={membershipAnalytics}
                attendanceEvents={attendanceEvents}
                loading={membersLoading || (canViewFinancialRecords && !activityRecordsReady)}
                onOpenProfile={handleOpenMemberProfile}
              />
              <section className="membership-stat-grid" aria-label="Member status totals">
                <StatCard label="Total students" value={membersLoading ? "…" : memberStatusTotals.students} note="Members marked as students" icon={BookOpen} tone="blue" />
                <StatCard label="Total workers" value={membersLoading ? "…" : memberStatusTotals.workers} note="Members marked as workers" icon={Briefcase} tone="green" />
                <StatCard label="Total apprentices" value={membersLoading ? "…" : memberStatusTotals.apprentices} note="Members marked as apprentices" icon={Wrench} tone="amber" />
              </section>
              <section className="panel members-panel">
                <div className="directory-print-heading">
                  <strong>KAMOG · Church member directory</strong>
                  <span>Printed {new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "long", year: "numeric" }).format(new Date())}</span>
                </div>
                <div className="member-toolbar">
                  <div className="search-box"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, branch, community…" aria-label="Search members" /></div>
                  <span className="result-count">{filteredMembers.length} {filteredMembers.length === 1 ? "member" : "members"}</span>
                  {canEdit && (
                    <div className="directory-actions">
                      <button className="button button-quiet directory-action" onClick={() => exportMembersCsv(filteredMembers, churchSettings.duesGroups)} disabled={membersLoading || !filteredMembers.length}><Download size={14} /> Export CSV</button>
                      <button className="button button-quiet directory-action" onClick={() => window.print()} disabled={membersLoading || !filteredMembers.length}><Printer size={14} /> Print / PDF</button>
                    </div>
                  )}
                </div>
                <details className="member-filter-panel">
                  <summary>
                    <span>Filter members</span>
                    {activeMemberFilterCount > 0 && <span className="member-filter-count">{activeMemberFilterCount} active</span>}
                  </summary>
                  <div className="member-filter-content">
                    {MEMBER_DIRECTORY_FILTER_FIELDS.map(({ key, label }) => (
                      <label className="member-filter-control" key={key}>
                        <span>{label}</span>
                        <select
                          value={memberFilters[key]}
                          onChange={(event) => setMemberFilters((current) => ({
                            ...current,
                            [key]: event.target.value,
                          }))}
                        >
                          <option value="">All</option>
                          {memberDirectoryFilterOptions[key].map((option) => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                          ))}
                        </select>
                        <ChevronDown size={14} />
                      </label>
                    ))}
                    <label className="member-filter-control">
                      <span>Member tags</span>
                      <select
                        value={memberFilters.memberTag}
                        onChange={(event) => setMemberFilters((current) => ({
                          ...current,
                          memberTag: event.target.value,
                        }))}
                      >
                        <option value="">All</option>
                        {MEMBER_STATUSES.map(({ field, label }) => <option key={field} value={field}>{label}</option>)}
                        <option value={NO_MEMBER_TAGS_FILTER_VALUE}>No tags</option>
                      </select>
                      <ChevronDown size={14} />
                    </label>
                    <div className="member-age-filter">
                      <span>Age range</span>
                      <input
                        aria-label="Minimum age"
                        type="number"
                        min="0"
                        max="120"
                        step="1"
                        placeholder="Min"
                        value={memberFilters.ageMin}
                        onChange={(event) => setMemberFilters((current) => ({
                          ...current,
                          ageMin: event.target.value,
                        }))}
                      />
                      <input
                        aria-label="Maximum age"
                        type="number"
                        min="0"
                        max="120"
                        step="1"
                        placeholder="Max"
                        value={memberFilters.ageMax}
                        onChange={(event) => setMemberFilters((current) => ({
                          ...current,
                          ageMax: event.target.value,
                        }))}
                      />
                    </div>
                    {memberFilters.ageMin !== "" &&
                      memberFilters.ageMax !== "" &&
                      Number(memberFilters.ageMin) > Number(memberFilters.ageMax) && (
                        <p className="member-filter-error" role="alert">Minimum age must not be greater than maximum age.</p>
                      )}
                    <button
                      type="button"
                      className="button button-quiet member-filter-clear"
                      disabled={!activeMemberFilterCount}
                      onClick={() => setMemberFilters({ ...EMPTY_MEMBER_FILTERS })}
                    >
                      Clear filters
                    </button>
                  </div>
                </details>
                <MemberTable
                  members={filteredMembers}
                  duesGroups={churchSettings.duesGroups}
                  loading={membersLoading || (canViewFinancialRecords && !activityRecordsReady)}
                  canEdit={canEdit}
                  onOpenProfile={handleOpenMemberProfile}
                  onAssignGroup={handleAssignGroup}
                  onAssignSabbathClass={handleAssignSabbathClass}
                  onUpdateMemberStatus={handleUpdateMemberStatus}
                  onEditMember={handleEditMember}
                  onDeleteMember={handleDeleteMember}
                  canDelete={canDeleteMembers}
                  loadingEditMemberId={loadingEditMemberId}
                  updatingMemberId={updatingMemberId}
                />
              </section>
                </>
              )}
            </>
          )}
          <footer className="page-footer"><span>Made with care for your church community</span><span>KAMOG <i>·</i> Church management</span></footer>
        </div>
      </main>
      {showForm && (
        <MemberForm
          onClose={handleCloseMemberForm}
          onSave={(form) => handleSaveMember(form, editingMember)}
          saving={saving}
          error={formError}
          departments={churchSettings.departments}
          duesGroups={churchSettings.duesGroups}
          member={editingMember}
          privateContacts={editingPrivateContacts}
          profile={profile}
          branches={branches}
        />
      )}
      {selectedMember && ["Dashboard", "Membership"].includes(activePage) && (
        <MemberProfileDialog
          member={selectedMember}
          duesGroups={churchSettings.duesGroups}
          privateContacts={privateMemberContacts}
          privateContactsLoading={privateContactsLoading}
          privateContactsError={privateContactsError}
          attendanceEvents={attendanceEvents}
          financialRecords={financialRecords}
          financialLoading={financialLoading}
          financeCategories={churchSettings.financeCategories}
          financialTarget={memberFinancialTarget}
          financialTargetLoading={memberFinancialTargetLoading}
          savingFinancialTargets={savingFinancialTargets}
          canManageFinances={canManageMemberFinancialTargets}
          canViewFinancialHistory={canViewFinancialRecords}
          canEdit={canEdit}
          updating={updatingMemberId === selectedMember.id}
          error={dataError}
          notice={memberNotice}
          savingContacts={updatingMemberId === selectedMember.id}
          onClose={() => setSelectedMemberId("")}
          onUpdateMemberStatus={handleUpdateMemberStatus}
          onSavePrivateContacts={handleSavePrivateContacts}
          onSaveFinancialTargets={handleSaveMemberFinancialTargets}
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
  duesGroups = [],
  compact = false,
  canEdit = false,
  onAssignGroup,
  onAssignSabbathClass,
  onUpdateMemberStatus,
  onEditMember,
  onDeleteMember,
  canDelete = false,
  loadingEditMemberId = "",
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
        <thead><tr><th>MEMBER</th><th>MEMBER TAGS</th><th>MEMBERSHIP</th><th>AGE GROUP</th><th>CHURCH AFFILIATION</th><th>SABBATH CLASS</th><th>DUES GROUP</th><th>GROUP LEADER</th><th className="member-extra-column">POSITION</th><th className="member-extra-column">PROGRAM</th><th className="member-extra-column">EDUCATION LEVEL</th><th className="member-extra-column">MARITAL STATUS</th><th className="member-extra-column">EMPLOYMENT</th><th className="member-extra-column">OCCUPATION</th><th className="member-extra-column">CHURCH STATUS</th><th>BRANCH / DEPARTMENT</th><th>COMMUNITY</th><th>AGE</th>{!compact && <th className="member-actions-column">ACTIONS</th>}</tr></thead>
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
              <td>{getMemberAffiliation(member) || "—"}</td>
              <td>
                {getMemberGroup(member) === "Sabbath school" ||
                (getMemberGroup(member) === "YoKA" && getMemberAffiliation(member) === "Sabbath school") ? (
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
              <td>{getMemberDuesGroup(member, duesGroups)?.name || "—"}</td>
              <td>{getMemberDuesGroup(member, duesGroups)?.leader || "—"}</td>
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
              {!compact && (
                <td className="member-actions-column">
                  <div className="member-row-actions">
                    <button
                      type="button"
                      className="member-row-action"
                      onClick={() => onOpenProfile(member)}
                      aria-label={`View ${memberName(member)}`}
                      title="View member"
                    >
                      <Eye size={15} />
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        className="member-row-action"
                        onClick={() => onEditMember(member)}
                        disabled={Boolean(loadingEditMemberId) || updatingMemberId === member.id}
                        aria-label={`Edit ${memberName(member)}`}
                        title={loadingEditMemberId === member.id ? "Opening member…" : "Edit member"}
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        className="member-row-action member-row-action-danger"
                        onClick={() => onDeleteMember(member)}
                        disabled={loadingEditMemberId === member.id || updatingMemberId === member.id}
                        aria-label={`Delete ${memberName(member)}`}
                        title="Delete member"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {!compact && <div className="table-footer"><span>Showing {members.length} {members.length === 1 ? "member" : "members"}</span><span><ArrowDownRight size={14} /> Changes update automatically</span></div>}
    </div>
  );
}
