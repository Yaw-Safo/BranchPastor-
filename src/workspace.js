import { collection, query, where } from "firebase/firestore";

export const GHANA_REGIONS = [
  "Greater Accra",
  "Ashanti",
  "Western",
  "Central",
  "Eastern A",
  "Eastern B",
  "Brong Ahafo (BA)",
  "Volta",
  "Outside Ghana",
];

export const ACCESS_LEVELS = [
  {
    value: "national",
    label: "National Access",
    shortLabel: "National",
    detail: "Oversee Regional access and monitor activity across the church network.",
  },
  {
    value: "regional",
    label: "Regional Access",
    shortLabel: "Regional",
    detail: "Manage branch records and access within one region.",
  },
  {
    value: "branch",
    label: "Branch Access",
    shortLabel: "Branch",
    detail: "Manage the members of one branch only.",
  },
];

export function normalizeAccessLevel(profile) {
  if (!profile) return "branch";
  if (ACCESS_LEVELS.some((level) => level.value === profile.accessLevel)) {
    return profile.accessLevel;
  }
  if (!profile.workspaceId) return "national";
  if (profile.branch) return "branch";
  return "regional";
}

export function accessLevelMeta(profile) {
  const value = normalizeAccessLevel(profile);
  return ACCESS_LEVELS.find((level) => level.value === value) || ACCESS_LEVELS[2];
}

export function isNationalProfile(profile) {
  return normalizeAccessLevel(profile) === "national";
}

export function isRegionalProfile(profile) {
  return normalizeAccessLevel(profile) === "regional";
}

export function isBranchProfile(profile) {
  return normalizeAccessLevel(profile) === "branch";
}

export function normalizeName(value) {
  return String(value || "").trim().toLocaleLowerCase();
}

export function memberMatchesBranch(member, profile) {
  if (!isBranchProfile(profile)) return true;
  const assignedBranch = normalizeName(profile.branch);
  if (!assignedBranch) return false;
  return normalizeName(member?.branch) === assignedBranch;
}

export function branchMatchesProfile(branch, profile) {
  const level = normalizeAccessLevel(profile);
  if (level === "national") return true;
  if (level === "regional") {
    return normalizeName(branch?.region) === normalizeName(profile.region);
  }
  return normalizeName(branch?.name) === normalizeName(profile.branch)
    && normalizeName(branch?.region) === normalizeName(profile.region);
}

export function createBranchData(profile, { name, region, leader = "", workspaceId = "" }) {
  const level = normalizeAccessLevel(profile);
  const resolvedRegion = level === "regional" ? profile.region || region : region;
  return {
    name,
    region: resolvedRegion,
    leader,
    ...(workspaceId ? { workspaceId } : {}),
  };
}

export function accessCollection(db, name, profile, options = {}) {
  const base = collection(db, name);
  if (isNationalProfile(profile)) return base;
  const workspaceId = profile?.workspaceId || "";
  if (!workspaceId) return query(base, where("workspaceId", "==", "__no_workspace__"));
  const constraints = [where("workspaceId", "==", workspaceId)];
  const regionField = typeof options.regionField === "string" ? options.regionField.trim() : "";
  if (isRegionalProfile(profile) && regionField) {
    constraints.push(where(regionField, "==", profile?.region || ""));
  }
  const branchField = typeof options.branchField === "string" ? options.branchField.trim() : "";
  if (isBranchProfile(profile) && branchField && profile?.branch) {
    constraints.push(where(branchField, "==", profile.branch));
  }
  if (options.memberlessOnly) {
    constraints.push(
      where("memberId", "==", null),
      where("memberName", "==", null),
    );
  }
  return query(base, ...constraints);
}

export function regionWorkspaceName(region) {
  return region ? `${region} Region Workspace` : "";
}

export function workspaceCollection(db, name, workspaceId) {
  const base = collection(db, name);
  return workspaceId ? query(base, where("workspaceId", "==", workspaceId)) : base;
}

export function workspaceSettingsId(workspaceId) {
  return workspaceId || "main";
}

export function workspaceFields(workspaceId, data = {}) {
  return workspaceId ? { ...data, workspaceId } : data;
}

export const withWorkspace = workspaceFields;
