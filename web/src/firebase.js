import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';

const firebaseConfig = {
  apiKey: 'AIzaSyBZtAANzQO-IsrWT3Iwmj9i0_-5DjwONV8',
  authDomain: 'scoutout-mang-prod.firebaseapp.com',
  projectId: 'scoutout-mang-prod',
  storageBucket: 'scoutout-mang-prod.appspot.com',
  messagingSenderId: '1045861674744',
  appId: '1:1045861674744:web:e3bf4ca8b3b6ecceab950d',
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  hd: 'scoutout.net',
  prompt: 'select_account',
});

export async function loginWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function logout() {
  return signOut(auth);
}
