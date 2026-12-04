(function () {
  const BASE_URL = (window.CHATFLOW_API_URL || "").trim().replace(/\/+$/, "");

  function getToken() {
    return localStorage.getItem("messegex_token") || "";
  }

  function setToken(token) {
    if (token) localStorage.setItem("messegex_token", token);
    else localStorage.removeItem("messegex_token");
  }

  function getUser() {
    try {
      return JSON.parse(localStorage.getItem("messegex_user") || "null");
    } catch {
      return null;
    }
  }

  function setUser(user) {
    if (user) localStorage.setItem("messegex_user", JSON.stringify(user));
    else localStorage.removeItem("messegex_user");
  }

  async function request(path, options = {}) {
    if (!BASE_URL) {
      throw new Error("CHATFLOW_API_URL is not set in config.js");
    }

    const headers = Object.assign(
      { "Content-Type": "application/json" },
      options.headers || {}
    );

    const token = getToken();
    if (token) {
      headers["Authorization"] = "Bearer " + token;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);

    try {
      const res = await fetch(
        BASE_URL + path,
        Object.assign({}, options, { headers, signal: controller.signal })
      );
      let data = {};
      try {
        data = await res.json();
      } catch {
        data = {};
      }
      if (!res.ok) {
        throw new Error(data.error || "HTTP " + res.status);
      }
      return data;
    } catch (err) {
      if (err.name === "AbortError") {
        throw new Error("Server request timed out while waking up. Try again.");
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  window.MessegexAPI = {
    BASE_URL,
    getToken,
    setToken,
    getUser,
    setUser,
    health: () => request("/health"),
    login: (username, password) =>
      request("/api/login", {
        method: "POST",
        body: JSON.stringify({ username, password })
      }),
    getMessages: () => request("/api/messages"),
    sendMessage: (message, sender) =>
      request("/api/chat", {
        method: "POST",
        body: JSON.stringify({ message, sender })
      }),
    getSettings: () => request("/api/settings"),
    updateSettings: (payload) =>
      request("/api/settings", {
        method: "POST",
        body: JSON.stringify(payload)
      }),
    getAdminOverview: () => request("/api/admin/overview"),
    clearMessages: () =>
      request("/api/admin/clear", {
        method: "POST"
      })
  };
})();
