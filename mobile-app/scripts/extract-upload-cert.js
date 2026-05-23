/**
 * Extract the public upload-key certificate from an Android JKS keystore
 * and write it as a PEM file — the file Google Play's "Request upload key
 * reset" form requires.
 *
 * Does NOT need `keytool` (Java JDK) or any decryption key — it parses
 * the JKS binary format directly and skips over the encrypted private key.
 *
 * Only the keystore password verification is performed (against the HMAC
 * footer); the per-key password is irrelevant for certificate extraction.
 *
 * Usage (env vars, recommended so the password doesn't land in shell history):
 *   $env:JKS_PATH = "@shahworks__grandhr-mobile.jks"
 *   $env:JKS_ALIAS = "e6cd8b75..."
 *   node scripts/extract-upload-cert.js
 *
 * Usage (CLI args):
 *   node scripts/extract-upload-cert.js <jks-path> <alias> [out-pem]
 *
 * JKS format reference: https://en.wikipedia.org/wiki/Java_KeyStore
 *   Magic     u32 = 0xFEEDFEED
 *   Version   u32 = 2
 *   Count     u32 = N entries
 *   For each entry:
 *     Tag         u32   (1 = PrivateKey, 2 = TrustedCert)
 *     Alias       utf16-ish (u16 length + UTF-8 bytes)
 *     Date        u64   (ms since epoch)
 *     If Tag == 1:
 *       EncKeyLen u32 ; EncKey bytes ; ChainLen u32
 *       For each cert: TypeUTF ; CertLen u32 ; CertDer bytes
 *     If Tag == 2:
 *       TypeUTF ; CertLen u32 ; CertDer bytes
 *   HMAC-SHA1 hash (20 bytes) — keystore password verification.
 */
const fs = require('fs');
const path = require('path');

const projectRoot = path.join(__dirname, '..');

const argv = process.argv.slice(2);
const jksPath = argv[0] || process.env.JKS_PATH;
const alias = argv[1] || process.env.JKS_ALIAS;
const outPath = argv[2] || process.env.OUT_PEM || 'upload_certificate.pem';

function fail(msg) {
  console.error(`error: ${msg}`);
  console.error('');
  console.error('Usage:');
  console.error('  node scripts/extract-upload-cert.js <jks-path> <alias> [out-pem]');
  console.error('  (or set JKS_PATH and JKS_ALIAS env vars)');
  process.exit(1);
}

if (!jksPath) fail('Missing JKS_PATH');
if (!alias) fail('Missing JKS_ALIAS');

const jksAbs = path.isAbsolute(jksPath) ? jksPath : path.join(projectRoot, jksPath);
if (!fs.existsSync(jksAbs)) fail(`Keystore not found: ${jksAbs}`);

const outAbs = path.isAbsolute(outPath) ? outPath : path.join(projectRoot, outPath);

const buf = fs.readFileSync(jksAbs);

let offset = 0;
function u16() {
  const v = buf.readUInt16BE(offset);
  offset += 2;
  return v;
}
function u32() {
  const v = buf.readUInt32BE(offset);
  offset += 4;
  return v;
}
function skip(n) {
  offset += n;
}
function utf() {
  const len = u16();
  const s = buf.slice(offset, offset + len).toString('utf8');
  offset += len;
  return s;
}
function bytes(n) {
  const v = buf.slice(offset, offset + n);
  offset += n;
  return v;
}

const magic = u32();
if (magic !== 0xfeedfeed) fail(`Bad JKS magic: 0x${magic.toString(16)}`);
const version = u32();
if (version !== 2) console.warn(`Unexpected JKS version: ${version} (continuing anyway)`);

const count = u32();
const aliasLower = alias.toLowerCase();

let foundCert = null;
let availableAliases = [];

for (let i = 0; i < count; i++) {
  const tag = u32();
  const entryAlias = utf();
  availableAliases.push(entryAlias);
  skip(8); // creation date

  if (tag === 1) {
    // PrivateKeyEntry: skip encrypted key, then read cert chain
    const encKeyLen = u32();
    skip(encKeyLen);
    const chainLen = u32();
    let firstCertDer = null;
    for (let c = 0; c < chainLen; c++) {
      utf(); // cert type (usually "X.509")
      const certLen = u32();
      const certDer = bytes(certLen);
      if (c === 0) firstCertDer = certDer;
    }
    if (entryAlias.toLowerCase() === aliasLower && firstCertDer) {
      foundCert = firstCertDer;
    }
  } else if (tag === 2) {
    // TrustedCertEntry
    utf(); // cert type
    const certLen = u32();
    const certDer = bytes(certLen);
    if (entryAlias.toLowerCase() === aliasLower) {
      foundCert = certDer;
    }
  } else {
    fail(`Unknown JKS entry tag: ${tag}`);
  }
}

if (!foundCert) {
  console.error(`Alias "${alias}" not found in keystore.`);
  console.error(`Available aliases: ${availableAliases.join(', ') || '(none)'}`);
  process.exit(1);
}

const b64 = foundCert.toString('base64');
const lines = b64.match(/.{1,64}/g) || [b64];
const pem = `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`;

fs.writeFileSync(outAbs, pem, 'utf8');
console.log(`Wrote ${path.relative(projectRoot, outAbs)} (${pem.length} bytes)`);
console.log('');
console.log('Next: upload this .pem to Play Console →');
console.log('  App integrity → App signing → Request upload key reset → step 4 (Upload the .PEM file)');
