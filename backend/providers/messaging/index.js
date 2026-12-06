const { createWhatsAppWeb } = require("./whatsappWeb.js");
const { whatsappCloud, unavailableMessage } = require("./whatsappCloud.js");

const PROVIDER_IDS = ["whatsapp-web", "whatsapp-cloud"];

function selectMessagingProvider(id, whatsappWeb) {
  return id === "whatsapp-cloud" ? whatsappCloud : whatsappWeb;
}

module.exports = { createWhatsAppWeb, selectMessagingProvider, PROVIDER_IDS, unavailableMessage };
