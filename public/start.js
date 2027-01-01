// Runs before anything is drawn. Someone who was signed in here goes to their own list,
// so the home page written into index.html stays hidden from them. The key and the answer
// when storage is blocked match wasSignedIn in src/contexts/AuthContext.tsx.
(function () {
  var returning = true;
  try {
    returning = localStorage.getItem('leadscore.signedIn') === '1';
  } catch (e) {
    // Storage is blocked.
  }
  if (returning) document.documentElement.classList.add('returning');
})();
