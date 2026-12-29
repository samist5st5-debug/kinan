'use strict';
// Generate the Ed25519 keypair used to sign update manifests. The private key
// must stay outside the repository and be backed up; losing it means no future
// update can be signed. The public key is committed in assets/update-public-key.pem.
// Usage: node scripts/update-keygen.js [private.pem] [public.pem] [--force]
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2).filter((arg) => arg !== '--force');
const force = process.argv.includes('--force');
const privateFile = path.resolve(args[0] || path.join(__dirname, '..', '..', 'kinan-update-signing-key.pem'));
const publicFile = path.resolve(args[1] || path.join(__dirname, '..', 'assets', 'update-public-key.pem'));
for (const file of [privateFile, publicFile]) {
  if (fs.existsSync(file) && !force) {
    console.error('Refusing to overwrite ' + file + ' (use --force after backing it up)');
    process.exit(1);
  }
}
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
fs.mkdirSync(path.dirname(privateFile), { recursive: true });
fs.mkdirSync(path.dirname(publicFile), { recursive: true });
fs.writeFileSync(privateFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
fs.writeFileSync(publicFile, publicKey.export({ type: 'spki', format: 'pem' }));
console.log('Private key: ' + privateFile + ' (keep secret, never commit)');
console.log('Public key:  ' + publicFile + ' (commit this file)');
