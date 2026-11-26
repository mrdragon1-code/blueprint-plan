<!-- File generato da Blueprint Plan a partire da saas.blueprint.yaml. Non modificarlo: modifica la sorgente e rigeneralo. -->
<!-- blueprint-source-sha256: 0acec94f6856fde35b3002197c184421390ceb6a5a21d022179d7e9aa9137e70 -->

# Blueprint: RoomBook

> File generato da `saas.blueprint.yaml`: non modificarlo a mano, le modifiche vanno fatte nella sorgente.

## Visione e contesto

**Visione:** Prenotare una sala riunioni in meno di dieci secondi, da qualsiasi dispositivo.

**Contesto:**

> Aziende da 20 a 500 dipendenti. Oggi usano fogli condivisi e calendari separati,
> con doppie prenotazioni frequenti. Il team è di tre sviluppatori full stack.

### Vincoli

- Dati ospitati nell'Unione Europea (GDPR).
- Disponibilità mensile del 99,9%.
- Budget infrastruttura sotto i 500 € al mese per i primi 50 clienti.

### Non-obiettivi

- Gestione di scrivanie condivise (hot desking).
- Fatturazione a consumo.

## Requisiti

### [TENANT] Organizzazioni e utenti

**Tipo:** epic · **Priorità:** Must · **Stato:** idea

#### [TENANT.SIGNUP] Registrazione di un'organizzazione

**Tipo:** requisito · **Priorità:** Must (rank 1) · **Stato:** idea

**Criteri di accettazione:**

- [ ] Chi si registra diventa amministratore della nuova organizzazione.
- [ ] Il dominio email aziendale viene verificato prima dell'attivazione.

#### [TENANT.ISOLATION] Isolamento dei dati tra organizzazioni

**Tipo:** vincolo · **Priorità:** Must · **Stato:** idea

> Ogni query passa per il filtro sull'organizzazione; nessuna eccezione.

#### [TENANT.ROLES] Ruoli

**Tipo:** funzionalità · **Priorità:** Must · **Stato:** idea

##### [TENANT.ROLES.ADMIN] Ruolo amministratore

**Tipo:** requisito · **Priorità:** Must · **Stato:** idea

**Criteri di accettazione:**

- [ ] Solo gli amministratori creano sale e invitano utenti.

##### [TENANT.ROLES.CUSTOM] Ruoli personalizzati

**Tipo:** requisito · **Priorità:** Could · **Stato:** idea

#### [TENANT.SSO] SSO con SAML solo nel piano Enterprise

**Tipo:** decisione · **Priorità:** Must · **Stato:** concordato

### [AUTH] Autenticazione

**Tipo:** epic · **Priorità:** Must · **Stato:** idea

**Dipende da:** `TENANT`

#### [AUTH.LOGIN] Accesso con email e link magico

**Tipo:** requisito · **Priorità:** Must · **Stato:** idea

**Criteri di accettazione:**

- [ ] Il link scade dopo 15 minuti ed è monouso.

#### [AUTH.MFA] Autenticazione a due fattori

**Tipo:** requisito · **Priorità:** Should · **Stato:** idea

**Criteri di accettazione:**

- [ ] Gli amministratori possono renderla obbligatoria per tutta l'organizzazione.

#### [AUTH.SESSION] Quanto deve durare una sessione inattiva?

**Tipo:** domanda · **Priorità:** Must · **Stato:** concordato

> Risposta concordata — 12 ore, configurabile dall'amministratore.

### [BOOKING] Prenotazioni

**Tipo:** epic · **Priorità:** Must · **Stato:** idea

**Dipende da:** `AUTH`, `ROOMS`

#### [BOOKING.CREATE] Prenotare una sala

**Tipo:** requisito · **Priorità:** Must (rank 2) · **Stato:** idea

**Criteri di accettazione:**

- [ ] Due prenotazioni sovrapposte sulla stessa sala sono impossibili, anche in concorrenza.
- [ ] La conferma arriva in meno di 2 secondi.

#### [BOOKING.RECURRING] Prenotazioni ricorrenti

**Tipo:** requisito · **Priorità:** Should · **Stato:** idea

**Criteri di accettazione:**

- [ ] Le ricorrenze settimanali e mensili seguono le regole RRULE.

**Dipende da:** `BOOKING.CREATE`

#### [BOOKING.CALENDAR] Sincronizzazione con i calendari

**Tipo:** funzionalità · **Priorità:** Should · **Stato:** idea

**Dipende da:** `BOOKING.CREATE`

##### [BOOKING.CALENDAR.GOOGLE] Google Calendar

**Tipo:** requisito · **Priorità:** Should · **Stato:** idea

**Criteri di accettazione:**

- [ ] Una prenotazione compare nel calendario dell'utente entro un minuto.

##### [BOOKING.CALENDAR.OUTLOOK] Microsoft 365

**Tipo:** requisito · **Priorità:** Could · **Stato:** idea

##### [BOOKING.CALENDAR.PROVIDER] Libreria di integrazione o API dirette?

**Tipo:** decisione · **Priorità:** Should · **Stato:** idea

> Da decidere dopo lo spike sulle quote delle API.

### [ROOMS] Catalogo delle sale

**Tipo:** funzionalità · **Priorità:** Must · **Stato:** idea

**Criteri di accettazione:**

- [ ] Ogni sala ha nome, capienza, piano e dotazioni.
- [ ] Le sale si filtrano per capienza e dotazioni.

**Dipende da:** `TENANT`

### [BILLING] Abbonamenti

**Tipo:** epic · **Priorità:** Should · **Stato:** idea

**Dipende da:** `TENANT`

#### [BILLING.PLANS] Piani Base e Enterprise

**Tipo:** requisito · **Priorità:** Should · **Stato:** idea

**Criteri di accettazione:**

- [ ] Il cambio di piano ha effetto immediato e viene ripartito pro rata.

#### [BILLING.PROVIDER] Stripe o Paddle come fornitore di pagamento?

**Tipo:** domanda · **Priorità:** Should · **Stato:** idea

> Paddle gestisce l'IVA come merchant of record, Stripe costa meno.

### [ANALYTICS] Statistiche di utilizzo delle sale

**Tipo:** funzionalità · **Priorità:** Could · **Stato:** idea

**Dipende da:** `BOOKING`

### [KIOSK] Tablet fuori dalla sala

**Tipo:** funzionalità · **Priorità:** Won't · **Stato:** idea

> Fuori ambito per la prima versione; da rivalutare dopo 6 mesi.

## Matrice delle priorità

### Must (10)

- `TENANT.SIGNUP` — Registrazione di un'organizzazione
- `BOOKING.CREATE` — Prenotare una sala
- `TENANT` — Organizzazioni e utenti
- `TENANT.ISOLATION` — Isolamento dei dati tra organizzazioni
- `TENANT.ROLES` — Ruoli
- `TENANT.ROLES.ADMIN` — Ruolo amministratore
- `AUTH` — Autenticazione
- `AUTH.LOGIN` — Accesso con email e link magico
- `BOOKING` — Prenotazioni
- `ROOMS` — Catalogo delle sale

### Should (6)

- `AUTH.MFA` — Autenticazione a due fattori
- `BOOKING.RECURRING` — Prenotazioni ricorrenti
- `BOOKING.CALENDAR` — Sincronizzazione con i calendari
- `BOOKING.CALENDAR.GOOGLE` — Google Calendar
- `BILLING` — Abbonamenti
- `BILLING.PLANS` — Piani Base e Enterprise

### Could (3)

- `TENANT.ROLES.CUSTOM` — Ruoli personalizzati
- `BOOKING.CALENDAR.OUTLOOK` — Microsoft 365
- `ANALYTICS` — Statistiche di utilizzo delle sale

### Won't (1)

- `KIOSK` — Tablet fuori dalla sala

## Dipendenze

- `AUTH` dipende da `TENANT`
- `BOOKING` dipende da `AUTH`, `ROOMS`
- `BOOKING.RECURRING` dipende da `BOOKING.CREATE`
- `BOOKING.CALENDAR` dipende da `BOOKING.CREATE`
- `ROOMS` dipende da `TENANT`
- `BILLING` dipende da `TENANT`
- `ANALYTICS` dipende da `BOOKING`

Ordine suggerito (prima le dipendenze):

1. `TENANT` — Organizzazioni e utenti
2. `AUTH` — Autenticazione
3. `BOOKING.CREATE` — Prenotare una sala
4. `BOOKING.RECURRING` — Prenotazioni ricorrenti
5. `BOOKING.CALENDAR` — Sincronizzazione con i calendari
6. `ROOMS` — Catalogo delle sale
7. `BOOKING` — Prenotazioni
8. `BILLING` — Abbonamenti
9. `ANALYTICS` — Statistiche di utilizzo delle sale

## Domande aperte e decisioni

### Domande aperte

- `BILLING.PROVIDER` — Stripe o Paddle come fornitore di pagamento? (Should, sotto `BILLING`)
  > Paddle gestisce l'IVA come merchant of record, Stripe costa meno.

### Decisioni

- `TENANT.SSO` — SSO con SAML solo nel piano Enterprise (concordato, sotto `TENANT`)
- `BOOKING.CALENDAR.PROVIDER` — Libreria di integrazione o API dirette? (idea, sotto `BOOKING.CALENDAR`)
  > Da decidere dopo lo spike sulle quote delle API.

## Direttive di pianificazione

Quando pianifichi a partire da questo blueprint:

1. Definisci prima l'architettura e i confini dei moduli, poi i passi di implementazione.
2. Scrivi un ADR breve (contesto, decisione, conseguenze) per ogni scelta non ovvia.
3. Copri tutti i requisiti Must: `TENANT`, `TENANT.SIGNUP`, `TENANT.ISOLATION`, `TENANT.ROLES`, `TENANT.ROLES.ADMIN`, `AUTH`, `AUTH.LOGIN`, `BOOKING`, `BOOKING.CREATE`, `ROOMS`.
4. Cita gli ID dei requisiti (per esempio `[AUTH]`) nei passi del piano a cui si riferiscono.
5. Prima di decidere, chiarisci con l'utente le domande aperte: `BILLING.PROVIDER`.
6. Non scrivere codice prima che il piano sia stato approvato.
