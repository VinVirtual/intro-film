# A film that fits

**Length.** 4 to 8 seconds. The limit is 15. Every second is asked from someone who came for the page.

**First frame.** It is the poster, and on a slow line it is all they see for a while. It should be a picture you would hang up, not black and not a fade from black.

**Last frame.** Decide it first. For a matched frame it is a picture that the page shows at its top, so make the film end there and hold still for the last third of a second: no grain that dances, no slow zoom that has not finished. Everything that is still moving at the end shows up as a jump.

**One master, two shapes.** Frame so that both crops work. The simplest master is a square: 1920x1920 holds a full 1920x1080 and a full 1080x1920. Keep everything that matters inside the middle square of 1080 (`--safe 0.22,0.22,0.56,0.56`), and put something pleasant, not important, in the arms of the cross. From a normal 16:9 master the tall crop shows about a third of the width: use `--tall-focus`, or make a second film.

**No words in the picture.** They get cropped, cannot be translated and are not read out. Put words in the page or in the captions.

**Sound.** Most visitors never hear it. The film must work in silence. If there is sound, it should start and end quietly, because people switch it on in the middle.

**Bytes.** Calm areas and slow moves are cheap. Grain, water, confetti and hard cuts are dear. `encode` raises the compression step by step until each file fits the budget, and stops with a message before it gets ugly. Look at the result at full size on a large screen before you accept it.

**Flashing.** Nothing may flash more than three times in a second (WCAG 2.3.1). The tool does not test this.

**Making one in code.** The example draws every frame as a function of time in a WebGL canvas, and sends the frames from headless Chrome to ffmpeg: `examples/orrin-quay/film/`. That gives a film with an exact last frame and no footage to license. `weed.js` draws the subject, `shaders.js` the paper, sun and water, `film.js` holds the script as numbers, and `render.mjs --at 0,2,4` makes single frames to look at.
