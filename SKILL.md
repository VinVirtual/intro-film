---
name: intro-film
description: Put an opening film on a website that plays while the real page loads behind it, then hands over to the page without a visible cut. Provides a small dependency-free ES module with an inline head snippet and CSS (poster in the first paint, tall or wide file for the screen, AV1 with H.264 fallback, muted start, Skip that works at once, sound button, captions, once per visitor or session, never for reduced motion or data saving, a hard time limit, and a dissolve, matched frame or iris), and a command line that encodes one master film to a size budget, writes it into a site, and opens the site in Chrome to prove each promise. Use whenever the user wants an intro video, opening film, splash film, video preloader, loading film or cinematic entrance on a website, wants to hide the loading of a heavy 3D page, wants a video to turn into the hero picture, or says their intro blocks the page, cannot be skipped, plays every visit, freezes, hurts LCP or fails on phones.
---

# intro-film

The page is real HTML and loads as always. The film lies on top of it for a few seconds and then removes itself.

Skill folder (written `$S` below): this folder. Commands are `$S/intro-film <command>`; `help` lists them.

```
$S/dist/                        the built script, styles and head snippet; `init` copies them
$S/examples/orrin-quay/site/    a complete site with its film    $S/examples/orrin-quay/film/   how that film was made
$S/references/api.md            options, texts, page calls, events, styling
$S/references/film.md           how to plan and shoot a film that fits: length, safe area, last frame, sound
```

## Workflow

1. `$S/check_env.sh`. Fix what it reports. Only `check` and the tests need `npm install`; only `encode` needs ffmpeg.
2. **Ask whether the page should have a film at all.** It suits a front page with something to show. It does not suit a shop's product page, a help page or an app that people open every day. Put it on the entry page only.
3. **Look at the site.** Find the page's `<head>` and `<body>`, what appears first, what loads late (3D, large pictures), and any Content-Security-Policy.
4. **The film.** The user brings one, or you make one (`references/film.md`). 4 to 8 seconds, 15 at most. For a matched frame the last frame must be a picture that the page also shows at its top.
5. **Encode it:**
   ```
   $S/intro-film encode master.mp4 --out film/ --safe 0.2,0.2,0.6,0.6
   ```
   Read `film/crops.jpg`: orange is the wide crop, blue the tall one, white the safe area. Move a crop with `--tall-focus x,y`, or give a shape its own film with `--tall-master`. The report says what each visitor downloads.
6. **Write it into the site** (the folder that is served, before a build step the source folder):
   ```
   $S/intro-film init site/ --film film/ --page index.html --options '{"text":"What the film shows, in one or two sentences."}'
   ```
   Run it again after every change; it replaces its own two blocks. For a framework, leave out `--page` and paste the two snippets into the layout that the server sends. The snippet must be in the HTML, not added by a script.
7. **The matched frame.** Put `data-film-match` on the page's own picture, give it the two `-last.webp` files that `init` copied, and `object-fit: cover`:
   ```html
   <picture>
     <source media="(max-aspect-ratio: 1/1)" srcset="intro-film/tall-last.webp">
     <img data-film-match src="intro-film/wide-last.webp" width="1920" height="1080" alt="...">
   </picture>
   ```
   No such picture? Use `"handover":"dissolve"` or `"iris"`.
8. **When is the page ready?** By default when the page and its fonts have loaded. A page that builds itself (3D, data) uses `"ready":"call"` and calls:
   ```js
   await window.introFilm?.still   // the picture has stopped: do heavy work now, nothing can stutter
   await startMyScene()
   window.introFilm?.ready()       // or .failed() when it did not work
   ```
9. **Security policy:** `init` prints the hash for `script-src`. The page also needs `img-src data:` for the tiny poster, and `media-src` for the film's host.
10. **Check it:** `$S/intro-film check site/` or an address. Fix every FAIL.
11. **Look at it yourself.** Take screenshots of the first frame, the middle, the handover and the page, at 1440x900 and 390x844, and Read them. Add `?film=play` to see the film again. The check proves behaviour, not beauty.

## Rules to keep

- Never hide the page while the film plays: no `opacity: 0`, `visibility: hidden`, `inert` or `aria-hidden` on it, and no text that only the film shows. Moving things with `transform` is fine.
- Never overrule reduced motion or data saving. There is no option for it.
- Never start with sound, and never take away Skip or make it wait.
- Do not raise the time limits to hide a slow page. Make the page faster.
- Write the `text` option. It is what a screen reader user gets instead of the film.
- Do not lock scrolling or trap the focus. Scrolling, Tab into the page and Escape all open it.

## What `check` proves

| Check | Promise |
|---|---|
| `no-js` `first-paint` | page text without JavaScript; film from the first frame with a readable h1 under it |
| `lcp` `shift` | the largest paint is the page's own and not later than without a film; layout shift 0 |
| `files` `sound` | one file per visitor, right shape and format, able to start early; silent until asked |
| `skip` `scroll` | mouse, touch, Tab, Escape, and before the script arrived, each within 400 ms |
| `handover` | plays to its end, the chosen handover runs, nothing left behind |
| `slow-network` `autoplay` `film-fails` | given up in time; Play button when refused; second file tried |
| `reduced-motion` `save-data` `no-storage` `returning` | no film, and no film file requested |
| `never-ready` `page-fails` `hidden-tab` | hard limit, instant exit, clock stops |
| `csp` | the page's own policy lets it run |

`--only skip,shift` runs some. Conditions are simulated inside one desktop Chrome: refused autoplay, "no AV1", hidden tabs and the "3g" label are pretended. Try real phones too.

## Troubleshooting

- **The film does not play for you**: you have seen it. Use `?film=play`. `introFilm.reason` in the console says why there was none.
- **Flash of the page before the film**: the head snippet or stylesheet comes late, is blocked by the policy, or was added by a script.
- **`handover` says "dissolve" instead of "match"**: no `[data-film-match]` on screen at the top of the page.
- **The matched picture jumps at the end**: the page's picture is not the film's last frame, or has another shape. Use the `-last.webp` files.
- **It holds the last frame for long**: the page is slow to load, or never calls `ready()`. `load` waits for every picture that is not lazy.
- **`shift` fails only with web fonts**: use `font-display: optional` or a fallback with matching sizes.
- **Encode says a file does not fit**: grain, water and fast motion cost most. Shorten the film, use a smaller `--wide-size`, or raise `--budget` on purpose.
- **Colours look washed out**: the master is HDR. Convert it to normal range first.
