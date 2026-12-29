const content = document.getElementById("content");

// LOAD PAGE FUNCTION ------------------------------------------
// every page is a markdown file in pages/, turned into HTML with marked

async function loadPage(page) {
    destroyGallery();

    const response = await fetch(`pages/${page}.md`);
    const md = await response.text();
    content.innerHTML = marked.parse(md);

    if (page === "blog") { loadBlogList(); loadRankingsList(); }
    else if (page === "create") loadProjectsMap();
    else if (page === "consume") {
        makeChart(content);
        initGallery(); // does nothing while the gallery is commented out in consume.md
    }
}

// turn "## heading" sections into chart rows: heading on the left, the rest on the right
function makeChart(container) {
    const chart = document.createElement("div");
    chart.className = "info-chart";
    let rowBody = null;

    for (const node of [...container.childNodes]) {
        if (node.nodeName === "H2") {
            const row = document.createElement("div");
            row.className = "chart-row";
            rowBody = document.createElement("div");
            row.append(node, rowBody);
            chart.append(row);
        } else if (rowBody) {
            rowBody.append(node);
        }
    }
    container.append(chart);
    formatLikes(chart);
}

// "- title | creator | note" lines become styled entries; long lists fold under "+ N more"
const LIKES_SHOWN = 5;

function formatLikes(chart) {
    // "### heading {tickets}": drop the marker and show the list after it as ticket stubs
    chart.querySelectorAll("h3").forEach(heading => {
        if (!heading.textContent.includes("{tickets}")) return;
        heading.textContent = heading.textContent.replace("{tickets}", "").trim();
        const list = heading.nextElementSibling;
        if (list?.nodeName === "UL") list.classList.add("tickets");
    });

    chart.querySelectorAll(".tickets li").forEach(li => {
        const [artist, place, year] = li.innerHTML.split(/\s*\|\s*/).map(part => part.trim());
        li.innerHTML =
            (year ? `<span class="ticket-year">${year}</span>` : "") +
            `<span class="ticket-artist">${artist}</span>` +
            (place ? `<span class="ticket-place">${place}</span>` : "");
    });

    chart.querySelectorAll("ul:not(.tickets) > li").forEach(li => {
        const parts = li.innerHTML.split(/\s*\|\s*/);
        if (parts.length < 2) return; // plain line, leave it
        const [title, creator, note] = parts.map(part => part.trim());
        li.innerHTML =
            `<span class="like-title">${title}</span>` +
            (creator ? `<span class="like-creator"> · ${creator}</span>` : "") +
            (note ? `<span class="like-note">${note}</span>` : "");
    });

    chart.querySelectorAll("ul:not(.tickets)").forEach(list => {
        const items = [...list.children];
        if (items.length <= LIKES_SHOWN) return;

        const hidden = items.slice(LIKES_SHOWN);
        const more = document.createElement("details");
        more.className = "more";
        const summary = document.createElement("summary");
        const label = `+ ${hidden.length} more`;
        summary.textContent = label;
        const rest = document.createElement("ul");
        rest.append(...hidden);
        more.append(summary, rest);
        more.addEventListener("toggle", () => {
            summary.textContent = more.open ? "− less" : label;
        });
        list.after(more);
    });
}

// SELECT CONTENT USING MENU -----------------------------------------

const buttons = document.querySelectorAll(".menu-bar button");
buttons.forEach(button => {
    button.addEventListener("click", () => {
        // Remove 'active' from all buttons
        buttons.forEach(b => b.classList.remove("active"));

        // Add 'active' to the clicked button
        button.classList.add("active");

        // load new page
        loadPage(button.dataset.page);
    });    
});

// start on the home page
document.querySelector('.menu-bar button[data-page="home"]').classList.add("active");
loadPage("home");

// COLLAPSE / REOPEN THE LEFT COLUMN ---------------------------------

const leftToggle = document.getElementById("left-toggle");

function setLeftCollapsed(collapsed) {
    document.body.classList.toggle("left-collapsed", collapsed);
    leftToggle.querySelector(".tab-arrow").innerHTML = collapsed ? "&rsaquo;" : "&lsaquo;";
    leftToggle.setAttribute("aria-label", collapsed ? "show the song and time" : "hide the song and time");
    localStorage.setItem("leftCollapsed", collapsed); // remember for next visit
}

leftToggle.addEventListener("click", () => {
    setLeftCollapsed(!document.body.classList.contains("left-collapsed"));
});

setLeftCollapsed(localStorage.getItem("leftCollapsed") === "true");

// only animate the drawer after the page has drawn once, so a remembered "collapsed" doesn't slide on load
requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add("animate-drawer")));




// DISPLAY NOW PLAYING (Spotify, through my Cloudflare Worker) ---------
// The Worker holds the Spotify login and returns just the song + cover.
// Its code lives in ../spotify-relay/worker.js (not part of this site).

const nowPlayingUrl = "https://now-playing.adrianaholtzman6.workers.dev/";

let lastTrackId = null;

async function updateNowPlaying() {
    const trackText = document.getElementById("track");
    const albumArt = document.getElementById("album-art");
    if (!trackText) return; // {{now-playing}} was removed from now.md

    try {
        const res = await fetch(nowPlayingUrl);
        const data = await res.json();
        if (!res.ok || data.error) throw new Error(data.error || `status ${res.status}`);
        if (!data.track) return; // nothing played yet

        const trackId = `${data.artist}-${data.track}-${data.playing}`;
        if (trackId === lastTrackId) return; // no change, don't touch the page
        lastTrackId = trackId;

        trackText.textContent = data.playing
            ? `\u266B Listening to ${data.track} by ${data.artist}`
            : `\u266B Last listened to ${data.track} by ${data.artist}`;

        if (data.cover) {
            albumArt.src = data.cover;
            albumArt.alt = `cover of ${data.track}`;
        } else {
            albumArt.removeAttribute("src");
            albumArt.alt = ""; // the empty square stays, so nothing shifts
        }
    } catch (err) {
        console.error(err);
        // keep showing the last track if one already loaded; only show the error at the start
        if (lastTrackId === null) {
            trackText.textContent = "\u266B Listening to: [could not load track]";
        }
    }
}

// load right away, then check every 15 seconds (the Worker caches for 10, so max ~25s behind)
// (started by loadSidebar below, once the box exists)

// DISPLAY CURRENT TIME ---------------------------------------------------------

function updateTime() {
    const options = {
        timeZone: "America/New_York", // IANA naming
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true // true = 12-hour format, false = 24-hour
    };
    
    const now = new Date();
    const timeString = now.toLocaleTimeString("en-US", options);

    // each digit gets its own fixed-width box so the text doesn't wiggle every second
    const steadyTime = timeString.replace(/\d/g, d => `<span class="digit">${d}</span>`);
    const timeElement = document.getElementById("time");
    if (!timeElement) return; // {{time}} was removed from now.md
    timeElement.innerHTML = `\u{1F552} ${steadyTime} (Pittsburgh)`;
}

// LEFT BOX FROM pages/now.md ---------------------------------------------------
// {{now-playing}} and {{time}} on their own lines get swapped for the live widgets

const sidebarWidgets = {
    "now-playing": `
        <div id="now-playing">
            <img id="album-art" alt="" />
            <p id="track">&#9835; Listening to: [loading...]</p>
        </div>`,
    "time": `<p id="time"></p>`,
};

async function loadSidebar() {
    const res = await fetch("pages/now.md");
    const html = marked.parse(await res.text())
        .replace(/<p>\{\{([\w-]+)\}\}<\/p>/g, (match, name) => sidebarWidgets[name] ?? match);
    document.getElementById("sidebar").innerHTML = html;

    updateNowPlaying();                       // load right away,
    setInterval(updateNowPlaying, 15000);     // then check every 15 seconds (the Worker caches for 10)
    updateTime();
    setInterval(updateTime, 1000);            // tick every second
}

loadSidebar();


// CURSOR FOLLOWER ---------------------------------------------------------

const follower = document.getElementById("cursor-follower");

// mouse position
let mouseX = 0;
let mouseY = 0;

// follower position
let followerX = 0;
let followerY = 0;

const offsetX = 20;
const offsetY = 20;

// how fast it catches up (lower = slower, higher = snappier)
const speed = 0.08;

document.addEventListener("mousemove", (e) => {
  mouseX = e.clientX;
  mouseY = e.clientY;
});

function animateFollower() {
  // smooth interpolation (lerp)
  followerX += (mouseX - followerX) * speed;
  followerY += (mouseY - followerY) * speed;

  follower.style.transform =
  `translate(${followerX + offsetX}px, ${followerY + offsetY}px)`;

  requestAnimationFrame(animateFollower);
}

animateFollower();


// LOAD BLOG ---------------------------------------------------------

function extractTitleFromMarkdown(md) {
    const match = md.match(/^\s*#\s+(.*)/m);
    if (match) return match[1].trim();
    return "Untitled Post"; // fallback
}  

async function loadBlogList() {
    const res = await fetch("blog/posts.json");
    const posts = await res.json();
  
    const list = document.getElementById("blog-list");
    if (!list) return;
  
    list.innerHTML = "";
  
    for (const post of posts) {
        const mdRes = await fetch(`blog/${post.id}.md`);
        const md = await mdRes.text();
        
        // extract title (first # heading)
        const title = extractTitleFromMarkdown(md);
  
        list.innerHTML += `
        <div class="blog-preview">
            <p>${post.date}
            <button onclick="loadPost('${post.id}')">${title}</button></p>
        </div>
        `;
    }
}
  
async function loadPost(filename) {
    const res = await fetch(`blog/${filename}.md`);
    const md = await res.text();
  
    const html = marked.parse(md);

    // the date comes from blog/posts.json
    const posts = await (await fetch("blog/posts.json")).json();
    const date = posts.find(p => p.id === filename)?.date || "";
  
    // same centered column as the project pages
    content.innerHTML = `
      <div class="post-column">
        <div class="post-top">
          <button class="project-back" onclick="loadPage('blog')">← Back</button>
          <span class="post-date">${date}</span>
        </div>
        <article class="blog-post">
          ${html}
        </article>
        <div class="signature">♡ Adriana</div>
      </div>
    `;

}

// RANKINGS -------------------------------------------------------------------
// each ranking is rankings/<name>.md (listed in rankings/rankings.json): a header
// naming its aspects, then one "## entry" block each with a rating out of 10 per
// aspect. the score is the average; entries are ranked by it. an entry with
// "reference: yes" (pigeon bagel) is shown in pink, without a rank.

function parseRanking(md) {
    const meta = {};
    const header = md.match(/^---\n([\s\S]*?)\n---\n?/);
    if (header) {
        for (const line of header[1].split("\n")) {
            const colon = line.indexOf(":");
            if (colon > 0) meta[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
        }
        md = md.slice(header[0].length);
    }
    const aspects = (meta.aspects || "").split(",").map(a => a.trim().toLowerCase()).filter(Boolean);
    md = md.replace(/<!--[\s\S]*?-->/g, "");

    const entries = md.split(/^## /m).slice(1).map(block => {
        const [nameLine, ...lines] = block.split("\n");
        const entry = { name: nameLine.trim(), ratings: {} };
        for (const line of lines) {
            const colon = line.indexOf(":");
            if (colon < 0) continue;
            const key = line.slice(0, colon).trim().toLowerCase();
            const value = line.slice(colon + 1).trim();
            if (aspects.includes(key)) {
                if (value !== "" && !isNaN(value)) entry.ratings[key] = Number(value);
            } else {
                entry[key] = value;
            }
        }
        const given = Object.values(entry.ratings);
        entry.score = given.length ? given.reduce((a, b) => a + b, 0) / given.length : null;
        entry.reference = /^(yes|true|on)$/i.test(entry.reference || "");
        return entry;
    });
    return { title: meta.title || "ranking", aspects, entries };
}

async function loadRankingsList() {
    const list = document.getElementById("rankings-list");
    if (!list) return;
    const names = await (await fetch("rankings/rankings.json")).json();
    const titles = await Promise.all(names.map(async name =>
        parseRanking(await (await fetch(`rankings/${name}.md`)).text()).title));
    list.innerHTML = names.map((name, i) => `
        <div class="blog-preview"><p><button onclick="loadRanking('${name}')">${titles[i]}</button></p></div>`).join("");
}

async function loadRanking(name) {
    const { title, aspects, entries } = parseRanking(await (await fetch(`rankings/${name}.md`)).text());

    // best score first; entries with no ratings yet go last
    entries.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    // ranks like 1, 1, 3: tied scores share a rank (the reference doesn't take one)
    let count = 0, rank = 0, lastScore;
    const rankOf = entry => {
        count++;
        const shown = entry.score === null ? null : entry.score.toFixed(1);   // tie if they look the same
        if (shown !== lastScore) { rank = count; lastScore = shown; }
        return rank;
    };
    const rows = entries.map(entry => `
        <tr class="${entry.reference ? "ranking-reference" : ""}">
            <td>${entry.reference ? "ref" : rankOf(entry)}</td>
            <td>${entry.name}</td>
            <td>${entry.got || ""}</td>
            ${aspects.map(a => `<td class="ranking-num">${entry.ratings[a] ?? "–"}</td>`).join("")}
            <td class="ranking-num ranking-score">${entry.score === null ? "–" : entry.score.toFixed(1)}</td>
            <td>${entry.notes || ""}</td>
            <td>${entry.photo ? `<img src="${entry.photo}" alt="">` : ""}</td>
        </tr>`).join("");

    content.innerHTML = `
      <button onclick="loadPage('blog')">← Back</button>
      <article class="blog-post">
        <h1>${title}</h1>
        <table class="ranking-table">
            <thead><tr>
                <th>rank</th><th>name</th><th>what i got</th>
                ${aspects.map(a => `<th class="ranking-num">${a}</th>`).join("")}
                <th class="ranking-num">score</th><th>notes</th><th>photo</th>
            </tr></thead>
            <tbody>${rows}</tbody>
        </table>
      </article>`;
    content.scrollTop = 0;
}

// MAKES: PROJECTS IN 3D ---------------------------------------------------------
// projects live in projects/*.md (listed in projects/projects.json).
// each project floats in a box whose three axes are its scales (0-10).

function parseProject(slug, md) {
    const meta = {};
    const header = md.match(/^---\n([\s\S]*?)\n---\n?/);
    if (header) {
        for (const line of header[1].split("\n")) {
            const colon = line.indexOf(":");
            if (colon > 0) meta[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
        }
        md = md.slice(header[0].length);
    }

    // the first paragraph is the caption at the top; everything after it is the
    // pictures / audio / video (plus any extra text or "## headings" in between)
    md = md.replace(/<!--[\s\S]*?-->/g, "").trim();
    // (no caption? if the first paragraph is just a picture, it all goes to the pictures)
    let firstBreak = md.search(/\n\s*\n/);
    if (firstBreak === -1) firstBreak = md.length;
    let intro = md.slice(0, firstBreak);
    let body = md.slice(firstBreak).trim();
    if (/^(\s*!\[[^\]]*\]\([^)]*\)\s*)+$/.test(intro)) { body = md; intro = ""; }

    return {
        slug,
        title: meta.title || slug,
        year: meta.year || "",
        cover: meta.cover || "",
        topics: (meta.topics || "").split(",").map(t => t.trim()).filter(Boolean),
        skills: (meta.skills || "").split(",").map(t => t.trim()).filter(Boolean),
        // any "word-word: number" line is a scale, e.g. digital-physical: 3
        scales: Object.entries(meta)
            .filter(([key, value]) => key.includes("-") && value !== "" && !isNaN(value))
            .map(([key, value]) => ({ ends: key.split("-"), value: Number(value) })),
        intro,
        body,
        // captions: on  shows each picture's [caption] under it (off by default)
        captions: /^(on|yes|true)$/i.test(meta.captions || ""),
        // filters: city, nature | europe, north america   one row of buttons per group
        filters: (meta.filters || "").split("|")
            .map(group => group.split(",").map(t => t.trim().toLowerCase()).filter(Boolean))
            .filter(group => group.length),
    };
}

// which end of a scale each skill belongs to, e.g. { singing: "audio" }
let skillEnds = {};

async function loadProjects() {
    const skillFile = await (await fetch("projects/skills.json")).json();
    skillEnds = {};
    for (const [end, skills] of Object.entries(skillFile)) {
        if (Array.isArray(skills)) skills.forEach(skill => { skillEnds[skill] = end; });
    }

    const slugs = await (await fetch("projects/projects.json")).json();
    return Promise.all(slugs.map(async slug => {
        const md = await (await fetch(`projects/${slug}.md`)).text();
        return parseProject(slug, md);
    }));
}

// the soft colored blob in the middle of the box: projects behind it look hazier.
// tune these freely:
const CENTER_BLOB = {
    radius: 1.15,      // size, in box units (1 = the box's center to a face)
    opacity: 0.55,     // 0 = invisible, 1 = solid in the middle
    colors: ["#de2572", "#ffcf37"],   // ombre from the center outward: the site pink, then the site yellow
};

// which scale goes on which axis (first word = the low end, at 0)
const LABEL_OUT = 1.2;   // how far the axis titles sit from the center (the box faces are at 1)
const AXES = {
    x: ["digital", "physical"],     // left to right
    y: ["engineer", "artist"],      // bottom to top
    z: ["audio", "visual"],         // back to front
};

function scoreOn(project, [low, high]) {
    const scale = project.scales.find(s => s.ends[0] === low && s.ends[1] === high);
    const value = scale ? Math.min(10, Math.max(0, scale.value)) : 5;  // unscored = middle
    return value / 5 - 1;   // 0..10  ->  -1..1
}

async function loadProjectsMap() {
    const map = document.getElementById("projects-map");
    if (!map) return;

    const projects = await loadProjects();
    const points = projects.map(p => ({ p, x: scoreOn(p, AXES.x), y: scoreOn(p, AXES.y), z: scoreOn(p, AXES.z) }));

    // the box's 8 corners and 12 edges, plus the 6 axis-end labels
    const corners = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) corners.push({ x, y, z });
    const edges = [];
    corners.forEach((a, i) => corners.forEach((b, j) => {
        const differ = (a.x !== b.x) + (a.y !== b.y) + (a.z !== b.z);
        if (j > i && differ === 1) edges.push([a, b]);
    }));
    const ends = [
        // every title sits at the center of its face, the same distance out from it
        { text: AXES.x[0], x: -LABEL_OUT, y: 0, z: 0 }, { text: AXES.x[1], x: LABEL_OUT, y: 0, z: 0 },
        { text: AXES.y[0], x: 0, y: -LABEL_OUT, z: 0 }, { text: AXES.y[1], x: 0, y: LABEL_OUT, z: 0 },
        { text: AXES.z[0], x: 0, y: 0, z: -LABEL_OUT }, { text: AXES.z[1], x: 0, y: 0, z: LABEL_OUT },
    ];

    map.innerHTML = `
        <svg class="space-lines"></svg>
        <div class="space-blob"></div>
        ${ends.map(e => `<span class="space-axis">${e.text}</span>`).join("")}
        ${points.map(({ p }) => `
            <button class="space-project" data-slug="${p.slug}" title="${p.title}" aria-label="${p.title}">
                <span class="space-thumb">${p.cover ? `<img src="${p.cover}" alt="">` : `<span class="space-initial">${p.title[0]}</span>`}</span>
            </button>`).join("")}
        <span class="space-hint">drag to turn</span>`;

    const svg = map.querySelector(".space-lines");
    const axisLabels = [...map.querySelectorAll(".space-axis")];
    const stars = [...map.querySelectorAll(".space-project")];
    const blob = map.querySelector(".space-blob");
    const [inner, outer] = CENTER_BLOB.colors;
    blob.style.background = `radial-gradient(circle, ${inner} 0%, ${outer} 40%, ${outer}66 58%, ${outer}00 72%)`;
    blob.style.opacity = CENTER_BLOB.opacity;

    let yaw = -0.6, pitch = 0.35;           // current rotation
    let spinning = !matchMedia("(prefers-reduced-motion: reduce)").matches;

    // rotate a point and add a little perspective; result is unscaled (about -2..2)
    function rotate({ x, y, z }, turn, tilt) {
        const x1 = x * Math.cos(turn) + z * Math.sin(turn);
        const z1 = -x * Math.sin(turn) + z * Math.cos(turn);
        const y1 = y * Math.cos(tilt) - z1 * Math.sin(tilt);
        const z2 = y * Math.sin(tilt) + z1 * Math.cos(tilt);
        const depth = 6 / (6 - z2);           // > 1 is closer to you
        return { sx: x1 * depth, sy: y1 * depth, depth, z: z2 };
    }

    // how big the box can be so its corners and labels stay inside the map
    // at ANY turn for the current tilt (so it doesn't zoom while spinning)
    // fit the corners, plus the wall labels sideways (they stick out past the box)
    let fitFor = null, fitScale = 1;
    function fit(w, h) {
        const key = `${w}x${h}x${pitch.toFixed(3)}`;
        if (key === fitFor) return fitScale;
        let maxX = 0, maxY = 0;
        for (let k = 0; k < 36; k++) {
            for (const pt of corners) {
                const r = rotate(pt, (k / 36) * 2 * Math.PI, pitch);
                maxX = Math.max(maxX, Math.abs(r.sx));
                maxY = Math.max(maxY, Math.abs(r.sy));
            }
            for (const pt of ends) {
                maxX = Math.max(maxX, Math.abs(rotate(pt, (k / 36) * 2 * Math.PI, pitch).sx));
            }
        }
        fitScale = Math.min((w / 2 - 80) / maxX, (h / 2 - 30) / maxY);  // margins leave room for the labels
        fitFor = key;
        return fitScale;
    }

    function project(pt) {
        const w = map.clientWidth, h = map.clientHeight;
        const scale = fit(w, h);
        const r = rotate(pt, yaw, pitch);
        return { left: w / 2 + r.sx * scale, top: h / 2 - r.sy * scale, depth: r.depth, z: r.z };
    }

    let drawnSize = "";
    function draw() {
        drawnSize = `${map.clientWidth}x${map.clientHeight}`;
        const floorLines = points.map(pt => {
            const a = project(pt), b = project({ ...pt, y: -1 });
            return `<line class="drop" x1="${a.left}" y1="${a.top}" x2="${b.left}" y2="${b.top}"></line>`;
        });
        svg.innerHTML = edges.map(([a, b]) => {
            const p1 = project(a), p2 = project(b);
            return `<line x1="${p1.left}" y1="${p1.top}" x2="${p2.left}" y2="${p2.top}"></line>`;
        }).join("") + floorLines.join("");

        // the blob sits at the center, between the back half and the front half
        const middle = project({ x: 0, y: 0, z: 0 });
        const size = CENTER_BLOB.radius * fitScale * middle.depth * 2 / 0.72;  // gradient fades out at 72%
        blob.style.width = blob.style.height = `${size}px`;
        blob.style.transform = `translate(${middle.left - size / 2}px, ${middle.top - size / 2}px)`;

        ends.forEach((end, i) => {
            const at = project(end);
            axisLabels[i].style.transform = `translate(${at.left}px, ${at.top}px) translate(-50%, -50%)`;
            // layered by depth like the projects: far labels go behind the blob and fade
            axisLabels[i].style.zIndex = Math.round(at.z * 100) + 200;
            axisLabels[i].style.opacity = (0.35 + 0.65 * (at.z + LABEL_OUT) / (2 * LABEL_OUT)).toFixed(2);
        });

        points.forEach((pt, i) => {
            const at = project(pt);
            const star = stars[i];
            star.style.transform = `translate(${at.left}px, ${at.top}px) translate(-50%, -26px) scale(${at.depth.toFixed(3)})`;
            star.style.zIndex = Math.round(at.z * 100) + 200;
            star.style.opacity = (0.55 + 0.45 * (at.z + 1.7) / 3.4).toFixed(2);
        });
    }

    // slow turn until someone grabs it; stops when you leave the page
    function tick() {
        if (!map.isConnected) return;
        // keep turning, and redraw if the map changed size (the now drawer sliding,
        // the window resizing) even when it has stopped turning after a drag
        if (spinning) yaw += 0.003;
        if (spinning || drawnSize !== `${map.clientWidth}x${map.clientHeight}`) draw();
        requestAnimationFrame(tick);
    }

    // drag to rotate (a short click still opens a project)
    let dragFrom = null, dragged = false;
    map.addEventListener("pointerdown", e => {
        dragFrom = { x: e.clientX, y: e.clientY, yaw, pitch };
        dragged = false;
        spinning = false;
    });
    window.addEventListener("pointermove", e => {
        if (!dragFrom || !map.isConnected) return;
        const dx = e.clientX - dragFrom.x, dy = e.clientY - dragFrom.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) dragged = true;
        yaw = dragFrom.yaw + dx * 0.008;
        pitch = Math.max(-0.9, Math.min(0.9, dragFrom.pitch + dy * 0.008));   // don't tip over too far
        draw();
    });
    window.addEventListener("pointerup", () => { dragFrom = null; });

    stars.forEach(star => star.addEventListener("click", () => {
        if (dragged) return;
        openProject(projects.find(p => p.slug === star.dataset.slug));
    }));

    draw();
    tick();

    buildProjectsIndex(projects, stars);
}

// SIDEBAR: SEARCH + A-Z LIST OF PROJECTS ----------------------------------------
// search looks at everything about a project. besides its words, a project also
// "is" the scale ends its skills are filed under and the ends it scores strongly on,
// so searching "audio" or "physical" finds the right things.

function searchTerms(project) {
    const terms = [];
    const add = (text, weight) => String(text).toLowerCase().split(/[^a-z0-9]+/)
        .filter(Boolean).forEach(word => terms.push({ word, weight }));

    add(project.title, 3);
    project.topics.forEach(t => add(t, 3));
    project.skills.forEach(skill => {
        add(skill, 3);
        if (skillEnds[skill]) add(skillEnds[skill], 2);
    });
    project.scales.forEach(({ ends, value }) => {
        if (value <= 3) add(ends[0], 2);
        if (value >= 7) add(ends[1], 2);
    });
    add(project.intro, 1);
    add(project.body, 1);
    return terms;
}

function searchProjects(projects, query) {
    const words = query.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1);
    return projects
        .map(project => {
            const terms = project.terms ||= searchTerms(project);
            let score = 0;
            for (const word of words) {
                // best match for this word: whole word counts more than a prefix ("sew" -> sewing)
                let best = 0;
                for (const term of terms) {
                    if (term.word === word) best = Math.max(best, term.weight * 2);
                    else if (term.word.startsWith(word)) best = Math.max(best, term.weight);
                }
                if (!best) return { project, score: 0 };   // every word has to match somewhere
                score += best;
            }
            return { project, score };
        })
        .filter(r => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .map(r => r.project);
}

function buildProjectsIndex(projects, stars) {
    const index = document.getElementById("projects-index");
    if (!index) return;

    const byTitle = [...projects].sort((a, b) => a.title.localeCompare(b.title));
    index.innerHTML = `
        <input type="search" class="projects-search" placeholder="search projects…" aria-label="search projects">
        <p class="projects-count"></p>
        <ul class="projects-list"></ul>`;

    const input = index.querySelector(".projects-search");
    const list = index.querySelector(".projects-list");
    const count = index.querySelector(".projects-count");
    const starFor = slug => stars.find(star => star.dataset.slug === slug);

    function show() {
        const query = input.value.trim();
        const results = query ? searchProjects(projects, query) : byTitle;
        count.textContent = query ? `${results.length} found` : `${projects.length} project${projects.length === 1 ? "" : "s"}, a–z`;
        list.innerHTML = results.map(p => `<li><button data-slug="${p.slug}">${p.title}</button></li>`).join("")
            || `<li class="projects-none">nothing yet</li>`;

        // fade the projects in 3D that don't match
        const matching = new Set(results.map(p => p.slug));
        stars.forEach(star => star.classList.toggle("dim", query !== "" && !matching.has(star.dataset.slug)));

        list.querySelectorAll("button").forEach(button => {
            const slug = button.dataset.slug;
            button.addEventListener("click", () => openProject(projects.find(p => p.slug === slug)));
            button.addEventListener("mouseenter", () => starFor(slug)?.classList.add("glow"));
            button.addEventListener("mouseleave", () => starFor(slug)?.classList.remove("glow"));
        });
    }

    input.addEventListener("input", show);
    show();
}

function openProject(project) {
    content.innerHTML = `
        <article class="project">
            <button class="project-back" onclick="loadPage('create')">← makes</button>
            <h2>${project.title} <span class="project-year">${project.year}</span></h2>
            <div class="project-intro">${marked.parse(project.intro)}</div>
            <div class="project-media">${marked.parse(project.body)}</div>
        </article>`;

    const media = content.querySelector(".project-media");
    showMedia(media, project.captions);
    if (project.filters.length) addPhotoFilters(media, project.filters);
    content.scrollTop = 0;
}

// rows of buttons above the pictures, one row per group (e.g. city/nature, then
// continents). pick one per row, or none for all; rows combine (nature + europe).
// a tag written with a * in front (*best of) starts out selected
function addPhotoFilters(media, starredGroups) {
    const groups = starredGroups.map(tags => tags.map(tag => tag.replace(/^\*\s*/, "")));
    const chosen = starredGroups.map(tags => {
        const starred = tags.find(tag => tag.startsWith("*"));
        return starred ? starred.replace(/^\*\s*/, "") : null;
    });
    const bar = document.createElement("div");
    bar.className = "photo-filters";
    bar.innerHTML = groups.map((tags, row) => `
        <div class="photo-filter-row">${tags.map(tag =>
            `<button data-row="${row}" data-tag="${tag}">${tag}</button>`).join("")}</div>`).join("");
    media.before(bar);

    function apply() {
        bar.querySelectorAll("button").forEach(b =>
            b.classList.toggle("active", chosen[b.dataset.row] === b.dataset.tag));
        media.querySelectorAll("figure").forEach(figure => {
            const tags = (figure.dataset.tags || "").split(",");
            figure.hidden = chosen.some(tag => tag && !tags.includes(tag));
        });
    }

    bar.addEventListener("click", e => {
        const button = e.target.closest("button");
        if (!button) return;
        const row = Number(button.dataset.row);
        chosen[row] = chosen[row] === button.dataset.tag ? null : button.dataset.tag;   // click again to clear
        apply();
    });
    apply();   // start with the starred filters on
}

// turn the markdown images in a project into big figures: ![](file) becomes a
// picture, an audio player (.mp3 .wav .m4a .ogg) or a video (.mp4 .mov .webm).
// ![caption](file "tag, tag"): the caption shows only if the project has
// captions: on (otherwise it's just for screen readers); the tags are for filters
const AUDIO_FILE = /\.(mp3|wav|m4a|ogg|aac|flac)$/i;
const VIDEO_FILE = /\.(mp4|mov|webm|m4v)$/i;

function showMedia(container, captions = false) {
    container.querySelectorAll("img").forEach(img => {
        const src = img.getAttribute("src");
        const caption = img.getAttribute("alt") || "";
        const tags = (img.getAttribute("title") || "").split(",").map(t => t.trim().toLowerCase()).filter(Boolean);
        let media;
        if (AUDIO_FILE.test(src)) {
            media = document.createElement("audio");
            media.controls = true;
            media.preload = "metadata";
        } else if (VIDEO_FILE.test(src)) {
            media = document.createElement("video");
            media.controls = true;
            media.playsInline = true;
            media.preload = "metadata";
        } else {
            media = img.cloneNode();
            media.removeAttribute("title");   // tags, not a tooltip
            media.loading = "lazy";
        }
        media.src = src;

        const figure = document.createElement("figure");
        figure.append(media);
        if (tags.length) figure.dataset.tags = tags.join(",");
        if (captions && caption) {
            const figcaption = document.createElement("figcaption");
            figcaption.textContent = caption;
            figure.append(figcaption);
        }

        // a paragraph holding only media gets replaced by the figures themselves
        const paragraph = img.closest("p");
        if (paragraph && paragraph.textContent.trim() === "" && paragraph.querySelectorAll("img").length) {
            paragraph.before(figure);
            img.remove();
            if (!paragraph.querySelector("img")) paragraph.remove();
        } else {
            img.replaceWith(figure);
        }
    });
}

// LOAD MEDIA GALLERY ---------------------------------------------------------

const imageGroups = {
    visual: [
        "img/visual-art-consumed/monet.jpg",
        "img/visual-art-consumed/roulin.jpg",
        "img/visual-art-consumed/sunday-in-the-park.jpg",
        "img/visual-art-consumed/picasso.jpg",
        "img/visual-art-consumed/netherlands.jpg",
        "img/visual-art-consumed/woman-newspaper.jpg",
        "img/visual-art-consumed/spanish-woman.jpg",
        "img/visual-art-consumed/mary-lamb.jpg",
        "img/visual-art-consumed/peabody-essex.jpg",
        "img/visual-art-consumed/boy-on-horned-animal.jpg",
        "img/visual-art-consumed/IMG_7989.jpg",
        "img/visual-art-consumed/IMG_7987.jpg",
        "img/visual-art-consumed/IMG_7986.jpg"
    ]
    // Add more topics and images here as needed
};

async function initGallery() {
    const gallery = document.getElementById("gallery");
    if (!gallery) return;

    // Collect all images from all topics
    const allImages = [];
    for (const topic in imageGroups) {
        allImages.push(...imageGroups[topic]);
    }

    // Create a card for each image
    allImages.forEach(src => {
        const card = document.createElement("div");
        card.className = "card";

        const img = document.createElement("img");
        img.src = src;
        img.loading = "lazy";

        card.appendChild(img);
        gallery.appendChild(card);
    });
}

function destroyGallery() {
    // Clear gallery content when switching pages
    const gallery = document.getElementById("gallery");
    if (gallery) {
        gallery.innerHTML = "";
    }
}

  


