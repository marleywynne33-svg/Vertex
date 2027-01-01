import { describe, expect, it } from 'vitest';
import type { Jump } from '../store/jumps.ts';
import { jumpFiles, jumpName, resultsFile, sendState, sentNow, timingFile } from './files.ts';

const times = Array.from({ length: 200 }, (_, i) => i / 60);
const jump: Jump = { id: 'a', filmedAt: '2027-01-02T03:04:05.000Z', times, marks: { takeoff: 60, landing: 96 }, camera: 'back', fingerprint: 'abc123', notes: 'SECRET felt like 44' };
const old: Jump = { id: 'b', filmedAt: '2027-01-01T03:04:05.000Z', times, marks: null, fingerprint: 'def' };
const at = new Date('2027-01-03T00:00:00Z');

describe('files for the PC', () => {
  it('keeps marks, height and notes out of everything but the results file', async () => {
    const files = jumpFiles(jump, new Blob(['v'], { type: 'video/mp4;codecs=avc1' }), at);
    const name = jumpName(jump);
    expect(files.map((f) => f.name)).toEqual([`${name}.mp4`, `${name}.timing.txt`, `${name}.results.txt`]);
    expect(files[0]!.type).toBe('video/mp4');
    expect(Object.keys(timingFile(jump)).sort()).toEqual(['about', 'averageFps', 'camera', 'filmedAt', 'frameTimesSeconds', 'video', 'videoSha256']);
    expect(await files[1]!.text()).not.toContain('SECRET');
    // Changing the marks and notes must not change one letter of the timing file or any name.
    const other = jumpFiles({ ...jump, marks: { takeoff: 50, landing: 90 }, notes: '' }, new Blob(['v'], { type: 'video/mp4' }), at);
    expect(await other[1]!.text()).toBe(await files[1]!.text());
    expect(other.map((f) => f.name)).toEqual(files.map((f) => f.name));
  });
  it('puts the answer in the results file, counting frames from 1', () => {
    const r = resultsFile(jump, at);
    expect([r.takeoffFrame, r.landingFrame, r.notes]).toEqual([61, 97, 'SECRET felt like 44']);
    expect((r.result as { heightCm: number }).heightCm).toBeCloseTo(44.145, 3);
  });
  it('says so when there is no height, and copes with jumps kept before notes existed', () => {
    expect(resultsFile(old, at)).toMatchObject({ takeoffFrame: null, result: 'Not marked yet', notes: '' });
    expect(resultsFile({ ...jump, marks: { takeoff: 90, landing: 60 } }, at).result).toMatch(/^No height: Landing must come after/);
    expect(timingFile(old).camera).toBe('not recorded');
  });
  it('sends only the results again after a change', () => expect(jumpFiles(jump, null, at).map((f) => f.name)).toEqual([`${jumpName(jump)}.results.txt`]));
  it('notices new marks and notes after sending', () => {
    expect(sendState(old)).toBe('never');
    const sent = { ...old, sent: sentNow(old, at) };
    expect(sendState(sent)).toBe('sent');
    expect(sendState({ ...sent, notes: 'x' })).toBe('changed');
    expect(sendState({ ...sent, marks: { takeoff: 1, landing: 40 } })).toBe('changed');
    const marked = { ...jump, sent: sentNow(jump, at) };
    expect(sendState(marked)).toBe('sent');
    expect(sendState({ ...marked, marks: { takeoff: 60, landing: 97 } })).toBe('changed');
  });
});
