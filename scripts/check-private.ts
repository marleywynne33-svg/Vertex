// Stops anything private from going public: videos, results, and real email addresses in the history.
import { execFileSync } from 'node:child_process';
const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
const bad: string[] = [];
const everAdded = new Set([...git('log', '--all', '--format=', '--name-only'), ...git('ls-files')]);
for (const f of everAdded) if (/\.(mp4|mov|m4v|webm|mkv|avi)$|\.vertex\.json$|\.timing\.(txt|json)$|(^|\/)vertex-[^/]*\.txt$|^(jumps|results|videos)\//i.test(f)) bad.push(`private file: ${f}`);
for (const e of new Set(git('log', '--all', '--format=%ae%n%ce'))) if (!/^[^@]+@users\.noreply\.github\.com$|^noreply@github\.com$/.test(e)) bad.push('a commit uses an email that is not a GitHub private address');
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log('PASS no videos, results or real emails in the history');
