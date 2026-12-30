/* Packs phrases.txt into one small file for each language. Usage: node tools/lang/build.js */
const fs = require('fs'), path = require('path'), out = path.join(__dirname, '../../public/studio/lang'), all = { ml: {}, hi: {}, ta: {} }; let bad = 0; fs.mkdirSync(out, { recursive: true });
fs.readFileSync(path.join(__dirname, 'phrases.txt'), 'utf8').split('\n').forEach((line, i) => {
  if (!line.trim() || line[0] === '#') return; const p = line.split(' | ').map(x => x.trim()), holes = s => (s.match(/\{\d\}/g) || []).sort().join();
  if (p.length !== 4 || p.some(x => !x)) { bad++; console.log(`line ${i + 1}: needs four parts`); return; } if (p.some(x => holes(x) !== holes(p[0]))) { bad++; console.log(`line ${i + 1}: {0} and so on must be in every language`); } if (all.ml[p[0]]) { bad++; console.log(`line ${i + 1}: "${p[0]}" is here twice`); }
  ['ml', 'hi', 'ta'].forEach((c, k) => { all[c][p[0]] = p[k + 1]; });
});
if (bad) process.exit(1); for (const c in all) { fs.writeFileSync(path.join(out, c + '.json'), JSON.stringify(all[c])); console.log(c, Object.keys(all[c]).length, 'phrases'); }
