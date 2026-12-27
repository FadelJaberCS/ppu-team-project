import bcrypt from 'bcryptjs';
import { db } from '../db/mongo.js';

export async function provisionDemoProviderAccounts() {
  const providers = await db().collection('providers').find().toArray();
  const passwordHash = await bcrypt.hash('provider123', 10);
  if (!providers.length) return;
  await db().collection('visitors').bulkWrite(providers.map((provider) => ({
    updateOne: {
      filter: { _id: 'account-' + provider._id },
      update: { $setOnInsert: {
        name: provider.name, nameAr: provider.nameAr, email: provider._id + '@example.test',
        passwordHash, role: 'provider', providerId: provider._id,
        interests: [], preferredLanguages: provider.languages || [], createdAt: new Date(),
      } },
      upsert: true,
    },
  })));
}

