import { useMemo, useState } from "react";
import { collection, doc, serverTimestamp, setDoc, writeBatch, deleteDoc } from "firebase/firestore";
import { Building2, CheckCircle2, MapPin, Plus, ShieldCheck, Trash2, Users } from "lucide-react";
import {
  accessLevelMeta,
  branchMatchesProfile,
  normalizeAccessLevel,
  normalizeName,
} from "./workspace.js";

function StatBlock({ label, value, note, tone = "green" }) {
  return (
    <article className={`branch-stat-card branch-stat-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

export default function BranchesPage({
  db,
  user,
  profile,
  workspaceId,
  branches = [],
  members = [],
  loading = false,
  error = "",
  onOpenBranchMembers,
}) {
  const accessLevel = normalizeAccessLevel(profile);
  const levelMeta = accessLevelMeta(profile);
  const isRegional = accessLevel === "regional";
  const isBranch = accessLevel === "branch";
  const canManage = isRegional && [
    "super_admin",
    "church_admin",
    "education_coordinator",
    "data_entry_officer",
  ].includes(profile?.role);
  const defaultRegion = profile?.region || "";
  const [form, setForm] = useState({ name: "", leader: "" });
  const [bulkText, setBulkText] = useState("");
  const [saving, setSaving] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [notice, setNotice] = useState("");
  const [formError, setFormError] = useState("");

  const visibleBranches = useMemo(
    () => branches.filter((branch) => branchMatchesProfile(branch, profile)),
    [branches, profile],
  );

  const memberCountByBranch = useMemo(() => {
    const counts = new Map();
    const byName = new Map();
    for (const member of members) {
      const branchKey = normalizeName(member.branch);
      if (!branchKey) continue;
      const workspaceKey = `${member.workspaceId || ""}::${branchKey}`;
      counts.set(workspaceKey, (counts.get(workspaceKey) || 0) + 1);
      byName.set(branchKey, (byName.get(branchKey) || 0) + 1);
    }
    return { counts, byName };
  }, [members]);

  function branchMemberCount(branch) {
    return memberCountByBranch.counts.get(`${branch.workspaceId || ""}::${normalizeName(branch.name)}`)
      ?? memberCountByBranch.byName.get(normalizeName(branch.name))
      ?? 0;
  }

  const activeRegion = defaultRegion;
  const activeBranches = useMemo(
    () => visibleBranches
      .filter((branch) => normalizeName(branch.region) === normalizeName(activeRegion))
      .sort((left, right) => (left.name || "").localeCompare(right.name || "")),
    [visibleBranches, activeRegion],
  );

  const unlistedBranchNames = useMemo(() => {
    if (isBranch) return [];
    const registered = new Set(activeBranches.map((branch) => normalizeName(branch.name)));
    const names = new Set();
    for (const member of members) {
      const name = (member.branch || "").trim();
      if (!name || registered.has(normalizeName(name))) continue;
      names.add(name);
    }
    return [...names].sort((left, right) => left.localeCompare(right));
  }, [isBranch, activeBranches, members]);

  async function createBranchRecord({ name, leader = "" }) {
    const targetRegion = defaultRegion;
    if (!name.trim() || name.trim().length < 2) {
      throw new Error("Enter a branch name with at least 2 characters.");
    }
    if (!targetRegion) {
      throw new Error("Choose the region this branch belongs to.");
    }
    if (!workspaceId) throw new Error("Your Regional account is not linked to a workspace.");
    const branchRef = doc(collection(db, "branches"));
    await setDoc(branchRef, {
      id: branchRef.id,
      name: name.trim(),
      region: targetRegion,
      leader: leader.trim(),
      workspaceId,
      createdAt: serverTimestamp(),
      createdBy: user.uid,
    });
    return { name: name.trim(), region: targetRegion };
  }

  async function submitBranch(event) {
    event.preventDefault();
    setFormError("");
    setNotice("");
    setSaving(true);
    try {
      const created = await createBranchRecord({ name: form.name, leader: form.leader });
      setNotice(`${created.name} was added to ${created.region}.`);
      setForm((current) => ({ ...current, name: "", leader: "" }));
    } catch (submitError) {
      setFormError(submitError.message || "Could not add this branch.");
    } finally {
      setSaving(false);
    }
  }

  async function submitBulkBranches(event) {
    event.preventDefault();
    setFormError("");
    setNotice("");
    const names = bulkText
      .split(/\r?\n|,/)
      .map((name) => name.trim())
      .filter(Boolean);
    if (!names.length) {
      setFormError("Enter at least one branch name, one per line.");
      return;
    }
    const targetRegion = defaultRegion;
    if (!targetRegion) {
      setFormError("Your Regional account does not have a region assigned.");
      return;
    }
    setBulkSaving(true);
    try {
      if (!workspaceId) throw new Error("Your Regional account is not linked to a workspace.");
      const batch = writeBatch(db);
      for (const name of names) {
        const branchRef = doc(collection(db, "branches"));
        batch.set(branchRef, {
          id: branchRef.id,
          name,
          region: targetRegion,
          leader: "",
          workspaceId,
          createdAt: serverTimestamp(),
          createdBy: user.uid,
        });
      }
      await batch.commit();
      setNotice(`${names.length} ${names.length === 1 ? "branch" : "branches"} added to ${targetRegion}.`);
      setBulkText("");
    } catch (submitError) {
      setFormError(submitError.message || "Could not add these branches.");
    } finally {
      setBulkSaving(false);
    }
  }

  async function addUnlistedBranch(name) {
    setFormError("");
    setNotice("");
    setSaving(true);
    try {
      const created = await createBranchRecord({ name });
      setNotice(`${created.name} is now in the branch register.`);
    } catch (submitError) {
      setFormError(submitError.message || "Could not add this branch.");
    } finally {
      setSaving(false);
    }
  }

  async function removeBranch(branch) {
    setFormError("");
    setNotice("");
    if (!window.confirm(`Remove ${branch.name} from the branch register? Member records will not be deleted.`)) {
      return;
    }
    setDeletingId(branch.id);
    try {
      await deleteDoc(doc(db, "branches", branch.id));
      setNotice(`${branch.name} was removed from the branch register.`);
    } catch (deleteError) {
      setFormError(deleteError.message || "Could not remove this branch.");
    } finally {
      setDeletingId("");
    }
  }

  function openMembers(branchName) {
    if (branchName) onOpenBranchMembers?.(branchName);
  }

  if (isBranch) {
    const myBranch = visibleBranches[0] || {
      name: profile.branch || "My branch",
      region: profile.region || "Region not set",
      leader: "",
    };
    return (
      <>
        <section className="welcome-row members-welcome branches-hero">
          <div>
            <span className="eyebrow"><Building2 size={13} /> BRANCH ACCESS</span>
            <h1>{myBranch.name || "My branch"}</h1>
            <p>Manage the members of your branch. Branch and regional records stay focused on your congregation.</p>
          </div>
          <span className="access-level-pill access-level-branch"><ShieldCheck size={14} /> {levelMeta.label}</span>
        </section>
        {error && <div className="notice-error" role="alert">{error}</div>}
        <section className="branch-stat-grid">
          <StatBlock label="Branch" value={myBranch.name || profile.branch || "Not set"} note="Assigned to your account" tone="blue" />
          <StatBlock label="Region" value={profile.region || "Not set"} note="Regional oversight" tone="blue" />
          <StatBlock label="Members" value={loading ? "…" : members.length} note="Members in your branch" tone="amber" />
        </section>
        <section className="panel branch-branch-only-card">
          <div className="branch-branch-only-icon"><Building2 size={22} /></div>
          <div>
            <span className="eyebrow">BRANCH WORKSPACE</span>
            <h2>{myBranch.name || profile.branch || "Your branch"}</h2>
            <p>
              Members you add are automatically assigned to this branch. Use Membership to register,
              update and follow up with your members.
            </p>
          </div>
          <button className="button button-primary" onClick={() => openMembers(myBranch.name || profile.branch)}>
            <Users size={15} /> Manage members
          </button>
        </section>
      </>
    );
  }

  return (
    <>
      <section className="welcome-row members-welcome branches-hero">
        <div>
          <span className="eyebrow"><MapPin size={13} /> REGIONAL NETWORK</span>
          <h1>{profile.region || "Region"} branches</h1>
          <p>See and manage the branches that belong to your region.</p>
        </div>
        <span className={`access-level-pill access-level-${accessLevel}`}>
          <ShieldCheck size={14} /> {levelMeta.label}
        </span>
      </section>

      {error && <div className="notice-error" role="alert">{error}</div>}
      {formError && <div className="notice-error" role="alert">{formError}</div>}
      {notice && <div className="team-success visitor-notice" role="status"><CheckCircle2 size={14} /> {notice}</div>}

      <section className="branch-stat-grid" aria-label="Network summary">
        <StatBlock label="Region" value={profile.region || "Not set"} note="Your regional scope" tone="blue" />
        <StatBlock label="Branches" value={loading ? "…" : visibleBranches.length} note="Branches in your region" tone="blue" />
        <StatBlock label="Members" value={loading ? "…" : members.length} note="Members in this region" tone="amber" />
      </section>

      <div className="branch-workspace-heading">
        <div>
          <span className="eyebrow">REGIONAL WORKSPACE</span>
          <h2>{activeRegion} branches</h2>
          <p>
            {activeBranches.length} registered {activeBranches.length === 1 ? "branch" : "branches"}
          </p>
        </div>
      </div>

      <div className={`management-grid branch-management-grid${canManage ? "" : " branch-management-grid-readonly"}`}>
        {canManage && (
          <section className="panel management-form-panel branch-form-panel">
          <div className="panel-heading management-heading">
            <div className="management-title-wrap">
              <div className="management-heading-icon"><Plus size={17} /></div>
              <div>
                <h2>Add a branch</h2>
                <p>Add one branch at a time, or paste several names at once.</p>
              </div>
            </div>
          </div>
          <form className="management-form" onSubmit={submitBranch}>
            <div className="form-grid two">
              <label className="field">
                <span>Branch name <b>*</b></span>
                <input
                  value={form.name}
                  maxLength={120}
                  placeholder="e.g. Kumasi Central"
                  onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                  required
                />
              </label>
              <label className="field">
                <span>Branch leader (optional)</span>
                <input
                  value={form.leader}
                  maxLength={120}
                  placeholder="Leader's name"
                  onChange={(event) => setForm((current) => ({ ...current, leader: event.target.value }))}
                />
              </label>
            </div>
            <div className="team-form-actions">
              <button className="button button-primary" disabled={saving}>
                <Plus size={15} /> {saving ? "Adding branch…" : "Add branch"}
              </button>
            </div>
          </form>

          <details className="branch-bulk-panel">
            <summary>Add several branches at once</summary>
            <form className="management-form branch-bulk-form" onSubmit={submitBulkBranches}>
              <label className="field">
                <span>Branch names (one per line or comma separated)</span>
                <textarea
                  rows={5}
                  value={bulkText}
                  onChange={(event) => setBulkText(event.target.value)}
                  placeholder={"Kumasi Central\nKumasi North\nObuasi\nBekwai"}
                />
              </label>
              <button className="button button-quiet" disabled={bulkSaving}>
                <Plus size={14} /> {bulkSaving ? "Adding branches…" : `Add to ${activeRegion}`}
              </button>
            </form>
          </details>
          </section>
        )}

        <section className="panel management-history-panel branch-list-panel">
          <div className="panel-heading management-heading">
            <div className="management-title-wrap">
              <div className="management-heading-icon"><Building2 size={17} /></div>
              <div>
                <h2>{activeRegion} branch register</h2>
                <p>Manage branches and open the members assigned to each one.</p>
              </div>
            </div>
            <span className="school-total">{activeBranches.length} {activeBranches.length === 1 ? "branch" : "branches"}</span>
          </div>
          {loading ? (
            <div className="table-state">Loading branches…</div>
          ) : activeBranches.length ? (
            <div className="branch-list">
              {activeBranches.map((branch) => {
                const memberCount = branchMemberCount(branch);
                return (
                  <article className="branch-row" key={branch.id}>
                    <div className="branch-row-icon"><Building2 size={16} /></div>
                    <div className="branch-row-info">
                      <strong>{branch.name}</strong>
                      <span>
                        {branch.leader ? `Leader: ${branch.leader}` : "Leader not set"}
                        {" · "}
                        {memberCount} {memberCount === 1 ? "member" : "members"}
                      </span>
                    </div>
                    <button className="branch-members-button" onClick={() => openMembers(branch.name)}>
                      <Users size={13} /> Members
                    </button>
                    {canManage && (
                      <button
                        className="branch-delete-button"
                        onClick={() => removeBranch(branch)}
                        disabled={deletingId === branch.id}
                        aria-label={`Remove ${branch.name} from the branch register`}
                        title="Remove branch"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="management-empty">
              {canManage
                ? `No branches have been added to ${activeRegion} yet. Use the form to add the first branch.`
                : `No branches have been added to ${activeRegion} yet.`}
            </div>
          )}

          {canManage && unlistedBranchNames.length > 0 && (
            <div className="branch-unlisted">
              <h3>Found in member records</h3>
              <p>These branch names appear on members but are not in the branch register yet.</p>
              <div className="branch-unlisted-list">
                {unlistedBranchNames.map((name) => (
                  <button key={name} type="button" onClick={() => addUnlistedBranch(name)} disabled={saving}>
                    <Plus size={12} /> {name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
