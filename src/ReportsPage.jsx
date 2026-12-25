import { useEffect, useMemo, useState } from "react";
import { onSnapshot } from "firebase/firestore";
import { Download, FileText, Printer } from "lucide-react";
import { DEFAULT_CHURCH_SETTINGS } from "./churchSettings.js";
import { accessCollection, isBranchProfile } from "./workspace.js";

const REPORT_TABS = ["Membership", "Attendance", "Finance", "Visitors", "Follow-up"];
const FINANCE_ROLES = new Set(["super_admin", "church_admin"]);
const FOLLOW_UP_ROLES = new Set([
  "super_admin",
  "church_admin",
  "education_coordinator",
  "data_entry_officer",
]);
const MARKS = ["present", "late", "absent", "excused"];

function memberName(member) {
  return [member.firstName, member.middleName, member.surname].filter(Boolean).join(" ");
}

function memberGroup(member) {
  const age = memberAge(member.dateOfBirth);
  if (age !== "") {
    if (age >= 4 && age <= 14) return "Sabbath school";
    if (age >= 15 && age <= 35) return "YoKA";
    if (age >= 36) return "Main Stream";
  }
  if (["Safo class", "Rhoda class", "Samuel class"].includes(member.category)) return "Sabbath school";
  if (member.category === "Mainstream church") return "Main Stream";
  if (member.category?.toLocaleLowerCase() === "yoka") return "YoKA";
  return member.category || "Unassigned";
}

function memberAffiliation(member) {
  const age = memberAge(member.dateOfBirth);
  if (age >= 15 && age <= 35) {
    if (["Sabbath school", "Main Stream"].includes(member.churchAffiliation)) {
      return member.churchAffiliation;
    }
    if (["Safo class", "Rhoda class", "Samuel class"].includes(member.sabbathClass)) return "Sabbath school";
    if (member.category === "Mainstream church" || member.category === "Main Stream") return "Main Stream";
    return "Unassigned";
  }
  if (age >= 4 && age <= 14) return "Sabbath school";
  if (age >= 36) return "Main Stream";
  if (["Safo class", "Rhoda class", "Samuel class"].includes(member.category)) return "Sabbath school";
  if (member.category === "Mainstream church") return "Main Stream";
  return member.category === "Main Stream" ? "Main Stream" : "Unassigned";
}

function memberAge(dateOfBirth) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth || "");
  if (!parts) return "";
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const today = new Date();
  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
  return age >= 0 ? age : "";
}

function memberDuesGroup(member, duesGroups) {
  return duesGroups.find((group) => group.id === member.duesGroupId) || null;
}

function localCreatedDate(member) {
  const value = member.membershipDate || member.createdAt?.toDate?.()?.toISOString?.().slice(0, 10) || "";
  return typeof value === "string" ? value.slice(0, 10) : "";
}

function money(pesewas) {
  return new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency: "GHS",
    minimumFractionDigits: 2,
  }).format((pesewas || 0) / 100);
}

function exportCsv(columns, rows, tab) {
  const quote = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const contents = [
    columns.map(([, label]) => label),
    ...rows.map((row) => columns.map(([key]) => row[key])),
  ].map((line) => line.map(quote).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff", contents], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `kamog-${tab.toLowerCase().replace(/\s+/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function ReportsPage({
  db,
  profile,
  workspaceId = "",
  settings = DEFAULT_CHURCH_SETTINGS,
  members,
  attendanceEvents,
  financialRecords,
  visitorRecords,
  loading,
  canViewFinance,
}) {
  const [activeTab, setActiveTab] = useState("Membership");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [interactions, setInteractions] = useState([]);
  const [interactionsLoading, setInteractionsLoading] = useState(false);
  const [interactionsError, setInteractionsError] = useState("");
  const branchScoped = isBranchProfile(profile);
  const canViewFollowUps = FOLLOW_UP_ROLES.has(profile?.role);
  const canViewFinanceRecords = canViewFinance && FINANCE_ROLES.has(profile?.role);
  const canExport = activeTab === "Finance"
    ? canViewFinanceRecords
    : activeTab === "Follow-up"
      ? canViewFollowUps
      : FOLLOW_UP_ROLES.has(profile?.role);

  useEffect(() => {
    if (activeTab !== "Follow-up" || !canViewFollowUps || !db) {
      setInteractions([]);
      setInteractionsLoading(false);
      return undefined;
    }
    setInteractionsLoading(true);
    setInteractionsError("");
    return onSnapshot(
      accessCollection(db, "visitor_interactions", profile, branchScoped ? { branchField: "branch" } : {}),
      (snapshot) => {
        setInteractions(snapshot.docs.map((record) => ({ id: record.id, ...record.data() })));
        setInteractionsLoading(false);
      },
      (error) => {
        setInteractionsError(`Could not load follow-up reports: ${error.message}`);
        setInteractionsLoading(false);
      },
    );
  }, [activeTab, canViewFollowUps, db, profile, workspaceId, branchScoped]);

  const visitorById = useMemo(
    () => new Map(visitorRecords.map((visitor) => [visitor.id, visitor])),
    [visitorRecords],
  );
  const report = useMemo(() => {
    const attendanceRangeValid = !dateFrom || !dateTo || dateFrom <= dateTo;
    const rangeFilter = (date) =>
      (!dateFrom || !date || date >= dateFrom) &&
      (!dateTo || !date || date <= dateTo) &&
      attendanceRangeValid;
    if (activeTab === "Membership") {
      return {
        columns: [
          ["memberId", "Member ID"], ["name", "Member"], ["group", "Age group"],
          ["affiliation", "Church affiliation"], ["gender", "Gender"], ["age", "Age"], ["department", "Department"],
          ["duesGroup", "Dues group"], ["duesLeader", "Group leader"],
          ["status", "Membership status"], ["date", "Registration date"],
        ],
        rows: members.map((member) => ({
          memberId: member.memberId || "",
          name: memberName(member),
          group: memberGroup(member),
          affiliation: memberAffiliation(member),
          duesGroup: memberDuesGroup(member, settings.duesGroups)?.name || "Unassigned",
          duesLeader: memberDuesGroup(member, settings.duesGroups)?.leader || "Unassigned",
          gender: member.gender || "Not recorded",
          age: memberAge(member.dateOfBirth),
          department: member.department || "Not recorded",
          status: member.membershipStatus || "Not recorded",
          date: localCreatedDate(member),
        })),
      };
    }
    if (activeTab === "Attendance") {
      const events = attendanceEvents.filter((event) => rangeFilter(event.date));
      return {
        columns: [
          ["name", "Member"], ["group", "Age group"], ["present", "Present"],
          ["late", "Late"], ["absent", "Absent"], ["excused", "Excused"], ["rate", "Attendance rate"],
        ],
        rows: members.map((member) => {
          const counts = events.reduce((result, event) => {
            const status = event.memberMarks?.[member.id];
            if (MARKS.includes(status)) result[status] += 1;
            return result;
          }, { present: 0, late: 0, absent: 0, excused: 0 });
          const marked = counts.present + counts.late + counts.absent + counts.excused;
          return {
            name: memberName(member),
            group: memberGroup(member),
            ...counts,
            rate: marked ? `${Math.round(((counts.present + counts.late) / marked) * 100)}%` : "No attendance",
          };
        }),
      };
    }
    if (activeTab === "Finance") {
      return {
        columns: [
          ["date", "Date"], ["category", "Category"], ["direction", "Direction"],
          ["paymentMethod", "Payment method"], ["memberName", "Member"],
          ["description", "Description"], ["amount", "Amount (GHS)"],
        ],
        rows: [...financialRecords].sort((a, b) => (b.date || "").localeCompare(a.date || "")).map((record) => ({
          date: record.date || "",
          category: record.category || record.type || "Other",
          direction: record.type === "expense" || record.type === "welfare_support" ? "Expense" : "Income",
          paymentMethod: record.paymentMethod || "Not specified",
          memberName: record.memberName || "Not linked",
          description: record.description || "",
          amount: money(record.amountPesewas),
        })),
      };
    }
    if (activeTab === "Visitors") {
      return {
        columns: [
          ["date", "Visit date"], ["name", "Visitor"], ["status", "Follow-up status"],
          ["service", "Service"], ["community", "Community"], ["consent", "Contact consent"],
        ],
        rows: [...visitorRecords].sort((a, b) => (b.visitDate || "").localeCompare(a.visitDate || "")).map((visitor) => ({
          date: visitor.visitDate || "",
          name: [visitor.firstName, visitor.surname].filter(Boolean).join(" "),
          status: visitor.status || "New",
          service: visitor.service || "",
          community: visitor.community || "",
          consent: visitor.consentToContact ? "Yes" : "No",
        })),
      };
    }
    return {
      columns: [
        ["date", "Date"], ["visitor", "Visitor"], ["type", "Interaction"],
        ["summary", "Summary"],
      ],
      rows: [...interactions].sort((a, b) => (b.date || "").localeCompare(a.date || "")).map((interaction) => {
        const visitor = visitorById.get(interaction.visitorId);
        return {
          date: interaction.date || "",
          visitor: visitor ? [visitor.firstName, visitor.surname].filter(Boolean).join(" ") : "Visitor record unavailable",
          type: interaction.type || "",
          summary: interaction.summary || "",
        };
      }),
    };
  }, [
    activeTab,
    attendanceEvents,
    dateFrom,
    dateTo,
    financialRecords,
    interactions,
    members,
    settings.duesGroups,
    visitorById,
    visitorRecords,
  ]);
  const validRange = !dateFrom || !dateTo || dateFrom <= dateTo;
  const filteredRows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return report.rows.filter((row) => {
      const date = row.date || "";
      const hasDateFilter = Boolean(dateFrom || dateTo);
      const matchesDate = validRange && (
        activeTab === "Attendance" ||
        !hasDateFilter ||
        (Boolean(date) && (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo))
      );
      const matchesText = !query || Object.values(row).some((value) =>
        String(value ?? "").toLocaleLowerCase().includes(query),
      );
      return matchesDate && matchesText;
    });
  }, [activeTab, report, search, dateFrom, dateTo, validRange]);
  const restricted = (activeTab === "Finance" && !canViewFinanceRecords) ||
    (activeTab === "Follow-up" && !canViewFollowUps);

  return (
    <>
      <section className="welcome-row members-welcome">
        <div>
          <span className="eyebrow"><FileText size={13} /> CHURCH REPORTS</span>
          <h1>Reports</h1>
          <p>Filter and export membership, attendance, finance, and visitor reports.</p>
        </div>
      </section>
      <section className="panel report-panel">
        <div className="report-toolbar">
          <div className="report-tabs" role="tablist" aria-label="Report type">
            {REPORT_TABS.map((tab) => (
              <button
                key={tab}
                role="tab"
                aria-selected={activeTab === tab}
                className={activeTab === tab ? "report-tab report-tab-active" : "report-tab"}
                onClick={() => setActiveTab(tab)}
              >
                {tab}
              </button>
            ))}
          </div>
          <div className="report-filter-controls">
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search this report" aria-label="Search report rows" />
            <label>From<input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} /></label>
            <label>To<input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} /></label>
            <button className="report-action-button" disabled={!canExport || restricted || loading || (activeTab === "Follow-up" && interactionsLoading) || !filteredRows.length} onClick={() => exportCsv(report.columns, filteredRows, activeTab)}><Download size={14} /> CSV</button>
            <button className="report-action-button" disabled={!canExport || restricted || !filteredRows.length} onClick={() => window.print()}><Printer size={14} /> Print / PDF</button>
          </div>
        </div>
        <div className="report-summary-row" aria-label="Report summary">
          <span className="report-summary-chip report-summary-chip-green">
            <FileText size={13} /> <strong>{activeTab}</strong> report
          </span>
          <span className="report-summary-chip">
            <strong>{loading ? "…" : filteredRows.length}</strong> {filteredRows.length === 1 ? "record" : "records"} in view
          </span>
          <span className="report-summary-chip">
            <strong>{dateFrom || dateTo ? `${dateFrom || "Any date"} → ${dateTo || "Any date"}` : "All available dates"}</strong>
          </span>
        </div>
        <div className="report-print-heading"><strong>{activeTab} report</strong><span>{dateFrom || dateTo ? `${dateFrom || "Any date"} – ${dateTo || "Any date"}` : "All available dates"}</span></div>
        {!canExport && !restricted && <p className="report-permission-note">Your role can view this report but cannot export it.</p>}
        {!validRange && <div className="notice-error" role="alert">The start date must be on or before the end date.</div>}
        {restricted ? (
          <div className="management-empty">{activeTab === "Finance"
            ? "Financial reports are restricted to Super Administrators and Church Administrators."
            : "Follow-up history is limited to authorized church record managers."}</div>
        ) : interactionsError && activeTab === "Follow-up" ? (
          <div className="notice-error" role="alert">{interactionsError}</div>
        ) : loading || (activeTab === "Follow-up" && interactionsLoading) ? (
          <div className="table-state">Loading report data…</div>
        ) : filteredRows.length ? (
          <div className="table-scroll report-table-scroll">
            <table className="member-table report-table">
              <thead><tr>{report.columns.map(([, label]) => <th key={label}>{label.toUpperCase()}</th>)}</tr></thead>
              <tbody>{filteredRows.map((row, index) => (
                <tr key={`${activeTab}-${index}`}>
                  {report.columns.map(([key]) => <td key={key}>{row[key] || "—"}</td>)}
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <div className="management-empty">No records match this report and its filters.</div>}
        <footer className="report-footer">{restricted ? "Access limited by role." : `${filteredRows.length} ${filteredRows.length === 1 ? "record" : "records"} shown`}</footer>
      </section>
    </>
  );
}
