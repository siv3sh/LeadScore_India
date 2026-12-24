import { createPrivateKey, createPublicKey, generateKeyPairSync, createHash, sign, type JsonWebKey } from 'node:crypto';
import type { ObjectId } from 'mongodb';
import { COMPANY } from '../src/lib/company.js';
import { leads, pushDevices, settings, users, type UserDoc } from './db.js';
import { UserError } from './input.js';

/**
 * Browser notifications, sent without any content. The phone then asks our own
 * server what to show, so names never pass through Google's or Apple's servers.
 */

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

let keys: Promise<{ publicKey: string; privateKey: JsonWebKey }> | null = null;

/** Made once and kept in the database, so there is nothing to set up. */
function serverKeys() {
  keys ??= loadKeys().catch((err) => {
    keys = null;
    throw err;
  });
  return keys;
}

async function loadKeys() {
  const collection = await settings();
  const saved = await collection.findOne({ _id: 'push' });
  if (saved) return saved;
  const privateKey = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
  const { x, y } = createPublicKey(createPrivateKey({ key: privateKey, format: 'jwk' })).export({ format: 'jwk' });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(x!, 'base64url'), Buffer.from(y!, 'base64url')]);
  // Two servers starting at once must agree on one key.
  return (await collection.findOneAndUpdate(
    { _id: 'push' },
    { $setOnInsert: { publicKey: base64url(point), privateKey } },
    { upsert: true, returnDocument: 'after' }
  ))!;
}

export const publicKey = async () => (await serverKeys()).publicKey;

/** Only the browsers' own services, or this server could be made to call any address. */
function isPushService(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const { protocol, hostname, port } = new URL(endpoint);
  return (
    protocol === 'https:' && port === '' &&
    (hostname === 'fcm.googleapis.com' ||
      ['.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'].some((end) => hostname.endsWith(end)))
  );
}

const deviceId = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex');

export async function addDevice(user: UserDoc, endpoint: string): Promise<void> {
  if (!isPushService(endpoint)) throw new UserError('This browser cannot receive notifications.');
  await (await pushDevices()).updateOne(
    { _id: deviceId(endpoint) },
    { $set: { endpoint, userId: user._id }, $setOnInsert: { createdAt: new Date() } },
    { upsert: true }
  );
}

export async function removeDevice(user: UserDoc, endpoint: string): Promise<void> {
  await (await pushDevices()).deleteOne({ _id: deviceId(endpoint), userId: user._id });
}

/** Wakes every device of one business. Returns how many accepted it. */
export async function notify(userId: ObjectId): Promise<number> {
  const collection = await pushDevices();
  const devices = await collection.find({ userId }).limit(10).toArray();
  if (devices.length === 0) return 0;
  const { publicKey: key, privateKey } = await serverKeys();
  const signer = createPrivateKey({ key: privateKey, format: 'jwk' });

  const sent = await Promise.all(
    devices.map(async ({ _id, endpoint }) => {
      const claims = {
        aud: new URL(endpoint).origin,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: `mailto:${COMPANY.supportEmail}`,
      };
      const unsigned = `${base64url('{"typ":"JWT","alg":"ES256"}')}.${base64url(JSON.stringify(claims))}`;
      const signature = sign('sha256', Buffer.from(unsigned), { key: signer, dsaEncoding: 'ieee-p1363' });
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `vapid t=${unsigned}.${base64url(signature)}, k=${key}`, TTL: '43200', Urgency: 'high' },
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      // The person turned notifications off or removed the browser.
      if (response?.status === 404 || response?.status === 410) await collection.deleteOne({ _id });
      else if (!response?.ok) console.error('Notification failed', response?.status);
      return response?.ok ?? false;
    })
  );
  return sent.filter(Boolean).length;
}

const NEW_ENQUIRY_MS = 5 * 60000;

async function countToday(user: UserDoc): Promise<{ due: number; total: number }> {
  const collection = await leads();
  const tomorrow = new Date();
  tomorrow.setHours(24, 0, 0, 0);
  const [due, ready] = await Promise.all([
    collection.countDocuments({ userId: user._id, state: 'waiting', followUpAt: { $lt: tomorrow } }),
    collection.countDocuments({ userId: user._id, state: 'ready' }, { limit: user.dailyGoal }),
  ]);
  return { due, total: Math.max(due, Math.min(user.dailyGoal, due + ready)) };
}

/** What a phone that was just woken should show. */
export async function currentMessage(user: UserDoc): Promise<{ title: string; body: string }> {
  const latest = user.lastEnquiry;
  if (latest && Date.now() - latest.at.getTime() < NEW_ENQUIRY_MS) {
    return { title: `New enquiry from ${latest.name}`, body: 'Reply now, while they are still thinking about it.' };
  }
  const { due, total } = await countToday(user);
  if (total === 0) return { title: 'Nobody to contact right now', body: 'New enquiries will show up here.' };
  return {
    title: `${total} ${total === 1 ? 'person' : 'people'} to contact today`,
    body: due > 0 ? `${due} ${due === 1 ? 'is a follow-up' : 'are follow-ups'} you promised.` : 'Start with the likeliest one.',
  };
}

/**
 * Called every morning. Safe for anyone to call: it does nothing before 8 and
 * each business is reminded at most once a day.
 */
export async function remindEveryone(now = new Date()): Promise<number> {
  if (now.getHours() < 8) return 0;
  const today = now.toLocaleDateString('en-CA');
  const collection = await users();
  const waiting = await collection
    .find({ _id: { $in: await (await pushDevices()).distinct('userId') }, remindedOn: { $ne: today } })
    .toArray();
  let reminded = 0;
  for (let i = 0; i < waiting.length; i += 20) {
    await Promise.all(
      waiting.slice(i, i + 20).map(async (user) => {
        const { modifiedCount } = await collection.updateOne(
          { _id: user._id, remindedOn: { $ne: today } },
          { $set: { remindedOn: today } }
        );
        if (modifiedCount === 1 && (await countToday(user)).total > 0 && (await notify(user._id)) > 0) reminded++;
      })
    );
  }
  return reminded;
}
