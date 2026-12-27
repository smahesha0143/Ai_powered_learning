import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, fullName: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email, fullName })
      .onConflictDoUpdate({
        target: users.uid,
        // Preserve user-edited fullName once profile is completed
        set: { email },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export interface StudentProfileInput {
  fullName: string;
  age: number | null;
  course: string;
  studyYear: string;
  interestedField: string;
  favoriteSubject: string;
}

export async function updateUserProfile(userId: number, input: StudentProfileInput) {
  try {
    const result = await db
      .update(users)
      .set({
        fullName: input.fullName,
        age: input.age,
        course: input.course,
        studyYear: input.studyYear,
        interestedField: input.interestedField,
        favoriteSubject: input.favoriteSubject,
        profileCompleted: true,
      })
      .where(eq(users.id, userId))
      .returning();
    return result[0] ?? null;
  } catch (error) {
    console.error('Database profile update failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getUserById(id: number) {
  try {
    const rows = await db.select().from(users).where(eq(users.id, id));
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database user lookup failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
