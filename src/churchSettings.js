import { CHURCH_SERVICES } from "./churchOptions.js";

export const DEFAULT_FINANCE_CATEGORIES = [
  { id: "welfare_contribution", label: "Welfare contribution", direction: "income", transactionType: "welfare_contribution" },
  { id: "membership_dues", label: "Membership dues", direction: "income", transactionType: "membership_dues" },
  { id: "dues_payment", label: "Dues payment", direction: "income", transactionType: "dues_payment" },
  { id: "other_income", label: "Other income", direction: "income", transactionType: "other_income" },
  { id: "expense", label: "Other expense", direction: "expense", transactionType: "expense" },
];

export const DEFAULT_DUES_GROUPS = [
  { id: "dues_group_1", name: "Group 1", leader: "Elder Yaw Fandoh Safo" },
  { id: "dues_group_2", name: "Group 2", leader: "Elder Ekow Arthur" },
  { id: "dues_group_3", name: "Group 3", leader: "Elder Nana Aboagye" },
  { id: "dues_group_4", name: "Group 4", leader: "Elder Joe Gyekye" },
  { id: "dues_group_5", name: "Group 5", leader: "Elder Ayoma Akandawin" },
];

export const DEFAULT_CHURCH_SETTINGS = {
  departments: [],
  services: CHURCH_SERVICES,
  financeCategories: DEFAULT_FINANCE_CATEGORIES,
  duesGroups: DEFAULT_DUES_GROUPS,
};

const INCOME_TRANSACTION_TYPES = new Set([
  "welfare_contribution",
  "membership_dues",
  "dues_payment",
  "other_income",
]);

export function normalizeChurchSettings(value) {
  if (!value) return DEFAULT_CHURCH_SETTINGS;
  const departments = Array.isArray(value.departments)
    ? value.departments.filter((item) => typeof item === "string")
    : DEFAULT_CHURCH_SETTINGS.departments;
  const services = Array.isArray(value.services)
    ? value.services.filter((item) => typeof item === "string")
    : DEFAULT_CHURCH_SETTINGS.services;
  const financeCategories = Array.isArray(value.financeCategories)
    ? value.financeCategories.filter((item) =>
      item &&
      typeof item.id === "string" &&
      typeof item.label === "string" &&
      ["income", "expense"].includes(item.direction),
    ).map((item) => ({
      id: item.id,
      label: item.label,
      direction: item.direction,
      transactionType: item.direction === "expense"
        ? "expense"
        : INCOME_TRANSACTION_TYPES.has(item.transactionType)
        ? item.transactionType
        : "other_income",
    }))
    : DEFAULT_CHURCH_SETTINGS.financeCategories;
  const duesGroups = DEFAULT_DUES_GROUPS.map((defaultGroup) => {
    const configuredGroup = Array.isArray(value.duesGroups)
      ? value.duesGroups.find((group) => group?.id === defaultGroup.id)
      : null;
    return {
      id: defaultGroup.id,
      name: typeof configuredGroup?.name === "string" ? configuredGroup.name : defaultGroup.name,
      leader: typeof configuredGroup?.leader === "string" ? configuredGroup.leader : defaultGroup.leader,
    };
  });
  return { departments, services, financeCategories, duesGroups };
}
