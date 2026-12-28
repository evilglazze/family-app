# Sicherheitslücken melden

Bitte nicht als öffentliches Issue. Melde sie vertraulich auf GitHub unter „Security“, „Report a vulnerability“.

Hilfreich sind die Version (in der App unter „Ich“ ganz unten), die Schritte zum Nachstellen und die Auswirkung. Bitte keine echten Familiendaten mitschicken und nur eigene Instanzen prüfen.

Unterstützt wird jeweils die neueste Version. Es gibt keine Belohnungen und keine zugesagte Frist, ich melde mich so bald wie möglich.

## Bekannte Grenzen

- Update-Pakete sind nicht signiert. Die Verwaltung lädt sie über HTTPS aus diesem Repository und vergleicht die Prüfsumme von GitHub. Gegen ein übernommenes GitHub-Konto hilft das nicht.
- Die Verschlüsselung einer Instanz schützt gespeicherte Daten und Backups. Wer den Server betreibt und das Programm verändert, kann im laufenden Betrieb mitlesen. Der Safe verschlüsselt zusätzlich auf dem Gerät.
- Die Verwaltung ist nur für den eigenen Rechner gedacht und darf nicht veröffentlicht werden.
