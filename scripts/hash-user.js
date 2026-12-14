// Makes a login for hosts that keep logins in the LUNCH_USERS setting (e.g. Netlify).
//   npm run hash-user -- <name> <parent|eater|child>
// Prints one JSON entry. LUNCH_USERS is a JSON list of these entries.
import readline from 'node:readline';
import bcrypt from 'bcryptjs';

const [name, role] = process.argv.slice(2);
if (!name || !['parent', 'eater', 'child'].includes(role)) {
  console.error('Usage: npm run hash-user -- <name> <parent|eater|child>');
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
console.log(JSON.stringify({ name: name.trim().toLowerCase(), role, hash: await bcrypt.hash(password, 12) }));
