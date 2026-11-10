/// <reference path="../pb_data/types.d.ts" />
// Legt beim ersten Start die Sammlung für den Abgleich an und sperrt die Selbstregistrierung.
// Benutzerkonten für die Techniker legt der Administrator im PocketBase-Dashboard an.

migrate((app) => {
  // Nur der Administrator legt Konten an; Anmeldungen bleiben 30 Tage gültig (werden laufend erneuert)
  const users = app.findCollectionByNameOrId("users");
  users.createRule = null;
  users.authToken.duration = 30 * 24 * 3600;
  app.save(users);

  const angemeldet = '@request.auth.id != ""';
  const datensaetze = new Collection({
    type: "base",
    name: "datensaetze",
    listRule: angemeldet,
    viewRule: angemeldet,
    createRule: angemeldet,
    updateRule: angemeldet,
    deleteRule: null, // Löschungen laufen als Vermerk (geloescht = true), nie als echtes Löschen
    fields: [
      { name: "art", type: "text", required: true, max: 32 },
      { name: "oid", type: "text", required: true, max: 200 },
      { name: "daten", type: "json", maxSize: 50 * 1024 * 1024 },
      { name: "zeit", type: "text", max: 40 },
      { name: "geloescht", type: "bool" },
      { name: "geraet", type: "text", max: 100 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_datensaetze_updated ON datensaetze (updated)",
      "CREATE UNIQUE INDEX idx_datensaetze_art_oid ON datensaetze (art, oid)",
    ],
  });
  app.save(datensaetze);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("datensaetze"));
});
