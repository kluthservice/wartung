// IndexedDB-Zugriff. Version 2 ergänzt die Stores für das generische Modell;
// der alte Store "aggregate" bleibt als Sicherung erhalten.

const DB_NAME = 'NotstromWartungDB';
const DB_VERSION = 2;

let dbPromise = null;

function oeffnen() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('aggregate')) {
        db.createObjectStore('aggregate', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('protokolle')) {
        const s = db.createObjectStore('protokolle', { keyPath: 'id' });
        s.createIndex('aggregatId', 'aggregatId');
      }
      const prot = req.transaction.objectStore('protokolle');
      if (!prot.indexNames.contains('anlageId')) prot.createIndex('anlageId', 'anlageId');
      if (!db.objectStoreNames.contains('anlagen')) db.createObjectStore('anlagen', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('vorlagen')) db.createObjectStore('vorlagen', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('einstellungen')) db.createObjectStore('einstellungen');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Datenbank ist in einem anderen Tab geöffnet. Bitte andere Tabs schließen.'));
  });
  return dbPromise;
}

function anfrage(store, modus, fn) {
  return oeffnen().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(store, modus);
    const req = fn(tx.objectStore(store));
    let ergebnis;
    if (req) req.onsuccess = () => { ergebnis = req.result; };
    tx.oncomplete = () => resolve(ergebnis);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

// Gelöschte IDs merken, damit ein Abgleich zwischen Geräten Löschungen übernimmt
async function vermerkeLoeschung(store, id) {
  const liste = await DB.einstellung('geloescht', {});
  liste[`${store}:${id}`] = new Date().toISOString();
  await DB.setzeEinstellung('geloescht', liste);
}

// Erste lokale Änderung seit der letzten Sicherung merken. Importe und Migrationen
// schreiben über speichereViele/entferne und zählen bewusst nicht mit.
let ungesichertBekannt = false;
async function vermerkeAenderung() {
  if (ungesichertBekannt) return;
  if (!await DB.einstellung('ungesichert')) await DB.setzeEinstellung('ungesichert', new Date().toISOString());
  ungesichertBekannt = true;
}

// Für den Cloud-Abgleich vorgemerkte Einträge ("anlagen:<id>", "einstellungen:<key>" → Zeitpunkt).
// Alle Änderungen an der Liste laufen nacheinander, damit keine Vormerkung verloren geht.
let ausstehendKette = Promise.resolve();
function ausstehendAendern(fn) {
  const schritt = ausstehendKette.then(async () => {
    const liste = await DB.einstellung('cloudAusstehend', {});
    const ergebnis = await fn(liste);
    await DB.setzeEinstellung('cloudAusstehend', liste);
    return ergebnis;
  });
  ausstehendKette = schritt.catch(e => console.warn('Abgleich-Vormerkung:', e));
  return schritt;
}

async function vormerken(schluessel) {
  const zeit = new Date().toISOString();
  await ausstehendAendern(liste => { for (const k of schluessel) liste[k] = zeit; });
  window.dispatchEvent(new CustomEvent('daten-geaendert'));
}

function crud(store) {
  return {
    alle: () => anfrage(store, 'readonly', s => s.getAll()),
    hole: (id) => anfrage(store, 'readonly', s => s.get(id)),
    speichere: async (obj) => {
      await anfrage(store, 'readwrite', s => s.put(obj));
      await vermerkeAenderung();
      await vormerken([`${store}:${obj.id}`]);
    },
    loesche: async (id) => {
      await anfrage(store, 'readwrite', s => s.delete(id));
      await vermerkeLoeschung(store, id);
      await vermerkeAenderung();
      await vormerken([`${store}:${id}`]);
    },
    speichereViele: (liste) => anfrage(store, 'readwrite', s => { liste.forEach(o => s.put(o)); }),
    // Löschen ohne Vermerk (beim Übernehmen einer Löschung aus einem Import)
    entferne: (id) => anfrage(store, 'readwrite', s => s.delete(id)),
  };
}

export const DB = {
  anlagen: crud('anlagen'),
  protokolle: {
    ...crud('protokolle'),
    vonAnlage: (anlageId) => anfrage('protokolle', 'readonly', s => s.index('anlageId').getAll(anlageId)),
  },
  vorlagen: crud('vorlagen'),
  legacyAggregate: () => anfrage('aggregate', 'readonly', s => s.getAll()),

  einstellung: (key, standard = null) =>
    anfrage('einstellungen', 'readonly', s => s.get(key)).then(v => v ?? standard),
  setzeEinstellung: (key, wert) => anfrage('einstellungen', 'readwrite', s => s.put(wert, key)),
  // Vom Nutzer geänderte Einstellung, die in die Sicherung gehört
  aendereEinstellung: async (key, wert) => {
    await DB.setzeEinstellung(key, wert);
    await vermerkeAenderung();
    await vormerken([`einstellungen:${key}`]);
  },
  // Cloud-Abgleich: Einträge zum Hochladen vormerken bzw. die Liste geordnet ändern
  vormerken,
  ausstehendAendern,
  gesichert: async () => {
    ungesichertBekannt = false;
    await DB.setzeEinstellung('ungesichert', null);
  },
};
