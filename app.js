const content = document.getElementById("content");

// LOAD PAGE FUNCTION ------------------------------------------
// every page is a markdown file in pages/, turned into HTML with marked

async function loadPage(page) {
    destroyGallery();

    const response = await fetch(`pages/${page}.md`);
    const md = await response.text();
    content.innerHTML = marked.parse(md);

    if (page === "blog") loadBlogList();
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
  
    content.innerHTML = `
      <button onclick="loadPage('blog')">← Back</button>
      
      <article class="blog-post">
        ${html}
      </article>
      <div class="signature">♡ adriana</div>
    `;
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

  


