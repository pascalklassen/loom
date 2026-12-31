// Custom blocks for the stories: a week of habits, and one with a fault in its code.

export const habits = `<style>
  table { border-collapse: separate; border-spacing: 6px; }
  th { font-weight: 500; text-align: left; padding-right: 12px; white-space: nowrap; color: var(--foreground); }
  thead th { color: var(--muted-foreground); text-align: center; padding: 0; }
  td { width: 28px; height: 28px; border-radius: var(--radius); background: var(--muted); }
  td.done { background: var(--chart-2); }
</style>
<table>
  <thead><tr id="days"><td style="background: none"></td></tr></thead>
  <tbody id="habits"></tbody>
</table>
<script>
  const habits = { Read: "1101101", Run: "0100100", "Water the beds": "1111011" };
  for (const day of ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]) {
    days.insertAdjacentHTML("beforeend", "<th scope=col>" + day + "</th>");
  }
  for (const [name, done] of Object.entries(habits)) {
    const row = document.getElementById("habits").insertRow();
    row.innerHTML = "<th scope=row>" + name + "</th>";
    for (const each of done) row.insertCell().className = each === "1" ? "done" : "";
  }
</script>`;

export const faulty = `<h2>Expenses by month</h2>
<script>
  const months = undefined;
  months.map((month) => month.total);
</script>`;
