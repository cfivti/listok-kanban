const emailPattern = /^[^\s@]+@[^\s@]+$/;

function normalizeEmail(email) {
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (normalized.length > 254 || !emailPattern.test(normalized)) {
    const error = new Error("Invalid email address");
    error.code = "invalid_email";
    throw error;
  }
  return normalized;
}

export function createSignupAdmin(client) {
  async function request(name, args) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  }

  return {
    async list() {
      const emails = await request("listok_list_signup_emails");
      if (!Array.isArray(emails) || emails.some(email => typeof email !== "string")) {
        throw new Error("Invalid registration access list");
      }
      return emails;
    },
    async add(email) {
      await request("listok_add_signup_email", { p_email: normalizeEmail(email) });
    },
    async remove(email) {
      await request("listok_remove_signup_email", { p_email: normalizeEmail(email) });
    },
  };
}
