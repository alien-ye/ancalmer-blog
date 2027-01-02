// Calendar dates only. UTC arithmetic avoids host time zone offsets.
export function lessonDate(week, day) {
  return new Date(Date.UTC(2027, 0, 4 + (week - 1) * 7 + day - 1))
    .toISOString()
    .slice(0, 10);
}
export const courseDates = {
  startDate: lessonDate(1, 1),
  targetDate: lessonDate(11, 5),
};
