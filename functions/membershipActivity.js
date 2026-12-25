export const MEMBER_ACTIVITY_WINDOW_MONTHS = 3;
export const MEMBER_ACTIVITY_ATTENDANCE_THRESHOLD = 0.4;
const NON_INCOME_TRANSACTION_TYPES = new Set(["expense", "welfare_support"]);

function isDateKey(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function getMembershipActivityWindow(todayKey) {
  if (!isDateKey(todayKey)) return null;
  const today = new Date(`${todayKey}T00:00:00.000Z`);
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - MEMBER_ACTIVITY_WINDOW_MONTHS, 1));
  start.setUTCDate(Math.min(
    today.getUTCDate(),
    new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate(),
  ));
  return { from: start.toISOString().slice(0, 10), to: todayKey };
}

export function getMembershipActivityStatus(memberId, attendanceEvents, financialRecords, financeCategories, todayKey) {
  const activityWindow = getMembershipActivityWindow(todayKey);
  if (!activityWindow) return "Inactive";
  const isInWindow = (date) =>
    isDateKey(date) && date >= activityWindow.from && date <= activityWindow.to;
  const markedEvents = attendanceEvents.filter((event) =>
    isInWindow(event.date) &&
    ["present", "late", "absent", "excused"].includes(event.memberMarks?.[memberId]),
  );
  const attendedEvents = markedEvents.filter((event) =>
    ["present", "late"].includes(event.memberMarks[memberId]),
  );
  const attendanceQualified = markedEvents.length > 0 &&
    attendedEvents.length / markedEvents.length >= MEMBER_ACTIVITY_ATTENDANCE_THRESHOLD;
  const contributionQualified = financialRecords.some((record) => {
    if (
      record.memberId !== memberId ||
      !isInWindow(record.date) ||
      !Number.isSafeInteger(record.amountPesewas) ||
      record.amountPesewas <= 0
    ) return false;
    const category = financeCategories instanceof Map
      ? financeCategories.get(record.categoryId)
      : Array.isArray(financeCategories)
        ? financeCategories.find((item) => item.id === record.categoryId)
        : null;
    return category
      ? category.direction === "income"
      : !NON_INCOME_TRANSACTION_TYPES.has(record.type);
  });
  return attendanceQualified && contributionQualified ? "Active" : "Inactive";
}
