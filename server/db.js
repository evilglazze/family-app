'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

// Jeder Eintrag laeuft genau einmal. Neue Pakete haengen hinten an, bestehende
// Eintraege werden nie geaendert - so bleiben vorhandene Daten bei Updates erhalten.
const MIGRATIONEN = [
  `CREATE TABLE meta (schluessel TEXT PRIMARY KEY, wert TEXT NOT NULL);
   CREATE TABLE members (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     color TEXT NOT NULL,
     role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
     username TEXT UNIQUE,
     password TEXT,
     created_at INTEGER NOT NULL,
     CHECK ((username IS NULL) = (password IS NULL))
   );
   CREATE TABLE sessions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     token_hash TEXT NOT NULL UNIQUE,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     expires_at INTEGER NOT NULL
   );
   CREATE TABLE push_subscriptions (
     endpoint TEXT PRIMARY KEY,
     session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
     p256dh TEXT NOT NULL,
     auth TEXT NOT NULL,
     created_at INTEGER NOT NULL
   );`,
  // Paket 2a: Einkaufslisten und ToDos
  `CREATE TABLE shopping_lists (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL);
   INSERT INTO shopping_lists (name) VALUES ('Supermarkt');
   CREATE TABLE shopping_items (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     list_id INTEGER NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
     text TEXT NOT NULL,
     amount TEXT NOT NULL,
     done_at INTEGER
   );
   CREATE INDEX shopping_items_list ON shopping_items (list_id);
   CREATE TABLE todos (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     title TEXT NOT NULL,
     note TEXT NOT NULL,
     due_date TEXT,
     done_at INTEGER,
     done_by INTEGER REFERENCES members(id) ON DELETE SET NULL
   );
   CREATE TABLE todo_assignees (
     todo_id INTEGER NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     PRIMARY KEY (todo_id, member_id)
   );`,
  // 0.2.2: optionale Uhrzeit zur Faelligkeit, als Ortszeit HH:MM
  'ALTER TABLE todos ADD COLUMN due_time TEXT;',
  // Paket 2b: Wiederholungen, Wechsel, Erinnerungen. Bei Serien ist due_date der erste Termin.
  `ALTER TABLE todos ADD COLUMN repeat_unit TEXT;
   ALTER TABLE todos ADD COLUMN repeat_every INTEGER;
   ALTER TABLE todos ADD COLUMN repeat_days TEXT;
   ALTER TABLE todos ADD COLUMN repeat_until TEXT;
   ALTER TABLE todos ADD COLUMN rotate INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE todos ADD COLUMN remind TEXT;
   ALTER TABLE todos ADD COLUMN remind_since INTEGER;
   ALTER TABLE todo_assignees ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE todo_completions (
     todo_id INTEGER NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
     occurrence TEXT NOT NULL,
     done_at INTEGER NOT NULL,
     done_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
     PRIMARY KEY (todo_id, occurrence)
   );
   CREATE TABLE reminders_sent (
     todo_id INTEGER NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
     occurrence TEXT NOT NULL,
     remind_at INTEGER NOT NULL,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     PRIMARY KEY (todo_id, occurrence, remind_at, member_id)
   );`,
  // 0.4.0: Farbe als Schluessel statt Farbwert, siehe docs/DESIGN.md
  `UPDATE members SET color = CASE lower(color)
     WHEN '#c8374a' THEN 'koralle'  WHEN '#d9731a' THEN 'pfirsich' WHEN '#e0b020' THEN 'sonne'
     WHEN '#3a8a4d' THEN 'minze'    WHEN '#159a9c' THEN 'petrol'   WHEN '#2f7fc1' THEN 'himmel'
     WHEN '#4b4fb8' THEN 'lavendel' WHEN '#8e4bb0' THEN 'flieder'  WHEN '#d35a95' THEN 'rose'
     ELSE 'sand' END;`,
  // Paket 3a: Kalender. "Kind" ist eine eigene Spalte, weil members sonst neu aufgebaut
  // werden muesste und das Loeschen der alten Tabelle Sitzungen und Zustaendigkeiten mitnaehme.
  `ALTER TABLE members ADD COLUMN is_child INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     title TEXT NOT NULL,
     start_date TEXT NOT NULL,
     start_time TEXT,
     end_date TEXT NOT NULL,
     end_time TEXT,
     place TEXT NOT NULL,
     note TEXT NOT NULL,
     pickup_member INTEGER REFERENCES members(id) ON DELETE SET NULL,
     pickup_text TEXT NOT NULL,
     repeat_unit TEXT, repeat_every INTEGER, repeat_days TEXT, repeat_until TEXT,
     remind TEXT, remind_since INTEGER,
     created_by INTEGER REFERENCES members(id) ON DELETE SET NULL
   );
   CREATE TABLE event_members (
     event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     PRIMARY KEY (event_id, member_id)
   );
   CREATE TABLE event_exceptions (
     event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     occurrence TEXT NOT NULL,
     PRIMARY KEY (event_id, occurrence)
   );
   CREATE TABLE event_reminders_sent (
     event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     occurrence TEXT NOT NULL,
     remind_at INTEGER NOT NULL,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     PRIMARY KEY (event_id, occurrence, remind_at, member_id)
   );`,
  // Paket 3b: Terminkategorien. Ohne Kategorie (NULL) gilt "Standard".
  `CREATE TABLE event_categories (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     fixed TEXT UNIQUE
   );
   INSERT INTO event_categories (name, fixed) VALUES ('Geburtstag', 'birthday'), ('Arzttermin', NULL), ('Bürotag', NULL), ('Schule', NULL);
   ALTER TABLE events ADD COLUMN category_id INTEGER REFERENCES event_categories(id) ON DELETE SET NULL;`,
  // Paket 3b: Geburtstage, Feiertage, Schulferien.
  // events.birth_year ist nur bei Geburtstagen gesetzt, 0 heisst Jahr unbekannt.
  `ALTER TABLE members ADD COLUMN birth_date TEXT;
   ALTER TABLE members ADD COLUMN birthday_reminders INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE members ADD COLUMN show_holidays INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE members ADD COLUMN show_vacations INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE events ADD COLUMN birth_year INTEGER;
   CREATE TABLE school_vacations (
     region TEXT NOT NULL,
     start_date TEXT NOT NULL,
     end_date TEXT NOT NULL,
     name TEXT NOT NULL,
     PRIMARY KEY (region, start_date, name)
   );
   CREATE TABLE birthday_reminders_sent (
     birthday_of INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     occurrence TEXT NOT NULL,
     remind_at INTEGER NOT NULL,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     PRIMARY KEY (birthday_of, occurrence, remind_at, member_id)
   );`,
  // Paket 3c: Anhaenge. Eine Datei kann an mehreren Terminen haengen.
  `CREATE TABLE files (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     stored TEXT NOT NULL UNIQUE,
     name TEXT NOT NULL,
     type TEXT NOT NULL,
     size INTEGER NOT NULL,
     uploaded_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE event_files (
     event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
     PRIMARY KEY (event_id, file_id)
   );
   CREATE INDEX event_files_file ON event_files(file_id);`,
  // Paket 4: Stundenplaene. Je Person gilt der Plan mit dem spaetesten Beginn bis zum jeweiligen Tag.
  `CREATE TABLE timetables (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     valid_from TEXT NOT NULL,
     UNIQUE (member_id, valid_from)
   );
   CREATE TABLE timetable_periods (
     timetable_id INTEGER NOT NULL REFERENCES timetables(id) ON DELETE CASCADE,
     number INTEGER NOT NULL,
     start_time TEXT NOT NULL,
     end_time TEXT NOT NULL,
     PRIMARY KEY (timetable_id, number)
   );
   CREATE TABLE timetable_lessons (
     timetable_id INTEGER NOT NULL,
     weekday INTEGER NOT NULL,
     period INTEGER NOT NULL,
     subject TEXT NOT NULL,
     room TEXT NOT NULL,
     teacher TEXT NOT NULL,
     bring TEXT NOT NULL,
     PRIMARY KEY (timetable_id, weekday, period),
     FOREIGN KEY (timetable_id, period) REFERENCES timetable_periods(timetable_id, number) ON DELETE CASCADE
   );
   CREATE TABLE lesson_changes (
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     date TEXT NOT NULL,
     period INTEGER NOT NULL,
     kind TEXT NOT NULL,
     text TEXT NOT NULL,
     PRIMARY KEY (member_id, date, period)
   );`,
  // Paket 6b: Pinnwand. "expires" ist der letzte sichtbare Tag.
  `CREATE TABLE notes (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     text TEXT NOT NULL,
     author INTEGER REFERENCES members(id) ON DELETE SET NULL,
     created_at INTEGER NOT NULL,
     changed_at INTEGER,
     pinned INTEGER NOT NULL,
     expires TEXT,
     is_poll INTEGER NOT NULL,
     multiple INTEGER NOT NULL
   );
   CREATE TABLE note_options (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
     text TEXT NOT NULL,
     position INTEGER NOT NULL
   );
   CREATE INDEX note_options_note ON note_options(note_id);
   CREATE TABLE note_votes (
     option_id INTEGER NOT NULL REFERENCES note_options(id) ON DELETE CASCADE,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     PRIMARY KEY (option_id, member_id)
   );
   CREATE TABLE note_files (
     note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
     file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
     PRIMARY KEY (note_id, file_id)
   );
   CREATE INDEX note_files_file ON note_files(file_id);`,
  // Paket 6b: Familien-Infos. adults_only = 1 blendet einen Eintrag fuer Kinder aus.
  `CREATE TABLE contacts (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     phone TEXT NOT NULL,
     phone2 TEXT NOT NULL,
     email TEXT NOT NULL,
     address TEXT NOT NULL,
     note TEXT NOT NULL,
     adults_only INTEGER NOT NULL
   );
   CREATE TABLE clothing_sizes (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     label TEXT NOT NULL,
     value TEXT NOT NULL,
     changed_at INTEGER NOT NULL,
     adults_only INTEGER NOT NULL
   );
   CREATE TABLE upkeep (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     title TEXT NOT NULL,
     note TEXT NOT NULL,
     unit TEXT NOT NULL,
     every INTEGER NOT NULL,
     due_date TEXT NOT NULL,
     member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
     last_done TEXT,
     remind_since INTEGER NOT NULL,
     adults_only INTEGER NOT NULL
   );
   CREATE TABLE upkeep_reminders_sent (
     upkeep_id INTEGER NOT NULL REFERENCES upkeep(id) ON DELETE CASCADE,
     occurrence TEXT NOT NULL,
     remind_at INTEGER NOT NULL,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     PRIMARY KEY (upkeep_id, occurrence, remind_at, member_id)
   );`,
  // Kalenderwochen im Kalender, je Person einschaltbar.
  'ALTER TABLE members ADD COLUMN show_weeks INTEGER NOT NULL DEFAULT 0;',
  // Verwaltende sehen seither alle Termine ausser privaten. Was bisher jemand von ihnen nicht sehen
  // konnte, wird privat, damit nichts nachtraeglich sichtbar wird. Von Kindern Angelegtes sahen sie schon immer.
  `ALTER TABLE events ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
   UPDATE events SET private = 1
     WHERE NOT EXISTS (SELECT 1 FROM members k WHERE k.id = events.created_by AND k.is_child = 1)
       AND EXISTS (SELECT 1 FROM members m WHERE m.role = 'admin' AND m.password IS NOT NULL
         AND m.id IS NOT events.pickup_member
         AND m.id NOT IN (SELECT member_id FROM event_members WHERE event_id = events.id));`,
  // Import aus FamilyWall. import_uid verhindert doppelte Termine, import_id erlaubt das Zuruecknehmen.
  `CREATE TABLE imports (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     created_at INTEGER NOT NULL,
     name TEXT NOT NULL
   );
   ALTER TABLE events ADD COLUMN import_id INTEGER REFERENCES imports(id) ON DELETE SET NULL;
   ALTER TABLE events ADD COLUMN import_uid TEXT;
   CREATE INDEX events_import ON events(import_uid);`,
  // Erinnerung fuer bereits importierte, kommende Termine mit Uhrzeit. Selbst gesetzte bleiben.
  `UPDATE events SET remind = 'm30', remind_since = CAST(strftime('%s', 'now') AS INTEGER) * 1000
     WHERE import_id IS NOT NULL AND remind IS NULL AND start_time IS NOT NULL AND birth_year IS NULL
       AND CASE WHEN repeat_unit IS NULL THEN start_date >= date('now') ELSE repeat_until IS NULL OR repeat_until >= date('now') END;`,
  // Familientafeln: Geraete ohne Benutzer. Der Code gilt einmal, danach haelt token_hash die Verbindung.
  `CREATE TABLE boards (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     token_hash TEXT UNIQUE,
     code_hash TEXT UNIQUE,
     code_until INTEGER,
     created_at INTEGER NOT NULL,
     last_seen INTEGER
   );
   ALTER TABLE events ADD COLUMN hide_on_board INTEGER NOT NULL DEFAULT 0;`,
  // Einkaufslisten auf der Familientafel, voreingestellt aus.
  'ALTER TABLE shopping_lists ADD COLUMN on_board INTEGER NOT NULL DEFAULT 0;',
  // Einfuehrung nach dem Anmelden anbieten, je Person abschaltbar.
  'ALTER TABLE members ADD COLUMN offer_tour INTEGER NOT NULL DEFAULT 1;',
  // Eigene Farbe am Termin. NULL: Farbe der Person, 'none': keine Farbe, sonst der Schluessel.
  'ALTER TABLE events ADD COLUMN color TEXT;',
  // Packlisten und ihre Vorlagen. member_id NULL: ein gemeinsames Teil. occurrence nennt bei Serien den Tag.
  `CREATE TABLE pack_lists (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     is_template INTEGER NOT NULL,
     template_id INTEGER REFERENCES pack_lists(id) ON DELETE SET NULL,
     event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
     occurrence TEXT,
     remind INTEGER NOT NULL DEFAULT 0,
     remind_since INTEGER NOT NULL DEFAULT 0,
     created_by INTEGER REFERENCES members(id) ON DELETE SET NULL,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX pack_lists_event ON pack_lists(event_id);
   CREATE TABLE pack_items (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     list_id INTEGER NOT NULL REFERENCES pack_lists(id) ON DELETE CASCADE,
     text TEXT NOT NULL,
     member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
     done_at INTEGER
   );
   CREATE INDEX pack_items_list ON pack_items(list_id);
   CREATE TABLE pack_reminders_sent (
     pack_id INTEGER NOT NULL REFERENCES pack_lists(id) ON DELETE CASCADE,
     occurrence TEXT NOT NULL,
     remind_at INTEGER NOT NULL,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     PRIMARY KEY (pack_id, occurrence, remind_at, member_id)
   );`,
  // Paket 24: Dokumentensafe. Alles darin ist auf dem Geraet verschluesselt, der Server kennt keinen Schluessel.
  `CREATE TABLE safe (id INTEGER PRIMARY KEY CHECK (id = 1), proof_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
   CREATE TABLE safe_keys (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     kind TEXT NOT NULL CHECK (kind IN ('member', 'invite', 'recovery')),
     member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
     salt TEXT NOT NULL,
     rounds INTEGER NOT NULL,
     data TEXT NOT NULL,
     expires_at INTEGER,
     created_at INTEGER NOT NULL,
     CHECK ((kind = 'recovery') = (member_id IS NULL))
   );
   CREATE UNIQUE INDEX safe_keys_einmal ON safe_keys(kind, coalesce(member_id, 0));
   CREATE TABLE safe_docs (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     uid TEXT NOT NULL UNIQUE,
     data TEXT NOT NULL,
     version INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE TABLE safe_files (
     doc_id INTEGER NOT NULL REFERENCES safe_docs(id) ON DELETE CASCADE,
     file_id INTEGER NOT NULL UNIQUE REFERENCES files(id) ON DELETE CASCADE,
     PRIMARY KEY (doc_id, file_id)
   );`,
  // Paket 24b: Ablaufdatum. Der Server kennt nur Datum und Erinnerung, nicht das Dokument dazu.
  `ALTER TABLE safe_docs ADD COLUMN expires TEXT;
   ALTER TABLE safe_docs ADD COLUMN remind TEXT;
   ALTER TABLE safe_docs ADD COLUMN remind_since INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE safe_reminders_sent (
     doc_id INTEGER NOT NULL REFERENCES safe_docs(id) ON DELETE CASCADE,
     occurrence TEXT NOT NULL,
     remind_at INTEGER NOT NULL,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     PRIMARY KEY (doc_id, occurrence, remind_at, member_id)
   );`,
  // Paket 26: Passkeys. Gespeichert ist nur der oeffentliche Schluessel.
  `CREATE TABLE passkeys (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     credential_id TEXT NOT NULL UNIQUE,
     public_key TEXT NOT NULL,
     algorithm INTEGER NOT NULL,
     sign_count INTEGER NOT NULL,
     name TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     last_used INTEGER
   );`,
  // Paket 26b: Safe mit Passkey oeffnen. Verpackt ist der Safe-Schluessel mit einem Geheimnis, das nur der Passkey liefert.
  `CREATE TABLE safe_passkeys (
     passkey_id INTEGER PRIMARY KEY REFERENCES passkeys(id) ON DELETE CASCADE,
     salt TEXT NOT NULL,
     data TEXT NOT NULL,
     created_at INTEGER NOT NULL
   );`,
  // Paket 27a: Verschluesselte Instanz. Der Schluessel der Instanz, verpackt fuer Passwort oder Geraet, sonst NULL.
  `ALTER TABLE members ADD COLUMN key_wrap TEXT;
   ALTER TABLE sessions ADD COLUMN key_wrap TEXT;
   ALTER TABLE boards ADD COLUMN key_wrap TEXT;`,
  // Paket 42: Kontakte mit Website und Dokumenten, zum Beispiel einer Speisekarte.
  `ALTER TABLE contacts ADD COLUMN website TEXT NOT NULL DEFAULT '';
   CREATE TABLE contact_files (
     contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
     file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
     PRIMARY KEY (contact_id, file_id)
   );
   CREATE INDEX contact_files_file ON contact_files(file_id);`,
  // Kontakte auf der Familientafel, je Tafel und voreingestellt aus.
  'ALTER TABLE boards ADD COLUMN show_contacts INTEGER NOT NULL DEFAULT 0;',
  // Einkaufslisten an Terminen, mit Erinnerung am Vorabend.
  `CREATE TABLE event_lists (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     list_id INTEGER NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
     remind INTEGER NOT NULL DEFAULT 0,
     remind_since INTEGER NOT NULL DEFAULT 0,
     UNIQUE (event_id, list_id)
   );
   CREATE INDEX event_lists_list ON event_lists(list_id);
   CREATE TABLE list_reminders_sent (
     link_id INTEGER NOT NULL REFERENCES event_lists(id) ON DELETE CASCADE,
     occurrence TEXT NOT NULL,
     remind_at INTEGER NOT NULL,
     member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     PRIMARY KEY (link_id, occurrence, remind_at, member_id)
   );`,
  // Einkaufslisten an Aufgaben. Keine eigene Erinnerung, die Aufgabe erinnert schon.
  `CREATE TABLE todo_lists (
     todo_id INTEGER NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
     list_id INTEGER NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
     PRIMARY KEY (todo_id, list_id)
   );
   CREATE INDEX todo_lists_list ON todo_lists(list_id);`,
  // Aufgaben, die nicht auf der Familientafel stehen sollen, voreingestellt aus.
  'ALTER TABLE todos ADD COLUMN hide_on_board INTEGER NOT NULL DEFAULT 0;',
];

function oeffneDb(home) {
  const ordner = path.join(home, 'data');
  fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(ordner, 'family.db'));
  db.exec('PRAGMA trusted_schema = OFF; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

  migriere(db);
  return db;
}

// Bringt eine Datenbank auf den heutigen Aufbau.
function migriere(db) {
  db.transaktion = (arbeit) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const ergebnis = arbeit();
      db.exec('COMMIT');
      return ergebnis;
    } catch (fehler) {
      if (!fehler.abgeschlossen) db.exec('ROLLBACK');
      // Bei verschluesselten Instanzen kann nach dem COMMIT noch das Schreiben scheitern.
      throw fehler;
    }
  };

  const stand = db.prepare('PRAGMA user_version').get().user_version;
  for (let i = stand; i < MIGRATIONEN.length; i++) {
    db.transaktion(() => {
      db.exec(MIGRATIONEN[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
}

module.exports = { oeffneDb, migriere, MIGRATIONEN };
