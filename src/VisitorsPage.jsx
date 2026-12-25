import { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { CalendarDays, MapPin, Plus, Search, Users } from "lucide-react";
import { DEFAULT_CHURCH_SETTINGS } from "./churchSettings.js";
import { accessCollection, isBranchProfile, withWorkspace } from "./workspace.js";

const WRITER_ROLES = new Set([
  "super_admin",
  "church_admin",
  "education_coordinator",
  "data_entry_officer",
]);
const VISITOR_STATUSES = ["New", "In progress", "Converted", "Lost"];
const INTERACTION_TYPES = ["Phone call", "Visit", "SMS", "Other"];

function todayString() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

function Field({ label, children, required = false }) {
  return (
    <label className="field">
      <span>{label}{required && <b> *</b>}</span>
      {children}
    </label>
  );
}

export default function VisitorsPage({ db, user, profile, workspaceId = "", settings = DEFAULT_CHURCH_SETTINGS }) {
  const [visitors, setVisitors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [visitorSearch, setVisitorSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [selectedVisitorId, setSelectedVisitorId] = useState("");
  const [interactions, setInteractions] = useState([]);
  const [interactionsLoading, setInteractionsLoading] = useState(false);
  const [interactionSaving, setInteractionSaving] = useState(false);
  const [interactionError, setInteractionError] = useState("");
  const [interactionForm, setInteractionForm] = useState({
    date: todayString(),
    type: "Phone call",
    summary: "",
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    firstName: "",
    surname: "",
    phone: "",
    community: "",
    visitDate: todayString(),
    service: "",
    followUp: "",
    consentToContact: false,
  });
  const canWrite = WRITER_ROLES.has(profile?.role);
  const branchScoped = isBranchProfile(profile);
  const filteredVisitors = useMemo(() => {
    const search = visitorSearch.trim().toLowerCase();
    return [...visitors]
      .filter((visitor) => {
        const status = visitor.status || "New";
        const matchesStatus = statusFilter === "All statuses" || status === statusFilter;
        const matchesSearch = !search || [
          visitor.firstName,
          visitor.surname,
          visitor.community,
          visitor.service,
        ].some((value) => String(value || "").toLowerCase().includes(search));
        return matchesStatus && matchesSearch;
      })
      .sort((a, b) => (b.visitDate || "").localeCompare(a.visitDate || ""));
  }, [visitors, visitorSearch, statusFilter]);
  const selectedVisitor = visitors.find((visitor) => visitor.id === selectedVisitorId);
  const statusCounts = VISITOR_STATUSES.reduce((counts, status) => {
    counts[status] = visitors.filter((visitor) => (visitor.status || "New") === status).length;
    return counts;
  }, {});
  const sortedInteractions = useMemo(
    () => [...interactions].sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    [interactions],
  );

  useEffect(() => {
    if (!db || !user) return undefined;
    setLoading(true);
    return onSnapshot(
      accessCollection(db, "visitors", profile, branchScoped ? { branchField: "branch" } : {}),
      (snapshot) => {
        setVisitors(snapshot.docs.map((record) => ({
          id: record.id,
          ...record.data(),
        })));
        setLoading(false);
      },
      (snapshotError) => {
        setError(`Could not load visitors: ${snapshotError.message}`);
        setLoading(false);
      },
    );
  }, [db, user, profile, workspaceId, branchScoped]);

  useEffect(() => {
    if (!db || !selectedVisitorId || !canWrite) {
      setInteractions([]);
      setInteractionsLoading(false);
      return undefined;
    }
    setInteractionsLoading(true);
    setInteractions([]);
    setInteractionError("");
    return onSnapshot(
      query(
        accessCollection(db, "visitor_interactions", profile, branchScoped ? { branchField: "branch" } : {}),
        where("visitorId", "==", selectedVisitorId),
      ),
      (snapshot) => {
        setInteractions(snapshot.docs.map((record) => ({ id: record.id, ...record.data() })));
        setInteractionsLoading(false);
      },
      (snapshotError) => {
        setInteractionError(`Could not load follow-up history: ${snapshotError.message}`);
        setInteractionsLoading(false);
      },
    );
  }, [db, selectedVisitorId, canWrite, profile, workspaceId, branchScoped]);

  async function submit(event) {
    event.preventDefault();
    if (form.phone.trim() && !form.consentToContact) {
      setError("Confirm the visitor agreed to be contacted before saving their phone number.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await setDoc(doc(collection(db, "visitors")), withWorkspace(workspaceId, {
        ...(branchScoped ? { branch: profile.branch || "" } : {}),
        firstName: form.firstName.trim(),
        surname: form.surname.trim(),
        phone: form.phone.trim(),
        community: form.community.trim(),
        visitDate: form.visitDate,
        service: form.service.trim(),
        followUp: form.followUp.trim(),
        consentToContact: form.consentToContact,
        status: "New",
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      }));
      setForm({
        firstName: "",
        surname: "",
        phone: "",
        community: "",
        visitDate: todayString(),
        service: "",
        followUp: "",
        consentToContact: false,
      });
      setNotice("Visitor record saved.");
    } catch (saveError) {
      setError(`Could not save visitor: ${saveError.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(visitorId, status) {
    setError("");
    setNotice("");
    try {
      await updateDoc(doc(db, "visitors", visitorId), { status });
      setNotice("Visitor status updated.");
    } catch (updateError) {
      setError(`Could not update visitor status: ${updateError.message}`);
    }
  }

  async function submitInteraction(event) {
    event.preventDefault();
    if (!selectedVisitor || !interactionForm.summary.trim()) {
      setInteractionError("Add a brief note about the follow-up.");
      return;
    }
    if (["Phone call", "SMS"].includes(interactionForm.type) && !selectedVisitor.consentToContact) {
      setInteractionError("The visitor has not consented to phone or SMS follow-up.");
      return;
    }
    setInteractionSaving(true);
    setInteractionError("");
    setNotice("");
    try {
      await setDoc(doc(collection(db, "visitor_interactions")), withWorkspace(workspaceId, {
        ...(branchScoped ? { branch: profile.branch || "" } : {}),
        visitorId: selectedVisitor.id,
        date: interactionForm.date,
        type: interactionForm.type,
        summary: interactionForm.summary.trim(),
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      }));
      setInteractionForm({ date: todayString(), type: "Phone call", summary: "" });
      setNotice("Follow-up interaction recorded.");
    } catch (saveError) {
      setInteractionError(`Could not save follow-up: ${saveError.message}`);
    } finally {
      setInteractionSaving(false);
    }
  }

  return (
    <>
      <section className="welcome-row members-welcome">
        <div>
          <span className="eyebrow"><Users size={13} /> WELCOME &amp; FOLLOW-UP</span>
          <h1>Visitors</h1>
          <p>Welcome guests and keep a record of their visits.</p>
        </div>
      </section>
      {error && <div className="notice-error" role="alert">{error}</div>}
      {notice && <div className="team-success visitor-notice" role="status">{notice}</div>}
      <section className="visitor-pipeline" aria-label="Visitor follow-up pipeline">
        {VISITOR_STATUSES.map((status) => (
          <button
            key={status}
            className={`visitor-pipeline-card visitor-pipeline-${status.toLowerCase().replace(/\s+/g, "-")}${statusFilter === status ? " visitor-pipeline-selected" : ""}`}
            onClick={() => setStatusFilter(statusFilter === status ? "All statuses" : status)}
            aria-pressed={statusFilter === status}
          >
            <strong>{loading ? "…" : statusCounts[status]}</strong>
            <span>{status === "Converted" ? "Joined the church" : status === "In progress" ? "Follow-up in progress" : status === "Lost" ? "No longer following up" : "Awaiting first follow-up"}</span>
            <small>{status}</small>
          </button>
        ))}
      </section>
      <div className="management-grid visitor-grid">
        <section className="panel management-form-panel">
          <div className="panel-heading management-heading">
            <div className="management-title-wrap">
              <div className="management-heading-icon"><Plus size={17} /></div>
              <div><h2>Register a visitor</h2><p>Only collect contact details with permission.</p></div>
            </div>
          </div>
          {canWrite ? (
            <form className="management-form" onSubmit={submit}>
              <div className="form-grid two">
                <Field label="First name" required>
                  <input value={form.firstName} maxLength={100} onChange={(e) => setForm((old) => ({ ...old, firstName: e.target.value }))} required />
                </Field>
                <Field label="Surname">
                  <input value={form.surname} maxLength={100} onChange={(e) => setForm((old) => ({ ...old, surname: e.target.value }))} />
                </Field>
              </div>
              <div className="form-grid two">
                <Field label="Visit date" required>
                  <input type="date" value={form.visitDate} onChange={(e) => setForm((old) => ({ ...old, visitDate: e.target.value }))} required />
                </Field>
                <Field label="Service or event" required>
                  <select value={form.service} onChange={(e) => setForm((old) => ({ ...old, service: e.target.value }))} required>
                    <option value="">Select a service</option>
                    {settings.services.map((service) => <option key={service}>{service}</option>)}
                  </select>
                </Field>
              </div>
              <div className="form-grid two">
                <Field label="Phone number">
                  <input type="tel" value={form.phone} maxLength={30} placeholder="+233" onChange={(e) => setForm((old) => ({ ...old, phone: e.target.value }))} />
                </Field>
                <Field label="Community / town">
                  <input value={form.community} maxLength={100} onChange={(e) => setForm((old) => ({ ...old, community: e.target.value }))} />
                </Field>
              </div>
              <Field label="Follow-up notes">
                <input value={form.followUp} maxLength={300} placeholder="Optional notes for the church team" onChange={(e) => setForm((old) => ({ ...old, followUp: e.target.value }))} />
              </Field>
              <label className="consent-check visitor-consent">
                <input type="checkbox" checked={form.consentToContact} onChange={(e) => setForm((old) => ({ ...old, consentToContact: e.target.checked }))} />
                <span>Visitor agreed to be contacted by the church.</span>
              </label>
              {!canWrite && <p className="form-hint">Your account can view visitor records but cannot add them.</p>}
              <div className="team-form-actions">
                <button className="button button-primary" disabled={saving}>
                  <Plus size={15} /> {saving ? "Saving visitor…" : "Save visitor"}
                </button>
              </div>
            </form>
          ) : <div className="management-empty">Your role can view visitor records but cannot add them.</div>}
        </section>

        <section className="panel management-history-panel">
          <div className="panel-heading management-heading">
            <div className="management-title-wrap">
              <div className="management-heading-icon"><MapPin size={17} /></div>
              <div><h2>Visitor follow-up</h2><p>{visitors.length} recorded {visitors.length === 1 ? "visitor" : "visitors"}</p></div>
            </div>
          </div>
          <div className="visitor-list-filters">
            <label className="visitor-search">
              <Search size={14} />
              <input value={visitorSearch} onChange={(event) => setVisitorSearch(event.target.value)} placeholder="Search visitors" aria-label="Search visitors" />
            </label>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter visitors by status">
              <option>All statuses</option>
              {VISITOR_STATUSES.map((status) => <option key={status}>{status}</option>)}
            </select>
          </div>
          {loading ? <div className="table-state">Loading visitor records…</div> :
            filteredVisitors.length ? (
              <div className="history-list">
                {filteredVisitors.map((visitor) => {
                  const status = visitor.status || "New";
                  const isSelected = selectedVisitorId === visitor.id;
                  return (
                    <article className={`visitor-record${isSelected ? " visitor-record-selected" : ""}`} key={visitor.id}>
                      <div className="history-row visitor-history-row">
                        <div className="history-icon attendance-icon"><Users size={16} /></div>
                        <div className="history-details">
                          <strong>{[visitor.firstName, visitor.surname].filter(Boolean).join(" ")}</strong>
                          <span>{visitor.visitDate}{visitor.service ? ` · ${visitor.service}` : ""}{visitor.community ? ` · ${visitor.community}` : ""}</span>
                        </div>
                        {canWrite ? (
                          <div className="visitor-row-actions">
                            <select value={status} aria-label={`Status for ${visitor.firstName}`} onChange={(event) => updateStatus(visitor.id, event.target.value)}>
                              {VISITOR_STATUSES.map((option) => <option key={option}>{option}</option>)}
                            </select>
                            <button className="visitor-follow-up-toggle" onClick={() => {
                              setSelectedVisitorId(isSelected ? "" : visitor.id);
                              if (!isSelected) {
                                setInteractionForm({
                                  date: todayString(),
                                  type: visitor.consentToContact ? "Phone call" : "Visit",
                                  summary: "",
                                });
                              }
                              setInteractionError("");
                            }}>
                              {isSelected ? "Close" : "Follow-up"}
                            </button>
                          </div>
                        ) : <span className={`visitor-status visitor-status-${status.toLowerCase().replace(/\s+/g, "-")}`}>{status}</span>}
                      </div>
                      {isSelected && canWrite && (
                        <div className="visitor-interaction-panel">
                          <h3>Follow-up history</h3>
                          <form className="visitor-interaction-form" onSubmit={submitInteraction}>
                            <Field label="Date" required>
                              <input type="date" value={interactionForm.date} onChange={(event) => setInteractionForm((old) => ({ ...old, date: event.target.value }))} required />
                            </Field>
                            <Field label="Contact type" required>
                              <select value={interactionForm.type} onChange={(event) => setInteractionForm((old) => ({ ...old, type: event.target.value }))}>
                                {INTERACTION_TYPES.map((type) => <option key={type}>{type}</option>)}
                              </select>
                            </Field>
                            <Field label="Summary" required>
                              <textarea value={interactionForm.summary} maxLength={500} rows={2} placeholder="Outcome or next step" onChange={(event) => setInteractionForm((old) => ({ ...old, summary: event.target.value }))} required />
                            </Field>
                            {interactionError && <div className="notice-error" role="alert">{interactionError}</div>}
                            <button className="button button-primary" disabled={interactionSaving}>
                              <Plus size={14} /> {interactionSaving ? "Saving…" : "Record follow-up"}
                            </button>
                          </form>
                          {interactionsLoading ? <div className="table-state">Loading follow-up history…</div> :
                            sortedInteractions.length ? (
                              <div className="visitor-interaction-history">
                                {sortedInteractions.map((interaction) => (
                                  <div className="visitor-interaction-entry" key={interaction.id}>
                                    <span><CalendarDays size={12} /> {interaction.date} · {interaction.type}</span>
                                    <p>{interaction.summary}</p>
                                  </div>
                                ))}
                              </div>
                            ) : <p className="visitor-no-interactions">No follow-up interactions recorded yet.</p>}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : <div className="management-empty">{visitors.length ? "No visitors match these filters." : "No visitors have been recorded yet."}</div>}
        </section>
      </div>
    </>
  );
}
