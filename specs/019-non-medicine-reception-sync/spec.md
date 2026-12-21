# Feature Specification: Non-medicine products in a receipt update stock and cost in Siweb360

**Feature Branch**: `019-non-medicine-reception-sync`

**Created**: 2026-12-18

**Status**: Draft

**Input**: User description: "when receiving products that are not medicines, they can be added in the reception but can't update their stock or their cost, also the SKU is not shown"

## Context

A goods receipt (albarán) accepts two kinds of line: **medicine** (identified by its código nacional and validated
against CIMAVet) and **other product** (pharmacy material, accessories, food; no CIMAVet validation, `SPEC.md` §4.9).
`SPEC.md` §6 states that non-medicine products keep entering stock by hand in Siweb360 **unless they are registered in
the app as "other product"**: once registered here, the app is expected to give the stock entry, as it does for
medicines.

Today an "other product" line can be added and the receipt can be finalized, but:

- the line is never linked to a Siweb360 product, so no SKU is shown and there is no way to choose one;
- on finalizing, the line is skipped entirely: no stock entry, no general cost, no supplier cost is sent to Siweb360;
- the "Actualizar stock" / "Actualizar precio" ticks are shown for the line but have no effect, which misleads staff.

As a result staff must repeat the entry by hand in Siweb360, or the stock and cost of those products go stale.

**Decision requested**: an "other product" line must behave like a medicine line towards Siweb360 — linked to a
Siweb360 SKU, shown with that SKU, and, on finalizing, sending its stock entry and its costs under the same rules,
switches and safeguards as medicine lines.

## Clarifications

### Session 2026-12-18

- Q: When an "other product" line is added, how should the app find its Siweb360 SKU? → A: The scanned barcode (EAN)
  is looked up in Siweb360's product barcodes; if not found, the person assigns the SKU by hand, and when that SKU's
  variant does not have the scanned EAN yet, the EAN is added to the variant in Siweb360 (so the next scan finds it).
- Q: Which VAT rate should be used to compute the cost of an "other product" line? → A: The VAT shown on the receipt
  document (albarán/invoice) always wins; when the document has none, the linked Siweb360 product's rate; when not
  linked, 21 %; always editable on the line. If the document's VAT differs from the Siweb360 product's rate, the
  product's rate is updated in Siweb360. *(Adjusted 2026-12-19: Siweb360 lets the app read a product's VAT but not
  change it, so the update is always a task done by hand.)*
- Q: Should adding the EAN and correcting the VAT in Siweb360 happen automatically or stay behind the general
  catalogue-write switch? → A: They get their own switch, on by default; when switched off, each becomes a manual task.
  *(Adjusted 2026-12-19: the switch only governs the EAN; the VAT correction is always a manual task.)*
  Creating products in Siweb360 stays behind the general catalogue switch (off).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Link an "other product" line to its Siweb360 SKU and see it (Priority: P1)

A staff member adds an "other product" line to an open receipt. The line shows the Siweb360 SKU it is linked to. When
the package barcode (EAN) is scanned, the app looks it up among the barcodes of Siweb360 products and, if found, the SKU
appears already filled in; otherwise the line shows "Sin SKU de Siweb360" with an "Elegir SKU" action, exactly as
medicine lines do, and the person types the SKU to link it. If the chosen SKU's product does not have that EAN yet, the
EAN is added to it in Siweb360 so the next scan finds it. The person can change a wrong SKU while the receipt is open.

**Why this priority**: without a Siweb360 SKU nothing can be sent to Siweb360; it is the prerequisite of the other
stories and, on its own, already lets staff check which Siweb360 product each line will move.

**Independent Test**: add an "other product" line to an open receipt, choose a SKU that exists in Siweb360, and check
that the line shows that SKU; reload the receipt and check it is still shown; try a SKU that does not exist and check
the line stays unlinked with a clear message.

**Acceptance Scenarios**:

1. **Given** an open receipt, **When** the person adds an "other product" line without a known barcode, **Then** the
   line shows "Sin SKU de Siweb360" and an "Elegir SKU" action.
2. **Given** an "other product" line without SKU, **When** the person enters a SKU that exists in Siweb360, **Then**
   the line shows "SKU Siweb360: {sku}" and keeps it after reloading the receipt.
3. **Given** an "other product" line, **When** the person enters a SKU that does not exist in Siweb360, **Then** the
   line is not linked and a message in plain Spanish says the SKU was not found.
4. **Given** a Siweb360 product that has the scanned EAN among its barcodes, **When** that EAN is scanned on an "other
   product" line, **Then** the line is linked to that product's SKU without asking.
5. **Given** an "other product" line with a scanned EAN that Siweb360 does not know, **When** the person assigns a SKU
   by hand, **Then** the line is linked and the EAN is added to that product's barcodes in Siweb360 (or, if
   the Siweb360 product data updates switch is off, a task to add it by hand is created); the next scan of that EAN finds it.
6. **Given** an "other product" line with no scanned EAN, **When** the person assigns a SKU by hand, **Then** the line
   is linked and nothing is added to Siweb360's barcodes.
7. **Given** a finalized receipt, **When** the person views a linked "other product" line, **Then** the SKU is shown but
   cannot be changed. Only a line without SKU that still has something to send (its stock entry, or the supplier cost of
   a priced line with "Actualizar stock" unticked) can be linked, once (see User Stories 2 and 3).
8. **Given** an "other product" line linked by hand, **When** the person corrects only its name, **Then** the SKU stays.

---

### User Story 2 - Stock entry for "other product" lines on finalizing (Priority: P1)

When the receipt is finalized, every "other product" line linked to a SKU and with "Actualizar stock" ticked produces
the same stock entry in Siweb360 as a medicine line: units received into the configured warehouse, with batch and
expiry when the line has them, carrying the app's reference so it is never applied twice. A line without SKU stays as
"pending registration in Siweb360" without blocking the rest of the receipt, and can be linked and sent later exactly
like a medicine line in that state.

**Why this priority**: this is the core of the request: today staff must repeat these entries by hand.

**Independent Test**: with stock writing enabled, finalize a receipt containing one linked "other product" line, one
unlinked "other product" line and one medicine line; check that exactly two stock entries are queued (medicine and
linked product), that the unlinked line appears as pending registration, and that linking it afterwards queues its
entry once.

**Acceptance Scenarios**:

1. **Given** stock writing enabled and an "other product" line linked to a SKU with "Actualizar stock" ticked,
   **When** the receipt is finalized, **Then** one stock entry for its units is sent to Siweb360 with the receipt's
   reference.
2. **Given** an "other product" line with "Actualizar stock" unticked, **When** the receipt is finalized, **Then** no
   stock entry is sent and the line shows that stock was not updated by choice.
3. **Given** an "other product" line without SKU and "Actualizar stock" ticked, **When** the receipt is finalized,
   **Then** the line is marked pending registration in Siweb360, it appears in the pending-registration task list, and
   the rest of the receipt is processed.
4. **Given** stock writing disabled (`off`), **When** a receipt with "other product" lines is finalized, **Then**
   nothing is sent for them, as for medicines.
5. **Given** a receipt with only "other product" lines all sent, **When** it is finalized, **Then** its sync status
   reflects that entries were queued, not "sin medicamentos".
6. **Given** a receipt finalized before this feature with stock writing off, **When** administration sends it to
   Siweb360 later, **Then** only its medicine lines are sent, because staff already entered the other products by hand.

---

### User Story 3 - Cost update for "other product" lines (Priority: P2)

When the receipt is finalized, an "other product" line linked to a SKU and with a purchase price sends its costs to
Siweb360 under the same rules as medicine lines: the supplier cost of the receipt's supplier is always updated, and the
variant's general cost is updated only when "Actualizar precio" is ticked. The cost is computed with the VAT and
equivalence surcharge rate of the line: the VAT read from the receipt document when it shows one; otherwise the rate of
the linked product in Siweb360; otherwise 21 %; always editable on the line. When the document's VAT differs from the
Siweb360 rate, or that rate cannot be read, a task asks staff to correct it by hand in Siweb360.

**Why this priority**: valuable but secondary to the stock entry; the cost rules already exist and only need to cover
this kind of line.

**Independent Test**: finalize a receipt with a linked "other product" line that has a purchase price and "Actualizar
precio" ticked; check that the supplier cost and the general cost are both queued with the cost computed from the
line's VAT rate; repeat with the tick off and check only the supplier cost is queued.

**Acceptance Scenarios**:

1. **Given** a linked "other product" line with a purchase price and "Actualizar precio" ticked, **When** the receipt
   is finalized, **Then** the supplier cost and the general cost are sent to Siweb360.
2. **Given** the same line with "Actualizar precio" unticked, **When** the receipt is finalized, **Then** only the
   supplier cost is sent.
3. **Given** a linked "other product" line without purchase price, **When** the receipt is finalized, **Then** no cost
   is sent and the stock entry is not affected.
4. **Given** an unlinked "other product" line with a price, **When** it is linked later, **Then** its costs are sent
   then, as for medicine lines in the same state.
5. **Given** a receipt document that shows 21 % VAT for a line whose product has 10 % in Siweb360 (or none),
   **When** the line is added, **Then** the line uses 21 %, and on finalizing a task is created to set the product's
   VAT to 21 % by hand in Siweb360; it can only be completed once Siweb360 shows 21 %.
6. **Given** a receipt document without VAT for the line and a linked product with 10 % in Siweb360, **When**
   the line is added, **Then** the line uses 10 % and no task is created.
7. **Given** no VAT on the document and no linked product, **When** the line is added, **Then** the line uses 21 %.

---

### Edge Cases

- The same SKU belongs to a medicine in Siweb360 and is chosen for an "other product" line: the link is accepted (it is
  the person's choice) and the line keeps its "other product" type; no CIMAVet data is added.
- The scanned EAN already belongs to a different Siweb360 product than the SKU the person chooses: the person's choice
  wins for this line, the EAN is NOT moved or duplicated in Siweb360, and a warning says the EAN belongs to another
  product; the choice is recorded in the audit trail.
- The scanned EAN matches several Siweb360 products: no automatic link; the person chooses the SKU.
- Adding the EAN to Siweb360 fails or Siweb360 is unreachable: the line stays linked, the stock entry is not affected,
  and the barcode addition is left for a person to review; it is never retried automatically when the result is unknown.
- An "other product" line has no batch or expiry: the stock entry is sent without them (they are not required for
  non-medicines).
- A line was added with the wrong type: the type cannot be changed; staff delete the line and add it again.
- The document shows a VAT rate that is not one of the configured rates (e.g. misread): the line keeps the document
  value flagged for review, with no cost computed. If the line has a purchase price, the person must choose a configured
  rate before finalizing; that corrected rate counts as coming from the document.
- The same product appears on two lines of the receipt with different document VAT: Siweb360 is not updated for that
  product and the person is warned.
- Siweb360 is unreachable while linking: the line stays unlinked with a clear message and can be linked later; nothing
  is lost.
- Finalizing twice (double submit) never queues the stock entry or the costs twice.
- Nightly reconciliation of Siweb360 movements stays limited to medicines: entries of "other products" sent by the app
  carry the app reference but are not expected in the "Movimientos sin justificar" tray.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Each "other product" line MUST show the Siweb360 SKU it is linked to, or "Sin SKU de Siweb360" when it
  has none, in the open and finalized receipt views.
- **FR-002**: While the receipt is open, staff MUST be able to link or change the Siweb360 SKU of an "other product"
  line by typing the SKU; the system MUST check that the SKU exists in Siweb360 before linking. After finalizing, only
  a line without SKU can be linked, once: one pending registration, or one with "Actualizar stock" unticked and a
  purchase price, which then sends only the supplier cost and never stock. Changing the line's name MUST keep the link; changing its EAN MUST
  look the product up again and replace the link with the result.
- **FR-003**: When an "other product" line has a scanned EAN, the system MUST look it up among Siweb360 product
  barcodes and link the line automatically when exactly one product matches.
- **FR-003a**: When the person assigns a SKU by hand to a line with a scanned EAN that the chosen product does not have,
  and the EAN belongs to no other Siweb360 product, the system MUST add the EAN to that product's barcodes in Siweb360
  — only when the Siweb360 product data updates switch is on (default); otherwise it MUST create a task to add it by hand. This
  addition MUST NOT block linking, finalizing, or the stock entry.
- **FR-004**: On finalizing, "other product" lines MUST follow the same stock-entry rules as medicine lines: one entry
  per linked line with "Actualizar stock" ticked, same warehouse, same app reference format, no duplicates on retry, same
  stock-writing switch and write-test safeguards.
- **FR-004a**: "Other product" lines of receipts finalized before this feature MUST never be sent to Siweb360, not even
  when administration sends an old receipt by hand.
- **FR-005**: On finalizing, unlinked "other product" lines with "Actualizar stock" ticked MUST be marked pending
  registration in Siweb360, appear in the existing pending-registration list, and be sent once linked, without blocking
  the rest of the receipt.
- **FR-006**: On finalizing, linked "other product" lines with a purchase price MUST always send the receipt supplier's
  cost, and MUST send the variant's general cost only when "Actualizar precio" is ticked, as medicine lines do.
- **FR-006a**: The VAT rate of an "other product" line MUST be chosen in this order: the VAT read from the receipt
  document for that line; else the linked product's rate in Siweb360; else 21 %. The person MAY
  change it while the receipt is open; the line records where the rate came from (document, Siweb360, default, or
  edited by hand). The rate and the costs MUST NOT change once the receipt is finalized, even if the line is linked
  later.
- **FR-006b**: On finalizing, when a linked "other product" line's VAT came from the document and differs from the
  product's rate in Siweb360, or that rate is unknown, the system MUST create a task to set the rate by hand in Siweb360
  (at most one open per product). The task can be completed only when Siweb360 no longer shows a different rate. The task MUST NOT block the stock
  entry or the cost update. A rate edited by hand MUST NOT create a task, except when it corrects a document rate
  flagged for review, which counts as coming from the document.
- **FR-007**: The "Actualizar stock" and "Actualizar precio" ticks of an "other product" line MUST have the same effect
  as on a medicine line (no tick may be shown without effect).
- **FR-008**: The receipt's sync status MUST count "other product" lines like medicine lines (a receipt with only
  "other product" lines MUST NOT be reported as having nothing to send when entries were queued).
- **FR-009**: Linking, changing a SKU and adding an EAN to Siweb360 (or creating the task to do it) MUST be recorded in the audit trail with
  who and when.
- **FR-010**: Medicine-only rules MUST stay unchanged: CIMAVet validation, scanned-code mismatch block, pending-order
  matching by código nacional, and nightly reconciliation of medicine movements.

### Key Entities

- **Receipt line ("other product")**: a received non-medicine item with name, units, optional barcode, batch, expiry,
  purchase price and VAT rate, its Siweb360 link (SKU) and its "update stock" / "update price" choices.
- **Siweb360 product barcode (EAN)**: barcodes kept by Siweb360 for each product variant; the source used to recognise
  a scanned non-medicine package. The app adds a missing EAN to it after a manual SKU assignment (see FR-003a).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100 % of finalized "other product" lines that are linked and have "Actualizar stock" ticked produce
  exactly one stock entry in Siweb360 (none duplicated, none missing).
- **SC-002**: 100 % of "other product" lines show their Siweb360 SKU or an explicit "Sin SKU de Siweb360" state.
- **SC-003**: Staff no longer re-enter by hand in Siweb360 the stock of non-medicine products received through the
  app (zero manual entries for them after go-live, checked in the weekly review).
- **SC-004**: A product received a second time with the same barcode is linked to its SKU without any extra step in at
  least 95 % of cases.

## Assumptions

- Non-medicine products already exist in Siweb360 (the API cannot create products); a product that does not exist stays
  pending registration, as for medicines.
- The barcode of a non-medicine package is its EAN/GTIN as read by the scanner; when it is absent the SKU is linked by
  hand only and nothing is added to Siweb360. Only EAN-13 and GS1 codes are read, as today; 8-digit EANs (EAN-8) are out
  of scope.
- Adding a barcode to an existing Siweb360 product has its own switch ("Siweb360 product data updates"), on by default;
  when off, a manual task is created instead. Creating products in Siweb360 stays behind the general catalogue-write
  switch (off by default).
- Siweb360 lets the app read a product's VAT but not change it, so correcting it is always a manual task.
- Linking by SKU typed by the person is enough for the first version; searching Siweb360 by product name is out of
  scope.
- The VAT read from the document comes from the existing receipt-document reading; correcting the VAT of medicine
  lines in Siweb360 is out of scope for this feature.
- Batch and expiry stay optional for non-medicines; the minimum shelf-life warning keeps applying only when an expiry
  is given.
- Nightly reconciliation and the "Movimientos sin justificar" tray stay limited to medicines (specs/011, ADR-18).
- Depends on: specs/011 (stock entries to Siweb360), specs/016 (supplier cost), and the existing SKU-linking action for
  medicine lines.
