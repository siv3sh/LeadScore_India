// Usage: npm run make-admin -- someone@example.com
import { users } from './db.js';

const email = process.argv[2]?.trim().toLowerCase();
const { matchedCount } = await (await users()).updateOne({ email }, { $set: { isAdmin: true } });
console.log(matchedCount === 1 ? `${email} is now an admin.` : `No account uses ${email}. Sign up first.`);
process.exit(matchedCount === 1 ? 0 : 1);
