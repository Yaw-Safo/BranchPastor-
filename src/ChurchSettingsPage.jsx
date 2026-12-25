import { useEffect, useState } from "react";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { CircleDollarSign, Clock3, Plus, Settings, Trash2, Users } from "lucide-react";
import { DEFAULT_CHURCH_SETTINGS } from "./churchSettings.js";
import { isBranchProfile } from "./workspace.js";
import { workspaceSettingsId } from "./workspace.js";

const SETTINGS_ROLES = new Set(["super_admin", "church_admin"]);

function linesToList(value) {
  const seen = new Set();
  return value.split(/\r?\n/).map((item) => item.trim()).filter((item) => {
    const normalized = item.toLowerCase();
    if (!item || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

function Field({ label, children }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

export default function ChurchSettingsPage({ db, user, profile, workspaceId = "", settings, settingsError = "" }) {
  const [draft, setDraft] = useState(settings || DEFAULT_CHURCH_SETTINGS);
  const [departmentsText, setDepartmentsText] = useState((settings?.departments || []).join("\n"));
  const [servicesText, setServicesText] = useState((settings?.services || []).join("\n"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canWrite = !isBranchProfile(profile) && SETTINGS_ROLES.has(profile?.role);

  useEffect(() => {
    setDraft(settings || DEFAULT_CHURCH_SETTINGS);
    setDepartmentsText((settings?.departments || []).join("\n"));
    setServicesText((settings?.services || []).join("\n"));
  }, [settings]);

  function updateCategory(index, field, value) {
    setDraft((current) => ({
      ...current,
      financeCategories: current.financeCategories.map((category, categoryIndex) =>
        categoryIndex === index
          ? {
            ...category,
            [field]: value,
            ...(field === "direction"
              ? { transactionType: value === "expense" ? "expense" : "other_income" }
              : {}),
          }
          : category,
      ),
    }));
  }

  function updateDuesGroup(index, field, value) {
    setDraft((current) => ({
      ...current,
      duesGroups: current.duesGroups.map((group, groupIndex) =>
        groupIndex === index ? { ...group, [field]: value } : group,
      ),
    }));
  }

  function addCategory() {
    const id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    setDraft((current) => ({
      ...current,
      financeCategories: [
        ...current.financeCategories,
        { id, label: "", direction: "income", transactionType: "other_income" },
      ],
    }));
  }

  async function saveSettings(event) {
    event.preventDefault();
    const departments = linesToList(departmentsText);
    const services = linesToList(servicesText);
    const financeCategories = draft.financeCategories.map((category) => ({
      ...category,
      label: category.label.trim(),
      transactionType: category.direction === "expense" ? "expense" : category.transactionType || "other_income",
    }));
    const duesGroups = draft.duesGroups.map((group) => ({
      ...group,
      name: group.name.trim(),
      leader: group.leader.trim(),
    }));
    if (!services.length) {
      setError("Keep at least one attendance service.");
      return;
    }
    if (services.some((service) => service.length > 100) || departments.some((department) => department.length > 100)) {
      setError("Department and service names must be no longer than 100 characters.");
      return;
    }
    if (!financeCategories.length || financeCategories.some((category) => !category.label)) {
      setError("Add a name for every finance category and keep at least one category.");
      return;
    }
    if (new Set(financeCategories.map((category) => category.label.toLowerCase())).size !== financeCategories.length) {
      setError("Finance category names must be unique.");
      return;
    }
    if (new Set(financeCategories.map((category) => category.id)).size !== financeCategories.length) {
      setError("Finance category identifiers must be unique. Remove and re-add duplicate categories.");
      return;
    }
    if (
      duesGroups.length !== 5 ||
      duesGroups.some((group) => !group.name || !group.leader || group.name.length > 80 || group.leader.length > 120)
    ) {
      setError("Enter a group name (up to 80 characters) and leader (up to 120 characters) for all five dues groups.");
      return;
    }
    if (new Set(duesGroups.map((group) => group.name.toLocaleLowerCase())).size !== duesGroups.length) {
      setError("Dues group names must be unique.");
      return;
    }
    if (departments.length > 50 || services.length > 30 || financeCategories.length > 50) {
      setError("The maximums are 50 departments, 30 services, and 50 finance categories.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await setDoc(doc(db, "church_settings", workspaceSettingsId(workspaceId)), {
        departments,
        services,
        financeCategories,
        duesGroups,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      setNotice("Church settings saved.");
    } catch (saveError) {
      setError(`Could not save church settings: ${saveError.message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <section className="welcome-row members-welcome">
        <div>
          <span className="eyebrow"><Settings size={13} /> WORKSPACE PREFERENCES</span>
          <h1>Church settings</h1>
          <p>Manage the options used in church records and reports.</p>
        </div>
      </section>
      {error && <div className="notice-error" role="alert">{error}</div>}
      {settingsError && <div className="notice-error" role="alert">{settingsError}</div>}
      {notice && <div className="team-success visitor-notice" role="status">{notice}</div>}
      {!canWrite && <div className="form-hint settings-readonly">Your account can view these settings but cannot change them.</div>}
      <form className="settings-grid" onSubmit={saveSettings}>
        <section className="panel settings-panel">
          <div className="panel-heading management-heading">
            <div className="management-title-wrap"><div className="management-heading-icon"><Users size={17} /></div><div><h2>Departments and fellowships</h2><p>Use one name per line. Existing member records are not changed.</p></div></div>
          </div>
          <Field label="Department options">
            <textarea value={departmentsText} onChange={(event) => setDepartmentsText(event.target.value)} rows={8} maxLength={3000} disabled={!canWrite} placeholder={"Choir\nYouth fellowship\nWomen's ministry"} />
          </Field>
        </section>
        <section className="panel settings-panel">
          <div className="panel-heading management-heading">
            <div className="management-title-wrap"><div className="management-heading-icon"><Users size={17} /></div><div><h2>Dues groups and leaders</h2><p>Update the five group names and their leaders. Member assignments follow these settings.</p></div></div>
          </div>
          <div className="settings-dues-group-list">
            {draft.duesGroups.map((group, index) => (
              <div className="settings-dues-group-row" key={group.id}>
                <Field label={`Dues group ${index + 1}`}>
                  <input
                    value={group.name}
                    maxLength={80}
                    disabled={!canWrite}
                    onChange={(event) => updateDuesGroup(index, "name", event.target.value)}
                  />
                </Field>
                <Field label={`Group ${index + 1} leader`}>
                  <input
                    value={group.leader}
                    maxLength={120}
                    disabled={!canWrite}
                    onChange={(event) => updateDuesGroup(index, "leader", event.target.value)}
                  />
                </Field>
              </div>
            ))}
          </div>
        </section>
        <section className="panel settings-panel">
          <div className="panel-heading management-heading">
            <div className="management-title-wrap"><div className="management-heading-icon"><Clock3 size={17} /></div><div><h2>Attendance services</h2><p>One service name per line. Historical attendance remains unchanged.</p></div></div>
          </div>
          <Field label="Service options">
            <textarea value={servicesText} onChange={(event) => setServicesText(event.target.value)} rows={8} maxLength={2000} disabled={!canWrite} />
          </Field>
        </section>
        <section className="panel settings-panel settings-finance-panel">
          <div className="panel-heading management-heading">
            <div className="management-title-wrap"><div className="management-heading-icon"><CircleDollarSign size={17} /></div><div><h2>Finance categories</h2><p>Each category is classified as income or expense.</p></div></div>
            {canWrite && <button type="button" className="text-button settings-add-button" onClick={addCategory}><Plus size={14} /> Add category</button>}
          </div>
          <div className="settings-category-list">
            {draft.financeCategories.map((category, index) => (
              <div className="settings-category-row" key={category.id}>
                <input value={category.label} maxLength={80} aria-label={`Finance category ${index + 1}`} disabled={!canWrite} placeholder="Category name" onChange={(event) => updateCategory(index, "label", event.target.value)} />
                <select value={category.direction} aria-label={`Category type ${index + 1}`} disabled={!canWrite} onChange={(event) => updateCategory(index, "direction", event.target.value)}>
                  <option value="income">Income</option>
                  <option value="expense">Expense</option>
                </select>
                {canWrite && <button type="button" className="settings-remove-button" aria-label={`Remove ${category.label || "category"}`} onClick={() => setDraft((current) => ({
                  ...current,
                  financeCategories: current.financeCategories.filter((_, categoryIndex) => categoryIndex !== index),
                }))}><Trash2 size={14} /></button>}
              </div>
            ))}
          </div>
        </section>
        {canWrite && (
          <div className="settings-actions">
            <button className="button button-primary" disabled={saving}>{saving ? "Saving settings…" : "Save church settings"}</button>
          </div>
        )}
      </form>
    </>
  );
}
