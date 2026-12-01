const FACT_IDS = [
  "demo-note",
  "atelier-note",
  "sizing-note",
  "delivery-note",
  "pickup-note",
  "contact-line",
  "hours-line",
  "courier-partner-note",
];

/**
 * Extract public store facts and partner links from a document using only element IDs,
 * so the same logic runs on live DOM, DOMParser documents, and Node StubDocument.
 *
 * :param doc: Document or parsed HTML document.
 * :return: Plain JSON-safe object containing named notes, combined text, and links.
 */
export function factsIn(doc) {
  const readText = (id) => {
    const el = doc?.getElementById?.(id);
    return el ? String(el.textContent || "").replace(/\s+/g, " ").trim() : "";
  };

  const demoNote = readText("demo-note");
  const atelierNote = readText("atelier-note");
  const sizingNote = readText("sizing-note");
  const deliveryNote = readText("delivery-note");
  const pickupNote = readText("pickup-note");
  const contactLine = readText("contact-line");
  const hoursLine = readText("hours-line");
  const courierPartnerNote = readText("courier-partner-note");

  const parts = [];
  for (const id of FACT_IDS) {
    const line = readText(id);
    if (line) {
      parts.push(line);
    }
  }

  const links = [];
  const partnerLink = doc?.getElementById?.("courier-partner-link");
  if (partnerLink) {
    const href = partnerLink.href || partnerLink.getAttribute?.("href") || "";
    const text = String(partnerLink.textContent || "").replace(/\s+/g, " ").trim();
    if (href || text) {
      links.push({ text, href });
    }
  }

  return {
    demoNote,
    atelierNote,
    sizingNote,
    deliveryNote,
    pickupNote,
    contactLine,
    hoursLine,
    courierPartnerNote,
    text: parts.join("\n"),
    links,
  };
}
