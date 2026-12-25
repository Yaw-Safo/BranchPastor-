import { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { MapPin, Plus, Users } from "lucide-react";
import { CHURCH_SERVICES } from "./churchOptions.js";

const WRITER_ROLES = new Set([
  "super_admin",
  "church_admin",
  "education_coordinator",
  "data_entry_officer",
]);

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

export default function VisitorsPage({ db, user, profile }) {
  const [visitors, setVisitors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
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
  const sortedVisitors = useMemo(
    () => [...visitors].sort((a, b) => (b.visitDate || "").localeCompare(a.visitDate || "")),
    [visitors],
  );

  useEffect(() => {
    if (!db || !user) return undefined;
    setLoading(true);
    return onSnapshot(
      collection(db, "visitors"),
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
  }, [db, user]);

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
      await setDoc(doc(collection(db, "visitors")), {
        firstName: form.firstName.trim(),
        surname: form.surname.trim(),
        phone: form.phone.trim(),
        community: form.community.trim(),
        visitDate: form.visitDate,
        service: form.service.trim(),
        followUp: form.followUp.trim(),
        consentToContact: form.consentToContact,
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      });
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
                    {CHURCH_SERVICES.map((service) => <option key={service}>{service}</option>)}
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
              <div><h2>Visitor register</h2><p>{visitors.length} recorded {visitors.length === 1 ? "visit" : "visits"}</p></div>
            </div>
          </div>
          {loading ? <div className="table-state">Loading visitor records…</div> :
            sortedVisitors.length ? (
              <div className="history-list">
                {sortedVisitors.slice(0, 30).map((visitor) => (
                  <article className="history-row" key={visitor.id}>
                    <div className="history-icon attendance-icon"><Users size={16} /></div>
                    <div className="history-details">
                      <strong>{[visitor.firstName, visitor.surname].filter(Boolean).join(" ")}</strong>
                      <span>{visitor.visitDate}{visitor.service ? ` · ${visitor.service}` : ""}{visitor.community ? ` · ${visitor.community}` : ""}</span>
                    </div>
                  </article>
                ))}
              </div>
            ) : <div className="management-empty">No visitors have been recorded yet.</div>}
        </section>
      </div>
    </>
  );
}
