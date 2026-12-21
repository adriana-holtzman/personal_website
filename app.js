const content = document.getElementById("content");

// LOAD PAGE FUNCTION ------------------------------------------

async function loadPage(page) {
    console.log("Loading page:", page);
    destroyGallery();

    const response = await fetch(`pages/${page}.html`);
    const html = await response.text();
    content.innerHTML = html;
  
    // LOAD BLOG IF BLOG --------------------------------------------------
    if (page === "blog") loadBlogList();

    // LOAD GALLERY IF CONSUMED --------------------------------------------------
    else if (page === "media_consumed") {

        // Small delay to ensure DOM is ready
        setTimeout(() => {
            initGallery();
        }, 0);
    }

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




// DISPLAY NOW PLAYING (ListenBrainz) ------------------------------
// ListenBrainz is free and needs no API key. Covers come from the Cover Art Archive.

const listenbrainzUser = "adrianah";
const listenbrainzApi = `https://api.listenbrainz.org/1/user/${listenbrainzUser}`;

let lastTrackId = null;

// the album cover link, if ListenBrainz knows which album the track is from
function coverUrl(track) {
    const mapping = track.mbid_mapping;
    if (mapping?.caa_release_mbid && mapping?.caa_id) {
        return `https://coverartarchive.org/release/${mapping.caa_release_mbid}/${mapping.caa_id}-250.jpg`;
    }
    const info = track.additional_info || {};
    const releaseId = info.release_mbid || info.lastfm_release_mbid;
    return releaseId ? `https://coverartarchive.org/release/${releaseId}/front-250` : null;
}

async function getLatestListen() {
    // something playing right now?
    const nowRes = await fetch(`${listenbrainzApi}/playing-now`);
    if (!nowRes.ok) throw new Error(`playing-now failed: ${nowRes.status}`);
    const now = (await nowRes.json()).payload.listens[0];
    if (now) return { track: now.track_metadata, playingNow: true };

    // otherwise the last thing listened to
    const lastRes = await fetch(`${listenbrainzApi}/listens?count=1`);
    if (!lastRes.ok) throw new Error(`listens failed: ${lastRes.status}`);
    const last = (await lastRes.json()).payload.listens[0];
    return last ? { track: last.track_metadata, playingNow: false } : null;
}

async function updateNowPlaying() {
    const trackText = document.getElementById("track");
    const albumArt = document.getElementById("album-art");

    try {
        const latest = await getLatestListen();
        if (!latest) return;

        const { track, playingNow } = latest;
        const name = track.track_name;
        const artist = track.artist_name;

        const trackId = `${artist}-${name}-${playingNow}`;
        if (trackId === lastTrackId) return; // no change, don't touch the page
        lastTrackId = trackId;

        trackText.textContent = playingNow
            ? `\u266B listening to ${name} by ${artist}`
            : `\u266B last listened to ${name} by ${artist}`;

        const cover = coverUrl(track);
        if (cover) {
            albumArt.onerror = () => { albumArt.hidden = true; }; // no cover in the archive
            albumArt.onload = () => { albumArt.hidden = false; };
            albumArt.src = cover;
        } else {
            albumArt.hidden = true;
        }
    } catch (err) {
        console.error(err);
        // keep showing the last track if one already loaded; only show the error at the start
        if (lastTrackId === null) {
            trackText.textContent = "\u266B listening to: [could not load track]";
        }
    }
}

// load right away, then check every 30 seconds
updateNowPlaying();
setInterval(updateNowPlaying, 30000);

// DISPLAY CURRENT TIME ---------------------------------------------------------

const timeElement = document.getElementById("time");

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

    // get the Pittsburgh hour/minute/second (getHours() etc. always use the visitor's local time)
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hour: "numeric", minute: "numeric", second: "numeric",
        hourCycle: "h23"
    }).formatToParts(now);
    const part = type => Number(parts.find(p => p.type === type).value);

    const seconds = part("second");
    const minutes = part("minute");
    const hours = part("hour") % 12;

    const secondDeg = seconds * 6; // 360 / 60
    const minuteDeg = minutes * 6 + seconds * 0.1;
    const hourDeg = hours * 30 + minutes * 0.5;

    document.querySelector(".second").style.transform =
        `translateX(-50%) rotate(${secondDeg}deg)`;

    document.querySelector(".minute").style.transform =
        `translateX(-50%) rotate(${minuteDeg}deg)`;

    document.querySelector(".hour").style.transform =
        `translateX(-50%) rotate(${hourDeg}deg)`;

    timeElement.textContent = `\u{1F552} ${timeString} (Pittsburgh)`;
}

// Update every second
setInterval(updateTime, 1000);
updateTime(); // initial call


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
    console.log("initGallery ran");

    const gallery = document.getElementById("gallery");
    console.log("gallery:", gallery);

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
    console.log("destroyGallery ran");
    // Clear gallery content when switching pages
    const gallery = document.getElementById("gallery");
    if (gallery) {
        gallery.innerHTML = "";
    }
}

  


