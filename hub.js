// Core Athletes — shared sign-in and data helpers.
//
// This site only uses the SIGN-IN part of the shared Core Learning Firebase
// project (core-coaching-login). It never reads or writes Firestore, so it
// cannot touch course records (users/{uid}), payments or module unlocks.
// Athlete data lives in the Core Athletes Google Sheet, reached through its
// Apps Script web app, which checks every request's Firebase login first.

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.15.0/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/12.15.0/firebase-auth.js";

// Same public web config as the Core Learning course sites.
export const firebaseConfig = {
  apiKey: "AIzaSyAN9BVXDo15Mav2zketm5jhKRoBjs2yYX8",
  authDomain: "core-coaching-login.firebaseapp.com",
  projectId: "core-coaching-login",
  storageBucket: "core-coaching-login.firebasestorage.app",
  messagingSenderId: "184932860937",
  appId: "1:184932860937:web:83da63f1453eff8ca824d8"
};

// Paste the Core Athletes Apps Script web app URL here after deploying it
// (Deploy -> New deployment -> Web app). It ends in /exec.
export const HUB_API_URL = "https://script.google.com/macros/s/AKfycbzNOxW3lnp6rherR3TtNkWjS8TiQ43SChbWsTp-osJd6ErNY6ASgglH5E9Vgvg9dEdn/exec";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Resolves once Firebase knows whether someone is signed in on this device.
export function waitForUser() {
  return new Promise(resolve => {
    const stop = onAuthStateChanged(auth, user => { stop(); resolve(user); });
  });
}

// Calls the Apps Script with the signed-in athlete's Firebase ID token.
// text/plain avoids a CORS preflight, which Apps Script can't answer.
export async function callHub(action, extra = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("not-signed-in");
  if (HUB_API_URL.startsWith("PASTE_")) throw new Error("hub-not-configured");
  const idToken = await user.getIdToken();
  const res = await fetch(HUB_API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, idToken, ...extra })
  });
  if (!res.ok) throw new Error("hub-http-" + res.status);
  return res.json();
}

// Signing out here only signs out of athletes.corelearning.co.za;
// course sites keep their own sign-in.
export async function logOut() {
  await signOut(auth);
  window.location.href = "index.html";
}

export function setYear() {
  const el = document.getElementById("year");
  if (el) el.textContent = new Date().getFullYear();
}
