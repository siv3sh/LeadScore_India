// Usage: SEED_PASSWORD=... npm run seed-dev
import { seedTestAccounts } from './seed.js';

const password = process.env.SEED_PASSWORD;
if (!password) throw new Error('Set SEED_PASSWORD to the password the test accounts should share.');
console.log((await seedTestAccounts(password)).join('\n'));
process.exit(0);
