/* Tradeframe Courses — account sync for the public course pages.
   Loaded by courses.js only when this browser has a signed-in journal session
   (localStorage "tf_cloud_uid", set by app.html). Reuses that Firebase Auth
   session (same origin), pulls users/{uid}.courses, merges it with the local
   log (newest stamp wins per course, see courses-data.js) and pushes every
   local change back. Every failure is silent: progress always stays local. */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyAlBQfaMW_BmjWZJLE8FxMKD40Vlwp0z1A",
  authDomain: "mon-trading-journal.firebaseapp.com",
  projectId: "mon-trading-journal",
  storageBucket: "mon-trading-journal.firebasestorage.app",
  messagingSenderId: "432831105050",
  appId: "1:432831105050:web:828a9d4047d8aeee5ca9a3"
});
const auth = getAuth(app);
const db = getFirestore(app);
const api = window.tfCourses;

let uid = null;

function push(entries) {
  if (!uid || !entries || !Object.keys(entries).length) return Promise.resolve();
  return setDoc(doc(db, "users", uid), { courses: entries }, { merge: true }).catch(function () {});
}

async function pull() {
  try {
    const snap = await getDoc(doc(db, "users", uid));
    const res = api.merge(snap.exists() ? (snap.data().courses || {}) : {});
    await push(res.push);
  } catch (e) {}
}

if (api && api.merge) {
  onAuthStateChanged(auth, function (user) {
    if (!user) {
      uid = null;
      try { localStorage.removeItem("tf_cloud_uid"); } catch (e) {}
      return;
    }
    // Firestore rules only accept writes from a verified email.
    if (!user.emailVerified) return;
    uid = user.uid;
    pull();
  });
  window.addEventListener("tf:courses-local", function (ev) {
    const d = ev.detail || {};
    if (!d.slug || !d.entry) return;
    push({ [d.slug]: { d: !!d.entry.d, t: d.entry.t } });
  });
  // Coming back to a tab: another device may have finished a course meanwhile.
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && uid) pull();
  });
}
