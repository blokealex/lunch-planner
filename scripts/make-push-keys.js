// Makes the key pair that lets the planner send notifications (web push "VAPID" keys).
//   npm run make-push-keys
// Make them once. Changing them later means everyone turns notifications on again.
import webpush from 'web-push';

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log('\nOn Netlify, add these as environment variables:\n');
console.log(`LUNCH_VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`LUNCH_VAPID_PRIVATE_KEY=${privateKey}`);
console.log('LUNCH_VAPID_SUBJECT=mailto:you@example.com   (your own email address)\n');
console.log('Running it yourself? Put the same values in .env as VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT.\n');
console.log('Keep the private key secret: don\'t paste it into chats or commit it.\n');
