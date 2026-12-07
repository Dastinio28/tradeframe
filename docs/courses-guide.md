# Tradeframe Courses: authoring guide

How to write one course page (`public/courses/<slug>.html`) that matches the
gold standard, `public/courses/risk-management.html` (Course 01). Read this
whole file once, then open Course 01 side by side: **copy it, then replace the
content**. Never start from a blank file.

Live result to compare against: `/courses/risk-management.html` served locally.

---

## 1. What exists and who owns what

| File | Role | You may edit? |
|---|---|---|
| `public/assets/site.css` | Site tokens + nav, buttons, `.mk-*` app mockups, footer | No |
| `public/assets/courses.css` | Course design system (`.crs-*`, `.cv-*`, `.t-*`) | No |
| `public/assets/courses.js` | Shared behaviour, `window.TFC` (charts, labs, quiz, rail...) | No |
| `public/assets/courses-data.js` | Catalog `window.TF_COURSES` + `window.tfCourses` helpers + cover art | No |
| `public/courses/index.html` | Hub (static cards generated from the catalog) | No |
| `public/courses/<your-slug>.html` | **Your course page** | **Yes, only this** |

If you need a visual the system does not have, compose it from existing
components and chart layers (section 6). Do not add CSS files, external
scripts, new colours or new fonts. A small inline `<style>` is not allowed
either: if something is genuinely missing, note it in your report.

## 2. The catalog (do not change titles, slugs or numbers)

| n | slug | title | tag | level | min |
|---|---|---|---|---|---|
| 1 | `risk-management` | Risk Management 101 | Risk | Beginner | 6 |
| 2 | `position-sizing` | Position Sizing | Risk | Beginner | 5 |
| 3 | `risk-reward-expectancy` | Risk:Reward & Expectancy | Edge | Beginner | 6 |
| 4 | `asset-classes` | Asset Classes Explained | Markets | Beginner | 7 |
| 5 | `leverage-margin` | Leverage & Margin | Risk | Intermediate | 5 |
| 6 | `market-structure` | Market Structure & Price Action | Charts | Intermediate | 6 |
| 7 | `orders-stops-management` | Orders, Stops & Trade Management | Execution | Intermediate | 7 |
| 8 | `trading-psychology` | Trading Psychology | Mindset | All levels | 6 |
| 9 | `trading-sessions` | Trading Sessions & Market Hours | Markets | Intermediate | 5 |
| 10 | `trading-plan-review` | Your Trading Plan & Review Loop | Process | All levels | 6 |
| 11 | `trading-metrics` | Trading Metrics That Matter | Process | Intermediate | 6 |
| 12 | `prop-firm-challenges` | Prop Firm Challenges | Funded | Intermediate | 6 |

The file name is exactly `public/courses/<slug>.html`. `<body>` carries
`data-course="<slug>"`: everything (cover, prev/next, done state, quiz
completion) keys off that attribute. The blurb in the catalog is the
course's one-line summary; your hero promise can expand it.

---

## 3. Page anatomy (top to bottom)

1. `<head>`: identical to Course 01 except title, description, canonical, OG/Twitter, JSON-LD.
2. Nav (`.nav`), back link has `data-app-back`.
3. Hero (`.crs-hero`): crumb, meta chips, `h1`, promise, actions, cover frame.
4. Lesson rail (`.crs-rail[data-rail]`): sticky, auto-built.
5. "In 30 seconds" (`.crs-tldr`): 4 big-number cards.
6. 4 to 6 lessons (`section.wrap.crs-lesson`), each with `id="lesson-N"` and `data-step`.
7. Quiz (`section.wrap.crs-lesson#quiz`) with `data-step-kind="quiz"`.
8. Apply card (`.crs-apply`).
9. Next in the series (`[data-course-pager]`) + `.crs-end` + `.crs-disclaimer`.
10. Footer (with the "Courses" link) + scripts.

### 3.1 Head: what to change

Copy Course 01's `<head>` verbatim, then change only:

- `<title>`: `<Course title> — Free Trading Course — Tradeframe`
- `meta description`, `og:description`, `twitter:description`: one sentence,
  140 to 160 characters, starts with "A free N-minute visual course:".
- `canonical` and `og:url`: `https://tradeframe.web.app/courses/<slug>.html`
- `og:title`, `twitter:title`: same as `<title>`.
- JSON-LD `Course` node: `@id`, `url`, `name`, `description`,
  `educationalLevel` (catalog level), `timeRequired` and `courseWorkload`
  (`PT<min>M`), `teaches` (one entry per lesson). BreadcrumbList position 3.

Keep: the theme bootstrap script (it also adds `html.js`, required for the
scroll reveal), fonts, icons, `site.css` then `courses.css`, and at the end of
`<body>` exactly these three scripts in this order:

```html
<script src="/assets/courses-data.js" defer></script>
<script src="/assets/courses.js" defer></script>
<script src="/assets/tf-stats.js" defer></script>
```

Course-specific code (labs) goes in ONE inline `<script>` placed **before**
those three tags, wrapped in `document.addEventListener('tfc:ready', ...)`.

### 3.2 Body skeleton

```html
<body class="crs-page" data-course="SLUG">

<nav class="nav"> <!-- copy from Course 01 unchanged --> </nav>

<main>
<header class="crs-hero">
  <div class="wrap crs-hero-grid">
    <div>
      <div class="fp-crumb"><a href="/">Tradeframe</a> / <a href="/courses/">Courses</a> / TITLE</div>
      <div class="crs-meta">
        <span class="crs-chip is-accent">Course NN</span>
        <span class="crs-chip">TAG</span>
        <span class="crs-chip">LEVEL</span>
        <span class="crs-chip"><!-- clock icon -->MIN min</span>
        <span class="crs-chip is-done" data-done-chip hidden><!-- check icon -->Completed</span>
      </div>
      <h1>TITLE</h1>
      <p class="crs-promise">One or two sentences: what the reader will be able to do.</p>
      <div class="crs-actions">
        <a class="btn btn-primary btn-lg" href="#lesson-1">Start lesson 1<!-- arrow icon --></a>
        <!-- done toggle button, copy from Course 01 -->
      </div>
    </div>
    <div class="crs-cover-frame" data-reveal="fade"><div data-course-cover></div></div>
  </div>
</header>

<div class="crs-rail" data-rail>
  <div class="wrap crs-rail-inner">
    <div class="crs-rail-now" data-rail-now="TITLE"><b>Course</b><span>TITLE</span></div>
    <ol class="crs-steps" data-rail-steps aria-label="Lessons"></ol>
  </div>
  <div class="crs-progress" aria-hidden="true"><i data-rail-bar></i></div>
</div>

<!-- In 30 seconds, lessons, quiz, apply, next: see components below -->
</main>
<footer class="foot"> <!-- copy from Course 01 unchanged --> </footer>
<script> /* labs */ </script>
<!-- 3 script tags -->
</body>
```

`[data-course-cover]` is filled from the catalog (cover art lives in
`courses-data.js`). Do not paste cover SVG into the page.

---

## 4. Content rules

- **English only**, sentence case, plain verbs, second person ("you").
- **Prose budget: 250 to 400 words for the whole page** (count hero promise,
  ledes, rule boxes, flow text, quiz). Labels, numbers and axis text are free.
  If a lesson needs a paragraph, it needs a better visual instead.
- **4 to 6 lessons.** Each lesson = kicker `Lesson 0N` + short `h2` (a claim,
  not a topic: "Losses compound against you." not "Drawdowns") + a lede of
  1 to 2 short sentences + **one strong visual** (a lab, a chart or a component;
  at most two panels).
- **Every number must be correct.** Before writing any figure, compute it with
  a quick `node -e` script (keep that script out of the page). Prefer computing chart data live in the lab code so the chart is right by
  construction. Round consistently (1 decimal for %, 2 for R).
- **Educational only, never advice.** No "buy", "sell", "you should trade X",
  no specific tickers as recommendations, no performance promises. Examples are
  hypothetical ("a $10,000 account"). Say "illustrative" on simulations.
- **No emoji anywhere.** Icons are inline Feather SVG: `viewBox="0 0 24 24"
  fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
  stroke-linejoin="round" aria-hidden="true"`.
- **Typography of numbers**: true minus `−` (U+2212), never a hyphen, for
  negatives in text. Thousands separators: `$10,000`. Use `TFC.fmt` in JS.
- **Colour semantics** (never hard-code a hex, never use inline colours other
  than the tokens below):
  - `a` = `var(--accent)` (cyan) and `b` = `var(--accent-b)` (violet): the two
    categorical colours. Series 1 = a, series 2 = b. Max 2 categorical series
    per chart; more = use `text3` for context series or split the chart.
  - `pos` / `neg`: only for gain / loss, win / loss, good / bad outcome.
  - `text3`: context, baselines, "what if" dashed paths.
  - `grad`: the cyan-to-violet gradient, for the one hero line of a chart.
  - Text tone helpers: `.t-grad`, `.t-a`, `.t-b`, `.t-pos`, `.t-neg`, `.t-dim`.
- **Links in "Apply it"**: point to the most relevant feature page (list in
  section 7). One sentence of copy.

---

## 5. Components (copy-paste markup)

All components already look right in dark and light themes and on a 375 px
phone. Use them as-is; do not add inline style except the documented custom
properties (`--v`, `--c`, `--crs-bar-l`, `--crs-bar-v`).

### 5.1 Section head (for non-lesson sections)

```html
<section class="crs-section" aria-labelledby="tldr-h">
  <div class="wrap">
    <div class="crs-section-head">
      <div class="crs-kick">In 30 seconds</div>
      <h2 id="tldr-h">Four numbers worth remembering.</h2>
    </div>
    ...
  </div>
</section>
```

`.crs-kick` is the small uppercase mono eyebrow with a trailing rule.

### 5.2 "In 30 seconds" takeaways (always 4 cards)

```html
<div class="crs-tldr">
  <div class="crs-tl" data-reveal>
    <span class="crs-tl-ico"><svg ...feather...></svg></span>
    <span class="crs-tl-v t-grad">1%</span>
    <span class="crs-tl-l">Max risk per trade while you learn.</span>
  </div>
  <!-- x4. Value tone: t-grad (first), then t-neg / t-pos only if it is a
       loss/gain, t-b, or none. Value <= 6 characters. Label <= 70 chars. -->
</div>
```

### 5.3 Lesson

```html
<section class="wrap crs-lesson" id="lesson-2" data-step="Drawdown math" aria-labelledby="l2-h">
  <div class="crs-lesson-text">
    <div class="crs-kick">Lesson 02</div>
    <h2 id="l2-h">Losses compound against you.</h2>
    <p class="crs-lede">Lose 50% and you need <b>+100%</b> just to get back to even.</p>
    <!-- optional: one .crs-rule here -->
  </div>
  <div class="crs-lesson-visual">
    <!-- one or two .crs-panel / .crs-vs / ... -->
  </div>
</section>
```

- `data-step` = 1 to 3 words, shown in the sticky rail ("Lesson 2: Drawdown math").
- The text column is sticky on desktop; it stacks above the visual on mobile.
- `<b>` in the lede highlights the one number to remember.

### 5.4 Panel (glass card holding every visual)

```html
<div class="crs-panel" data-reveal>
  <div class="crs-panel-head">
    <span class="crs-label">One trading day, in R</span>
    <span class="crs-live">Interactive</span>            <!-- optional badge -->
    <!-- or a legend: -->
    <div class="crs-legend">
      <span><i style="--c:var(--accent)"></i>1% risk</span>
      <span><i style="--c:var(--accent-b)"></i>5% risk</span>
      <span><i class="is-dash"></i>Skipped</span>
      <span><i class="is-box" style="--c:color-mix(in srgb,var(--accent) 40%,transparent)"></i>Middle 50%</span>
    </div>
  </div>
  ...chart / lab / bars...
  <p class="crs-note">Small caption, source or caveat.</p>
</div>
```

`.crs-divider` separates two blocks inside one panel. A legend is required
whenever a chart has 2+ series.

### 5.5 Rule of thumb

```html
<div class="crs-rule">
  <span class="crs-rule-ico"><svg ...compass icon...></svg></span>
  <div><small>Rule of thumb</small><p>Risk 0.5–1% per trade until 100+ journaled trades prove an edge.</p></div>
</div>
```

Max one per lesson, max two per course. One sentence, under 15 words.

### 5.6 Big stat callout

```html
<div class="crs-stat">
  <span class="crs-stat-v t-neg">−50%</span>
  <span class="crs-stat-arrow" aria-hidden="true"><svg ...arrow-right...></svg></span>
  <span class="crs-stat-v t-grad">+100%</span>
  <span class="crs-stat-l">$10,000 → $5,000 → back to $10,000 means doubling what is left.</span>
</div>
```

A single stat works too (drop the arrow and second value).

### 5.7 Bar rows (HTML, ranking or comparison)

```html
<ul class="crs-bars" style="--crs-bar-l:52px;--crs-bar-v:84px" aria-label="What the bars show">
  <li class="crs-bar" style="--c:var(--accent)"><span>0.5%</span><span class="crs-bar-track"><i style="--v:1"></i></span><b>45 losses</b></li>
  <li class="crs-bar is-hi" style="--c:var(--accent)"><span>1%</span><span class="crs-bar-track"><i style="--v:.511"></i></span><b>23 losses</b></li>
</ul>
```

- `--v` = value / max (0 to 1). `--c` = bar colour token. `.is-hi` = highlighted row.
- `--crs-bar-l` / `--crs-bar-v` = label / value column widths.
- Add `.is-all-on` on the `ul` to show every bar at full opacity.

### 5.8 Do vs don't / A vs B

```html
<div class="crs-vs" data-reveal>
  <div class="crs-vs-card is-do">     <!-- is-do | is-dont | is-a | is-b -->
    <div class="crs-vs-head"><i><svg ...check...></svg></i>After 5 losses: do</div>
    <span class="crs-vs-big t-pos">+0.4R</span>   <!-- optional big number -->
    <ul><li>Keep the same % risk</li><li>Take a short break</li></ul>
  </div>
  <div class="crs-vs-card is-dont">
    <div class="crs-vs-head"><i><svg ...x...></svg></i>After 5 losses: don't</div>
    <ul><li>Double size to "win it back"</li></ul>
  </div>
</div>
```

Use `is-do`/`is-dont` (green/red) for good vs bad behaviour, `is-a`/`is-b`
(cyan/violet) for neutral comparisons (market order vs limit order).
Max 3 bullets per card, each under 8 words.

### 5.9 Step flow / timeline

```html
<ol class="crs-flow">                       <!-- add .is-h for horizontal on desktop when full width -->
  <li class="is-b"><span class="crs-flow-n"></span><div><h3>3 losses in a row <span class="crs-flow-tag">pause 15 min</span></h3><p>Step away.</p></div></li>
  <li class="is-neg"><span class="crs-flow-n"></span><div><h3>Daily loss limit <span class="crs-flow-tag">−3R</span></h3><p>Done for the day.</p></div></li>
</ol>
```

- An empty `.crs-flow-n` auto-numbers (01, 02...). Put an icon SVG inside to replace the number.
- Item tone: none (cyan), `is-b`, `is-pos`, `is-neg`. Use flow only for a real sequence.

### 5.10 Mini table

```html
<div class="crs-table-wrap">
  <table class="crs-table">
    <thead><tr><th scope="col">Drawdown</th><th scope="col" class="num">Gain to recover</th></tr></thead>
    <tbody>
      <tr><td>−10%</td><td class="num">+11.1%</td></tr>
      <tr class="is-hi"><td>−50%</td><td class="num">+100%</td></tr>
    </tbody>
  </table>
</div>
```

Max 3 columns and 6 rows (it must fit a 375 px phone without scrolling).

### 5.11 Segmented control and A/B switch

Inside a lab (value read by `TFC.lab`):

```html
<div class="crs-seg" data-seg="wr" aria-label="Win rate">
  <button type="button" data-value="50" aria-pressed="true">50% win</button>
  <button type="button" data-value="40" aria-pressed="false">40% win</button>
</div>
```

Without any code, to swap two panes (e.g. "Market order" / "Limit order"):

```html
<div class="crs-seg" data-switch aria-label="Order type">
  <button type="button" aria-controls="pane-mkt" aria-pressed="true">Market</button>
  <button type="button" aria-controls="pane-lmt" aria-pressed="false">Limit</button>
</div>
<div id="pane-mkt">...</div>
<div id="pane-lmt" hidden>...</div>
```

Arrow keys move between options. `.crs-seg.is-full` stretches it to full width.

### 5.12 Real app mockups (for "Apply it" and examples)

`site.css` contains pixel-accurate pieces of the Tradeframe app. Use them
inside `.crs-apply-mock` or a panel:

- KPI tiles: `.mk-kpis` > `.mk-kpi` (`.hero` variant) with `.l`, `.v` (`.pos`/`.neg`), `.s`.
- Gauges (risk rules, prop challenge): `.mk-gauge` > `.mk-gauge-h` + `.mk-track > i` (`.warn`, `.bad`, style `width:%`).
- Status pill: `.mk-status` (`.warn`, `.bad`).
- Rows: `.mk-row`; trade cards `.mk-tcard`; checklist `.mk-check`; trade preview `.mk-rr-*`.

See any `public/features/*.html` page for full examples.

---

## 6. Charts: `TFC.draw` spec reference

Charts are drawn by `courses.js` at the container's **real pixel width**
(so text stays 11 to 12 px on every screen) and redraw on resize. You never
write SVG by hand for a data chart.

### 6.1 Static chart (no code)

```html
<div class="crs-chart" data-chart><script type="application/json">{
  "h":220, "hs":200,
  "x":[0,10], "y":[55,100],
  "pad":{"l":44,"r":16},
  "yFmt":"pct0", "yTicks":[60,70,80,90,100],
  "xTicks":[0,2,4,6,8,10], "xTitle":"Losses in a row",
  "tipX":"After {x} losses",
  "aria":"Account balance through 10 straight losses: at 1% risk it ends at 90.4%, at 5% risk at 59.9%.",
  "layers":[
    {"t":"zone","y0":55,"y1":80,"tone":"neg","op":0.06,"label":"Below −20%"},
    {"t":"line","name":"1% risk","fmt":"pct1","tone":"a","w":2.5,"dots":true,"pts":[[0,100],[1,99],[2,98.01]],"label":"−9.6%"},
    {"t":"line","name":"5% risk","fmt":"pct1","tone":"b","w":2.5,"dots":true,"pts":[[0,100],[1,95],[2,90.25]],"label":"−40.1%","labelDy":20}
  ]}</script></div>
```

JSON must be strict (double quotes, no comments, no trailing commas).

### 6.2 Spec fields

| Field | Meaning |
|---|---|
| `h` / `hs` | Height in px on wide / narrow (< 480 px) containers. Default 240 / 86% of `h`. |
| `x`, `y` | Domain `[min,max]` in data units. |
| `ylog` | `true` = log y scale (y min must be > 0). |
| `pad` / `padS` | Plot padding `{t,r,b,l}` in px (defaults 14/14/28/40); `padS` overrides on narrow. Raise `l` for long y labels. |
| `xTicks`, `yTicks` | Array of numbers, or `{v, l}` objects with a custom label. X labels thin out automatically when crowded. |
| `xFmt`, `yFmt` | Formatter name for auto tick labels and tooltips (see 6.4). In JS specs a function is also accepted. |
| `xTitle`, `yTitle` | Short axis titles (bottom-right / top-left). |
| `tipX` | Tooltip header template, `{x}` is replaced by the formatted x. |
| `hover` | `false` disables the crosshair tooltip (on by default for any layer with `name`). |
| `baseline` | `false` hides the 0 line. |
| `aria` | **Required.** Full sentence with the key numbers (screen readers get only this). |
| `layers` | Drawn in order: zones and bands behind, lines and bars, then labels and dots on top. |

### 6.3 Layers

Every layer accepts `hide:"sm"` (omit below 480 px) or `hide:"lg"`.
Tones: `a`, `b`, `pos`, `neg`, `text`, `text2`, `text3`, `long`, `short`, `grad` (lines only).

| `t` | Fields |
|---|---|
| `line` | `pts:[[x,y],...]`, `tone`, `w` (2), `dash` (`true` or `"4 5"`), `curve` (monotone, no overshoot), `step`, `area` (gradient fill down to `areaTo` or 0), `areaOp`, `dots`, `op`, `label` (at the end point; `labelAt:"start"`, `labelDx`, `labelDy`, `labelTone`), `name` + `fmt` (adds it to the hover tooltip). |
| `bars` | `pts:[[x,y]]` or `[[x,y,tone,"custom label"]]`, `tone` (or `"auto"` = pos/neg by sign), `bw` (width in x units, 0.62), `maxW` (56 px), `hi` (index or array: others dimmed), `labels` (`false`, or `"lg"` to hide on phones), `fmt`, `base`, `name`. Rounded data end, square baseline end. |
| `candles` | `pts:[[x,open,high,low,close]]`, `bw`, `up`/`down` tones (pos/neg). |
| `band` | `lo:[[x,y]]`, `hi:[[x,y]]` (same x), `tone`, `op` (0.14), `curve`. For ranges / fan charts. |
| `zone` | Horizontal band `y0`,`y1` and/or vertical band `x0`,`x1`; `tone`, `op` (0.1), `label` (top-left of the zone). |
| `hline` | `y`, optional `x0`/`x1`, `tone`, `w`, `dash` (default dashed; `false` = solid), `label`, `labelPos:"start"|"end"`, `labelBelow`. |
| `vline` | `x`, optional `y0`/`y1`, `tone`, `dash`, `label`, `labelLeft`. |
| `dot` | `x`,`y`, `tone`, `r` (5), `label`, `lp:"t"|"b"|"l"|"r"`, `labelDx`/`labelDy`, `pill:true` (label in a rounded pill). Auto-flips at the edges. |
| `arrow` | `from:[x,y]`, `to:[x,y]`, `tone`, `w`, `dash`, `label` (at midpoint, `labelDx`/`labelDy`). |
| `bracket` | `x`, `y0`, `y1`, `side:"r"|"l"`, `tone`, `label`: a measuring bracket (stop distance, risk size). |
| `text` | `x`,`y` (data) or `px`,`py` (pixels), `text`, `anchor`, `tone`, `mono`, `size:"l"`. |

Label collisions: always check the 390 px screenshot. Fix with `labelDy`,
`lp`, a shorter label, or `hide:"sm"` plus a legend entry.

### 6.4 Formatters (`TFC.fmt`)

Name + optional decimals digit: `n`, `int`, `pct`, `spct` (signed %),
`usd`, `susd` (signed $), `r` (signed R, default 2 dp), `x` (multiplier).
Percent formatters take percent units: `TFC.fmt.by('spct1', 25)` → `+25.0%`.
Negative values always get a true minus. Direct calls: `TFC.fmt.usd(1234.5, 0)` → `$1,235`.

### 6.5 Dataviz rules (non-negotiable)

- One y axis per chart. Two measures of different scale = two charts.
- Max 2 categorical series (a, b); context series in `text3`, dashed.
- Selective direct labels: label the end of each line or the one bar that
  matters (`hi`), not every point (bars may show values, 7 bars max).
- Gridlines and axes stay recessive (the renderer handles it).
- Every chart: a legend if 2+ series, and an `aria` sentence with the numbers.

---

## 7. Labs (interactive): `TFC.lab`

A lab = a `.crs-panel` with an `id`, controls, readouts and a chart. All logic
lives in the page's single inline script:

```html
<div class="crs-panel" id="lab-dd" data-reveal>
  <div class="crs-panel-head"><span class="crs-label">Recovery calculator</span><span class="crs-live">Drag the slider</span></div>
  <div class="crs-lab-controls">
    <div class="crs-ctrl">
      <div class="crs-ctrl-h"><label for="l2-dd">Drawdown</label><output data-o="dd" for="l2-dd">−30%</output></div>
      <input class="crs-range" id="l2-dd" name="dd" type="range" min="1" max="80" step="1" value="30">
      <div class="crs-range-ends" aria-hidden="true"><span>1%</span><span>80%</span></div>   <!-- optional -->
    </div>
  </div>
  <div class="crs-readouts" aria-live="polite">
    <div class="crs-readout is-hero"><span class="l">Gain to break even</span><span class="v t-neg" data-o="gain">+42.9%</span><span class="s">optional sub-label</span></div>
    <div class="crs-readout"><span class="l">Second number</span><span class="v" data-o="other">—</span></div>
  </div>
  <div class="crs-chart" data-o-chart aria-label="Fallback description"></div>
</div>
```

```html
<script>
document.addEventListener('tfc:ready', function(){
  var F = TFC.fmt;
  TFC.lab('#lab-dd', function(v, ui){           // v = {dd: 30, ...}; runs on load and on every input
    var g = 100/(100 - v.dd)*100 - 100;
    ui.out('dd', F.pct(-v.dd, 0));              // writes text into every [data-o="dd"]
    ui.out('gain', F.spct(g, 1));
    ui.draw('[data-o-chart]', {                 // same spec as section 6, functions allowed
      h:280, hs:240, x:[0,80], y:[0,400],
      aria: 'Selected: ' + F.pct(-v.dd,0) + ' needs ' + F.spct(g,1) + '.',
      layers:[ {t:'dot', x:v.dd, y:g, tone:'a', label:F.spct(g,1), pill:true} ]
    });
  });
});
</script>
```

API:

- `TFC.lab(rootOrSelector, compute)` collects every `input[name]`,
  `select[name]` and `[data-seg="name"]` group inside the root into `v`
  (numbers are parsed). If an input has `data-fmt="usd0"`, its
  `[data-o="<name>"]` output is written automatically.
- `ui.out(key, text)`, `ui.el(key)` (the first `[data-o=key]` element, e.g. to
  set a tone class: `el.className = 'v t-neg'`), `ui.draw(selector, spec)`.
- Calls are throttled to one per animation frame. Keep `compute` under ~10 ms
  on a phone: e.g. Monte Carlo = 1,000 runs x 200 steps, sampled every 4th step.
- `TFC.rng(seed)` = seeded PRNG (mulberry32). **Always seed simulations** with a
  fixed number so the same inputs give the same output, and say so in a `.crs-note`.
- Lab ids: `lab-<topic>`; input ids: `l<lesson>-<name>` (unique per page).
- Every input needs a `<label for>`; ranges get `aria-valuetext` automatically
  when they use `data-fmt`.
- Default values must produce a meaningful first render (no `—` left visible).
- Mark labs with `<span class="crs-live">Interactive</span>` (or a short hint).

---

## 8. Quiz

Exactly 3 multiple-choice questions, 3 options each, data only:

```html
<section class="wrap crs-lesson" id="quiz" data-step="Check yourself" data-step-kind="quiz" aria-labelledby="quiz-h">
  <div class="crs-lesson-text">
    <div class="crs-kick">Check yourself</div>
    <h2 id="quiz-h">Three questions to finish.</h2>
    <p class="crs-lede">Get all three right and the course is marked complete. Wrong answers explain why, and you can retry.</p>
  </div>
  <div class="crs-lesson-visual">
    <div class="crs-quiz" data-quiz>
      <script type="application/json">{"pass":3,"questions":[
        {"q":"Question text?","options":["A","B","C"],"answer":1,"why":"One-line explanation shown after any answer."},
        {"q":"...","options":["...","...","..."],"answer":2,"why":"...","wrong":["Extra hint if A was picked","",""]}
      ]}</script>
      <noscript><p class="crs-note">Enable JavaScript to take the quiz.</p></noscript>
    </div>
  </div>
</section>
```

- `answer` is the 0-based index. Vary its position across the 3 questions.
- `why` is one line and states the reason with the number.
- Passing (3/3) calls `tfCourses.setDone(slug)` and shows a "Next: ..." button.
  Below 3/3 a "Try again" button resets the quiz.
- Questions test the course's key numbers or the key behaviour, never trivia.

## 9. Apply it in Tradeframe

```html
<section class="crs-section" aria-labelledby="apply-h" style="padding-top:0">
  <div class="wrap">
    <div class="crs-apply" data-reveal>
      <div>
        <div class="crs-kick">Apply it in Tradeframe</div>
        <h2 id="apply-h">Let the journal watch your limits.</h2>
        <p>One sentence on what the user does in the app.</p>
        <div class="crs-actions">
          <a class="btn btn-primary" href="/features/custom-risk-rules.html">See risk rules<!-- arrow --></a>
          <a class="btn btn-ghost" href="/features/r-multiple-tracking.html">Track trades in R</a>
        </div>
      </div>
      <div class="crs-apply-mock" role="img" aria-label="What the mockup shows">
        <!-- .mk-* app mockup, 3 rows max -->
      </div>
    </div>
  </div>
</section>
```

Feature pages (describe only what each page says the feature does):

| Page | What it is |
|---|---|
| `/features/custom-risk-rules.html` | Max trades / max $ loss per period, max consecutive losses, live breach status |
| `/features/r-multiple-tracking.html` | 1R value per account, every stat in R, R distribution |
| `/features/new-trade-entry.html` | Fast trade entry with live R:R, $ at risk preview |
| `/features/pre-trade-checklist.html` | Own setup criteria scored before entry |
| `/features/trade-journal.html` | Asset, direction, pattern, emotion, lesson, screenshot per trade |
| `/features/dashboard.html` | P&L, win rate, avg R:R, expectancy, max drawdown vs prior period |
| `/features/advanced-statistics.html` | Stats by session, pattern tag and asset |
| `/features/ai-insights.html` | Automated analysis of best setup, revenge trading, R:R execution (Pro) |
| `/features/calendar-year-view.html` | Calendar heatmap of daily P&L, weekly totals, yearly view |
| `/features/multi-account-capital.html` | Separate accounts, deposits / withdrawals, portfolio |
| `/features/prop-firm-simulator.html` | Challenge gauges + Monte Carlo pass odds (Pro simulator) |
| `/features/scale-in-out.html` | Scale-in / scale-out logged on the same position |
| `/features/weekly-schedule.html` | Session times, analysis slots, event reminders |
| `/app.html` | The app itself (secondary button "Open Tradeframe" when no feature fits) |

Suggested mapping: 02 position sizing → new-trade-entry; 03 expectancy →
r-multiple-tracking or dashboard; 04 asset classes → multi-account-capital;
05 leverage → prop-firm-simulator; 06 market structure → trade-journal;
07 orders/stops → scale-in-out; 08 psychology → pre-trade-checklist or
ai-insights; 09 sessions → weekly-schedule or advanced-statistics;
10 plan & review → trade-journal + calendar-year-view.
11 trading metrics → `/app.html#stats`; 12 prop firm challenges → `/app.html#risk`.

## 10. Next in the series + end

Copy from Course 01 unchanged (only the static fallback link text inside the
pager changes to the real next course):

```html
<section class="crs-section" aria-labelledby="next-h" style="padding-top:8px">
  <div class="wrap">
    <div class="crs-section-head"><div class="crs-kick">Keep going</div><h2 id="next-h">Next in the series.</h2></div>
    <nav class="crs-pager" data-course-pager aria-label="Previous and next course"><a class="crs-pg is-next" href="/courses/NEXT-SLUG.html"><span><small>Next · Course 0N</small><b>NEXT TITLE</b></span></a></nav>
    <div class="crs-end">
      <a class="btn btn-ghost" href="/courses/" data-app-back><span>All courses</span></a>
      <!-- done toggle button (same markup as in the hero) -->
    </div>
    <p class="crs-disclaimer"><!-- info icon --><span>Educational content only — not investment advice. ...</span></p>
  </div>
</section>
```

The pager is rebuilt by JS from `TF_COURSES` (previous + next, with covers; at
the ends of the series an "All courses" card fills the gap).

---

## 11. Behaviour hooks (data attributes) — all automatic

| Hook | Effect |
|---|---|
| `body[data-course="slug"]` | Identifies the course for everything below. |
| `[data-app-back]` | In app mode (`?from=app`, remembered in `sessionStorage.tf_from_app`), href becomes `/app.html#courses` and its label (`[data-app-back-label]` or first `span`) becomes "Back to journal". Otherwise the static href/label stay. |
| `[data-app-hide]` | Hidden in app mode (nav Sign in / Start free). |
| `[data-course-done-toggle]` | Button toggling completion (`aria-pressed`); its `[data-done-label]` reads "Mark as complete" / "Completed". |
| `[data-done-chip]` | Shown only when the course is completed. |
| `[data-course-cover]` | Filled with the cover SVG of the page's course (or of the slug given as value). |
| `[data-rail]`, `[data-rail-steps]`, `[data-rail-now]`, `[data-rail-bar]` | Sticky lesson rail + reading progress. |
| `[data-step="Label"]` (+ `id`) | Section becomes a rail dot. `data-step-kind="quiz"` = check icon. |
| `[data-chart]` | Static chart from inline JSON. |
| `[data-switch]` | A/B pane switch (5.11). |
| `[data-quiz]` | Quiz from inline JSON. |
| `[data-course-pager]` | Prev / next cards. |
| `[data-reveal]` / `[data-reveal="fade"]` | Scroll reveal (disabled with reduced motion). |
| `tfc:ready` event | Fired on `document` after boot; put lab code in its listener. |

## 12. Accessibility and responsive rules

- One `h1` (course title). Each lesson `h2` has an `id` referenced by the
  section's `aria-labelledby`.
- Charts get a full-sentence `aria` (spec) or `aria-label`; decorative SVG
  icons get `aria-hidden="true"`.
- Controls are native (`input type=range`, `button`) with labels; readouts
  container has `aria-live="polite"`.
- Must be perfect at 375 to 390 px wide: no horizontal scroll, no clipped
  label, no text below 11 px. Keep labels short; use `hide:"sm"`.
- Do not use fixed pixel widths inside panels.

## 13. Verification (mandatory before you report done)

1. Serve: `cd public && python -m http.server 8765` (background).
2. Screenshot with Playwright (`NODE_PATH=C:/Users/dasta/OneDrive/Desktop/CLAUDE/Omniroute/node_modules`):
   your page at 390x844 and 1440x900, dark and light (set
   `localStorage.tf_theme` via `addInitScript` before load), full page.
   For readable detail, slice the full page with `clip` (e.g. 1300 px tall
   slices) instead of reading one giant image.
3. Look at every screenshot and fix: label collisions, clipped text, cramped
   charts on mobile, contrast in light theme, empty readouts.
4. Programmatic checks: zero console errors; `document.documentElement.scrollWidth <= innerWidth`
   on mobile; each lab responds (set an input value, dispatch `input`, read
   the `[data-o]` text); quiz 3/3 sets `localStorage.tf_courses_done` to include
   your slug; `?from=app` turns `[data-app-back]` into `/app.html#courses`.
5. Recheck every number in the page against your `node -e` computations.
6. Stop the server (`netstat -ano | grep 8765`, then PowerShell
   `Stop-Process -Id <pid> -Force`).

## 14. Final checklist

- [ ] File is `public/courses/<slug>.html`, `body[data-course]` matches the catalog.
- [ ] Head: title, description (x3), canonical, og:url, JSON-LD all updated; nothing else changed.
- [ ] Hero chips match the catalog (number, tag, level, minutes).
- [ ] 4 takeaways, 4 to 6 lessons, each with `id="lesson-N"`, `data-step`, kicker, claim `h2`, short lede, one strong visual.
- [ ] At least one interactive lab; at least two different visual components besides charts.
- [ ] 250 to 400 words of prose in total.
- [ ] Every figure computed with a script; simulations seeded and labelled illustrative.
- [ ] Colours only through tokens/tones; pos/neg only for gain/loss; no emoji; Feather icons.
- [ ] Quiz: 3 questions, varied answer index, one-line `why` each.
- [ ] Apply card links to a real feature page from the table.
- [ ] Pager fallback link points to the next course; footer has the Courses link; disclaimer present.
- [ ] Screenshots reviewed in 4 variants; console clean; no horizontal scroll; labs, quiz and app mode tested.

## Progress sync (2026-10-06)
- Never write localStorage `tf_courses_done` directly: always `tfCourses.setDone(slug, on)` (stamps `tf_courses_log` and fires `tf:courses-local`).
- Signed-in users (flag `tf_cloud_uid`, set by app.html) get `/assets/courses-sync.js` loaded by courses.js: pull + merge `users/{uid}.courses` (newest stamp wins per course), push every change. app.html merges on boot and on every user-doc snapshot.
- Every course page needs the Firebase `<script type="importmap">` (SRI) right after `<meta charset>` — copy it from an existing course page.
- UI refresh after a remote change: listen to `tf:courses-synced` on window.
- Tests: `node tests/courses-sync.mjs`, rules `python tests/rules-tests.py` (map `courses` capped at 40 keys).

## Courses 11 and 12 (added 2026-10-06)
- `trading-metrics` (11, tag Process): fixed 80-trade sample record (frozen array of R values in the page script), metric lab, underwater curve, same-trades-two-orders, sample-size band. All figures are computed live from that record; the static fallback text was checked against the live values.
- `prop-firm-challenges` (12, tag Funded, last course): example rules, static/trailing/end-of-day floors, 1,000-run seeded simulator (seed 12012026), pass plan, fee calculator. Illustrative only; no firm is named or recommended.
- The chip reads "Course NN" with no total. The catalog is the only place that counts courses; hub counts and filter chips are static copies to update by hand when a course is added.
- Course 12 is the series end: its pager fallback is the "Finished the series" card. Course 10 now points to course 11.
