import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { savedLists, users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getSavedListsForFirebaseUid(uid: string) {
  try {
    return await db
      .select({
        id: savedLists.id,
        name: savedLists.name,
        fileExtension: savedLists.fileExtension,
        channelCount: savedLists.channelCount,
        satelliteCount: savedLists.satelliteCount,
        notes: savedLists.notes,
        createdAt: savedLists.createdAt,
        updatedAt: savedLists.updatedAt,
      })
      .from(savedLists)
      .innerJoin(users, eq(savedLists.userId, users.id))
      .where(eq(users.uid, uid));
  } catch (error) {
    console.error('Database query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
