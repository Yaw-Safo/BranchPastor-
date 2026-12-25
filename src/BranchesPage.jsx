import { useEffect, useMemo, useState } from "react";
import { collection, doc, serverTimestamp, setDoc, writeBatch, deleteDoc } from "firebase/firestore";
import { Building2, CheckCircle2, MapPin, Plus, ShieldCheck, Trash2, Users } from "lucide-react";
import SelectMenu from "./SelectMenu.jsx";
import {
  GHANA_REGIONS,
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
  workspaces = [],
  loading = false,
  error = "",
  onOpenBranchMembers,
}) {
  const accessLevel = normalizeAccessLevel(profile);
  const levelMeta = accessLevelMeta(profile);
  const isNational = accessLevel === "national";
  const isRegional = accessLevel === "regional";
  const isBranch = accessLevel === "branch";
  const canManage = isRegional && [
    "super_admin",
    "church_admin",
    "education_coordinator",
    "data_entry_officer",
  ].includes(profile?.role);
  const defaultRegion = profile?.region || GHANA_REGIONS[0];
  const [selectedRegion, setSelectedRegion] = useState(defaultRegion);
  const [form, setForm] = useState({ region: defaultRegion, name: "", leader: "" });
  const [bulkText, setBulkText] = useState("");
  const [saving, setSaving] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [notice, setNotice] = useState("");
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (isNational) return;
    if (profile?.region) {
      setSelectedRegion(profile.region);
      setForm((current) => ({ ...current, region: profile.region }));
    }
  }, [isNational, profile?.region]);

  const visibleBranches = useMemo(
    () => branches.filter((branch) => branchMatchesProfile(branch, profile)),
    [branches, profile],
  );

  const workspaceRegionById = useMemo(
    () => Object.fromEntries(workspaces.map((workspace) => [workspace.id, workspace.region || ""])),
    [workspaces],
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

  const regionSummaries = useMemo(() => GHANA_REGIONS.map((region) => {
    const regionBranches = visibleBranches.filter(
      (branch) => normalizeName(branch.region) === normalizeName(region),
    );
    const regionMembers = members.filter((member) => {
      if (isRegional) return true;
      if (isBranch) return true;
      return normalizeName(workspaceRegionById[member.workspaceId]) === normalizeName(region);
    });
    return {
      region,
      branches: regionBranches,
      branchCount: regionBranches.length,
      memberCount: isRegional || isBranch ? members.length : regionMembers.length,
    };
  }), [visibleBranches, members, isRegional, isBranch, workspaceRegionById]);

  const activeRegion = isNational ? selectedRegion : defaultRegion;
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
      if (isNational) {
        const memberRegion = workspaceRegionById[member.workspaceId];
        if (normalizeName(memberRegion) !== normalizeName(activeRegion)) continue;
      }
      names.add(name);
    }
    return [...names].sort((left, right) => left.localeCompare(right));
  }, [isBranch, isNational, activeBranches, members, workspaceRegionById, activeRegion]);

  async function resolveWorkspaceId(region) {
    if (!isNational) return workspaceId || "";
    const existing = workspaces.find(
      (workspace) => normalizeName(workspace.region) === normalizeName(region),
    );
    if (existing) return existing.id;
    const workspaceRef = doc(collection(db, "workspaces"));
    await setDoc(workspaceRef, {
      id: workspaceRef.id,
      name: `${region} Region Workspace`,
      region,
      accessLevel: "regional",
      ownerUid: user.uid,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return workspaceRef.id;
  }

  async function createBranchRecord({ name, leader = "" }, region) {
    const targetRegion = isRegional ? defaultRegion : region;
    if (!name.trim() || name.trim().length < 2) {
      throw new Error("Enter a branch name with at least 2 characters.");
    }
    if (!targetRegion) {
      throw new Error("Choose the region this branch belongs to.");
    }
    const targetWorkspaceId = await resolveWorkspaceId(targetRegion);
    const branchRef = doc(collection(db, "branches"));
    await setDoc(branchRef, {
      id: branchRef.id,
      name: name.trim(),
      region: targetRegion,
      leader: leader.trim(),
      ...(targetWorkspaceId ? { workspaceId: targetWorkspaceId } : {}),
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
      const created = await createBranchRecord(
        { name: form.name, leader: form.leader },
        isRegional ? defaultRegion : form.region || selectedRegion,
      );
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
    const targetRegion = isRegional ? defaultRegion : form.region || selectedRegion;
    setBulkSaving(true);
    try {
      const targetWorkspaceId = await resolveWorkspaceId(targetRegion);
      const batch = writeBatch(db);
      for (const name of names) {
        const branchRef = doc(collection(db, "branches"));
        batch.set(branchRef, {
          id: branchRef.id,
          name,
          region: targetRegion,
          leader: "",
          ...(targetWorkspaceId ? { workspaceId: targetWorkspaceId } : {}),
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
      const created = await createBranchRecord({ name }, activeRegion);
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

  const selectedSummary = regionSummaries.find(
    (summary) => normalizeName(summary.region) === normalizeName(activeRegion),
  );

  return (
    <>
      <section className="welcome-row members-welcome branches-hero">
        <div>
          <span className="eyebrow">
            {isNational ? <Building2 size={13} /> : <MapPin size={13} />}
            {isNational ? "NATIONAL NETWORK" : "REGIONAL NETWORK"}
          </span>
          <h1>{isNational ? "Regions & branches" : `${profile.region || "Region"} branches`}</h1>
          <p>
            {isNational
              ? "Monitor regional workspaces and branch activity across the network. Regional administrators manage branch records."
              : "See and manage the branches that belong to your region."}
          </p>
        </div>
        <span className={`access-level-pill access-level-${accessLevel}`}>
          <ShieldCheck size={14} /> {levelMeta.label}
        </span>
      </section>

      {error && <div className="notice-error" role="alert">{error}</div>}
      {formError && <div className="notice-error" role="alert">{formError}</div>}
      {notice && <div className="team-success visitor-notice" role="status"><CheckCircle2 size={14} /> {notice}</div>}

      <section className="branch-stat-grid" aria-label="Network summary">
        {isNational ? (
          <>
            <StatBlock label="Regions" value={GHANA_REGIONS.length} note="All church regions" tone="blue" />
            <StatBlock label="Branches" value={loading ? "…" : visibleBranches.length} note="Registered across the network" tone="blue" />
            <StatBlock label="Regions with branches" value={regionSummaries.filter((summary) => summary.branchCount > 0).length} note="Active regional workspaces" tone="yellow" />
            <StatBlock label="Members" value={loading ? "…" : members.length} note="Visible from national access" tone="amber" />
          </>
        ) : (
          <>
            <StatBlock label="Region" value={profile.region || "Not set"} note="Your regional scope" tone="blue" />
            <StatBlock label="Branches" value={loading ? "…" : visibleBranches.length} note="Branches in your region" tone="blue" />
            <StatBlock label="Members" value={loading ? "…" : members.length} note="Members in this region" tone="amber" />
          </>
        )}
      </section>

      {isNational && (
        <section className="panel region-network-panel">
          <div className="panel-heading">
            <div>
              <h2>National overview</h2>
              <p>Choose a region to monitor its branches and regional activity.</p>
            </div>
            <span className="region-network-count">{GHANA_REGIONS.length} regions</span>
          </div>
          <div className="region-card-grid">
            {regionSummaries.map((summary) => (
              <button
                key={summary.region}
                type="button"
                className={`region-card${normalizeName(summary.region) === normalizeName(selectedRegion) ? " region-card-active" : ""}`}
                onClick={() => {
                  setSelectedRegion(summary.region);
                  setForm((current) => ({ ...current, region: summary.region }));
                }}
                aria-pressed={normalizeName(summary.region) === normalizeName(selectedRegion)}
              >
                <span className="region-card-icon"><MapPin size={16} /></span>
                <strong>{summary.region}</strong>
                <span>{summary.branchCount} {summary.branchCount === 1 ? "branch" : "branches"}</span>
                <small>{summary.memberCount} members</small>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="branch-workspace-heading">
        <div>
          <span className="eyebrow">{isNational ? "SELECTED REGION" : "REGIONAL WORKSPACE"}</span>
          <h2>{activeRegion} branches</h2>
          <p>
            {activeBranches.length} registered {activeBranches.length === 1 ? "branch" : "branches"}
            {selectedSummary ? ` · ${selectedSummary.memberCount} members` : ""}
          </p>
        </div>
        {isNational && (
          <div className="branch-region-select">
            <span>Region</span>
            <SelectMenu
              value={selectedRegion}
              onChange={(value) => {
                setSelectedRegion(value);
                setForm((current) => ({ ...current, region: value }));
              }}
              options={GHANA_REGIONS}
              ariaLabel="Region"
              placeholder="Select region"
              searchable
              searchPlaceholder="Search regions…"
            />
          </div>
        )}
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
            {isNational && (
              <label className="field">
                <span>Region</span>
                <SelectMenu
                  value={form.region}
                  onChange={(value) => {
                    setForm((current) => ({ ...current, region: value }));
                    setSelectedRegion(value);
                  }}
                  options={GHANA_REGIONS}
                  ariaLabel="Branch region"
                  placeholder="Select region"
                  searchable
                  searchPlaceholder="Search regions…"
                />
              </label>
            )}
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
