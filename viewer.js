/* Cat viewer: click a circle → the artwork opens, then the camera swoops in on the cat.
   Row format (cats.json): [year, share, class, title, artist, date, scanOnly, objectId, classification,
                            imageUuid, boxes [[x0,y0,x1,y1] fractions, largest first], width/height] */
(() => {
  const IIIF = "https://api.nga.gov/iiif/";
  const LARGE = 0.15;          // cats covering this much of the picture or more are shown without zooming
  const FILL = 0.5;            // zoomed cat fills about half the frame
  const MAXZ = 14;
  const MAXPX = 900;         // NGA images are requested at no more than 900 pixels on the long side
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
  const pct = s => s < 0.001 ? "under 0.1%" : (s < 0.01 ? (100*s).toFixed(2) : (100*s).toFixed(1)) + "%";
  const link = id => `https://www.nga.gov/collection/art-object-page.${id}.html`;
  const area = b => (b[2] - b[0]) * (b[3] - b[1]);
  const PAW = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><g fill="currentColor"><ellipse cx="12" cy="16.2" rx="5.2" ry="4.4"/><ellipse cx="5.6" cy="10.4" rx="2.2" ry="2.8"/><ellipse cx="9.6" cy="6.4" rx="2.2" ry="2.9"/><ellipse cx="14.4" cy="6.4" rx="2.2" ry="2.9"/><ellipse cx="18.4" cy="10.4" rx="2.2" ry="2.8"/></g></svg>`;

  const root = document.createElement("div");
  root.className = "dv"; root.hidden = true;
  root.innerHTML = `
    <div class="dv-back" data-close></div>
    <div class="dv-card" role="dialog" aria-modal="true" aria-labelledby="dvTitle">
      <button class="dv-x" data-close aria-label="Close">×</button>
      <div class="dv-stage" id="dvStage">
        <div class="dv-cam" id="dvCam"><img id="dvImg" alt=""></div>
        <img class="dv-sharp" id="dvSharp" alt="">
        <svg class="dv-rings" id="dvRings" aria-hidden="true"></svg>
        <div class="dv-found" id="dvFound">${PAW}<span>Found it!</span></div>
        <div class="dv-load" id="dvLoad"><span></span><span></span><span></span></div>
      </div>
      <div class="dv-nav">
        <button id="dvPrevW" type="button" aria-label="Earlier work">‹ <span>Earlier</span></button>
        <span id="dvPos" aria-live="polite"></span>
        <button id="dvNextW" type="button" aria-label="Later work"><span>Later</span> ›</button>
      </div>
      <div class="dv-info">
        <h2 id="dvTitle"></h2>
        <p class="dv-meta" id="dvMeta"></p>
        <p class="dv-note" id="dvNote"></p>
        <div class="dv-btns" id="dvBtns">
          <button id="dvWhole" type="button">Whole picture</button>
          <button id="dvNext" type="button">Next cat →</button>
          <button id="dvShare" type="button">Share</button>
          <a id="dvLink" target="_blank" rel="noopener">View on nga.gov ↗</a>
        </div>
      </div>
    </div>`;
  document.body.appendChild(root);
  const $ = id => document.getElementById(id);
  const stage = $("dvStage"), cam = $("dvCam"), img = $("dvImg"), sharp = $("dvSharp"), rings = $("dvRings"), found = $("dvFound");

  let cur = null, k = 0, zoomed = false, anim = null, token = 0, lastFocus = null;

  function size(){
    // fit the stage to the picture's shape inside the window
    const ar = cur[11] || 1, maxW = Math.min(innerWidth - 24 - 28, 1100), maxH = innerHeight * (innerWidth < 640 ? 0.56 : 0.68);
    let w = maxW, h = w / ar; if (h > maxH) { h = maxH; w = h * ar; }
    stage.style.width = Math.round(w) + "px"; stage.style.height = Math.round(h) + "px";
    return {w: Math.round(w), h: Math.round(h)};
  }
  function view(b, S){
    // camera transform that centres box b and makes it about FILL of the frame, never showing past the edges
    if (!b) return {s: 1, tx: 0, ty: 0};
    const bw = (b[2]-b[0]) * S.w, bh = (b[3]-b[1]) * S.h;
    const s = Math.max(1, Math.min(MAXZ, Math.min(S.w * FILL / bw, S.h * FILL / bh)));
    const cx = (b[0]+b[2]) / 2 * S.w, cy = (b[1]+b[3]) / 2 * S.h;
    let tx = S.w/2 - s*cx, ty = S.h/2 - s*cy;
    tx = Math.min(0, Math.max(S.w - s*S.w, tx)); ty = Math.min(0, Math.max(S.h - s*S.h, ty));
    return {s, tx, ty};
  }
  const tf = v => `translate(${v.tx}px,${v.ty}px) scale(${v.s})`;
  function drawRings(v, S, only){
    // rings drawn in screen space so their lines stay crisp at any zoom
    const bs = cur[10];
    rings.setAttribute("viewBox", `0 0 ${S.w} ${S.h}`);
    rings.innerHTML = bs.map((b, i) => {
      if (only != null && i !== only) return "";
      const x = v.tx + b[0]*S.w*v.s, y = v.ty + b[1]*S.h*v.s, w = (b[2]-b[0])*S.w*v.s, h = (b[3]-b[1])*S.h*v.s, p = 6;
      const rx = Math.max(w, h) / 2 + p;
      return `<rect class="${i === k ? "on" : ""}" x="${x-p}" y="${y-p}" width="${w+2*p}" height="${h+2*p}" rx="${Math.min(rx, 14)}" pathLength="100"/>`;
    }).join("");
    return rings.querySelector("rect.on");
  }
  function showFound(r){
    if (!r) { found.classList.remove("on"); return; }
    const x = +r.getAttribute("x") + +r.getAttribute("width")/2, y = +r.getAttribute("y");
    const below = y < 40;
    found.style.left = x + "px"; found.style.top = (below ? y + +r.getAttribute("height") + 8 : y - 8) + "px";
    found.classList.toggle("below", below);
    found.classList.remove("on"); void found.offsetWidth; found.classList.add("on");
  }
  function loadSharp(v, S, t){
    // after zooming, swap in a full-resolution crop of just the visible region
    const x = -v.tx / (v.s*S.w), y = -v.ty / (v.s*S.h), w = 1 / v.s, h = 1 / v.s;
    if (v.s < 1.6) return;
    const px = Math.min(MAXPX, Math.round(S.w * (devicePixelRatio || 1))), py = Math.min(MAXPX, Math.round(S.h * (devicePixelRatio || 1)));
    const f = n => Math.max(0, Math.min(100, n * 100)).toFixed(3);
    const u = `${IIIF}${cur[9]}/pct:${f(x)},${f(y)},${f(w)},${f(h)}/!${px},${py}/0/default.jpg`;
    const im = new Image(); im.onload = () => { if (t !== token || !zoomed) return; sharp.src = u; sharp.classList.add("on"); }; im.src = u;
  }
  function frame(i, opts = {}){
    const S = size(), b = cur[10][i], big = !b || area(b) >= LARGE, t = ++token;
    sharp.classList.remove("on"); found.classList.remove("on");
    if (anim) anim.cancel();
    const from = cam.style.transform || "none";
    const target = (big || opts.whole) ? {s: 1, tx: 0, ty: 0} : view(b, S);
    zoomed = target.s > 1.01;
    rings.classList.add("fade");
    const dur = reduce.matches || opts.instant ? 0 : (opts.first ? 1700 : 1100);
    const frames = opts.first && zoomed
      ? [{transform: "none"}, {transform: "translate(1%,1%) scale(.96)", offset: .16}, {transform: tf(target)}]
      : [{transform: from}, {transform: tf(target)}];
    anim = cam.animate(frames, {duration: dur, easing: "cubic-bezier(.6,0,.2,1.12)", fill: "forwards"});
    anim.onfinish = () => {
      if (t !== token) return;
      cam.style.transform = tf(target); anim.cancel(); anim = null;
      const r = drawRings(target, S, opts.whole ? null : (zoomed ? i : null));
      rings.classList.remove("fade");
      if (!opts.whole) showFound(r);
      if (zoomed) loadSharp(target, S, t);
    };
    // note under the picture
    const n = cur[10].length;
    const sz = window.catSize ? window.catSize(area(b)) : `It covers ${pct(area(b))} of the picture`;
    const total = cur[12] || n;
    $("dvNote").innerHTML = opts.whole ? (total > 1 ? `${total} cats in this picture.` : "The whole picture.")
      : big ? `${sz}. No need to zoom: it's right there.`
      : `${n > 1 ? `Cat ${i+1} of ${n}. ` : ""}${sz}.`;
    $("dvWhole").textContent = opts.whole ? "Find the cat" : "Whole picture";
    $("dvWhole").dataset.whole = opts.whole ? "1" : "";
    $("dvNext").hidden = n < 2;
    $("dvWhole").hidden = !zoomed && !opts.whole && n < 2;
  }
  function neighbours(){
    // earlier and later works among those shown on the timeline, in date order
    const o = window.catOrder ? window.catOrder() : [], D = window.DOGS || [];
    let j = o.indexOf(cur.idx);
    if (j < 0) { j = o.findIndex(i => D[i][0] > cur[0]); j = j < 0 ? o.length : j; return {o, prev: o[j-1], next: o[j], pos: null}; }
    return {o, prev: o[j-1], next: o[j+1], pos: j + 1};
  }
  function navState(){
    const n = neighbours(), D = window.DOGS || [];
    $("dvPrevW").disabled = n.prev == null; $("dvNextW").disabled = n.next == null;
    $("dvPrevW").dataset.i = n.prev ?? ""; $("dvNextW").dataset.i = n.next ?? "";
    $("dvPos").textContent = n.pos ? `${n.pos.toLocaleString()} of ${n.o.length.toLocaleString()}, by date` : "Not in the current filter";
  }
  function go(dir){ const b = $(dir < 0 ? "dvPrevW" : "dvNextW"); if (!b.disabled && b.dataset.i !== "") open(window.DOGS[+b.dataset.i], null, dir); }
  function setHash(id){ try { history.replaceState(null, "", id ? `#work-${id}` : location.pathname + location.search); } catch (e) {} }
  function open(d, opener, dir){
    const wasOpen = !root.hidden;
    cur = d; k = 0; if (!wasOpen) lastFocus = opener || document.activeElement;
    setHash(d[7]); navState();
    if (wasOpen && dir && !reduce.matches) { const c = root.querySelector(".dv-card"); c.animate([{transform: `translateX(${dir * 28}px)`, opacity: .35}, {transform: "none", opacity: 1}], {duration: 320, easing: "cubic-bezier(.2,1,.4,1)"}); }
    root.hidden = false; document.documentElement.style.overflow = "hidden";
    requestAnimationFrame(() => root.classList.add("on"));
    $("dvTitle").textContent = d[3];
    $("dvMeta").innerHTML = `${esc(d[4])}<br><span>${esc(d[5])} · ${esc(d[8])}</span>` + (d[6] ? `<br><span>Not in the museum's description; found by image scan</span>` : "");
    $("dvLink").href = link(d[7]);
    cam.style.transform = "none"; rings.innerHTML = ""; sharp.classList.remove("on"); found.classList.remove("on");
    const S = size(), t = ++token;
    stage.classList.toggle("noimg", !d[9]);
    if (!d[9]) {
      // no image: show a map of where the cats are instead
      img.removeAttribute("src"); $("dvLoad").classList.remove("on");
      $("dvBtns").querySelector("#dvWhole").hidden = true;
      drawRings({s: 1, tx: 0, ty: 0}, S, null); rings.classList.remove("fade");
      $("dvNote").innerHTML = `No image of this work is available here. The outline${d[10].length > 1 ? "s show" : " shows"} where the cat${d[10].length > 1 ? "s are" : " is"} in the picture; see it on nga.gov.`;
      $("dvNext").hidden = true;
    } else {
      $("dvWhole").hidden = false; $("dvLoad").classList.add("on"); img.classList.remove("on");
      img.onload = () => {
        if (t !== token) return;
        $("dvLoad").classList.remove("on"); img.classList.add("on");
        // a beat on the whole picture, then the swoop
        drawRings({s: 1, tx: 0, ty: 0}, S, null); rings.classList.remove("fade");
        setTimeout(() => { if (t === token) frame(0, {first: true}); }, reduce.matches ? 0 : 650);
      };
      img.onerror = () => { if (t === token) { $("dvLoad").classList.remove("on"); $("dvNote").textContent = "The image could not be loaded from NGA."; } };
      img.src = `${IIIF}${d[9]}/full/!${MAXPX},${MAXPX}/0/default.jpg`;
      $("dvNote").textContent = "Tracking down the cat…"; $("dvNext").hidden = true;
    }
    if (!wasOpen) setTimeout(() => root.querySelector(".dv-x").focus(), 50);
  }
  function close(){
    token++; if (anim) anim.cancel(); setHash(null);
    root.classList.remove("on"); document.documentElement.style.overflow = "";
    setTimeout(() => { root.hidden = true; img.removeAttribute("src"); sharp.removeAttribute("src"); }, 200);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  root.addEventListener("click", e => { if (e.target.closest("[data-close]")) close(); });
  document.addEventListener("keydown", e => {
    if (root.hidden) return;
    if (e.key === "Escape") close();
    if (e.target.closest && e.target.closest("input")) return;
    if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
    if ((e.key === "n" || e.key === "N") && !$("dvNext").hidden) $("dvNext").click();
    if (e.key === "Tab") { // keep focus in the dialog
      const f = [...root.querySelectorAll("button:not([hidden]),a[href]")]; const a = f[0], z = f[f.length-1];
      if (e.shiftKey && document.activeElement === a) { z.focus(); e.preventDefault(); }
      else if (!e.shiftKey && document.activeElement === z) { a.focus(); e.preventDefault(); }
    }
  });
  $("dvNext").addEventListener("click", () => { k = (k + 1) % cur[10].length; frame(k); });
  $("dvWhole").addEventListener("click", e => { frame(k, {whole: !e.currentTarget.dataset.whole}); });
  addEventListener("resize", () => { if (!root.hidden && cur && cur[9]) frame(k, {instant: true, whole: !!$("dvWhole").dataset.whole}); });
  $("dvPrevW").addEventListener("click", () => go(-1));
  $("dvNextW").addEventListener("click", () => go(1));
  // swipe left or right on the picture to move between works
  let sx = null, sy = 0, st = 0;
  stage.addEventListener("touchstart", e => { if (e.touches.length !== 1) { sx = null; return; } sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now(); }, {passive: true});
  stage.addEventListener("touchend", e => {
    if (sx == null) return; const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy; sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy) && Date.now() - st < 700) go(dx < 0 ? 1 : -1);
  });
  $("dvShare").addEventListener("click", async () => {
    const url = location.href, title = cur[3];
    try {
      if (navigator.share) { await navigator.share({title: `${title} · Cats in NGA Art`, text: "Find the cat in this artwork", url}); return; }
      await navigator.clipboard.writeText(url); $("dvShare").textContent = "Link copied";
    } catch (e) { if (e && e.name === "AbortError") return; $("dvShare").textContent = "Copy the address bar"; }
    setTimeout(() => { $("dvShare").textContent = "Share"; }, 2200);
  });
  // a shared link (#work-<object id>) opens that work
  window.catOpenFromHash = () => {
    const m = location.hash.match(/^#work-(\d+)$/); if (!m || !window.DOGS) return;
    const d = window.DOGS.find(r => String(r[7]) === m[1]); if (d) open(d, document.body);
  };
  addEventListener("hashchange", () => { if (/^#work-\d+$/.test(location.hash) && (!cur || location.hash !== `#work-${cur[7]}` || root.hidden)) window.catOpenFromHash(); });
  window.openCatViewer = open;
})();
