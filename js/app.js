import { route, starteRouter } from './core/router.js';
import { icon } from './core/icons.js';
import { toast } from './core/ui.js';
import { migriereDatenbank } from './core/migration.js';
import { themaEinrichten } from './core/thema.js';
import { updatesEinrichten } from './core/update.js';

const NAV = [
  { pfad: '/anlagen', label: 'Anlagen', icon: 'anlage', muster: ['/anlagen', '/anlage/:id'] },
  { pfad: '/protokolle', label: 'Protokolle', icon: 'protokoll', muster: ['/protokolle', '/protokoll/:id', '/bericht/:id'] },
  { pfad: '/vorlagen', label: 'Vorlagen', icon: 'vorlage', muster: ['/vorlagen', '/vorlage/:id'] },
  { pfad: '/daten', label: 'Daten', icon: 'daten', muster: ['/daten'] },
];

route('/anlagen', () => import('./screens/anlagen.js'));
route('/anlage/:id', () => import('./screens/anlage.js'));
route('/protokolle', () => import('./screens/protokolle.js'));
route('/protokoll/:id', () => import('./screens/protokoll.js'));
route('/bericht/:id', () => import('./screens/bericht.js'));
route('/vorlagen', async () => ({ render: (await import('./screens/vorlagen.js')).renderListe }));
route('/vorlage/:id', async () => {
  const m = await import('./screens/vorlagen.js');
  return { render: m.renderEditor, verlassen: m.verlassen, ungespeichert: m.ungespeichert };
});
route('/daten', () => import('./screens/daten.js'));

function navAufbauen() {
  const html = NAV.map(n => `<a href="#${n.pfad}" class="nav-link" data-nav="${n.pfad}">${icon(n.icon)}<span>${n.label}</span></a>`).join('');
  document.getElementById('seiten-nav').innerHTML = html;
  document.getElementById('unten-nav').innerHTML = html;
  document.addEventListener('routenwechsel', e => {
    const aktiv = NAV.find(n => n.muster.includes(e.detail.muster));
    document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('aktiv', a.dataset.nav === aktiv?.pfad));
    document.body.dataset.bereich = e.detail.muster.split('/')[1];
  });
}

// Dateien irgendwo ins Fenster ziehen → Import
function globalerDrop() {
  let zaehler = 0;
  const zeige = (an) => document.body.classList.toggle('drop-aktiv', an);
  window.addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { zaehler++; zeige(true); } });
  window.addEventListener('dragleave', () => { if (--zaehler <= 0) { zaehler = 0; zeige(false); } });
  window.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', async e => {
    zaehler = 0;
    zeige(false);
    if (e.defaultPrevented || !e.dataTransfer?.files.length) return;
    e.preventDefault();
    const { importDialog } = await import('./screens/daten.js');
    if (await importDialog([...e.dataTransfer.files])) window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

// Listen neu zeichnen, wenn andere Geräte etwas geändert haben. Editoren nicht anfassen,
// damit laufende Eingaben nicht verloren gehen.
const NEU_ZEICHNEN = ['/anlagen', '/protokolle', '/vorlagen', '/daten'];

function cloudAbgleichStarten() {
  document.addEventListener('sync-daten', e => {
    const pfad = location.hash.replace(/^#/, '').split('?')[0] || '/anlagen';
    const n = e.detail.anzahl;
    toast(`${n} Änderung${n === 1 ? '' : 'en'} von anderen Geräten übernommen`, 'info', 2500);
    if (NEU_ZEICHNEN.includes(pfad) && !document.querySelector('dialog[open]')) {
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    }
  });
  // Nachgeholter Mailversand eines Protokolls (z. B. nach Rückkehr ins Netz)
  document.addEventListener('versand-erfolg', e => toast(e.detail.meldung, 'success', 4000));
  document.addEventListener('sync-abgemeldet', () => {
    toast('Cloud-Abgleich: Anmeldung abgelaufen – bitte unter „Daten“ neu anmelden', 'warning', 8000);
  });
  import('./core/sync.js').then(m => m.syncEinrichten()).catch(e => console.warn('Cloud-Abgleich:', e));
}

async function start() {
  navAufbauen();
  themaEinrichten();
  globalerDrop();

  try {
    const m = await migriereDatenbank();
    if (m && (m.anlagen || m.protokolle)) {
      toast(`Daten übernommen: ${m.anlagen} Anlagen, ${m.protokolle} Protokolle`, 'success', 5000);
    }
  } catch (e) {
    console.error(e);
    toast(`Datenbank: ${e.message}`, 'error', 8000);
  }

  starteRouter(document.getElementById('inhalt'));
  cloudAbgleichStarten();
  import('./screens/erinnerung.js').then(m => {
    m.hintergrundUeberwachen();
    return m.taeglicheErinnerung();
  }).catch(e => console.warn('Erinnerung:', e));

  updatesEinrichten();
}

start();
