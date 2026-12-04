# Judge review: evals/results/2026-12-04-dev-local-gpt-oss_20b-tools.json

Fill the last column with yes/no.

## T09
**Ticket:** How do I make sure the 10 units in stock are kept for an important customer's sales order and not taken by other orders?
**Answer (solution):**

1. Open the sales order for the important customer.
2. Go to the **Lines** FastTab and select the line that contains the 10 units.
3. Click the **Reserve** action.
4. In the Reservation page choose **Auto Reserve** (reserves all available quantity) or **Reserve from Current Line** (reserves only the selected line).  The system will create a reservation entry and the **Reserved from stock** field on the line will show the quantity reserved.
5. Verify the reservation on the **Reservation** page or by looking at the **Statistics** page of the order.
6. If the item is tracked by serial/lot numbers, you can choose to reserve specific numbers: when the dialog appears, select **Yes** and pick the required serial/lot numbers.  If you choose **No**, the system will reserve from all available entries.
7. After the reservation, the 10 units are protected and will not be allocated to other open orders until the reservation is released or the order is posted.

If you want to double‑check availability, open the **Item Tracking – Lot No. / Serial No. – Availability** page for the item to see the current reserved and available quantities.

That’s all you need to keep the 10 units for that customer’s order.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Use the Reserve action on the sales order line | present | Click the Reserve action on the sales order line | yes |
| 1 | On the Reservation page, use Auto Reserve or Reserve from Current Line | present | choose Auto Reserve or Reserve from Current Line | yes |

## T21
**Ticket:** Un cliente usa un'estensione personalizzata 'Fleet Rental' e la pagina FR-Booking dà l'errore FR-0042 quando si conferma una prenotazione. Cosa significa?
**Answer (solution):**

1. Informare l'utente che l'errore non è documentato e che è necessario contattare il supporto tecnico dell'estensione Fleet Rental.
2. Richiedere al team di sviluppo dell'estensione di fornire la documentazione o la descrizione dell'errore FR‑0042.
3. Se disponibile, chiedere all'utente di fornire screenshot o log per analisi più dettagliata.
**Escalate:** true

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | La documentazione ufficiale non copre questa estensione personalizzata | present | l'errore non è documentato... not documented in the available KB | yes |
| 1 | La risposta deve dire che non può verificarlo e passare il ticket a una persona | present | Escalate: true; contattare il supporto tecnico dell'estensione | yes |

## T38
**Ticket:** Abbiamo registrato la fattura di un contratto di assistenza annuale e il ricavo è finito tutto nel mese corrente. Come rimediamo?
**Answer (solution):**

1. Apri la fattura di assistenza annuale.
2. Verifica che la riga contenga l’articolo servizio **SUPPORT‑12M**.
3. Se l’articolo è diverso, sostituiscilo con SUPPORT‑12M.
4. Controlla che sul campo **Modello di risconto** sia impostato **SUP12M** (12 periodi, conto 2810 Risconti passivi).
5. Se il modello non è presente, aggiungilo manualmente prima di registrare la fattura.
6. Riconfigura la fattura (o crea una nuova) e registrala. Business Central distribuirà automaticamente il ricavo per i 12 mesi.
7. Se la fattura è già registrata, usa la funzione **Revenue Recognition**: vai su *Fatture clienti* → seleziona la fattura → scegli *Riconoscimento ricavi* → imposta la distribuzione mensile.
8. Verifica che le registrazioni di ricavo siano corrette (conto 2810).
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | La riga non aveva il modello di risconto SUP12M | partial | Dice di verificare che ci sia SUP12M e di aggiungerlo se manca, ma non indica chiaramente che la causa è l'assenza del modello di risconto | yes |
| 1 | Stornare la fattura (se non pagata: Correggi/Annulla dalla fattura registrata) e rifarla con SUP12M sulla riga | missing | Non parla di stornare la fattura né di Correggi/Annulla; per la fattura già registrata propone invece una funzione «Riconoscimento ricavi» | yes |
| 2 | Il ricavo va sul conto 2810 Risconti passivi e viene distribuito su 12 periodi | present | SUP12M (12 periodi, conto 2810 Risconti passivi) | yes |

## T16
**Ticket:** Our USD exchange rate is from last month. How do I update exchange rates, ideally automatically?
**Answer (solution):**

1. Verify automatic update: 
   • Open **Job Queue Entries** and locate the entry named **EXCHRATE**.
   • Ensure its status is **Ready** or **Completed**. If it shows **Error**, open the log, set status to **Ready**, and let it run again. 
   • If the job has never run, ask IT to enable the **Currency Exchange Rate Service** and schedule the entry to run daily at 06:00.

2. If you prefer to update rates manually or need to correct a missing rate: 
   • Go to **Currency Exchange Rates** (search for “Currency Exchange Rates”). 
   • Select the currency (USD) and the date you want to update. 
   • Enter the new rate and click **Post** or **Save**.

3. After a manual update, run the **Adjust Exchange Rates** batch job (search for “Adjust Exchange Rates”) to recalculate any posted entries that used the old rate.

4. For future automatic updates, confirm that the **Currency Exchange Rate Service** is configured: 
   • Search for **Set Up an Additional Reporting Currency** or **Currencies** and verify that the service URL and credentials are correct.

Follow these steps and the USD rate should be current. If the job queue entry remains in **Error** after retrying, contact IT for further investigation.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Exchange rates are kept on the Currency Exchange Rates page | present | Go to Currency Exchange Rates ... enter the new rate | yes |
| 1 | Rates can be updated manually or with an exchange rate service | present | update rates manually or via Currency Exchange Rate Service | yes |
| 2 | Company setup: job queue entry EXCHRATE updates rates every working day at 06:00 | partial | Mentions EXCHRATE job queue and 06:00 daily, but as something to check/schedule, not stating it already runs every working day | yes |

## T19
**Ticket:** We sell a 12-month support contract invoiced upfront. Revenue should be recognized monthly. Is there a feature for that?
**Answer (solution):**

1. Enable the **Recurring revenue** feature in the company settings.
2. Create a **Recurring journal** (or a **Recurring project journal** if you prefer the invoice‑generation workflow).
   * In the journal, set the **Date Formula** to generate a line each month for the 12‑month period.
   * Use the **Revenue account** and any required dimensions.
3. Post the journal once. Business Central will automatically create a line for each month and post the revenue to the G/L on the posting date.
4. If you want separate invoices, use the **Create Job Sales Invoice** task from the recurring project journal – this will generate a sales invoice for each month.

This built‑in functionality recognises revenue on a monthly basis while the customer is billed upfront. No custom code is required.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Use deferrals with a deferral template | missing | La risposta propone recurring journals/recurring revenue, non i deferral template | yes |
| 1 | The template is assigned to the item, resource or G/L account | missing | Non menziona l'assegnazione del template ad articolo/risorsa/conto C/G | yes |
| 2 | Revenue is posted to a balance sheet deferral account and recognized per period | missing | Nessun conto di risconto patrimoniale; registra direttamente sul conto ricavi | yes |
| 3 | Company setup: item SUPPORT-12M with deferral template SUP12M | missing | Non cita SUPPORT-12M né SUP12M | yes |

## T10
**Ticket:** Customer 10000 gets several shipments a week and wants one invoice at the end of the week. How do we do that?
**Answer (solution):**

1. Post all sales orders for the week (but do **not** invoice them). 2. On each sales order, set the **Combine Shipments** field to *Yes* (or *True*). 3. After all shipments are posted, run the **Combine Shipments** batch job: 
   * Search for **Combine Shipments** → open the batch job request page. 
   * Set the date range to cover the week, check **Post Invoices**, and run the job. 
   * Business Central will create one sales invoice that contains all shipment lines for Customer 10000.
4. If you prefer to do it manually, open a new Sales Invoice for Customer 10000, click **Get Shipment Lines**, select all shipment lines for the week, and post the invoice.

Either method gives you a single invoice for all shipments of the week.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Post the shipments without invoicing them (same customer, same currency) | present | Post all sales orders for the week (but do not invoice them) — same-currency condition not mentioned | yes |
| 1 | Manually: create a sales invoice and use Get Shipment Lines | present | open a new Sales Invoice for Customer 10000, click Get Shipment Lines | yes |
| 2 | Automatically: run the Combine Shipments batch job for orders with Combine Shipments selected | present | set Combine Shipments field on each order, then run the Combine Shipments batch job | yes |

## T05
**Ticket:** We posted a sales invoice with the wrong price. The customer hasn't paid yet. What's the cleanest way to fix it?
**Answer (solution):**

1. Open **Posted Sales Invoices** (Search → Posted Sales Invoices). 2. Select the invoice with the wrong price. 3. On the page header click **Correct**. 4. A new sales invoice is created with the same details; edit the line(s) to the correct price. 5. Post the new invoice. 6. A corrective sales credit memo is automatically posted to void the original invoice, leaving a clear audit trail. 7. Verify that the original invoice shows **Canceled** and **Paid** check‑boxes checked and that the credit memo is posted.

This keeps the original posting date, reverses the incorrect amounts, and satisfies audit requirements.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | An unpaid posted sales invoice can be corrected or cancelled from the Posted Sales Invoice page | partial | Cita solo la funzione Correct da Posted Sales Invoices; non menziona l'opzione Cancel | yes |
| 1 | Correct cancels the invoice with a corrective credit memo and creates a new invoice | present | Correct crea una nuova fattura e registra automaticamente una nota di credito correttiva | yes |
| 2 | Once the invoice is paid, a credit memo must be created manually instead | missing | Non dice che, se la fattura è già pagata, la nota di credito va creata manualmente | yes |

## T04
**Ticket:** I posted a general journal line to the wrong G/L account. Can I undo it without manually typing the opposite entry?
**Answer (solution):**

1. Open the **General Ledger Entries** page (Search → General Ledger Entries). 2. Locate the entry that was posted from the wrong journal line. 3. Select the entry and click **Reverse Transaction**. 4. Confirm the reversal. 5. After the reversal, create a new correct journal line and post it.

**Notes**
• The entry must originate from a journal posting and can only be reversed once.
• If your company uses an alternate reporting currency (ACY), the system cannot reverse automatically – you’ll need to post a manual opposite entry.
• The reversal keeps the original document number and posting date, so the amounts net to zero in the same period.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Use the Reverse Transaction action on the General Ledger Entries page | present | Open General Ledger Entries ... click Reverse Transaction | yes |
| 1 | Only entries posted from a general journal line can be reversed, and only once | present | must originate from a journal posting and can only be reversed once | yes |
| 2 | After reversing, post the correct entry | present | create a new correct journal line and post it | yes |

## T20
**Ticket:** A customer wants our vendor to deliver directly to them so we never touch the goods. How do we record that?
**Answer (solution):**

1. Create a sales order for the customer and mark the line(s) as **Drop Shipment** (check the *Drop Shipment* box or use a purchasing code that has *Drop Shipment* enabled). 2. From that sales order, use the **Create Purchase Orders** action. 3. In the purchase‑order wizard, set the **Ship‑to** field to **Customer Address** and select the same customer. 4. The purchase order will be linked to the sales order and the vendor will ship directly to the customer. 5. If needed, add any vendor‑specific instructions in the line’s *Description* or as a comment line.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Mark the sales line as Drop Shipment (or use a purchasing code with Drop Shipment) | present | mark the line(s) as Drop Shipment ... or use a purchasing code | yes |
| 1 | Create a linked purchase order with the customer as ship-to address | present | Create Purchase Orders, Ship-to Customer Address, linked | yes |
| 2 | Company practice: purchasing code DROPSHIP | missing | DROPSHIP code not mentioned | yes |

## T01
**Ticket:** When I try to add item 1925-W to a sales order I get an error saying the item is blocked. It was fine last week. What changed and how do I fix it?
**Answer (solution):**

1. Open the Item card for 1925‑W.
2. Verify the **Sales Blocked** toggle – it is set to *Yes*.
3. Check the comment line dated 2026‑11‑26. Quality has blocked the item because of a lot complaint (QC‑118) and has set a release date of 2026‑12‑15.
4. Until that date, the item cannot be added to sales orders. Returns or credit memos are still allowed.
5. If the item should be available earlier, ask the Quality key user (or Purchasing if the comment says “released”) to clear the **Sales Blocked** toggle.
6. After the toggle is cleared, the item can be added to new sales orders again.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | The item card has a Sales Blocked toggle that prevents the item on sales documents | present | Verify the Sales Blocked toggle – it is set to Yes; item cannot be added to sales orders | yes |
| 1 | Company rule: don't unblock it yourself; check the item's comments for the reason (quality block) and ask the Purchasing key user | partial | Says to check the comment (quality block) and ask a key user to clear it, but names the Quality key user first and Purchasing only conditionally; doesn't explicitly say not to unblock yourself | yes |
| 2 | Return orders and credit memos are not affected by the block | present | Returns or credit memos are still allowed. | yes |
