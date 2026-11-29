// Who works next to AI? — D3 v7
// Data comes from data/app.json, built by prep_data.py.

const COLORS = {none: "#e3e2dd", minimal: "#c4c3bc", g1: "#b7d3f8", g2: "#7fb0ef", g3: "#3987e5", g4: "#184f95"};
// Plain-language names for the ILO's levels (the ILO's own term is in parentheses)
const LEVEL = {
  g4: "Highest exposure", g3: "High exposure", g2: "Moderate exposure",
  g1: "Low exposure", minimal: "Minimal exposure", none: "Not exposed",
};
const ILO_NAME = {g4: "Gradient 4", g3: "Gradient 3", g2: "Gradient 2", g1: "Gradient 1",
                  minimal: "Minimal exposure", none: "Not exposed"};
const EXPOSED = ["g1", "g2", "g3", "g4"];   // the ILO's definition of "exposed"
const HIGH_FIRST = ["g4", "g3", "g2", "g1", "minimal", "none"];
const ACCENT = "#eb6834";
const BLUE = "#2a78d6";
const N_DOTS = 200;            // 1 dot = 0.5% of a country's workers
const DURATION = 900;          // ms for dot transitions
const SEX_LABEL = {all: "workers", women: "employed women", men: "employed men"};

const state = {
  country: "DEU",
  sex: "all",
  groupBy: "occupation",
  focus: null,          // null, {type: "group", isco}, or {type: "level", cat}
  job: null,
  guess: 0.15,
  revealed: false,
  guessCountry: null,
};

let data, countryById, oecdById, groupByIsco;
const pct = d3.format(".0%");
const pct1 = d3.format(".1%");
const people = v => d3.format(".3~s")(v * 1000).replace("G", "B");  // emp is in thousands

d3.json("data/app.json").then(init).catch(err => {
  // Show loading/setup errors on the page instead of failing silently
  console.error(err);
  d3.select("body").insert("div", ":first-child")
    .attr("style", "background:#fde8e1;color:#8a2c0d;padding:12px 24px;font-size:14px")
    .text(`Something went wrong loading the page: ${err.message}. Check the browser console for details.`);
});

function init(json) {
  data = json;
  countryById = new Map(data.countries.map(d => [d.iso3, d]));
  oecdById = new Map(data.oecd.countries.map(d => [d.iso3, d]));
  groupByIsco = new Map(data.groups.map(g => [g.isco, g]));
  if (!countryById.has(state.country)) state.country = data.countries[0].iso3;

  setupGuess();
  setupControls();
  setupSearch();
  update(false);

  let t;
  window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => { drawGuess(); update(false); }, 150); });
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

// Split `total` whole units across `weights`, keeping the sum exact (largest remainder).
function allocate(weights, total) {
  const sum = d3.sum(weights) || 1;
  const raw = weights.map(w => (w / sum) * total);
  const out = raw.map(Math.floor);
  const left = total - d3.sum(out);
  raw.map((v, i) => [v - Math.floor(v), i]).sort((x, y) => y[0] - x[0])
     .slice(0, left).forEach(([, i]) => out[i]++);
  return out;
}

const groupShares = (country, sex) => {
  const emp = country.emp[sex], total = d3.sum(emp);
  return emp.map(v => v / total);
};

// Share of workers at each exposure level
function levelShares(country, sex) {
  const shares = groupShares(country, sex);
  return Object.fromEntries(HIGH_FIRST.map(c => [c, d3.sum(data.groups, (g, i) => shares[i] * g.mix[c])]));
}

const exposedShare = (country, sex) => d3.sum(EXPOSED, c => levelShares(country, sex)[c]);

// One object per dot. Ids are stable (group-level-index), so dots glide when settings change.
function makeDots(country, sex) {
  const perGroup = allocate(groupShares(country, sex), N_DOTS);
  const dots = [];
  data.groups.forEach((g, gi) => {
    const perCat = allocate(HIGH_FIRST.map(c => g.mix[c]), perGroup[gi]);
    HIGH_FIRST.forEach((c, ci) => {
      for (let k = 0; k < perCat[ci]; k++) dots.push({id: `${g.isco}-${c}-${k}`, isco: g.isco, cat: c});
    });
  });
  return dots;
}

const inFocus = d => !state.focus ||
  (state.focus.type === "group" ? d.isco === state.focus.isco : d.cat === state.focus.cat);
const sameFocus = f => state.focus && f && state.focus.type === f.type &&
  (f.type === "group" ? state.focus.isco === f.isco : state.focus.cat === f.cat);

function setFocus(f) {
  state.focus = sameFocus(f) ? null : f;   // clicking the same thing again closes it
  update();
  // On narrow screens the detail panel sits below the chart, so bring it into view
  if (state.focus && window.innerWidth <= 1000) {
    document.getElementById("detail").scrollIntoView({behavior: "smooth", block: "start"});
  }
}

// ---------------------------------------------------------------------------
// Dot layout: positions dots and returns labels plus clickable areas
// ---------------------------------------------------------------------------

function dotRadius(width) {
  return width < 420 ? 4 : width < 640 ? 5 : 6;
}

function layout(dots, width, country) {
  const r = dotRadius(width);
  const step = r * 2 + 3;
  const labels = [];
  const hits = [];
  const order = Object.fromEntries(HIGH_FIRST.map((c, i) => [c, i]));

  if (state.groupBy === "occupation") {
    const cols = width < 420 ? 2 : 3;
    const colW = width / cols;
    const perRow = Math.max(4, Math.floor((colW - 18) / step));
    const shares = groupShares(country, state.sex);
    let y = 0;
    for (let row = 0; row * cols < data.groups.length; row++) {
      let rowH = 0;
      const rowGroups = data.groups.slice(row * cols, row * cols + cols);
      rowGroups.forEach((g, j) => {
        const gi = row * cols + j, x0 = j * colW;
        const members = dots.filter(d => d.isco === g.isco).sort((p, q) => order[p.cat] - order[q.cat]);
        members.forEach((d, k) => {
          d.x = x0 + r + (k % perRow) * step;
          d.y = y + 38 + r + Math.floor(k / perRow) * step;
        });
        labels.push({id: `g${g.isco}`, x: x0, y: y + 13, text: g.label, sub: pct(shares[gi]),
                     focus: {type: "group", isco: g.isco}});
        rowH = Math.max(rowH, 38 + Math.ceil(Math.max(members.length, 1) / perRow) * step);
      });
      rowGroups.forEach((g, j) => hits.push({id: `g${g.isco}`, x: j * colW - 6, y: y - 4, w: colW - 6,
                                             h: rowH + 8, focus: {type: "group", isco: g.isco}, label: g.label}));
      y += rowH + 22;
    }
    return {labels, hits, height: y};
  }

  // Group by exposure level, most exposed first
  const perRow = Math.max(8, Math.floor((width - 4) / step));
  const shares = levelShares(country, state.sex);
  let y = 0;
  HIGH_FIRST.forEach(c => {
    const members = dots.filter(d => d.cat === c).sort((p, q) => p.isco - q.isco);
    members.forEach((d, k) => {
      d.x = r + (k % perRow) * step;
      d.y = y + 22 + r + Math.floor(k / perRow) * step;
    });
    const h = 22 + Math.ceil(Math.max(members.length, 1) / perRow) * step;
    labels.push({id: `c-${c}`, x: 0, y: y + 13, text: LEVEL[c], sub: pct(shares[c]), inline: true,
                 focus: {type: "level", cat: c}});
    hits.push({id: `c-${c}`, x: -6, y: y - 4, w: width + 12, h: h + 8, focus: {type: "level", cat: c}, label: LEVEL[c]});
    y += h + 16;
  });
  return {labels, hits, height: y};
}

// ---------------------------------------------------------------------------
// Centerpiece: headline, summary bar, dots
// ---------------------------------------------------------------------------

function drawHeadline(country) {
  const shares = levelShares(country, state.sex);
  d3.select("#headline").html(`
    <h3>${country.name}<span class="year">${country.year} data</span></h3>
    <div class="stats">
      <div class="stat"><strong>${pct(exposedShare(country, state.sex))}</strong>
        of ${SEX_LABEL[state.sex]} are in jobs exposed to generative AI</div>
      <div class="stat"><strong>${pct(shares.g4 + shares.g3)}</strong>
        are in the two most exposed levels</div>
    </div>`);
}

// A 100% bar across the six levels; segments are clickable
function drawSummaryBar(country) {
  const svg = d3.select("#summary-bar");
  const width = svg.node().clientWidth || 600, height = 46;
  svg.attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);
  const shares = levelShares(country, state.sex);
  let acc = 0;
  const segs = HIGH_FIRST.map(c => { const s = {cat: c, x0: acc, v: shares[c]}; acc += shares[c]; return s; });
  const x = d3.scaleLinear().domain([0, 1]).range([0, width]);

  const g = svg.selectAll("g.seg").data(segs, d => d.cat).join(enter => {
    const e = enter.append("g").attr("class", "seg").attr("tabindex", 0).attr("role", "button");
    e.append("rect").attr("y", 0).attr("height", 22);
    e.append("text").attr("y", 38).attr("font-size", 11);
    e.append("title");
    return e;
  });
  g.attr("aria-label", d => `${LEVEL[d.cat]}: ${pct(d.v)}. Click to drill down.`)
    .on("click", (e, d) => setFocus({type: "level", cat: d.cat}))
    .on("keydown", (e, d) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setFocus({type: "level", cat: d.cat}); } });
  g.select("title").text(d => `${LEVEL[d.cat]} (${ILO_NAME[d.cat]}): ${pct1(d.v)}`);
  g.select("rect")
    .attr("fill", d => COLORS[d.cat]).attr("stroke", "#fff").attr("stroke-width", 2)
    .transition().duration(DURATION)
    .attr("x", d => x(d.x0)).attr("width", d => Math.max(0, x(d.v)))
    .attr("opacity", d => !state.focus || sameFocus({type: "level", cat: d.cat}) || state.focus.type === "group" ? 1 : 0.3);
  // Label a segment only if it's wide enough
  g.select("text")
    .attr("fill", d => sameFocus({type: "level", cat: d.cat}) ? "#1f1e1c" : "#52514e")
    .attr("font-weight", d => sameFocus({type: "level", cat: d.cat}) ? 700 : 400)
    .text(d => x(d.v) > 70 ? `${LEVEL[d.cat].replace(" exposure", "")} ${pct(d.v)}` : x(d.v) > 26 ? pct(d.v) : "")
    .transition().duration(DURATION)
    .attr("x", d => x(d.x0) + 2);
}

function drawDots(country, animate) {
  const svg = d3.select("#dots");
  const width = svg.node().clientWidth || 700;
  const dots = makeDots(country, state.sex);
  const {labels, hits, height} = layout(dots, width, country);
  const r = dotRadius(width);
  svg.attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);

  const t = svg.transition().duration(animate ? DURATION : 0).ease(d3.easeCubicInOut);
  const job = state.job;
  const isMatch = d => job && d.isco === job.isco && d.cat === job.cat;

  svg.selectAll("circle.dot")
    .data(dots, d => d.id)
    .join(
      enter => enter.append("circle").attr("class", "dot")
        .attr("cx", d => d.x).attr("cy", d => d.y).attr("r", 0),
      update => update,
      exit => exit.transition(t).attr("r", 0).remove()
    )
    .attr("fill", d => COLORS[d.cat])
    .attr("stroke", d => isMatch(d) ? ACCENT : "none")
    .attr("stroke-width", 2.5)
    .transition(t)
    .attr("cx", d => d.x).attr("cy", d => d.y)
    .attr("r", d => isMatch(d) ? r + 1 : r)
    .attr("opacity", d => inFocus(d) ? 1 : 0.18);

  svg.selectAll("text.dot-label")
    .data(labels, d => d.id)
    .join(
      enter => enter.append("text").attr("class", "dot-label").attr("x", d => d.x).attr("y", d => d.y).attr("opacity", 0),
      update => update,
      exit => exit.transition(t).attr("opacity", 0).remove()
    )
    .classed("focused", d => sameFocus(d.focus))
    .call(text => text.selectAll("tspan").remove())
    .call(text => {
      text.append("tspan").text(d => d.text);
      text.append("tspan").attr("class", "pct")
        .attr("x", d => d.inline ? null : d.x).attr("dy", d => d.inline ? null : 16)
        .text(d => d.inline ? `  ${d.sub}` : `${d.sub} of ${SEX_LABEL[state.sex]}`);
    })
    .transition(t)
    .attr("x", d => d.x).attr("y", d => d.y)
    .attr("opacity", d => !state.focus || sameFocus(d.focus) || state.focus.type !== d.focus.type ? 1 : 0.4);

  // Invisible click targets over each group / level (bigger than the dots)
  svg.selectAll("rect.hit")
    .data(hits, d => d.id)
    .join("rect").attr("class", "hit")
    .attr("x", d => d.x).attr("y", d => d.y).attr("width", d => d.w).attr("height", d => d.h).attr("rx", 8)
    .attr("tabindex", 0).attr("role", "button")
    .attr("aria-label", d => `${d.label}. Click to drill down.`)
    .classed("active", d => sameFocus(d.focus))
    .on("click", (e, d) => setFocus(d.focus))
    .on("keydown", (e, d) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setFocus(d.focus); } })
    .raise();
}

// ---------------------------------------------------------------------------
// Side column: drill-down detail
// ---------------------------------------------------------------------------

// A small 100% bar of a group's exposure mix, as HTML
function mixBar(mix) {
  return `<div class="mix">${HIGH_FIRST.filter(c => mix[c] > 0).map(c =>
    `<span style="width:${mix[c] * 100}%;background:${COLORS[c]}" title="${LEVEL[c]}: ${pct(mix[c])}"></span>`).join("")}</div>`;
}

function examples(isco, cat, n) {
  return data.jobs.filter(j => (isco == null || j.isco === isco) && j.cat === cat)
    .sort((p, q) => cat === "none" ? p.score - q.score : q.score - p.score);
}

function drawDetail(country) {
  const el = d3.select("#detail");
  const f = state.focus;
  const sexNote = SEX_LABEL[state.sex];

  if (!f) {
    // Overview: women vs. men, and where exposed workers are concentrated
    const w = exposedShare(country, "women"), m = exposedShare(country, "men");
    const shares = groupShares(country, state.sex);
    const exposedBy = data.groups.map((g, i) => ({g, v: shares[i] * d3.sum(EXPOSED, c => g.mix[c])}));
    const total = d3.sum(exposedBy, d => d.v);
    const top = exposedBy.sort((p, q) => q.v - p.v)[0];
    const ratio = m > 0 ? w / m : null;
    const compare = ratio && ratio >= 1.15 ? `${d3.format(".1f")(ratio)} times as likely as men`
      : ratio && ratio <= 0.87 ? "less likely than men" : "about as likely as men";
    el.html(`
      <h3>Overview</h3>
      <p>In ${country.name}, employed women are <strong>${compare}</strong> to work in exposed jobs
        (${pct(w)} vs. ${pct(m)}).</p>
      <p>The biggest source of exposed jobs is the <strong>${top.g.label}</strong> group,
        with ${pct(top.v / total)} of all ${sexNote} in exposed jobs.</p>
      <p class="note">Click an occupation group or a level in the bar to drill down.</p>`);
    return;
  }

  if (f.type === "group") {
    const g = groupByIsco.get(f.isco), i = data.groups.indexOf(g);
    const emp = country.emp;
    const womenShare = emp.women[i] / emp.all[i];
    const levels = HIGH_FIRST.map(c => ({c, jobs: examples(g.isco, c)})).filter(d => d.jobs.length);
    el.html(`
      <div class="detail-head"><h3>${g.label}</h3><button class="close" aria-label="Close">✕</button></div>
      <p><strong>${pct(groupShares(country, state.sex)[i])}</strong> of ${sexNote} in ${country.name}
        (${people(emp[state.sex][i])} people). <strong>${pct(womenShare)}</strong> of this group's workers are women.</p>
      <p class="label-sm">Exposure mix of ${g.n_occupations.toLocaleString()} occupations in this group</p>
      ${mixBar(g.mix)}
      <p class="label-sm">Example jobs</p>
      <ul class="examples">${levels.map(d => `
        <li><span class="sw" style="background:${COLORS[d.c]}"></span><strong>${LEVEL[d.c]}</strong>
          <span class="muted">(${d.jobs.length})</span>: ${d.jobs.slice(0, 3).map(j => j.title).join(", ")}</li>`).join("")}
      </ul>`);
  } else {
    const shares = groupShares(country, state.sex);
    const from = data.groups.map((g, i) => ({g, v: shares[i] * g.mix[f.cat]})).filter(d => d.v > 0.0005);
    const total = d3.sum(from, d => d.v);
    from.sort((p, q) => q.v - p.v);
    const jobs = examples(null, f.cat).slice(0, 5);
    el.html(`
      <div class="detail-head"><h3><span class="sw" style="background:${COLORS[f.cat]}"></span>${LEVEL[f.cat]}</h3>
        <button class="close" aria-label="Close">✕</button></div>
      <p><strong>${pct1(total)}</strong> of ${sexNote} in ${country.name}. ILO name: ${ILO_NAME[f.cat]}.</p>
      <p class="label-sm">Which occupation groups they work in</p>
      <div class="bars">${from.map(d => `
        <div class="bar-row"><span class="bar-label">${d.g.label}</span>
          <span class="bar"><span style="width:${(d.v / from[0].v) * 100}%;background:${COLORS[f.cat]}"></span></span>
          <span class="bar-val">${pct(d.v / total)}</span></div>`).join("")}
      </div>
      <p class="label-sm">Example jobs</p>
      <p>${jobs.map(j => j.title).join(", ")}</p>`);
  }
  el.select("button.close").on("click", () => setFocus(null));
}

// ---------------------------------------------------------------------------
// Side column: scatter
// ---------------------------------------------------------------------------

function drawScatter() {
  const svg = d3.select("#scatter");
  const width = svg.node().clientWidth || 280, height = 220;
  const m = {top: 10, right: 12, bottom: 34, left: 50};
  svg.attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);

  const pts = data.oecd.countries
    .filter(o => countryById.has(o.iso3))
    .map(o => ({...o, x: exposedShare(countryById.get(o.iso3), state.sex)}));

  const x = d3.scaleLinear().domain(d3.extent(pts, d => d.x)).nice().range([m.left, width - m.right]);
  const y = d3.scaleLinear().domain([0, d3.max(pts, d => d.share) * 1.1 || 0.1]).nice().range([height - m.bottom, m.top]);

  svg.selectAll("g.x").data([0]).join("g").attr("class", "axis x")
    .attr("transform", `translate(0,${height - m.bottom})`)
    .call(d3.axisBottom(x).ticks(4).tickFormat(pct).tickSizeOuter(0));
  svg.selectAll("g.y").data([0]).join("g").attr("class", "axis y")
    .attr("transform", `translate(${m.left},0)`)
    .call(d3.axisLeft(y).ticks(4).tickFormat(pct).tickSizeOuter(0));
  svg.selectAll("text.xt").data([0]).join("text").attr("class", "xt axis")
    .attr("x", (m.left + width - m.right) / 2).attr("y", height - 4).attr("text-anchor", "middle")
    .attr("fill", "#8a8983").attr("font-size", 11).text(`${SEX_LABEL[state.sex]} in exposed jobs →`);
  svg.selectAll("text.yt").data([0]).join("text").attr("class", "yt axis")
    .attr("transform", `translate(11,${(m.top + height - m.bottom) / 2}) rotate(-90)`).attr("text-anchor", "middle")
    .attr("fill", "#8a8983").attr("font-size", 11).text("businesses using AI →");

  const sorted = [...pts].sort((p, q) => (p.iso3 === state.country) - (q.iso3 === state.country)); // chosen on top
  svg.selectAll("circle.pt").data(sorted, d => d.iso3).join("circle").attr("class", "pt")
    .attr("stroke", "#fff").attr("stroke-width", 1.5)
    .style("cursor", "pointer")
    .on("click", (e, d) => { state.country = d.iso3; d3.select("#country").property("value", d.iso3); update(); })
    .transition().duration(DURATION)
    .attr("cx", d => x(d.x)).attr("cy", d => y(d.share))
    .attr("r", d => d.iso3 === state.country ? 6 : 4)
    .attr("fill", d => d.iso3 === state.country ? BLUE : "#c9c8c2");
  svg.selectAll("circle.pt").selectAll("title").data(d => [d]).join("title")
    .text(d => `${d.name}: ${pct(d.x)} exposed, ${pct(d.share)} of businesses use AI (click to select)`);

  svg.selectAll("text.pt-label").data(sorted.filter(d => d.iso3 === state.country), d => d.iso3)
    .join("text").attr("class", "pt-label").attr("font-size", 11).attr("font-weight", 700).attr("fill", "#1f1e1c")
    .attr("text-anchor", d => x(d.x) > width - 80 ? "end" : "start")
    .transition().duration(DURATION)
    .attr("x", d => x(d.x) + (x(d.x) > width - 80 ? -9 : 9)).attr("y", d => y(d.share) + 4)
    .text(d => d.name);

  const missing = !oecdById.has(state.country);
  d3.select("#scatter-note").text(
    `Each point is a country with OECD data (${data.oecd.activity.toLowerCase()}, firms with ${data.oecd.size} employees). ` +
    `Click a point to switch countries.` + (missing ? ` No OECD data for ${countryById.get(state.country).name}.` : ""));
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

function setupControls() {
  d3.select("#country").selectAll("option").data(data.countries).join("option")
    .attr("value", d => d.iso3).text(d => d.name);
  d3.select("#country").property("value", state.country)
    .on("change", e => { state.country = e.target.value; update(); });
  segmented("#sex-toggle", "sex");
  segmented("#group-toggle", "groupBy");
}

function segmented(sel, key) {
  d3.select(sel).selectAll("button").on("click", e => {
    state[key] = e.currentTarget.dataset.value;
    d3.select(sel).selectAll("button").attr("aria-pressed", function () { return this.dataset.value === state[key]; });
    update();
  });
}

// ---------------------------------------------------------------------------
// Job search
// ---------------------------------------------------------------------------

function setupSearch() {
  const input = d3.select("#job-search");
  const list = d3.select("#job-results");
  let active = -1;

  const render = (q) => {
    const query = q.trim().toLowerCase();
    const hits = query.length < 2 ? [] : data.jobs
      .filter(j => j.title.toLowerCase().includes(query))
      .sort((p, q2) => p.title.toLowerCase().indexOf(query) - q2.title.toLowerCase().indexOf(query))
      .slice(0, 8);
    active = -1;
    list.selectAll("li").data(hits).join("li")
      .attr("role", "option")
      .text(d => d.title)
      .on("mousedown", (e, d) => { e.preventDefault(); pick(d); });
  };
  const pick = (job) => {
    state.job = job;
    state.focus = {type: "group", isco: job.isco};   // drill into the job's group
    input.property("value", "");
    list.selectAll("li").remove();
    showJob();
    update();
  };

  input.on("input", e => render(e.target.value))
    .on("blur", () => setTimeout(() => list.selectAll("li").remove(), 100))
    .on("keydown", e => {
      const items = list.selectAll("li");
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        active = Math.max(0, Math.min(items.size() - 1, active + (e.key === "ArrowDown" ? 1 : -1)));
        items.attr("aria-selected", (d, i) => i === active);
      } else if (e.key === "Enter" && items.size()) {
        pick(items.data()[Math.max(active, 0)]);
      }
    });
}

function showJob() {
  const card = d3.select("#job-card");
  const job = state.job;
  card.property("hidden", !job);
  if (!job) return;
  card.html(`
    <div class="title">${job.title}</div>
    <div><span class="sw" style="background:${COLORS[job.cat]}"></span>${LEVEL[job.cat]} · task score ${job.score}</div>
    <div class="muted">Outlined dots: workers in the ${groupByIsco.get(job.isco).label} group at the same level.</div>
    <button type="button">Clear</button>`);
  card.select("button").on("click", () => { state.job = null; showJob(); update(); });
}

// ---------------------------------------------------------------------------
// Guess first
// ---------------------------------------------------------------------------

function setupGuess() {
  const options = data.oecd.countries.map(d => ({value: d.iso3, label: d.name})).sort((p, q) => d3.ascending(p.label, q.label));
  state.guessCountry = oecdById.has(state.country) ? state.country : options[0].value;
  d3.select("#guess-country").selectAll("option").data(options).join("option")
    .attr("value", d => d.value).text(d => d.label);
  d3.select("#guess-country").property("value", state.guessCountry).on("change", e => {
    state.guessCountry = e.target.value;
    state.revealed = false;
    drawGuess();
  });
  d3.select("#guess-reveal").on("click", () => { state.revealed = true; drawGuess(); });
  d3.select("#guess-note").text(
    `OECD data: ${data.oecd.activity.toLowerCase()}, businesses with ${data.oecd.size} employees, latest year available.`);
  drawGuess();
}

function drawGuess() {
  const svg = d3.select("#guess-chart");
  const width = svg.node().clientWidth || 600;
  const all = data.oecd.countries;
  const maxShare = Math.ceil((d3.max(all, d => d.share) + 0.05) * 20) / 20;
  const x = d3.scaleLinear().domain([0, maxShare]).range([0, width - 120]).clamp(true);
  const target = oecdById.get(state.guessCountry);
  const rankH = state.revealed ? all.length * 14 + 20 : 0;
  const height = 74 + rankH;
  svg.attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);

  svg.selectAll("rect.track").data([0]).join("rect").attr("class", "track")
    .attr("x", 0).attr("y", 8).attr("width", x.range()[1]).attr("height", 22).attr("rx", 5).attr("fill", "#f0efeb");
  svg.selectAll("rect.guess-bar").data([0]).join("rect").attr("class", "guess-bar")
    .attr("x", 0).attr("y", 8).attr("height", 22).attr("rx", 5).attr("fill", ACCENT).attr("opacity", 0.85)
    .attr("width", x(state.guess));
  svg.selectAll("text.guess-text").data([0]).join("text").attr("class", "guess-text")
    .attr("x", x(state.guess) + 18).attr("y", 24).attr("fill", ACCENT).attr("font-weight", 700).attr("font-size", 14)
    .text(`Your guess: ${pct(state.guess)}`);
  const handle = svg.selectAll("circle.handle").data([0]).join("circle").attr("class", "handle")
    .attr("cx", x(state.guess)).attr("cy", 19).attr("r", 12)
    .attr("fill", "#fff").attr("stroke", ACCENT).attr("stroke-width", 3)
    .attr("tabindex", 0).attr("role", "slider").attr("aria-valuenow", Math.round(state.guess * 100))
    .attr("aria-label", "Your guess, percent of businesses");

  const setGuess = (px) => {
    if (state.revealed) return;
    state.guess = Math.round(x.invert(px) * 100) / 100;
    drawGuess();
  };
  svg.call(d3.drag().on("start drag", e => setGuess(e.x)));   // drag, or click anywhere on the track
  handle.on("keydown", e => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") setGuess(x(state.guess + (e.key === "ArrowRight" ? 0.01 : -0.01)));
  });
  d3.select("#guess-reveal").property("disabled", state.revealed);

  const actual = svg.selectAll("g.actual").data(state.revealed ? [target] : []).join("g").attr("class", "actual");
  actual.selectAll("rect").data(d => [d]).join("rect")
    .attr("x", 0).attr("y", 40).attr("height", 22).attr("rx", 5).attr("fill", BLUE)
    .attr("width", 0).transition().duration(700).attr("width", d => x(d.share));
  actual.selectAll("text").data(d => [d]).join("text")
    .attr("x", d => x(d.share) + 8).attr("y", 56).attr("fill", BLUE).attr("font-weight", 700).attr("font-size", 14)
    .text(d => `Actual: ${pct1(d.share)} (${d.year})`);

  const rows = svg.selectAll("g.rank").data(state.revealed ? all : [], d => d.iso3).join("g").attr("class", "rank")
    .attr("transform", (d, i) => `translate(0,${84 + i * 14})`);
  rows.selectAll("rect").data(d => [d]).join("rect")
    .attr("x", 130).attr("y", 0).attr("height", 10).attr("rx", 2)
    .attr("fill", d => d.iso3 === state.guessCountry ? BLUE : "#d6d5cf")
    .attr("width", 0).transition().delay(400).duration(600).attr("width", d => x(d.share) * 0.6);
  rows.selectAll("text").data(d => [d]).join("text")
    .attr("x", 124).attr("y", 9).attr("text-anchor", "end").attr("font-size", 11)
    .attr("font-weight", d => d.iso3 === state.guessCountry ? 700 : 400)
    .attr("fill", d => d.iso3 === state.guessCountry ? "#1f1e1c" : "#8a8983").text(d => d.name);

  const diff = target ? state.guess - target.share : 0;
  d3.select("#guess-result").text(!state.revealed ? "" :
    Math.abs(diff) < 0.02 ? "Very close!" :
    diff > 0 ? `You guessed ${Math.round(diff * 100)} points too high.` :
    `You guessed ${Math.round(-diff * 100)} points too low.`);
}

// ---------------------------------------------------------------------------

function update(animate = true) {
  const country = countryById.get(state.country);
  drawHeadline(country);
  drawSummaryBar(country);
  drawDots(country, animate);
  drawDetail(country);
  drawScatter();
}