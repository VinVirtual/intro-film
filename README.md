# intro-film

[![test](https://github.com/VinVirtual/intro-film/actions/workflows/test.yml/badge.svg)](https://github.com/VinVirtual/intro-film/actions/workflows/test.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![Red seaweed lies on lime paper, water runs over it and turns it deep blue, then the whole film shrinks into the print that hangs on the finished page, on a desktop and a phone](examples/orrin-quay/media/handover.webp)

**An opening film for a website that plays while the real page loads behind it, then turns into the page.**

Most opening films hurt the site they open. They block the page, cannot be skipped, play again on every visit, hide the heading from search engines, and freeze when the heavy page behind them starts. This one lies on top of a page that is already there, and takes itself away.

It is a [Claude Code](https://claude.com/claude-code) skill (`SKILL.md` tells the assistant how to add it to a site), and it works by hand too.

## What you get

- **A poster in the first paint.** A tiny copy is inside the page, the sharp one is asked for before the stylesheet.
- **One file per visitor.** Tall for phones, wide for desktops. AV1 where the browser says it can play this size and rate smoothly, H.264 everywhere else.
- **Skip from the first moment**, by mouse, touch or keyboard, before the main script has arrived. Escape, scrolling, and Tab into the page open it too.
- **Silent.** A "Play sound" button shows if the film has sound. If a phone refuses autoplay, there is a real Play button, then the page.
- **Once** per visitor or per session. Never with reduced motion or data saving, on slow connections, on links to a section, or after Back.
- **A handover that waits for the page.** Matched frame, iris or dissolve, started when the page says it is ready. If the page is late, the film rests on its last frame. If the page broke, the film is gone in the same step. A hard limit ends all waiting.
- **The page stays a page.** Headings and links are in the HTML, visible to search engines and screen readers the whole time. Scroll and focus stay where they were.
- **`encode`**: one master film in; both shapes, both formats, posters and a size report out, each file within a budget.
- **`check`**: opens your site in Chrome and tests all of this.

Sizes, gzipped: head snippet 2.4 KB with its options, main script 4.4 KB, stylesheet 1.2 KB. No dependencies.

## Install

```bash
git clone https://github.com/VinVirtual/intro-film ~/.claude/skills/intro-film
cd ~/.claude/skills/intro-film
npm install                                                          # for check and the tests
python3 -m venv .venv && .venv/bin/pip install imageio-ffmpeg        # ffmpeg, for encode
./check_env.sh
```

Then ask Claude Code something like "put this film at the start of my site and let it turn into the hero picture".

## Quick start by hand

```bash
S=~/.claude/skills/intro-film
$S/intro-film encode master.mp4 --out film/ --safe 0.2,0.2,0.6,0.6
$S/intro-film init public/ --film film/ --page index.html --options '{"text":"What the film shows."}'
$S/intro-film check public/
```

`init` writes the head snippet, the markup and the files. For the matched frame, show the film's last frame in your page and mark it:

```html
<img data-film-match src="intro-film/wide-last.webp" width="1920" height="1080" alt="...">
```

A page that needs time to build itself uses `"ready":"call"`:

```js
await window.introFilm?.still   // the film rests on its last frame: nothing can stutter now
await startMyScene()
window.introFilm?.ready()       // or .failed()
```

Every option: [references/api.md](references/api.md). Planning a film that survives both crops: [references/film.md](references/film.md).

## How it works

1. **Head snippet.** Runs before the first paint. It decides whether this visitor gets a film, picks the shape, puts up the poster, listens for Skip, and sets a time limit for the main script.
2. **Main script.** Asks the browser what it can play, starts the film muted, and hands every event to a small state machine: poster, playing, holding, handover, gone.
3. **Handover.** For a matched frame it measures where the page shows its copy of the last frame, and moves the film exactly onto it with one transform and one clip.
4. **Gone.** The element, the attributes, the styles, the listeners and the video's download are removed.

## The check

The output for the example, from the machine it was made on:

```text
  ok   Without JavaScript there is no film, only the page
        1292 characters of text visible
  ok   The film is there in the first frame, and the page is real HTML under it
        poster loaded after 29 ms, a tiny copy is in the page itself; h1 "Made by sun, fixed by water." is readable
  ok   The largest paint is the page's own, and no later than without a film
        img at 120 ms; without the film img at 80 ms
  ok   Nothing on the page moves: layout shift 0
        0 on desktop and phone, film and handover included
  ok   Each screen gets one file, in its shape and the best format it can play
        desktop: wide-av1.mp4 1.46 MB, phone: tall-av1.mp4 1.46 MB, no AV1: wide-h264.mp4 1.39 MB
  ok   Silent until the visitor asks for sound
        muted; "Play sound" turns the sound on, "Sound off" turns it off
  ok   Skip works at once: by mouse, touch and keyboard, and before the script has arrived
        mouse 13 ms, touch 11 ms, Tab and Enter 3 ms, Escape 12 ms, no script yet 10 ms
  ok   The film plays to its end, hands over, and leaves nothing behind
        match; page at its top, focus untouched, no element, style or attribute left
  ok   Scrolling opens the page instead of being swallowed
        the first scroll opens the page at its top
  ok   On a slow network the visitor is not kept waiting
        a "3g" connection gets no film; a film that never arrives is given up after 13.7 s
  ok   If autoplay is refused there is a real Play button, then the page
        Play starts it; without a press the page opens after 6.1 s
  ok   Reduced motion: no film
        page at once, no film file requested
  ok   Data saving: no film
        page at once, no film file requested
  ok   If the visit cannot be remembered: no film
        page at once, no film file requested
  ok   A returning visitor goes straight to the page
        one short value stored per visitor (1 on this page in all); second visit: no film file requested
  ok   A film that cannot be loaded gives way to the page
        tried wide-av1.mp4 and wide-h264.mp4, then the page after 2.0 s
  ok   A page that never gets ready is shown at the hard limit
        holds the last frame, opens the page after 41.8 s (limit 41.6 s)
  ok   When the page reports a failure the film leaves at once
        gone in the same step
  ok   In a hidden tab the film waits
        paused, then played to its end (hiding is simulated)
 skip  The page's own security policy lets the film run
        no policy on this page. If you add one, script-src needs 'sha256-oBX4i/LuxHgRKOte0UpTjtde9EPiIuQ38I6xBORxRDs='

19 passed, 0 failed, 1 skipped. Chrome 148.0.7778.167, simulated conditions. Time limits stretched 4 times for a slow test machine.
```

`--patience 4` was needed because that machine pauses its browser when it runs hot. It stretches the film's time limits, so the seconds above are longer than a visitor's: normally a film that never arrives is given up after 3 seconds, and the hard limit is the film plus 4 seconds. On GitHub's test machine all browser tests pass at the normal limits, without `--patience`.

Everything is simulated inside one desktop Chrome: the phone is a window size with touch, and refused autoplay, "no AV1" and the hidden tab are pretended. It shows that the logic holds. It does not show how the film looks on a real phone.

About **LCP**: Chrome counts a heading or picture as painted even while a film lies on top of it, and leaves out anything that fills the whole window. So the number is honest about loading, not about what the visitor sees in the first seconds. That is why the film can be skipped at once.

## The example

[`examples/orrin-quay`](examples/orrin-quay): an invented workshop that prints seaweed with sunlight. The film is one print being made in 6.4 seconds. Its last frame is the print that hangs on the page.

| First frame | Page |
|---|---|
| ![The film: red weed on lime paper, with a caption and the buttons Play sound and Skip film](examples/orrin-quay/media/film.jpg) | ![The page: the finished blue print beside the heading Made by sun, fixed by water](examples/orrin-quay/media/page.jpg) |

Video, with sound: [`orrin-quay.mp4`](examples/orrin-quay/media/orrin-quay.mp4). It was recorded frame by frame with a stopped clock, so it does not show the speed of a device.

One square master of 1920x1920 gives both shapes:

![The square master with the wide crop, the tall crop and the safe area drawn on it](examples/orrin-quay/media/crops.jpg)

| One visitor downloads one of these | Size | Quality step (crf) |
|---|---|---|
| wide, 1920x1080, AV1 | 1.46 MB | 38 |
| wide, 1920x1080, H.264 | 1.39 MB | 31 |
| tall, 1080x1920, AV1 | 1.46 MB | 38 |
| tall, 1080x1920, H.264 | 1.39 MB | 31 |

Make it again, with the film rendered in headless Chrome (about ten minutes here, drawn by the processor):

```bash
cd examples/orrin-quay
node film/render.mjs                                      # film/master.mp4, not in the repository
node film/stills.mjs                                      # the four small pictures and the brushed edge
../../intro-film encode film/master.mp4 --out film/frames/out --safe 0.22,0.22,0.56,0.56
../../intro-film init site --film film/frames/out --page index.html --captions film/captions.vtt --options-file film/options.json
../../intro-film check site
node record.mjs                                           # the video and stills above
```

## Limits

- **It cannot make a slow page fast.** It covers up to the hard limit, then the visitor sees the page as it is.
- **It does not make the film.** `references/film.md` helps, and the example shows one way in code.
- **A film costs data.** With the default budget up to 1.5 MB a visitor. Data saving is only respected where the browser reports it, and Safari and Firefox do not.
- **A browser that blocks storage gets no film**, because it would play on every page load.
- **Turning a phone during the film** crops the picture that is already playing. It does not load the other shape.
- **The matched frame needs the same picture in the page**, on screen at the top. Otherwise it becomes a dissolve.
- **The head snippet must be in the HTML that the server sends.** Added by a script, it comes too late.
- **Flashing pictures, contrast and taste are not checked.** Look at your film.
- **Tested in Chrome 148 on Linux only.** The code uses standard features, but Firefox, Safari and real phones have not been tried. HDR masters are not converted.

## Privacy

One short value, the film's id, in `localStorage` or `sessionStorage`. Nothing is sent anywhere.

## Tests

```bash
npm test               # 96 unit tests: rules, state machine, storage failures, timing, crops, bad input, one real encode
npm run test:browser   # Chrome: the example passes, a strict security policy works, six broken sites are caught
```

The unit tests need Node 22.22 or 24.15 or newer (for jsdom); the rest runs on Node 20 or newer. The badge covers the unit tests. The Chrome tests have their own workflow, started by hand.

## Layout

```
intro-film             the command line            src/          the library: rules, machine, film, handover
cli/                   encode, init, check         dist/         built files, ready to copy
examples/orrin-quay/   a site, its film, its media references/   options, planning a film
tests/                 unit tests, browser tests
```

## Licence

MIT. See [LICENSE](LICENSE). The example carries two open fonts (OFL), listed in [ASSETS.md](ASSETS.md). ffmpeg is not included; the one that `imageio-ffmpeg` installs is a GPL build.
