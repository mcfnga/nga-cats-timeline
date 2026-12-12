# Cats in NGA Art

An interactive beeswarm timeline of 481 National Gallery of Art works that show a cat.
Each circle is a work, placed at the middle of its date range, sized by how much of the
picture the largest cat covers, and colored by classification.

- `index.html`: the timeline (no build step; loads Google Fonts, `cats.json` and `viewer.js`)
- `viewer.js`: click a circle to open the artwork and zoom in on the cat (images from NGA's IIIF server, capped at 900 px)
- `about.html`: how the cats were found

On the timeline: search by title or artist, "Show me a cat" for a random work, filters for classification, scan-only finds and small cats, and arrow-key navigation. In the viewer: earlier/later work buttons (or swipe, or ← →), N for the next cat, and a Share button. Each open work has its own link, `#work-<NGA object id>`.
- `cats.json`: one row per work: `[year, cat share of image, class index, title, artist, date, found by scan only (0/1), object id, classification, image uuid, cat boxes as [x0,y0,x1,y1] fractions (largest first), image width/height, number of cats]`

Data: NGA open data (github.com/NationalGalleryOfArt/opendata), December 2026, with every
cat visually reviewed. Domestic cats only. Works the reviewer was unsure about, one work with no year and one with no outlined cats are not shown.

## Deploy

Static site, no build step. On Vercel: Add New → Project → import this GitHub repo, keep the
"Other" framework preset with no build command, and deploy. `vercel.json` only sets caching for `cats.json`.
