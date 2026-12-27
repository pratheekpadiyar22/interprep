(function (global) {
  async function apiFetch(url, options = {}) {
    const token = global.AppState ? global.AppState.token : null;
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (token) headers.Authorization = "Bearer " + token;
    const res = await fetch(url, { ...options, headers, credentials: "same-origin" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "Request failed");
      err.status = res.status;
      err.requiresAuth = Boolean(data.requiresAuth);
      throw err;
    }
    return data;
  }

  global.API = {
    getConfig: () => apiFetch("/api/config"),
    me: () => apiFetch("/api/auth/me"),
    googleSignIn: idToken => apiFetch("/api/auth/google", { method: "POST", body: JSON.stringify({ idToken }) }),
    signIn: (name, email) => apiFetch("/api/auth/signin", { method: "POST", body: JSON.stringify({ name, email }) }),
    signOut: () => apiFetch("/api/auth/signout", { method: "POST" }),
    getTracks: () => apiFetch("/api/tracks"),
    createSession: payload => apiFetch("/api/sessions", { method: "POST", body: JSON.stringify(payload) }),
    submitAnswer: (id, answerText) => apiFetch(`/api/sessions/${id}/answer`, { method: "POST", body: JSON.stringify({ answerText }) }),
    nextBoss: id => apiFetch(`/api/sessions/${id}/next`, { method: "POST" }),
    deleteSession: id => apiFetch(`/api/sessions/${id}`, { method: "DELETE" }),
    transcribeAudio: (audioBase64, mimeType) => apiFetch("/api/transcribe", { method: "POST", body: JSON.stringify({ audioBase64, mimeType }) }),
    getReport: () => apiFetch("/api/report"),
    flagQuestion: (questionId, reason) => apiFetch("/api/reports", { method: "POST", body: JSON.stringify({ questionId, reason }) }),
    getAdminOverview: () => apiFetch("/api/admin/overview"),
    updatePackage: (id, status) => apiFetch(`/api/admin/packages/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),
    resolveReport: id => apiFetch(`/api/admin/reports/${id}`, { method: "PATCH" })
  };
})(window);
