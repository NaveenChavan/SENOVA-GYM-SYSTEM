const unavailableMessage = "WhatsApp Cloud API is not configured.";

const whatsappCloud = {
  status: () => "NOT_CONFIGURED",
  capabilities: () => ({ qr: false, configured: false }),
  async send() {
    throw Object.assign(new Error(unavailableMessage), { code: "NOT_CONFIGURED" });
  },
};

module.exports = { whatsappCloud, unavailableMessage };
