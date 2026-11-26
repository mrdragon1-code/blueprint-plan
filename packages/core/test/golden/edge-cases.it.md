<!-- File generato da Blueprint Plan a partire da blueprint.yaml. Non modificarlo: modifica la sorgente e rigeneralo. -->

# Blueprint: Test

> File generato da `blueprint.yaml`: non modificarlo a mano, le modifiche vanno fatte nella sorgente.

## Visione e contesto

### Vincoli

_Nessuno dichiarato._

### Non-obiettivi

_Nessuno dichiarato._

## Requisiti

### [A] Alfa

**Tipo:** epic · **Priorità:** Should · **Stato:** idea

**Dipende da:** `B`

### [B] Beta

**Tipo:** epic · **Priorità:** Should · **Stato:** idea

**Dipende da:** `A`

### [C] Domanda?

**Tipo:** domanda · **Priorità:** Should · **Stato:** idea

> Riga 1
>
> # Non è un titolo
> - [ ] né un criterio

## Matrice delle priorità

### Must (0)

_Nessuna voce._

### Should (2)

- `A` — Alfa
- `B` — Beta

### Could (0)

_Nessuna voce._

### Won't (0)

_Nessuna voce._

## Dipendenze

- `A` dipende da `B`
- `B` dipende da `A`

Non ordinabili a causa di un ciclo di dipendenze: `A`, `B`.

## Domande aperte e decisioni

### Domande aperte

- `C` — Domanda? (Should)
  > Riga 1
  >
  > # Non è un titolo
  > - [ ] né un criterio

### Decisioni

_Nessuna decisione registrata._

## Direttive di pianificazione

Quando pianifichi a partire da questo blueprint:

1. Definisci prima l'architettura e i confini dei moduli, poi i passi di implementazione.
2. Scrivi un ADR breve (contesto, decisione, conseguenze) per ogni scelta non ovvia.
3. Copri tutti i requisiti Must (al momento non ce ne sono).
4. Cita gli ID dei requisiti (per esempio `[AUTH]`) nei passi del piano a cui si riferiscono.
5. Prima di decidere, chiarisci con l'utente le domande aperte: `C`.
6. Non scrivere codice prima che il piano sia stato approvato.
