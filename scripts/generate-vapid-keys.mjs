// Prints a new pair of VAPID keys for phone pushes (docs/WEB_PUSH.md).
// Production gets its keys automatically from the deploy (deploy-production.yml).
// For another server: node scripts/generate-vapid-keys.mjs, put the two lines into
// its .env and restart the CRM. Never commit them.
import { createECDH } from "node:crypto";

const b64url = (buffer) => buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
console.log(`VAPID_PUBLIC_KEY="${b64url(ecdh.getPublicKey())}"`);
// getPrivateKey() drops leading zero bytes (about 1 key in 256); VAPID needs all 32.
console.log(`VAPID_PRIVATE_KEY="${b64url(Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()]).subarray(-32))}"`);
