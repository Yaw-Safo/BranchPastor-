import { useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  ArrowDownToLine,
  Check,
  CircleDollarSign,
  HandCoins,
  Plus,
  Users,
} from "lucide-react";
import { accessCollection, isBranchProfile, isNationalProfile, normalizeName } from "./workspace.js";

const PAYMENT_METHODS = ["Cash", "Mobile money", "Bank transfer", "Other"];

function memberName(member) {
  return [member.firstName, member.middleName, member.surname].filter(Boolean).join(" ");
}

function formatGhs(amountPesewas) {
  return new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency: "GHS",
    minimumFractionDigits: 2,
  }).format((Number.isFinite(amountPesewas) ? amountPesewas : 0) / 100);
}

function paidForGroup(payments, groupId, branch = "") {
  return payments
    .filter((payment) =>
      payment.fundraisingGroupId === groupId
      && (!branch || payment.branch === branch),
    )
    .reduce((total, payment) => total + payment.amountPesewas, 0);
}

export default function FundraisingPage({
  db,
  user,
  profile,
  workspaceId,
  members,
  membersLoading,
  settings,
  workspaces,
  workspacesError,
  branches,
  branchesLoading,
  regionalBranchWorkspace,
  canManageFinances,
}) {
  const [campaigns, setCampaigns] = useState([]);
  const [campaignsLoading, setCampaignsLoading] = useState(true);
  const [campaignsError, setCampaignsError] = useState("");
  const [branchTargets, setBranchTargets] = useState([]);
  const [branchTargetsLoading, setBranchTargetsLoading] = useState(true);
  const [branchTargetsError, setBranchTargetsError] = useState("");
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [selectedBranchTargetId, setSelectedBranchTargetId] = useState("");
  const [payments, setPayments] = useState([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [paymentsError, setPaymentsError] = useState("");
  const [campaignFormOpen, setCampaignFormOpen] = useState(false);
  const [branchTargetFormOpen, setBranchTargetFormOpen] = useState(false);
  const [campaignName, setCampaignName] = useState("");
  const [campaignWorkspaceId, setCampaignWorkspaceId] = useState("");
  const [campaignTargetDraft, setCampaignTargetDraft] = useState({});
  const [branchTargetDraft, setBranchTargetDraft] = useState({});
  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [savingPayment, setSavingPayment] = useState(false);
  const [paymentFormError, setPaymentFormError] = useState("");

  const branchScoped = isBranchProfile(profile);
  const nationalAccess = isNationalProfile(profile);
  const regionalAccess = !branchScoped && !nationalAccess;
  const canCreateRegionalTargets = canManageFinances && (nationalAccess || regionalAccess);
  const canSetBranchTargets = canManageFinances && regionalAccess;
  const canViewPayments = nationalAccess || branchScoped;
  const canRecordPayment = branchScoped;

  useEffect(() => {
    setCampaignsLoading(true);
    setCampaignsError("");
    return onSnapshot(
      accessCollection(db, "fundraising_campaigns", profile),
      (snapshot) => {
        const nextCampaigns = snapshot.docs
          .map((campaign) => ({ id: campaign.id, ...campaign.data() }))
          .sort((left, right) => (right.createdAt?.seconds || 0) - (left.createdAt?.seconds || 0));
        setCampaigns(nextCampaigns);
        setSelectedCampaignId((current) =>
          nextCampaigns.some((campaign) => campaign.id === current)
            ? current
            : nextCampaigns[0]?.id || "",
        );
        setCampaignsLoading(false);
      },
      (error) => {
        setCampaignsError(`Could not load regional fundraising targets: ${error.message}`);
        setCampaignsLoading(false);
      },
    );
  }, [db, profile]);

  useEffect(() => {
    setBranchTargetsLoading(true);
    setBranchTargetsError("");
    return onSnapshot(
      accessCollection(db, "fundraising_branch_targets", profile, branchScoped ? { branchField: "branch" } : {}),
      (snapshot) => {
        setBranchTargets(snapshot.docs.map((target) => ({ id: target.id, ...target.data() })));
        setBranchTargetsLoading(false);
      },
      (error) => {
        setBranchTargetsError(`Could not load branch fundraising targets: ${error.message}`);
        setBranchTargetsLoading(false);
      },
    );
  }, [db, profile, branchScoped]);

  const selectedCampaign = campaigns.find((campaign) => campaign.id === selectedCampaignId) || null;
  const campaignBranchTargets = branchTargets.filter((target) => target.campaignId === selectedCampaignId);
  const selectedBranchTarget = branchScoped
    ? campaignBranchTargets.find((target) => target.branch === profile.branch) || null
    : campaignBranchTargets.find((target) => target.id === selectedBranchTargetId) || null;

  useEffect(() => {
    if (!selectedCampaign || !canViewPayments) {
      setPayments([]);
      setPaymentsLoading(false);
      setPaymentsError("");
      return undefined;
    }
    setPayments([]);
    setPaymentsLoading(true);
    setPaymentsError("");
    const constraints = [
      where("fundraisingCampaignId", "==", selectedCampaign.id),
      where("workspaceId", "==", selectedCampaign.workspaceId),
    ];
    if (branchScoped) constraints.push(where("branch", "==", profile.branch || ""));
    return onSnapshot(
      query(collection(db, "financial_transactions"), ...constraints),
      (snapshot) => {
        setPayments(snapshot.docs.map((payment) => ({ id: payment.id, ...payment.data() })));
        setPaymentsLoading(false);
      },
      (error) => {
        setPaymentsError(`Could not load fundraiser payments: ${error.message}`);
        setPaymentsLoading(false);
      },
    );
  }, [db, profile, selectedCampaign, workspaceId, branchScoped, canViewPayments]);

  useEffect(() => {
    const currentTargets = branchTargets.filter((target) => target.campaignId === selectedCampaignId);
    const selectionExists = currentTargets.some((target) => target.id === selectedBranchTargetId);
    if (selectionExists) return;
    const ownTarget = branchScoped
      ? currentTargets.find((target) => target.branch === profile.branch)
      : null;
    setSelectedBranchTargetId(ownTarget?.id || currentTargets[0]?.id || "");
  }, [branchScoped, branchTargets, profile.branch, selectedBranchTargetId, selectedCampaignId]);

  const selectedWorkspace = useMemo(() => {
    if (!nationalAccess) {
      return {
        id: workspaceId,
        name: profile.workspaceName || `${profile.region || "Regional"} workspace`,
        region: profile.region || "",
      };
    }
    return workspaces.find((workspace) => workspace.id === campaignWorkspaceId) || null;
  }, [campaignWorkspaceId, nationalAccess, profile, workspaceId, workspaces]);

  const selectedBranch = branches.find((branch) => branch.id === selectedBranchId) || null;
  const regionalTargetFields = useMemo(() => settings.duesGroups.map((group) => {
    const rawValue = campaignTargetDraft[group.id]?.trim() || "";
    const amount = Number(rawValue);
    const targetPesewas = rawValue && Number.isFinite(amount) ? Math.round(amount * 100) : 0;
    return { ...group, targetPesewas };
  }), [campaignTargetDraft, settings.duesGroups]);

  const branchTargetFields = useMemo(() => settings.duesGroups.map((group) => {
    const rawValue = branchTargetDraft[group.id]?.trim() || "";
    const amount = Number(rawValue);
    const targetPesewas = rawValue && Number.isFinite(amount) ? Math.round(amount * 100) : 0;
    const memberCount = selectedBranch
      ? members.filter((member) =>
        member.workspaceId === workspaceId
        && member.branch === selectedBranch.name
        && member.membershipStatus !== "Left"
        && member.duesGroupId === group.id,
      ).length
      : 0;
    return {
      ...group,
      targetPesewas,
      memberCount,
      perMemberPesewas: memberCount ? Math.ceil(targetPesewas / memberCount) : 0,
    };
  }), [branchTargetDraft, members, selectedBranch, settings.duesGroups, workspaceId]);

  const paymentsByMember = useMemo(() => {
    const totals = new Map();
    for (const payment of payments) {
      if (payment.fundraisingBranchTargetId !== selectedBranchTarget?.id) continue;
      totals.set(payment.memberId, (totals.get(payment.memberId) || 0) + payment.amountPesewas);
    }
    return totals;
  }, [payments, selectedBranchTarget]);

  const groupSummary = useMemo(() => {
    if (!selectedCampaign) return [];
    return settings.duesGroups
      .filter((group) => {
        const regionalTarget = selectedCampaign.duesGroupTargets?.[group.id] || 0;
        const allocated = campaignBranchTargets
          .reduce((total, target) => total + (target.duesGroupTargets?.[group.id] || 0), 0);
        const branchTarget = selectedBranchTarget?.duesGroupTargets?.[group.id] || 0;
        return branchScoped ? branchTarget > 0 : regionalTarget > 0 || allocated > 0;
      })
      .map((group) => {
        const allocated = campaignBranchTargets
          .reduce((total, target) => total + (target.duesGroupTargets?.[group.id] || 0), 0);
        return {
          ...group,
          regionalTarget: selectedCampaign.duesGroupTargets?.[group.id] || 0,
          branchTarget: selectedBranchTarget?.duesGroupTargets?.[group.id] || 0,
          allocated,
          paid: paidForGroup(payments, group.id, branchScoped ? profile.branch : ""),
        };
      });
  }, [branchScoped, campaignBranchTargets, payments, profile.branch, selectedBranchTarget, selectedCampaign, settings.duesGroups]);

  const canViewTargetMembers = !regionalAccess
    || Boolean(regionalBranchWorkspace)
      && normalizeName(regionalBranchWorkspace) === normalizeName(selectedBranchTarget?.branch);
  const visibleTargetMembers = selectedBranchTarget && canViewTargetMembers
    ? members
      .filter((member) =>
        member.workspaceId === selectedBranchTarget.workspaceId
        && member.branch === selectedBranchTarget.branch
        && member.membershipStatus !== "Left"
        && Boolean(selectedBranchTarget.duesGroupTargets?.[member.duesGroupId]),
      )
      .sort((left, right) => memberName(left).localeCompare(memberName(right)))
    : [];
  const selectedMember = visibleTargetMembers.find((member) => member.id === selectedMemberId) || null;
  const selectedMemberTarget = selectedBranchTarget && selectedMember
    ? selectedBranchTarget.perMemberTargets?.[selectedMember.duesGroupId] || 0
    : 0;
  const selectedMemberPaid = selectedMember ? paymentsByMember.get(selectedMember.id) || 0 : 0;
  const remainingAmount = Math.max(0, selectedMemberTarget - selectedMemberPaid);
  const existingTargetForBranch = selectedBranch
    ? campaignBranchTargets.find((target) => target.branchId === selectedBranch.id)
    : null;

  function validateTargetInputs(fields) {
    return fields.some((field) => {
      const source = fields === regionalTargetFields ? campaignTargetDraft : branchTargetDraft;
      const value = source[field.id]?.trim() || "";
      if (!value) return false;
      if (!/^\d+(\.\d{1,2})?$/.test(value)) return true;
      const pesewas = Math.round(Number(value) * 100);
      return !Number.isSafeInteger(pesewas) || pesewas < 0 || pesewas > 10000000000;
    });
  }

  async function createRegionalTarget(event) {
    event.preventDefault();
    setPageError("");
    setNotice("");
    if (campaignName.trim().length < 3) {
      setPageError("Enter a campaign name with at least 3 characters.");
      return;
    }
    if (!selectedWorkspace?.id || !selectedWorkspace.region) {
      setPageError("Choose a valid regional workspace before saving this target.");
      return;
    }
    if (validateTargetInputs(regionalTargetFields)) {
      setPageError("Enter valid group targets with up to two decimal places.");
      return;
    }
    if (!regionalTargetFields.some((group) => group.targetPesewas > 0)) {
      setPageError("Set a target for at least one dues group.");
      return;
    }
    setSaving(true);
    try {
      await addDoc(collection(db, "fundraising_campaigns"), {
        workspaceId: selectedWorkspace.id,
        workspaceName: selectedWorkspace.name,
        region: selectedWorkspace.region,
        name: campaignName.trim(),
        status: "ACTIVE",
        duesGroupTargets: Object.fromEntries(
          regionalTargetFields.map((group) => [group.id, group.targetPesewas]),
        ),
        createdAt: serverTimestamp(),
        createdBy: user.uid,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      setCampaignName("");
      setCampaignTargetDraft({});
      setCampaignFormOpen(false);
      setNotice(nationalAccess
        ? "Regional target created. Regional and Branch target amounts are managed independently."
        : "Fundraiser created for your region. You can now allocate its target to your branches.");
    } catch (error) {
      setPageError(`Could not create the regional target: ${error.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function createBranchTarget(event) {
    event.preventDefault();
    setPageError("");
    setNotice("");
    if (!selectedCampaign || selectedCampaign.status !== "ACTIVE") {
      setPageError("Choose an active regional target before setting branch targets.");
      return;
    }
    if (membersLoading || branchesLoading) {
      setPageError("Wait for the branch member roster to finish loading.");
      return;
    }
    if (!selectedBranch) {
      setPageError("Choose a branch in your region.");
      return;
    }
    if (existingTargetForBranch) {
      setPageError("This branch already has a target for the selected campaign.");
      return;
    }
    if (validateTargetInputs(branchTargetFields)) {
      setPageError("Enter valid branch targets with up to two decimal places.");
      return;
    }
    if (!branchTargetFields.some((group) => group.targetPesewas > 0)) {
      setPageError("Set a target for at least one dues group.");
      return;
    }
    if (branchTargetFields.some((group) => group.targetPesewas > 0 && group.memberCount === 0)) {
      setPageError("Each group with a branch target needs at least one eligible member.");
      return;
    }
    setSaving(true);
    try {
      const targetId = `${selectedCampaign.id}_${selectedBranch.id}`;
      const duesGroupTargets = Object.fromEntries(
        branchTargetFields.map((group) => [group.id, group.targetPesewas]),
      );
      const memberCounts = Object.fromEntries(
        branchTargetFields.map((group) => [group.id, group.memberCount]),
      );
      const perMemberTargets = Object.fromEntries(
        branchTargetFields.map((group) => [group.id, group.perMemberPesewas]),
      );
      await setDoc(doc(db, "fundraising_branch_targets", targetId), {
        campaignId: selectedCampaign.id,
        workspaceId: selectedCampaign.workspaceId,
        workspaceName: selectedCampaign.workspaceName,
        region: selectedCampaign.region,
        branchId: selectedBranch.id,
        branch: selectedBranch.name,
        status: "ACTIVE",
        duesGroupTargets,
        memberCounts,
        perMemberTargets,
        createdAt: serverTimestamp(),
        createdBy: user.uid,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      setBranchTargetDraft({});
      setSelectedBranchId("");
      setBranchTargetFormOpen(false);
      setNotice(`Branch targets set for ${selectedBranch.name}. These amounts are independent of the regional ceiling.`);
    } catch (error) {
      setPageError(`Could not set the branch target: ${error.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function recordPayment(event) {
    event.preventDefault();
    if (!canRecordPayment || !selectedCampaign || !selectedBranchTarget || !selectedMember) return;
    setPaymentFormError("");
    setNotice("");
    const amount = Number(paymentAmount);
    const amountPesewas = Math.round(amount * 100);
    if (!Number.isFinite(amount) || !Number.isSafeInteger(amountPesewas) || amountPesewas <= 0) {
      setPaymentFormError("Enter a payment amount greater than GHS 0.00.");
      return;
    }
    if (amountPesewas > remainingAmount) {
      setPaymentFormError(`The recorded amount cannot be more than the remaining ${formatGhs(remainingAmount)}.`);
      return;
    }
    setSavingPayment(true);
    try {
      const { recordFundraisingPayment } = await import("./team.js");
      await recordFundraisingPayment({
        campaignId: selectedCampaign.id,
        branchTargetId: selectedBranchTarget.id,
        memberId: selectedMember.id,
        amountPesewas,
        paymentMethod,
      });
      setSelectedMemberId("");
      setPaymentAmount("");
      setNotice("Fundraiser payment recorded in the church finance ledger.");
    } catch (error) {
      setPaymentFormError(`Could not record the fundraiser payment: ${error.message}`);
    } finally {
      setSavingPayment(false);
    }
  }

  async function closeCampaign(campaign) {
    setPageError("");
    setNotice("");
    try {
      await updateDoc(doc(db, "fundraising_campaigns", campaign.id), {
        status: "CLOSED",
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      setNotice(`${campaign.name} has been closed. Payment history remains available.`);
    } catch (error) {
      setPageError(`Could not close the fundraiser: ${error.message}`);
    }
  }

  return (
    <>
      <section className="welcome-row members-welcome fundraising-welcome">
        <div>
          <span className="eyebrow"><HandCoins size={13} /> NATIONAL / REGIONAL → BRANCH → MEMBERS</span>
          <h1>Fundraising targets</h1>
          <p>
            National sets regional targets; Regional creates fundraisers for its region and allocates them to branches; Branch shares its target equally across eligible members.
            {branchScoped ? ` Showing ${profile.branch || "your branch"} only.` : ""}
          </p>
        </div>
        {canCreateRegionalTargets && (
          <button className="button button-primary" onClick={() => { setCampaignFormOpen((current) => !current); setPageError(""); }}>
            <Plus size={16} /> {campaignFormOpen ? "Cancel" : nationalAccess ? "Set regional target" : "Create fundraiser"}
          </button>
        )}
        {canSetBranchTargets && selectedCampaign?.status === "ACTIVE" && (
          <button className="button button-primary" onClick={() => { setBranchTargetFormOpen((current) => !current); setPageError(""); }}>
            <Plus size={16} /> {branchTargetFormOpen ? "Cancel" : "Set branch targets"}
          </button>
        )}
      </section>
      {campaignsError && <div className="notice-error" role="alert">{campaignsError}</div>}
      {branchTargetsError && <div className="notice-error" role="alert">{branchTargetsError}</div>}
      {workspacesError && <div className="notice-error" role="alert">{workspacesError}</div>}
      {pageError && <div className="notice-error" role="alert">{pageError}</div>}
      {paymentsError && <div className="notice-error" role="alert">{paymentsError}</div>}
      {notice && <div className="team-success visitor-notice" role="status">{notice}</div>}

      {campaignFormOpen && canCreateRegionalTargets && (
        <form className="panel fundraising-create-panel" onSubmit={createRegionalTarget}>
          <div className="panel-heading management-heading">
            <div className="management-title-wrap">
              <div className="management-heading-icon"><CircleDollarSign size={17} /></div>
              <div>
                <h2>{nationalAccess ? "Create a regional target" : "Create a regional fundraiser"}</h2>
                <p>{nationalAccess
                  ? "Choose a region and set an independent target for each dues group."
                  : "Set a fundraising target for your region, then share it with your branches."}</p>
              </div>
            </div>
          </div>
          <div className="form-grid two">
            <label className="field"><span>Target name</span><input value={campaignName} onChange={(event) => setCampaignName(event.target.value)} maxLength={100} required placeholder="e.g. Annual convention support" /></label>
            {nationalAccess ? (
              <label className="field"><span>Regional workspace</span>
                <select value={campaignWorkspaceId} onChange={(event) => setCampaignWorkspaceId(event.target.value)} required>
                  <option value="">Choose a region</option>
                  {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.region} · {workspace.name}</option>)}
                </select>
              </label>
            ) : (
              <label className="field"><span>Regional workspace</span>
                <input value={`${selectedWorkspace?.region || ""} · ${selectedWorkspace?.name || ""}`} readOnly />
              </label>
            )}
          </div>
          <div className="fundraising-target-grid">
            {regionalTargetFields.map((group) => (
              <label className="fundraising-target-card" key={group.id}>
                <span className="fundraising-group-heading"><strong>{group.name}</strong><small>Regional target</small></span>
                <span className="fundraising-amount-input"><span>GHS</span><input inputMode="decimal" value={campaignTargetDraft[group.id] || ""} onChange={(event) => setCampaignTargetDraft((current) => ({ ...current, [group.id]: event.target.value }))} placeholder="0.00" /></span>
              </label>
            ))}
          </div>
          <div className="fundraising-form-footer">
            <span>Regional targets are visible in this workspace and do not cap branch allocations.</span>
            <button className="button button-primary" disabled={saving}>
              {saving ? "Saving…" : nationalAccess ? "Save regional target" : "Create fundraiser"}
            </button>
          </div>
        </form>
      )}

      {branchTargetFormOpen && canSetBranchTargets && selectedCampaign?.status === "ACTIVE" && (
        <form className="panel fundraising-create-panel" onSubmit={createBranchTarget}>
          <div className="panel-heading management-heading">
            <div className="management-title-wrap">
              <div className="management-heading-icon"><Users size={17} /></div>
              <div><h2>Set targets for a branch</h2><p>Each branch target is divided across its eligible members in each group.</p></div>
            </div>
          </div>
          <label className="field"><span>Branch</span>
            <select value={selectedBranchId} onChange={(event) => setSelectedBranchId(event.target.value)} required>
              <option value="">Choose a branch</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id} disabled={campaignBranchTargets.some((target) => target.branchId === branch.id)}>
                  {branch.name}{campaignBranchTargets.some((target) => target.branchId === branch.id) ? " · target set" : ""}
                </option>
              ))}
            </select>
          </label>
          {existingTargetForBranch ? (
            <div className="notice-warning">{selectedBranch?.name} already has a target for this regional campaign.</div>
          ) : (
            <div className="fundraising-target-grid">
              {branchTargetFields.map((group) => (
                <label className="fundraising-target-card" key={group.id}>
                  <span className="fundraising-group-heading"><strong>{group.name}</strong><small><Users size={12} /> {membersLoading ? "…" : group.memberCount} eligible</small></span>
                  <span className="fundraising-amount-input"><span>GHS</span><input inputMode="decimal" value={branchTargetDraft[group.id] || ""} onChange={(event) => setBranchTargetDraft((current) => ({ ...current, [group.id]: event.target.value }))} placeholder="0.00" /></span>
                  <span className="fundraising-share-preview">{group.targetPesewas > 0 ? group.memberCount ? `${formatGhs(group.perMemberPesewas)} per member` : "No eligible members" : "No target set"}</span>
                </label>
              ))}
            </div>
          )}
          <div className="fundraising-form-footer">
            <span>Branch allocations are independent of the Regional target; each member share rounds up to the nearest pesewa.</span>
            <button className="button button-primary" disabled={saving || membersLoading || branchesLoading || Boolean(existingTargetForBranch)}>
              {saving ? "Saving…" : membersLoading || branchesLoading ? "Loading branch…" : "Save branch target"}
            </button>
          </div>
        </form>
      )}

      <section className="fundraising-workspace">
        <div className="panel fundraising-campaign-panel">
          <div className="panel-heading management-heading">
            <div className="management-title-wrap">
              <div className="management-heading-icon"><HandCoins size={17} /></div>
              <div>
                <h2>{nationalAccess ? "Regional targets" : "Regional fundraisers"}</h2>
                <p>{nationalAccess ? "Targets across the national network." : "Fundraisers created for your region."}</p>
              </div>
            </div>
            <span className="fundraising-count">{campaigns.length}</span>
          </div>
          {campaignsLoading ? <div className="table-state">Loading regional targets…</div> : campaigns.length ? (
            <div className="fundraising-campaign-list">
              {campaigns.map((campaign) => (
                <button
                  className={`fundraising-campaign-option ${selectedCampaignId === campaign.id ? "selected" : ""}`}
                  key={campaign.id}
                  onClick={() => { setSelectedCampaignId(campaign.id); setSelectedMemberId(""); }}
                >
                  <span className="fundraising-campaign-icon"><HandCoins size={16} /></span>
                  <span className="fundraising-campaign-copy">
                    <strong>{campaign.name}</strong>
                    <small>{campaign.workspaceName || campaign.region} · {campaign.region}</small>
                  </span>
                  <span className={`fundraising-status ${campaign.status === "ACTIVE" ? "active" : ""}`}>{campaign.status === "ACTIVE" ? "Active" : "Closed"}</span>
                </button>
              ))}
            </div>
          ) : <div className="management-empty">{nationalAccess
            ? "No regional targets yet. Set one for a region to begin."
            : regionalAccess
              ? "No fundraisers have been created for this region yet."
              : "No regional targets have been set for this workspace yet."}</div>}
        </div>

        {selectedCampaign && (
          <div className="fundraising-detail">
            <section className="panel fundraising-detail-heading">
              <div>
                <span className="eyebrow"><HandCoins size={13} /> {selectedCampaign.region} · REGIONAL FUNDRAISER</span>
                <h2>{selectedCampaign.name}</h2>
                <p>{selectedCampaign.status === "ACTIVE" ? "Regional goals are independent of the branch amounts set by the Regional team." : "Closed regional target · Payment history is preserved."}</p>
              </div>
              {canCreateRegionalTargets && selectedCampaign.status === "ACTIVE" && (
                <button className="button button-quiet" onClick={() => closeCampaign(selectedCampaign)}><Check size={15} /> Close target</button>
              )}
            </section>

            <section className="fundraising-group-grid" aria-label="Regional group targets">
              {groupSummary.map((group) => (
                <article className="panel fundraising-group-card" key={group.id}>
                  <div className="fundraising-group-card-top"><span>{group.name}</span><span className="fundraising-group-icon"><Users size={15} /></span></div>
                  <strong className="fundraising-group-target">{formatGhs(branchScoped ? group.branchTarget : group.regionalTarget)}</strong>
                  <small className="fundraising-scope-note">{branchScoped ? "Your branch target" : "Regional target"}</small>
                  {!branchScoped && (
                    <div className="fundraising-group-metrics"><span>Branch targets combined</span><strong>{formatGhs(group.allocated)}</strong></div>
                  )}
                  {branchScoped && selectedBranchTarget && (
                    <div className="fundraising-group-metrics"><span>Per-member share</span><strong>{formatGhs(selectedBranchTarget.perMemberTargets?.[group.id] || 0)}</strong></div>
                  )}
                  {canViewPayments && (
                    <>
                      <div className="fundraising-group-progress"><span style={{ width: `${Math.min(100, (branchScoped ? group.branchTarget : group.regionalTarget) ? (group.paid / (branchScoped ? group.branchTarget : group.regionalTarget)) * 100 : 0)}%` }} /></div>
                      <div className="fundraising-group-footer"><span>{formatGhs(group.paid)} received</span><span>{(branchScoped ? group.branchTarget : group.regionalTarget) ? Math.round((group.paid / (branchScoped ? group.branchTarget : group.regionalTarget)) * 100) : 0}%</span></div>
                    </>
                  )}
                </article>
              ))}
            </section>

            <section className="panel fundraising-member-panel">
              <div className="panel-heading management-heading">
                <div className="management-title-wrap">
                  <div className="management-heading-icon"><Users size={17} /></div>
                  <div><h2>Branch allocations</h2><p>{branchScoped ? "Your branch target and member shares." : "Regional activity across branches. Select a branch to inspect its member shares; Branch teams manage member payments."}</p></div>
                </div>
                {(paymentsLoading || branchTargetsLoading) && <span className="live-tag"><span /> Updating</span>}
              </div>
              {branchTargetsLoading ? <div className="table-state">Loading branch targets…</div> : campaignBranchTargets.length ? (
                <div className="table-scroll">
                  <table className="member-table fundraising-member-table">
                    <thead><tr><th>BRANCH</th><th>GROUP TARGETS</th><th>MEMBERS</th><th>RECEIVED</th><th /></tr></thead>
                    <tbody>{campaignBranchTargets.map((target) => {
                      const branchTargetTotal = settings.duesGroups.reduce(
                        (total, group) => total + (target.duesGroupTargets?.[group.id] || 0), 0,
                      );
                      const memberCount = Object.values(target.memberCounts || {}).reduce((total, count) => total + count, 0);
                      const received = payments
                        .filter((payment) => payment.fundraisingBranchTargetId === target.id)
                        .reduce((total, payment) => total + payment.amountPesewas, 0);
                      return (
                        <tr key={target.id}>
                          <td><strong>{target.branch}</strong></td>
                          <td>{formatGhs(branchTargetTotal)}</td>
                          <td>{memberCount}</td>
                          <td>{canViewPayments ? paymentsLoading ? "…" : formatGhs(received) : "Branch access only"}</td>
                          <td><button className="fundraising-record-button" onClick={() => setSelectedBranchTargetId(target.id)}>View members</button></td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                </div>
              ) : branchScoped ? (
                <div className="management-empty">Your Regional administrator has not set a branch target for this campaign yet.</div>
              ) : (
                <div className="management-empty">No branch targets have been set for this regional campaign yet.</div>
              )}
            </section>

            {selectedBranchTarget && (
              <section className="panel fundraising-member-panel">
                <div className="panel-heading management-heading">
                  <div className="management-title-wrap">
                    <div className="management-heading-icon"><Users size={17} /></div>
                    <div><h2>{selectedBranchTarget.branch} member shares</h2><p>Each share is based on the branch target and group roster when the Regional team set it. Branch teams manage member payments.</p></div>
                  </div>
                </div>
                {regionalAccess && !canViewTargetMembers ? (
                  <div className="management-empty">
                    Open this branch from Regions &amp; branches → Members to view its member shares.
                  </div>
                ) : membersLoading ? <div className="table-state">Loading the member roster…</div> : visibleTargetMembers.length ? (
                  <div className="table-scroll">
                    <table className="member-table fundraising-member-table">
                      <thead><tr><th>MEMBER</th><th>DUES GROUP</th><th>SHARE</th>{canViewPayments && <><th>PAID</th><th>REMAINING</th></>}<th /></tr></thead>
                      <tbody>{visibleTargetMembers.map((member) => {
                        const target = selectedBranchTarget.perMemberTargets?.[member.duesGroupId] || 0;
                        const paid = paymentsByMember.get(member.id) || 0;
                        const remaining = Math.max(0, target - paid);
                        const group = settings.duesGroups.find((item) => item.id === member.duesGroupId);
                        return (
                          <tr key={member.id}>
                            <td><strong>{memberName(member)}</strong></td>
                            <td>{group?.name || "Unassigned"}</td>
                            <td>{formatGhs(target)}</td>
                            {canViewPayments && (
                              <>
                                <td>{paymentsLoading ? "…" : formatGhs(paid)}</td>
                                <td className={remaining ? "fundraising-remaining" : "fundraising-paid"}>{formatGhs(remaining)}</td>
                              </>
                            )}
                            <td>{canRecordPayment ? (
                              <button
                                className="fundraising-record-button"
                                disabled={selectedCampaign.status !== "ACTIVE" || selectedBranchTarget.status !== "ACTIVE" || remaining <= 0 || paymentsLoading}
                                onClick={() => {
                                  setSelectedMemberId(member.id);
                                  setPaymentAmount((remaining / 100).toFixed(2));
                                  setPaymentFormError("");
                                }}
                              >
                                <ArrowDownToLine size={13} /> Record
                              </button>
                            ) : <span className="fundraising-private-note">Branch access only</span>}</td>
                          </tr>
                        );
                      })}</tbody>
                    </table>
                  </div>
                ) : <div className="management-empty">{branchScoped ? "No eligible members in your branch belong to a targeted dues group." : "No eligible members in this branch belong to a targeted dues group."}</div>}
                {selectedMember && (
                  <form className="fundraising-payment-form" onSubmit={recordPayment}>
                    <div><strong>Record payment · {memberName(selectedMember)}</strong><span>{formatGhs(remainingAmount)} remaining</span></div>
                    {paymentFormError && <p className="form-error" role="alert">{paymentFormError}</p>}
                    <label className="field"><span>Amount (GHS)</span><input type="number" min="0.01" max={(remainingAmount / 100).toFixed(2)} step="0.01" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} required /></label>
                    <label className="field"><span>Payment method</span><select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>{PAYMENT_METHODS.map((method) => <option key={method}>{method}</option>)}</select></label>
                    <button className="button button-primary" disabled={savingPayment || remainingAmount <= 0}>{savingPayment ? "Saving…" : "Save payment"}</button>
                    <button type="button" className="button button-quiet" onClick={() => setSelectedMemberId("")}>Cancel</button>
                  </form>
                )}
              </section>
            )}
          </div>
        )}
      </section>
    </>
  );
}
