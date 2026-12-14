// Adds a login, or changes an existing one's password.
//   npm run add-user -- <name> <parent|eater|child>
import path from 'node:path';
import readline from 'node:readline';
import bcrypt from 'bcryptjs';
import { createStore } from '../lib/store.js';

const [name, role] = process.argv.slice(2);
if (!name || !['parent', 'eater', 'child'].includes(role)) {
  console.error('Usage: npm run add-user -- <name> <parent|eater|child>');
  process.exit(1);
}

function askHidden(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = s => { if (s.startsWith(question)) rl.output.write(s); };
    rl.question(question, answer => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

const password = await askHidden('Password: ');
if (password.length < 10) { console.error('Use at least 10 characters.'); process.exit(1); }
if (password !== await askHidden('Again: ')) { console.error('Passwords did not match.'); process.exit(1); }

const store = createStore(path.resolve(process.env.DATA_DIR || 'data'));
const users = await store.getUsers();
const login = name.trim().toLowerCase();
const hash = await bcrypt.hash(password, 12);
const existing = users.find(u => u.name === login);
if (existing) Object.assign(existing, { role, hash }); else users.push({ name: login, role, hash });
await store.saveUsers(users);
console.log(`${existing ? 'Updated' : 'Added'} ${login} (${role}).`);
