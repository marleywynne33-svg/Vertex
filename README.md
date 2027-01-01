# VERTEX

A personal vertical jump tester that runs on one iPhone.

**Working now:** film a jump with a countdown and beeps, keep or redo it, step through it frame by frame, and mark take-off and landing. Height = 9.81 x time x time / 8, using the frame times stored in the video file.

**Heights are not trusted yet.** The stopwatch test has to pass first: open `tools/stopwatch.html` on a fast screen and film it with **Timing test** in the app. The pass marks are in `src/timing/timingTest.ts` and `scripts/stopwatch.ts`, and were fixed before any filming.

Videos and results stay on the phone. They are never part of this repository.

## Checks

| Command | What it checks |
| --- | --- |
| `npm run typecheck`, `npm test` | The code and the timing sums |
| `npm run check:timing` | Frame times against ffprobe and known answers |
| `npm run check:pictures` | The right picture is shown for every frame |
| `npm run check:cameras`, `npm run check:clip` | The finished app, with a pretend camera (run `npm run build` first) |
| `npm run check:film`, `npm run check:measure` | Filming, and measuring compared with ffprobe (run `npm run build` first) |
| `npm run check:timing-screen`, `npm run check:stopwatch` | The Timing test screen, and the every-frame stopwatch reader on videos with known answers |
| `npm run stopwatch -- video.mp4` | Judges a real stopwatch video |
| `npm run check:private` | No videos, results or real email addresses in the history |
