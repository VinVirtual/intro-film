# Options, calls and styling

## Options

Give them to `init` as `--options '{...}'` or `--options-file file.json`. A mistake stops `init` with a message.

| Option | Default | Meaning |
|---|---|---|
| `text` | none, and `init` says so | text alternative: what the film shows |
| `once` | `"visitor"` | `"visitor"` (localStorage), `"session"` (sessionStorage) or `"always"` |
| `ready` | `"load"` | `"load"`: page and fonts loaded. `"call"`: the page calls `introFilm.ready()` |
| `handover` | `"match"` | `"match"`, `"iris"` or `"dissolve"`. A match with nothing to match becomes a dissolve |
| `key` | `"intro-film"` | name in the visitor's storage |
| `id` | hash of the film files | a new id plays again for everyone who saw the old one |
| `slow` | `["slow-2g","2g","3g"]` | connection types that get no film (Chrome reports these, Safari and Firefox do not) |
| `scriptMs` | 3000 | longest wait for the main script before the page opens |
| `times` | below | the clocks |
| `name` `skip` `sound` `mute` `play` `wait` | English | words on the film. Translate them here |

| In `times` | Default | |
|---|---|---|
| `startMs` | 3000 | longest wait for the first moving frame |
| `stallMs` | 1500 | longest freeze in the middle |
| `offerMs` | 4000 | how long the Play button stays when autoplay is refused |
| `maxMs` | film + 4000 | hard limit from the first paint. 20000 at most. Pressing Play starts it again |
| `handoverMs` | 900 | length of the handover |
| `quickMs` | 200 | the fade after Skip and at the hard limit |

A hidden tab stops all of these clocks.

## Who gets no film

The first reason that holds is kept in `introFilm.reason`: `reduced-motion`, `save-data`, `no-storage` (the visit cannot be remembered, so the film would play on every load), `slow-connection`, `deep-link` (the address has a `#section`), `came-back` (Back or Forward), `seen`. A link with `?film=play` overrules all but the first two.

The visit is written down when the film is chosen, not when it ends. The value stored is the film's id, nothing else.

## How a film ends

`ended`, `skipped`, `time-limit`, `late-film`, `stalled`, `film-failed`, `autoplay-refused`, `page-failed`, `late-script`, `left` (the visitor went to another page), `no-markup`.

After `ended` the chosen handover runs. After Skip and at the time limit there is a 200 ms fade. After `page-failed` there is a cut. All others dissolve. Except for Skip, the time limit and a failed page, the handover waits until the page is ready.

## Calls from the page

The snippet makes `window.introFilm`. It is always there when the snippet ran, with or without a film, so write `introFilm?.` only for browsers where it could not.

| | |
|---|---|
| `ready()` | the page can be shown. Needed with `ready: "call"` |
| `failed()` | the page could not be built: the film leaves in the same step |
| `skip()` | the same as the button |
| `still` | promise: the picture has stopped, or there is no film. The time for heavy work |
| `over` | promise with the reason: the film is gone, or there was none |
| `playing`, `phase`, `reason`, `shape` | the state now |

With `ready: "call"`, an uncaught error in the page, or a script of the page's own origin that does not load, counts as `failed()` until `ready()` has been called.

`document` gets a `film:phase` event with `detail.phase` (`playing`, `offer`, `holding`, `handover`, `gone`) and `detail.reason`.

## Attributes in the page

| | |
|---|---|
| `data-film-match` | the picture that the matched frame moves to, or the place where the iris closes. An element around the picture works too. `object-position` in per cent is followed |
| `data-film-focus` | where the keyboard focus goes after Skip. Otherwise `<main>`, or the `<h1>` |

`<html data-film="on">` is set while the film covers the page and becomes `"leaving"` when the handover starts. Use it to let the page move in:

```css
.words { transition: transform 1s; }
html[data-film="on"] .words { transform: translateY(3rem); }
```

Move, do not hide: hidden text is not read out, and Chrome does not count it as painted until it shows.

## Styling

Custom properties on `:root`: `--film-text`, `--film-button`, `--film-button-hover`, `--film-focus`, `--film-radius`, `--film-z`. The controls use the page's font. For more, style `[data-film-controls]`, `[data-film-caption]` and `[data-film-status]` in your own stylesheet.

## Captions

`init --captions words.vtt`. The browser reads the file; the words are put into our own line at the lower left, because the browser's own caption box can lie outside the window when the film is larger than it. Position and colour settings inside the VTT file are ignored.

## Security policy

- `script-src`: the hash that `init` and `hash` print, and the origin of `intro-film.js`
- `img-src`: the origin of the posters, and `data:` for the tiny one
- `media-src`: the origin of the film. `style-src` needs nothing extra
- The hash changes with the options and with the film. Take a new one after every `init`

## Building it into your own bundle

`import { startIntroFilm } from 'intro-film'` and call it once. The head snippet and the markup are still needed in the HTML. In a framework that draws the page again in the browser, keep the film's markup outside the part that it controls: the film removes its own element.
