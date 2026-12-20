// Makes the VAPID key pair that signs reminder pushes (worker/push.ts), as one JWK.
// Usage: npm run vapid, then paste the line into `npx wrangler secret put VAPID_PRIVATE_KEY`
// (or the dashboard: Worker notes-tracker › Settings › Variables and secrets, type Secret).
// A new key unsubscribes every device: each one subscribes again the next time the app opens.
const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', privateKey);
console.log(JSON.stringify({ kty, crv, x, y, d }));
