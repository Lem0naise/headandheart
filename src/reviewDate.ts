const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

export function reviewDate(dateWatched: number) {
  return dateWatched > 0 ? dateFormat.format(dateWatched) : "Undated";
}
