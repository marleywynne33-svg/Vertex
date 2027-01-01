# VERTEX

A personal vertical jump tester that runs on one iPhone.

**Step 1 (now):** a camera test. It shows the frame rate the phone really records, steps through a saved video one frame at a time, and checks that saving, sharing and offline use work. It does not measure jumps yet.

Videos and results stay on the phone. They are never part of this repository.

## Checks

| Command | What it checks |
| --- | --- |
| `npm run typecheck`, `npm test` | The code and the timing sums |
| `npm run check:timing` | Frame times against ffprobe and known answers |
| `npm run check:pictures` | The right picture is shown for every frame |
| `npm run check:cameras`, `npm run check:clip` | The finished app, with a pretend camera (run `npm run build` first) |
| `npm run check:private` | No videos, results or real email addresses in the history |
