// Check that shared/ has the same bytes on freebuff-game and shared-course-schema.
// Run: node scripts/check-shared-sync.mjs
import { execFileSync } from 'node:child_process';

const branches = ['freebuff-game', 'shared-course-schema'];

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

function findTree(branch) {
  for (const ref of [branch, `origin/${branch}`]) {
    try {
      return { ref, tree: git(['rev-parse', '--verify', '--quiet', `${ref}:shared`]).trim() };
    } catch {
      // try the next ref
    }
  }
  return null;
}

function treeOf(branch) {
  let found = findTree(branch);
  if (!found) {
    // A fresh clone can miss the other branch. Fetch it once, then look again.
    try {
      git(['fetch', '--quiet', 'origin', branch]);
    } catch {
      // report the missing branch below
    }
    found = findTree(branch);
  }
  if (!found) {
    console.error(`Cannot find shared/ on branch ${branch} (local or origin).`);
    process.exit(2);
  }
  return found;
}

function filesOf(ref) {
  const map = new Map();
  for (const line of git(['ls-tree', '-r', `${ref}:shared`]).split('\n')) {
    if (!line.trim()) continue;
    const [meta, path] = line.split('\t');
    const [, , hash] = meta.split(' ');
    map.set(path, hash);
  }
  return map;
}

const [a, b] = branches.map(treeOf);
if (a.tree === b.tree) {
  console.log(`OK: shared/ is identical on ${a.ref} and ${b.ref} (tree ${a.tree}).`);
  process.exit(0);
}

const filesA = filesOf(a.ref);
const filesB = filesOf(b.ref);
let diff = 0;
for (const path of [...new Set([...filesA.keys(), ...filesB.keys()])].sort()) {
  const ha = filesA.get(path);
  const hb = filesB.get(path);
  if (ha === hb) continue;
  diff += 1;
  if (!ha) console.log(`only on ${b.ref}: shared/${path}`);
  else if (!hb) console.log(`only on ${a.ref}: shared/${path}`);
  else console.log(`differs: shared/${path}`);
}
console.log(`FAIL: shared/ differs on ${a.ref} and ${b.ref} (${diff} file(s)).`);
process.exit(1);
