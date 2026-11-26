<!-- File generato da Blueprint Plan a partire da examples/saas.blueprint.yaml. Non modificarlo: modifica la sorgente e rigeneralo. -->

# Architettura: RoomBook

> Scheletro da completare nel piano: responsabilità, interfacce e dati di ogni componente, e un ADR per ogni scelta. I requisiti completi sono in `.blueprint/requirements.md`.

## Vincoli

- Dati ospitati nell'Unione Europea (GDPR).
- Disponibilità mensile del 99,9%.
- Budget infrastruttura sotto i 500 € al mese per i primi 50 clienti.
- `TENANT.ISOLATION` — Isolamento dei dati tra organizzazioni

## Fuori ambito

- Gestione di scrivanie condivise (hot desking).
- Fatturazione a consumo.

## Componenti candidati

Uno per ogni nodo di primo livello del blueprint: è un punto di partenza, il piano può unirli o dividerli.

### Organizzazioni e utenti (`TENANT`)

_Da definire: responsabilità, interfacce, dati._

**Requisiti:** `TENANT.SIGNUP`, `TENANT.ISOLATION`, `TENANT.ROLES`, `TENANT.ROLES.ADMIN`, `TENANT.ROLES.CUSTOM`

### Autenticazione (`AUTH`)

_Da definire: responsabilità, interfacce, dati._

**Requisiti:** `AUTH.LOGIN`, `AUTH.MFA`

### Prenotazioni (`BOOKING`)

_Da definire: responsabilità, interfacce, dati._

**Requisiti:** `BOOKING.CREATE`, `BOOKING.RECURRING`, `BOOKING.CALENDAR`, `BOOKING.CALENDAR.GOOGLE`, `BOOKING.CALENDAR.OUTLOOK`

### Catalogo delle sale (`ROOMS`)

_Da definire: responsabilità, interfacce, dati._

### Abbonamenti (`BILLING`)

_Da definire: responsabilità, interfacce, dati._

**Requisiti:** `BILLING.PLANS`

### Statistiche di utilizzo delle sale (`ANALYTICS`)

_Da definire: responsabilità, interfacce, dati._

### Tablet fuori dalla sala (`KIOSK`)

_Da definire: responsabilità, interfacce, dati._

## Ordine di costruzione

Dalle dipendenze dichiarate: ogni voce viene dopo quelle da cui dipende.

1. `TENANT` — Organizzazioni e utenti
2. `TENANT.SIGNUP` — Registrazione di un'organizzazione
3. `TENANT.ISOLATION` — Isolamento dei dati tra organizzazioni
4. `TENANT.ROLES` — Ruoli
5. `TENANT.ROLES.ADMIN` — Ruolo amministratore
6. `TENANT.ROLES.CUSTOM` — Ruoli personalizzati
7. `AUTH` — Autenticazione
8. `AUTH.LOGIN` — Accesso con email e link magico
9. `AUTH.MFA` — Autenticazione a due fattori
10. `BOOKING.CREATE` — Prenotare una sala
11. `BOOKING.RECURRING` — Prenotazioni ricorrenti
12. `BOOKING.CALENDAR` — Sincronizzazione con i calendari
13. `BOOKING.CALENDAR.GOOGLE` — Google Calendar
14. `BOOKING.CALENDAR.OUTLOOK` — Microsoft 365
15. `ROOMS` — Catalogo delle sale
16. `BOOKING` — Prenotazioni
17. `BILLING` — Abbonamenti
18. `BILLING.PLANS` — Piani Base e Enterprise
19. `ANALYTICS` — Statistiche di utilizzo delle sale
20. `KIOSK` — Tablet fuori dalla sala

## Decisioni (ADR)

Per ogni decisione: contesto, opzioni considerate, decisione, conseguenze.

### ADR `TENANT.SSO` — SSO con SAML solo nel piano Enterprise

_Contesto, opzioni, decisione e conseguenze da scrivere._

### ADR `BOOKING.CALENDAR.PROVIDER` — Libreria di integrazione o API dirette?

> Da decidere dopo lo spike sulle quote delle API.

## Domande aperte che possono cambiare l'architettura

- `BILLING.PROVIDER` — Stripe o Paddle come fornitore di pagamento?
