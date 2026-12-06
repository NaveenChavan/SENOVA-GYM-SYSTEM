function createWhatsAppWeb({ getClient, getStatus }) {
  return {
    status: getStatus,
    capabilities: () => ({ qr: true, configured: true }),
    async send(message, beforeSend = () => message) {
      const client = getClient();
      if (!client) throw new Error("WhatsApp disconnected");
      let recipient;
      try {
        recipient = await client.getNumberId(message.phone);
      } catch {
        recipient = undefined;
      }
      if (getClient() !== client) return false;
      const current = beforeSend();
      if (!current) return false;
      if (current.phone !== message.phone) throw new Error("The queued recipient changed. Create a new message.");
      if (recipient === null) throw new Error("Number is not on WhatsApp");
      try {
        await client.sendMessage(recipient?._serialized || `${current.phone}@c.us`, current.body);
      } catch {
        throw new Error("WhatsApp could not send the message.");
      }
    },
  };
}

module.exports = { createWhatsAppWeb };
