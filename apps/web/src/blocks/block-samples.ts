// Custom blocks for the stories: a week of habits, one that draws the jobs in the garden,
// one with a fault in its code, and two that change rows by themselves.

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

/** A bar of how far the jobs are, and under it a tile for each, with what is done stepping back. */
export const jobTiles = `<style>
  #bar { display: flex; gap: 4px; margin-bottom: 16px; }
  #bar div { display: flex; flex-direction: column; gap: 6px; min-width: 0; overflow-wrap: anywhere; }
  #bar span { height: 10px; border-radius: 999px; background: var(--muted); }
  #bar .done span { background: var(--chart-2); }
  #bar .doing span { background: var(--chart-1); }
  #bar small { color: var(--muted-foreground); font-size: 12px; }
  #tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
  button { font: inherit; color: inherit; text-align: left; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius); background: none; cursor: pointer; }
  button:hover { background: var(--accent); }
  button.done { color: var(--muted-foreground); }
  button small { display: block; color: var(--muted-foreground); }
</style>
<div id="bar"></div>
<div id="tiles"></div>
<script>
  loom.onRows(({ rows, properties }) => {
    const states = properties.State.options;
    const partOf = (row) => states.find(({ name }) => name === row.values.State)?.part;
    bar.replaceChildren(...states.flatMap(({ name, part }) => {
      const count = rows.filter((row) => row.values.State === name).length;
      if (count === 0) return [];
      const piece = document.createElement("div");
      piece.className = part;
      piece.style.flex = count;
      piece.append(document.createElement("span"), document.createElement("small"));
      piece.lastChild.textContent = name + " " + count;
      return [piece];
    }));
    tiles.replaceChildren(...rows.map((row) => {
      const tile = document.createElement("button");
      tile.className = partOf(row);
      tile.textContent = row.title;
      const who = document.createElement("small");
      who.textContent = row.words.Who ?? "Nobody yet";
      tile.append(who);
      tile.onclick = () => loom.open(row.id);
      return tile;
    }));
  });
</script>`;

export const eager = `<script>
  loom.onRows(({ rows }) => loom.set(rows[0].id, { Who: null }));
</script>`;

/** It wants to change a row as soon as the focus comes to it, without any press. */
export const onFocus = `<script>
  addEventListener("focus", () =>
    loom.set("9a000000-0000-4000-8000-000000000001", { Who: null }));
</script>`;

/** The same with a new row. */
export const addsOnFocus = `<script>
  addEventListener("focus", () => loom.add("Weed the path"));
</script>`;
