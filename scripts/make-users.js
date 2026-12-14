// Builds the whole LUNCH_USERS value for Netlify in one go.
//   npm run make-users
// Asks for each person's name, role and password, then prints one line to paste into Netlify.
import readline from 'node:readline';
import bcrypt from 'bcryptjs';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
let hidden = false;
const write = rl._writeToOutput.bind(rl);
rl._writeToOutput = s => { if (!hidden || /^(Password|Again)/.test(s)) write(s); };
const ask = (q, secret = false) => new Promise(resolve => {
  hidden = secret;
  rl.question(q, a => { if (secret) process.stdout.write('\n'); hidden = false; resolve(a.trim()); });
});

const users = [];
console.log('Add each person who should log in. Leave the name empty when you are done.\n');
for (;;) {
  const name = (await ask('Name (empty to finish): ')).toLowerCase();
  if (!name) break;
  if (!/^[a-z0-9._-]+$/.test(name)) { console.log('  Use letters and numbers only, no spaces.\n'); continue; }
  const r = (await ask('p = plans the meals, e = grown-up who picks their own lunches, c = child (p/e/c): ')).toLowerCase();
  const role = r.startsWith('c') ? 'child' : r.startsWith('e') ? 'eater' : r.startsWith('p') || r.startsWith('g') ? 'parent' : null;
  if (!role) { console.log('  Type p, e or c.\n'); continue; }
  const pw = await ask('Password (nothing shows as you type): ', true);
  if (pw.length < 10) { console.log('  Use at least 10 characters. Try this person again.\n'); continue; }
  if (pw !== await ask('Again: ', true)) { console.log('  The passwords did not match. Try this person again.\n'); continue; }
  users.push({ name, role, hash: await bcrypt.hash(pw, 12) });
  console.log(`  Added ${name} (${role}).\n`);
}
rl.close();

if (!users.length) { console.log('No one added.'); process.exit(1); }
const line = JSON.stringify(users);
JSON.parse(line); // always valid, but check anyway
console.log('\nPaste everything on the next line, from [ to ], as the value of LUNCH_USERS in Netlify:\n');
console.log(line);
console.log('');
