import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';

export interface AppUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  age: number | null;
  course: string;
  studyYear: string;
  interestedField: string;
  favoriteSubject: string;
  profileCompleted: boolean;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  appUser?: AppUser;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in to access this resource.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? '';
    const fullName = decoded.name || (email ? email.split('@')[0] : 'Student');
    const dbUser = await getOrCreateUser(decoded.uid, email, fullName);
    req.firebaseUser = decoded;
    req.appUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      fullName: dbUser.fullName,
      age: dbUser.age ?? null,
      course: dbUser.course ?? '',
      studyYear: dbUser.studyYear ?? '',
      interestedField: dbUser.interestedField ?? '',
      favoriteSubject: dbUser.favoriteSubject ?? '',
      profileCompleted: Boolean(dbUser.profileCompleted),
    };
    next();
  } catch (error) {
    console.error('Authentication check failed:', error);
    if (error instanceof Error && error.message.startsWith('Database')) {
      res.status(500).json({ error: 'Unable to load your account right now. Please try again.' });
      return;
    }
    res.status(401).json({ error: 'Your session expired. Please sign in again.' });
  }
};
